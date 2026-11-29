// Геометрия раскладки дороги: из загруженного скрипта конфигуратора извлекаются
// командные наборы всех 58 форм (дамп через echo) и по ним вычисляются кадры
// (позиция + угол) каждого разъёма каждой детали. Код скрипта не копируется —
// данные читаются из самого скрипта в браузере пользователя.
//
// Две стадии:
//   parseLayoutDump(log)             — журнал движка с echo(...) → структура командных наборов
//   buildConnectorFrames(dump, slotLetters, type, params) — кадры разъёмов конкретной детали
// Плюс вспомогательное: letter-карта (буквы разъёмов A–H по слотам conA/conB) из текста
// скрипта, пути команд для рисования на холсте, склейка STL.

// ---------- Парсер дампа ----------

// Добавляет к тексту скрипта построчный дамп (в памяти, файл не меняется).
// Гигантский echo всего набора зависает в браузерном воркере — поэтому
// по одному маленькому echo на строку данных: ширину+радиусы и каждую форму отдельно.
export function scriptWithLayoutDump(source) {
  return `${source}\necho("MBW=", [TRACK_WIDTH, CURVE_RADII]);\n` +
    'for (i = [0:len(TRACK_COMMAND_SETS) - 1]) echo("MBD=", TRACK_COMMAND_SETS[i]);\n';
}

