// Геометрия раскладки дороги: из загруженного скрипта конфигуратора извлекаются
// командные наборы всех 58 форм (дамп через echo) и по ним вычисляются кадры
// (позиция + угол) каждого разъёма каждой детали. Код скрипта не копируется —
// данные читаются из самого скрипта в браузере пользователя.
//
// Две стадии:
//   parseLayoutDump(source, log)     — журнал движка с echo(...) → структура командных наборов
//   buildConnectorFrames(dump, type, params, slotLetters) — кадры разъёмов конкретной детали
// Плюс вспомогательное: letter-карта (буквы разъёмов A–H по слотам conA/conB) из текста
// скрипта, пути команд для рисования на холсте, склейка STL.

// ---------- Парсер дампа ----------

// Добавляет к тексту скрипта echo всего набора данных (в памяти, файл не меняется).
export function scriptWithLayoutDump(source) {
  return `${source}\necho("MBLAYOUT=", ["width", TRACK_WIDTH, "radii", CURVE_RADII, "sets", TRACK_COMMAND_SETS]);\n`;
}

// Ищет в журнале маркер MBLAYOUT= и разбирает сбалансированный список в JSON.
export function parseLayoutDump(log) {
  const text = String(log || '');
  const marker = text.indexOf('MBLAYOUT=');
  if (marker < 0) throw new Error('В выводе движка не найден дамп раскладки (MBLAYOUT)');
  const start = text.indexOf('[', marker);
  if (start < 0) throw new Error('Дамп раскладки пуст');
  let depth = 0, inString = false, end = -1;
  for (let i = start; i < text.length; i++) {
    const ch = text[i];
    if (inString) {
      if (ch === '\\') i++;
      else if (ch === '"') inString = false;
    } else if (ch === '"') inString = true;
    else if (ch === '[') depth++;
    else if (ch === ']') { depth--; if (depth === 0) { end = i + 1; break; } }
  }
  if (end < 0) throw new Error('Дамп раскладки обрезан');
  const body = text.slice(start, end).replace(/undef/g, 'null');
  console.error('[debug] body=' + body.slice(0, 120) + ' len=' + body.length);
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch (error) {
    throw new Error('Не удалось разобрать дамп раскладки: ' + error.message);
  }
  // структура: ["width", W, "radii", [[имя, R]...], "sets", [[тип, [команды...]...]...]]
  const dump = { width: 40, radii: {}, sets: {} };
  for (let i = 0; i + 1 < parsed.length; i += 2) {
    if (parsed[i] === 'width') dump.width = parsed[i + 1];
    if (parsed[i] === 'radii') for (const [name, radius] of parsed[i + 1]) dump.radii[name] = radius;
    if (parsed[i] === 'sets') for (const [name, commands] of parsed[i + 1]) dump.sets[name] = commands;
  }
  if (!Object.keys(dump.sets).length) {

    throw new Error('Дамп раскладки не содержит форм деталей');
  }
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

// Кадр: {x, y, a} — точка и угол касательной (градусы, 0 = +X).
const DEG = Math.PI / 180;

function rotatePoint(p, aDeg) {
  const a = aDeg * DEG;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}

// Точка и касательная на доле t (0..1) пути команды в его ЛОКАЛЬНЫХ координатах
// (начало пути в (0,0), касательная 0 = +X). Радиус кривой — из CURVE_RADII дампа.
function pathPoint(cmd, t, radii) {
  const v = cmd.values;
  if (cmd.kind === 'straight') {
    const len = v.length || 0;
    return { x: len * t, y: 0, a: 0 };
  }
  // curve
  const radius = radii[v.curveType] || 0;
  const angle = v.curveAngle || 0;
  const dir = v.curveDir === 'Right' ? -1 : 1; // Left — против часовой
  const phi = angle * t;
  const aRad = phi * DEG;
  const px = radius * Math.sin(aRad);
  const py = radius * (1 - Math.cos(aRad)) * (dir === 1 ? 1 : -1);
  const tangent = 0 + dir * phi;
  return { x: px, y: py, a: tangent };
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
// frames: id команды → { start: кадр } (заполняется по мере обхода).
function resolveCommand(cmd, commandMap, frames, radii, depth = 0) {
  if (frames.has(cmd.id)) return frames.get(cmd.id);
  const v = cmd.values;
  let frame = { x: 0, y: 0, a: 0 };
  if (v.parent && depth < 12) {
    const parentId = v.parent.parentId;
    const parentCommand = commandMap.get(parentId);
    if (parentCommand) {
      const parentStart = resolveCommand(parentCommand, commandMap, frames, radii, depth + 1);
      const src = v.parent.jointSrc || 0;
      const rot = v.parent.jointRot || 0;
      const dest = v.parent.jointDest || 0;
      // точка и касательная родителя в мировых координатах
      const parentPt = pathPoint(parentCommand, src, radii);
      const rotated = rotatePoint({ x: parentPt.x, y: parentPt.y }, parentStart.a);
      const worldPt = { x: parentStart.x + rotated.x, y: parentStart.y + rotated.y };
      const worldTangent = parentStart.a + parentPt.a;
      // кадр потомка: его точка dest совмещается с worldPt, касательная = worldTangent + rot
      const localPt = pathPoint(cmd, dest, radii);
      const rotatedLocal = rotatePoint({ x: localPt.x, y: localPt.y }, worldTangent + rot);
      frame = { x: worldPt.x - rotatedLocal.x, y: worldPt.y - rotatedLocal.y, a: worldTangent + rot - localPt.a };
    }
  }
  frames.set(cmd.id, frame);
  return frame;
}

// Полный кадр разъёма: точка торца и направление НАРУЖУ.
// slot 'A' — начало пути команды (наружу = −касательная), 'B' — конец (наружу = +касательная).
function connectorFrame(cmd, startFrame, slot, t, radii) {
  const local = pathPoint(cmd, t, radii);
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
    const start = resolveCommand(cmd, commandMap, frames, dump.radii);
    for (const slot of ['A', 'B']) {
      const gender = cmd.values['connector' + slot];
      if (gender !== 'Male' && gender !== 'Female') continue;
      const t = slot === 'A' ? 0 : 1;
      const frame = connectorFrame(cmd, start, slot, t, dump.radii);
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
    const start = resolveCommand(cmd, commandMap, frames, dump.radii);
    const v = cmd.values;
    if (cmd.kind === 'straight') {
      paths.push({ kind: 'straight', x1: start.x, y1: start.y, x2: start.x + (v.length || 0) * Math.cos(start.a * DEG), y2: start.y + (v.length || 0) * Math.sin(start.a * DEG) });
    } else {
      const radius = dump.radii[v.curveType] || 0;
      const angle = v.curveAngle || 0;
      const dir = v.curveDir === 'Right' ? -1 : 1;
      // центр дуги: слева от касательной при Left, справа при Right
      const aRad = start.a * DEG;
      const cx = start.x - radius * Math.sin(aRad) * dir;
      const cy = start.y + radius * Math.cos(aRad) * dir;
      paths.push({ kind: 'arc', cx, cy, r: radius, a1: start.a, a2: start.a + dir * angle });
    }
  }
  return paths;
}

// ---------- Склейка STL ----------
// Складывает бинарные STL в один: новый заголовок + суммарное число треугольников + тела.
export function mergeStl(buffers) {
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
  for (const buf of buffers) {
    const view = new DataView(buf);
    const count = view.getUint32(80, true);
    const src = new Uint8Array(buf, 84, count * 50);
    new Uint8Array(out, offset, count * 50).set(src);
    offset += count * 50;
  }
  return out;
}