// Разбирает журнал: строки «MBW=…» (ширина + радиусы) и «MBD=…» (по одной форме).
// Движок печатает echo двух аргументов как `ECHO: "MBW=", [40, …]` — маркер в кавычках.
export function parseLayoutDump(log) {
  const dump = { width: 40, radii: {}, sets: {} };
  let sawWidth = false;
  let sawPiece = false;
  for (const line of String(log || '').split('\n')) {
    const wIdx = line.indexOf('MBW=');
    if (wIdx >= 0 && !sawWidth) {
      const body = line.slice(wIdx + 4).replace(/^\s*"?\s*,?\s*/, '').replace(/undef/g, 'null');
      const parsed = JSON.parse(body); // [ширина, [[имя, R]...]]
      dump.width = parsed[0];
      for (const [name, radius] of parsed[1]) dump.radii[name] = radius;
      sawWidth = true;
    }
    const dIdx = line.indexOf('MBD=');
    if (dIdx >= 0) {
      const body = line.slice(dIdx + 4).replace(/^\s*"?\s*,?\s*/, '').replace(/undef/g, 'null');
      const parsed = JSON.parse(body); // [имя, [команды...]] — по одной форме на строку
      const [name, commands] = parsed;
      dump.sets[name] = commands;
      sawPiece = true;
    }
  }
  if (!sawWidth) throw new Error('В выводе движка не найдены ширина и радиусы (MBW)');
  if (!sawPiece) throw new Error('В выводе движка не найдены формы деталей (MBD)');
  return dump;
}

// ---------- Карта «слот команды → буква разъёма» из текста скрипта ----------
// В командных наборах хранится только пол разъёма (["connectorA","Female"]) —
// буква A–H живёт в выражении conA=ТИП_Connector_X (иногда внутри тернарника:
// берём последнее упоминание в выражении слота — это итоговое значение).
export function parseSlotLetters(source) {
  const result = {}; // тип → { команда → { conA: 'B', conB: 'E', ... } }
  let depth = 0;      // глубина скобок на старте строки: записи типа — на 1, команды набора — глубже
  let currentType = null;
  const reEntry = /^\s*\["(\w+)",\s*/;
  const reCmd = /\["(\w+)",\s*(?:Straight|Curve)\(/;
  for (const line of source.split('\n')) {
    const lineStartDepth = depth;
    const entryMatch = line.match(reEntry);
    const cmdMatch = line.match(reCmd);
    if (entryMatch && lineStartDepth === 1) {
      currentType = entryMatch[1];
      result[currentType] = result[currentType] || {};
    }
    if (cmdMatch && currentType) {
      const slots = {};
      // сегменты между con[AB]= : [до, 'A', выражениеA, 'B', выражениеB, ...]
      const parts = line.split(/con([AB])\s*=/);
      for (let i = 1; i + 1 < parts.length; i += 2) {
        const slot = parts[i];
        const expr = parts[i + 1];
        let last = null;
        const reLetter = /(\w+)_Connector_([A-H])/g;
        let m;
        while ((m = reLetter.exec(expr))) last = m[2];
        if (last) slots['con' + slot] = last;
      }
      result[currentType][cmdMatch[1]] = slots;
    }
    // скобки строки (упрощённо: литеральные строки скрипта не содержат скобок)
    for (const ch of line) {
      if (ch === '[') depth++;
      else if (ch === ']') depth--;
    }
  }
  return result;
}

// ---------- Оценщик кадров ----------

// Кадр: {x, y, a} — точка и угол касательной в координатах СКРИПТА:
// угол 0 = +Y, положительный поворот против часовой стрелки (point2TransformFromPoint
// скрипта идёт по (−sin a, +cos a); кривая Left вращается вокруг центра слева).
// CURVE_RADII хранит ВНУТРЕННИЙ радиус — линия пути (центральная) = R + ширина/2.
const DEG = Math.PI / 180;

function rotatePoint(p, aDeg) {
  const a = aDeg * DEG;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}

// Радиус линии пути кривой (по нему стоят разъёмы и рисуется ось).
function centerRadius(dump, curveType) {
  return (dump.radii[curveType] || 0) + dump.width / 2;
}

// Точка и касательная на доле t (0..1) пути команды в его ЛОКАЛЬНЫХ координатах
// (начало пути в (0,0), касательная 0 = +Y). Якорь — просто его pos (без длины).
function pathPoint(cmd, t, dump) {
  const v = cmd.values;
  if (cmd.kind === 'anchor') {
    // Точка якоря уже сидит в его кадре (resolveCommand), локально он в нуле.
    return { x: 0, y: 0, a: 0 };
  }
  if (cmd.kind === 'straight') {
    const len = v.length || 0;
    return { x: 0, y: len * t, a: 0 };
  }
  // curve
  const radius = centerRadius(dump, v.curveType);
  const angle = v.curveAngle || 0;
  const dir = v.curveDir === 'Right' ? -1 : 1; // Left — против часовой
  const phi = angle * t;
  const aRad = phi * DEG;
  const px = dir === 1 ? -radius * (1 - Math.cos(aRad)) : radius * (1 - Math.cos(aRad));
  const py = radius * Math.sin(aRad);
  return { x: px, y: py, a: dir * phi };
}

// Команда из дампа: ["id", ["тип", [[ключ, значение]...]]] — внешнее имя используется
// ссылками parent, внутреннее — тип команды. Разбираем в { id, kind, values };
// значение "parent" само является списком пар — конвертируем в объект.
function parseCommand(entry) {
  const tuple = entry[1];
  const values = {};
  for (const [key, value] of tuple[1]) values[key] = value;
  // parent приходит списком пар из дампа; в тестах может быть уже объектом
  if (values.parent && Array.isArray(values.parent)) values.parent = Object.fromEntries(values.parent);
  return { id: entry[0], kind: tuple[0], values };
}

// Вычислить кадр начала команды с учётом цепочки родителей.
// frames: id команды → кадр (заполняется по мере обхода).
// Для якоря кадр — это его ТОЧКА: смещение pos досчитывается здесь, как в скрипте
// (applyAnchorXform: initPos + rotate(pos, initRot)), а не теряется при вложенности.
function resolveCommand(cmd, commandMap, frames, dump, depth = 0) {
  if (frames.has(cmd.id)) return frames.get(cmd.id);
  const v = cmd.values;
  let frame = { x: 0, y: 0, a: 0 };
  if (cmd.kind === 'anchor') {
    const pos = v.pos || [0, 0, 0];
    if (v.parent && depth < 12) {
      const parentCommand = commandMap.get(v.parent.parentId);
      if (parentCommand) {
        const parentStart = resolveCommand(parentCommand, commandMap, frames, dump, depth + 1);
        const parentPt = pathPoint(parentCommand, v.parent.jointSrc || 0, dump);
        const anchorAngle = parentStart.a + parentPt.a + (v.parent.jointRot || 0);
        const rotated = rotatePoint({ x: parentPt.x, y: parentPt.y }, parentStart.a);
        const worldPt = { x: parentStart.x + rotated.x, y: parentStart.y + rotated.y };
        const off = rotatePoint({ x: pos[0], y: pos[1] }, anchorAngle);
        frame = { x: worldPt.x + off.x, y: worldPt.y + off.y, a: anchorAngle };
      }
    } else {
      frame = { x: pos[0], y: pos[1], a: 0 };
    }
    frames.set(cmd.id, frame);
    return frame;
  }
  if (v.parent && depth < 12) {
    const parentId = v.parent.parentId;
    const parentCommand = commandMap.get(parentId);
    if (parentCommand) {
      const parentStart = resolveCommand(parentCommand, commandMap, frames, dump, depth + 1);
      const src = v.parent.jointSrc || 0;
      const rot = v.parent.jointRot || 0;
      const dest = v.parent.jointDest || 0;
      // точка и касательная родителя в мировых координатах
      const parentPt = pathPoint(parentCommand, src, dump);
      const rotated = rotatePoint({ x: parentPt.x, y: parentPt.y }, parentStart.a);
      const worldPt = { x: parentStart.x + rotated.x, y: parentStart.y + rotated.y };
      const worldTangent = parentStart.a + parentPt.a;
      // кадр потомка: его точка dest совмещается с worldPt, касательная = worldTangent + rot.
      // Угол кадра выводим из касательной, а точку dest поворачиваем уже этим углом кадра:
      // если dest не в начале пути (например, стык по середине кривой — parent(…, 0.5, 0.5, rot)),
      // поворот на «касательной» сдвигал бы всю деталь.
      const localPt = pathPoint(cmd, dest, dump);
      const frameAngle = worldTangent + rot - localPt.a;
      const rotatedLocal = rotatePoint({ x: localPt.x, y: localPt.y }, frameAngle);
      frame = { x: worldPt.x - rotatedLocal.x, y: worldPt.y - rotatedLocal.y, a: frameAngle };
    }
  }
  frames.set(cmd.id, frame);
  return frame;
}

// Полный кадр разъёма: точка торца и направление НАРУЖУ.
// slot 'A' — начало пути команды (наружу = −касательная), 'B' — конец (наружу = +касательная).
function connectorFrame(cmd, startFrame, slot, t, dump) {
  const local = pathPoint(cmd, t, dump);
  const rotated = rotatePoint({ x: local.x, y: local.y }, startFrame.a);
  const world = { x: startFrame.x + rotated.x, y: startFrame.y + rotated.y };
  const outward = startFrame.a + local.a + (slot === 'A' ? 180 : 0);
  return { x: world.x, y: world.y, angle: outward };
}

// Кадры всех разъёмов детали: [{ slot: 'conA', letter, gender, paramKey, x, y, angle, pathId }]
export function buildConnectorFrames(dump, slotLetters, type, params) {
  const commands = dump.sets[type];
  if (!commands) throw new Error(`В скрипте нет формы ${type}`);
  const commandMap = new Map(commands.map(c => [parseCommand(c).id, parseCommand(c)]));
  const letters = (slotLetters[type]) || {};
  const frames = new Map();
  const connectors = [];
  for (const entry of commands) {
    const cmd = parseCommand(entry);
    if (cmd.kind !== 'straight' && cmd.kind !== 'curve') continue;
    const start = resolveCommand(cmd, commandMap, frames, dump);
    for (const slot of ['A', 'B']) {
      const gender = cmd.values['connector' + slot];
      if (gender !== 'Male' && gender !== 'Female') continue;
      const t = slot === 'A' ? 0 : 1;
      const frame = connectorFrame(cmd, start, slot, t, dump);
      const slotKey = 'con' + slot;
      const letter = letters[cmd.id] && letters[cmd.id][slotKey] ? letters[cmd.id][slotKey] : null;
      // значение параметра разъёма (если буква известна — параметр ТИП_Connector_буква)
      const paramKey = letter ? `${type}_Connector_${letter}` : null;
      connectors.push({
        slot: slotKey, letter, gender,
        paramKey,
        paramValue: paramKey && params[paramKey] !== undefined ? params[paramKey] : gender,
        x: +frame.x.toFixed(4), y: +frame.y.toFixed(4), angle: +((frame.angle % 360 + 360) % 360).toFixed(3),
        pathId: cmd.id,
      });
    }
  }
  return connectors;
}

// Пути команд для рисования контура детали на холсте (вид сверху):
// [{ kind: 'straight'|'arc', координаты }] — рисуются линией толщиной в ширину пути.
export function buildPiecePaths(dump, type, params) {
  const commands = dump.sets[type];
  if (!commands) throw new Error(`В скрипте нет формы ${type}`);
  const commandMap = new Map(commands.map(c => [parseCommand(c).id, parseCommand(c)]));
  const frames = new Map();
  const paths = [];
  for (const entry of commands) {
    const cmd = parseCommand(entry);
    if (cmd.kind !== 'straight' && cmd.kind !== 'curve') continue;
    const start = resolveCommand(cmd, commandMap, frames, dump);
    const v = cmd.values;
    if (cmd.kind === 'straight') {
      // направление движения (−sin a, +cos a)
      const len = v.length || 0;
      const aRad = start.a * DEG;
      paths.push({ kind: 'straight', x1: start.x, y1: start.y, x2: start.x - len * Math.sin(aRad), y2: start.y + len * Math.cos(aRad) });
    } else {
      const radius = centerRadius(dump, v.curveType);
      const angle = v.curveAngle || 0;
      const dir = v.curveDir === 'Right' ? -1 : 1;
      // центр дуги: слева от касательной при Left, справа при Right
      const aRad = start.a * DEG;
      const cx = start.x - dir * radius * Math.cos(aRad);
      const cy = start.y - dir * radius * Math.sin(aRad);
      // Начальный угол дуги — направление из центра на точку старта. При Left это
      // касательная старта, при Right центр с другой стороны и угол отличается на 180°
      // (иначе дуга рисуется не от начала пути, а со сдвигом на 2 радиуса).
      const a1 = start.a + (dir === 1 ? 0 : 180);
      paths.push({ kind: 'arc', cx, cy, r: radius, a1, a2: a1 + dir * angle });
    }
  }
  return paths;
}

// ---------- Склейка STL ----------
// Складывает бинарные STL в один: новый заголовок + суммарное число треугольников + тела.
// Каждому телу можно задать раскладку: { x, y, angle } — поворот вокруг Z и сдвиг в плоскости.
export function mergeStl(buffers, placements = null) {
  let total = 0;
  for (const buf of buffers) {
    const view = new DataView(buf);
    if (buf.byteLength < 84) throw new Error('Файл STL повреждён (меньше 84 байт)');
    total += view.getUint32(80, true);
  }
  const out = new ArrayBuffer(84 + total * 50);
  const outView = new DataView(out);
  const header = 'printable-bricks layout';
  for (let i = 0; i < header.length && i < 80; i++) outView.setUint8(i, header.charCodeAt(i));
  outView.setUint32(80, total, true);
  let offset = 84;
  for (let b = 0; b < buffers.length; b++) {
    const srcView = new DataView(buffers[b]);
    const place = placements ? placements[b] : null;
    const cosA = place ? Math.cos(place.angle * DEG) : 1;
    const sinA = place ? Math.sin(place.angle * DEG) : 0;
    const count = srcView.getUint32(80, true);
    for (let i = 0; i < count; i++) {
      const dst = offset + i * 50;
      const src = 84 + i * 50;
      // копируем запись целиком (включая нормали и байты атрибутов)
      for (let k = 0; k < 50; k++) outView.setUint8(dst + k, srcView.getUint8(src + k));
      if (!place) continue;
      // нормаль — поворот в плоскости XY
      const nx = srcView.getFloat32(src, true);
      const ny = srcView.getFloat32(src + 4, true);
      outView.setFloat32(dst, nx * cosA - ny * sinA, true);
      outView.setFloat32(dst + 4, nx * sinA + ny * cosA, true);
      // вершины — поворот + сдвиг
      for (let v = 0; v < 3; v++) {
        const vo = src + 12 + v * 12;
        const vx = srcView.getFloat32(vo, true);
        const vy = srcView.getFloat32(vo + 4, true);
        outView.setFloat32(dst + 12 + v * 12, place.x + vx * cosA - vy * sinA, true);
        outView.setFloat32(dst + 16 + v * 12, place.y + vx * sinA + vy * cosA, true);
      }
    }
    offset += count * 50;
  }
  return out;
}
