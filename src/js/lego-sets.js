// Готовые наборы Lego: что и сколько печатать. Детали задаются типом (part),
// шириной и высотой в ячейках (w — вдоль X, h — вдоль Y) и количеством.
// У домика и машинки состав не пишется рукой — он получается из сборки, поэтому сборка
// всегда использует все детали набора ровно по одному разу.
// Наборы не привязаны к цвету: STL бесцветный, цвет выбирается в слайсере. Роль детали
// в сборке (стена, крыша, колесо) — подсказка, каким цветом печатать, и цвет в анимации.

export const LEGO_PART_LABELS = {
  brick: 'Кирпич',
  plate: 'Пластина',
  baseplate: 'Основание',
  slope: 'Скат',
  axle: 'Кирпич-ось',
  wheel: 'Колесо',
};

// Детали, у которых размер в названии — «ширина×высота» поля (у кирпичей — «строки×столбцы»).
const FIELD_SIZED = new Set(['baseplate', 'slope', 'axle']);

// Для кирпичей и пластин название как у LEGO — «строки×столбцы» (2×4),
// для основания — «ширина×высота» (8×8).
export function legoSetItemLabel(item) {
  if (item.part === 'wheel') return LEGO_PART_LABELS.wheel;
  const size = FIELD_SIZED.has(item.part) ? `${item.w}×${item.h}` : `${item.h}×${item.w}`;
  return `${LEGO_PART_LABELS[item.part] || item.part} ${size}`;
}

export function legoSetTotal(set) {
  return set.items.reduce((sum, item) => sum + item.count, 0);
}

export function legoSetVariants(set) {
  return new Set(set.items.map(item => `${item.part}|${item.w}x${item.h}`)).size;
}

export function legoSetHasAssembly(set) {
  return Array.isArray(set.assembly) && set.assembly.length > 0;
}

// Размеры деталей по умолчанию, мм; шаг ячеек всегда 8 мм, высота пластины в скрипте задана жёстко.
export const LEGO_DEFAULT_HEIGHTS = Object.freeze({ brick: 9.6, plate: 3.2, base: 2.0, axleStud: 3.2, wheel: 24 });

// Те же размеры по текущим настройкам детали. Если пользователь поменял высоту корпуса
// или толщину основания, сборку нужно пересчитать — иначе детали повиснут или утонут.
export function legoHeights(params) {
  return {
    brick: params.body_height,
    plate: LEGO_DEFAULT_HEIGHTS.plate,
    base: params.baseplate_thickness,
    axleStud: params.side_stud_length,
    wheel: params.wheel_diameter,
  };
}

// Шаги сборки набора под переданные размеры. У наборов без сборки — null.
export function buildSetAssembly(set, heights = LEGO_DEFAULT_HEIGHTS) {
  if (!legoSetHasAssembly(set)) return null;
  return set.build ? set.build(heights) : set.assembly;
}

// Роль детали в сборке: чем она является, каким цветом печатать (он же — цвет в анимации).
export const LEGO_ROLES = {
  base:      { label: 'основание',       color: '#237841', name: 'зелёный' },
  wall:      { label: 'стены',           color: '#f2cd37', name: 'жёлтый' },
  trim:      { label: 'обвязка проёмов', color: '#f4f4f4', name: 'белый' },
  door:      { label: 'дверь',           color: '#7b4f2a', name: 'коричневый' },
  glass:     { label: 'окна и стёкла',   color: '#a8d8ea', name: 'голубой' },
  roof:      { label: 'крыша',           color: '#c4281c', name: 'красный' },
  ridge:     { label: 'конёк',           color: '#8e1b13', name: 'тёмно-красный' },
  chimney:   { label: 'труба',           color: '#7a7d7f', name: 'серый' },
  path:      { label: 'дорожка',         color: '#a0a5a9', name: 'светло-серый' },
  body:      { label: 'кузов',           color: '#c4281c', name: 'красный' },
  deck:      { label: 'капот и багажник', color: '#f4f4f4', name: 'белый' },
  bumper:    { label: 'бамперы',         color: '#a0a5a9', name: 'светло-серый' },
  headlight: { label: 'фары',            color: '#f8e29a', name: 'песочный' },
  taillight: { label: 'задние фары',     color: '#f08f1c', name: 'оранжевый' },
  wheel:     { label: 'колёса',          color: '#1b2a34', name: 'чёрный' },
  giraffe:   { label: 'жираф',           color: '#f2cd37', name: 'жёлтый' },
  spots:     { label: 'пятна и копыта',  color: '#7b4f2a', name: 'коричневый' },
  horns:     { label: 'рожки',           color: '#8e1b13', name: 'тёмно-красный' },
  elephant:  { label: 'слоник',          color: '#7a7d7f', name: 'серый' },
  elephantEar: { label: 'уши',           color: '#a0a5a9', name: 'светло-серый' },
};

// Подсказка для печати: роли сборки, сгруппированные по цвету («стены — жёлтый; крыша — красный»).
export function legoSetColorGuide(steps) {
  const paints = new Map(); // цвет → назначение
  for (const step of steps) {
    const role = LEGO_ROLES[step.role];
    if (!role) continue;
    if (!paints.has(role.name)) paints.set(role.name, new Set());
    paints.get(role.name).add(role.label);
  }
  return [...paints].map(([name, labels]) => `${[...labels].join(' и ')} — ${name}`).join('; ');
}

const PITCH = 8; // шаг ячеек, мм

// Куда повёрнута деталь: rot — против часовой стрелки, если смотреть сверху. Низ ската
// и боковой шип оси «смотрят» на −Y, поэтому поворот 0 ставит их на −Y, 90 — на +X и т. д.
// Основание детали после поворота: размеры и точка начала координат STL относительно
// левого нижнего угла повёрнутого основания, в ячейках.
function turned(w, h, rot) {
  const r = ((rot % 360) + 360) % 360;
  if (r === 90) return { w: h, h: w, dx: h, dy: 0 };
  if (r === 180) return { w, h, dx: w, dy: h };
  if (r === 270) return { w: h, h: w, dx: 0, dy: w };
  if (r !== 0) throw new Error(`Поворот детали должен быть кратен 90°, получено ${rot}`);
  return { w, h, dx: 0, dy: 0 };
}

// Положение детали в модели. orig — куда встаёт начало координат STL (мм); rot — поворот
// вокруг вертикали (градусы); tilt — наклон вокруг оси X, чтобы поставить деталь на ребро.
// В шаге (x, y) — левый нижний угол уже повёрнутого основания в ячейках, z — низ в мм.
// Исключение — колесо: в STL оно лежит диском, поэтому в шаге x — центр, y — внутренний
// торец (открытая сторона, которой оно надевается на шип), z — центр по высоте.
export function legoStepPose(step, heights = LEGO_DEFAULT_HEIGHTS) {
  const rot = ((step.rot || 0) % 360 + 360) % 360;
  if (step.part === 'wheel') {
    const radius = heights.wheel / 2;
    const rad = rot * Math.PI / 180;
    return {
      x: step.x * PITCH - radius * Math.cos(rad),
      y: step.y * PITCH - radius * Math.sin(rad),
      z: step.z - radius,
      rot,
      tilt: 90,
    };
  }
  const t = turned(step.w, step.h, rot);
  return { x: (step.x + t.dx) * PITCH, y: (step.y + t.dy) * PITCH, z: step.z, rot, tilt: 0 };
}

// Габарит детали в модели (мм): параллелепипед вокруг тела без верхних шипов.
export function legoStepBox(step, heights = LEGO_DEFAULT_HEIGHTS) {
  if (step.part === 'wheel') {
    const radius = heights.wheel / 2;
    const inner = step.y * PITCH;
    const outer = inner + (step.rot % 360 === 180 ? 1 : -1) * (heights.brick + 1.7);
    return { x0: step.x * PITCH - radius, x1: step.x * PITCH + radius,
      y0: Math.min(inner, outer), y1: Math.max(inner, outer), z0: step.z - radius, z1: step.z + radius };
  }
  const t = turned(step.w, step.h, step.rot || 0);
  const height = { brick: heights.brick, plate: heights.plate, baseplate: heights.base, slope: heights.brick, axle: heights.brick }[step.part];
  return {
    x0: step.x * PITCH, x1: (step.x + t.w) * PITCH,
    y0: step.y * PITCH, y1: (step.y + t.h) * PITCH,
    z0: step.z, z1: step.z + height,
  };
}

// Ячейки детали (в ячейках модели), на которых есть шип: у ската передний ряд без шипов.
function studCells(step) {
  const t = turned(step.w, step.h, step.rot || 0);
  const cells = [];
  for (let i = 0; i < t.w; i++) {
    for (let j = 0; j < t.h; j++) {
      const r = (step.rot || 0) % 360;
      const front = r === 0 ? j === 0 : r === 180 ? j === t.h - 1 : r === 90 ? i === t.w - 1 : i === 0;
      if (step.part === 'slope' && front) continue;
      cells.push([step.x + i, step.y + j]);
    }
  }
  return cells;
}

// Валидатор сборки: проверяет, что модель физически собирается, и возвращает список проблем
// (пустой — всё в порядке). Правила:
//  — детали не пересекаются (колесо и его ось не в счёт: шип входит в трубку);
//  — каждая деталь крепится шипом: стоит на шипе детали снизу, держит деталь сверху
//    либо (колесо) надета на боковой шип оси; «висящих» деталей быть не должно;
//  — все детали связаны в одну конструкцию, и что-то стоит на земле;
//  — повороты кратны 90°, координаты не отрицательные, состав набора совпадает со сборкой.
export function legoValidateAssembly(steps, heights = LEGO_DEFAULT_HEIGHTS) {
  const problems = [];
  const boxes = steps.map(step => legoStepBox(step, heights));
  const near = (a, b) => Math.abs(a - b) < 0.01;
  const studs = steps.map(studCells);
  const parent = steps.map((_, i) => i);
  const find = i => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  const union = (i, j) => { parent[find(i)] = find(j); };
  const name = i => `#${i + 1} ${LEGO_PART_LABELS[steps[i].part] || steps[i].part} ${steps[i].w}×${steps[i].h} (${steps[i].role})`;
  const touches = (a, b) => a.x0 < b.x1 - 1e-6 && b.x0 < a.x1 - 1e-6 && a.y0 < b.y1 - 1e-6 && b.y0 < a.y1 - 1e-6 && a.z0 < b.z1 - 1e-6 && b.z0 < a.z1 - 1e-6;
  const linked = steps.map(() => 0);

  steps.forEach((step, i) => {
    if (!LEGO_PART_LABELS[step.part]) problems.push(`${name(i)}: неизвестный тип детали`);
    if ((step.rot || 0) % 90 !== 0) problems.push(`${name(i)}: поворот не кратен 90°`);
    if (step.x < 0 || step.y < 0 || step.z < -1e-9) problems.push(`${name(i)}: отрицательные координаты`);
  });

  for (let i = 0; i < steps.length; i++) {
    for (let j = i + 1; j < steps.length; j++) {
      // Колесо стоит с зазором от оси и проверяется отдельно; с остальными деталями — как все.
      if (steps[i].part === 'wheel' && steps[j].part === 'axle') continue;
      if (steps[j].part === 'wheel' && steps[i].part === 'axle') continue;
      if (touches(boxes[i], boxes[j])) problems.push(`${name(i)} и ${name(j)}: пересекаются`);
    }
  }

  // Колесо надето на шип: центр совпадает с шипом оси по ширине и высоте, открытой стороной
  // повёрнуто к оси и отстоит от её стенки меньше чем на миллиметр.
  steps.forEach((w, i) => {
    if (w.part !== 'wheel') return;
    const mounted = steps.some((ax, j) => {
      if (ax.part !== 'axle' || (w.rot || 0) % 360 !== (ax.rot || 0) % 360) return false;
      const outward = (ax.rot || 0) % 360 === 180 ? 1 : -1;
      const face = (outward > 0 ? ax.y + ax.h : ax.y) * PITCH;
      const gap = (w.y * PITCH - face) * outward;
      if (!(near(w.x * PITCH, (ax.x + ax.w / 2) * PITCH) && near(w.z, ax.z + heights.brick / 2) && gap > 0 && gap < 1)) return false;
      union(i, j);
      linked[i]++; linked[j]++;
      return true;
    });
    if (!mounted) problems.push(`${name(i)}: колесо не надето на шип оси`);
  });

  // Крепление по шипам: деталь сверху стоит на шипах детали снизу.
  for (let i = 0; i < steps.length; i++) {
    if (steps[i].part === 'wheel') continue;
    const upper = steps[i];
    for (let j = 0; j < steps.length; j++) {
      if (i === j || steps[j].part === 'wheel') continue;
      if (!near(boxes[j].z1, boxes[i].z0)) continue; // j снизу, i сверху
      const held = studs[j].some(([cx, cy]) => (cx + 0.5) * PITCH > boxes[i].x0 && (cx + 0.5) * PITCH < boxes[i].x1
        && (cy + 0.5) * PITCH > boxes[i].y0 && (cy + 0.5) * PITCH < boxes[i].y1);
      if (held) { union(i, j); linked[i]++; linked[j]++; }
    }
  }
  steps.forEach((step, i) => {
    if (linked[i] === 0) problems.push(`${name(i)}: висит в воздухе — не на чем и не под чем крепиться`);
  });
  if (steps.length && new Set(steps.map((_, i) => find(i))).size > 1) problems.push('Сборка распадается на несколько не связанных частей');
  if (!steps.some((_, i) => near(boxes[i].z0, 0))) problems.push('Ни одна деталь не стоит на земле');
  return problems;
}

// Строгий профиль: прямоугольные детали на целой сетке и колёса на осях 2×1.
// Скаты и произвольные полушаги запрещены.
// Результат не является проверкой физической прочности или полного STL.
export function legoValidateStrict(set, steps, params) {
  const errors = [];
  if (!set || !Array.isArray(set.items) || !Array.isArray(steps) || !steps.length || !params) return ['Нет состава, шагов или параметров сборки'];
  const heights = legoHeights(params);
  if (![heights.brick, heights.plate, heights.base, params.stud_height, params.roof].every(v => Number.isFinite(v) && v > 0)) return ['Некорректные размеры или параметры посадки'];
  if (params.stud_height > heights.plate - 1 || params.stud_height > heights.brick - params.roof) {
    errors.push('Шип длиннее полости пластины или кирпича');
  }
  const allowed = new Set(['baseplate', 'brick', 'plate', 'axle', 'wheel']);
  const key = s => `${s.part}|${s.w}x${s.h}`;
  const inventory = new Map();
  for (const item of set.items) {
    if (!item || !allowed.has(item.part) || !Number.isInteger(item.w) || !Number.isInteger(item.h) || item.w < 1 || item.h < 1 || item.w > 28 || item.h > 28 || !Number.isInteger(item.count) || item.count < 1) {
      errors.push('Некорректная или неподдерживаемая деталь в составе');
      return errors;
    }
    inventory.set(key(item), (inventory.get(key(item)) || 0) + item.count);
  }
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    if (!s || !allowed.has(s.part) || !Number.isInteger(s.w) || !Number.isInteger(s.h) || s.w < 1 || s.h < 1 || s.w > 28 || s.h > 28
      || !Number.isInteger(s.x) || !(s.part === 'wheel' ? Number.isFinite(s.y) : Number.isInteger(s.y)) || s.x < 0 || s.y < 0 || !Number.isFinite(s.z) || s.z < 0
      || ![0, 90, 180, 270].includes(s.rot ?? 0) || !Object.hasOwn(LEGO_ROLES, s.role) || typeof s.stage !== 'string' || !s.stage.trim()) {
      errors.push(`#${i + 1}: некорректная или неподдерживаемая деталь, координаты, поворот, роль или этап`);
      return errors;
    }
    if ((s.part === 'axle' && (s.w !== 2 || s.h !== 1 || ![0, 180].includes(s.rot ?? 0)))
      || (s.part === 'wheel' && (s.w !== 3 || s.h !== 2 || ![0, 180].includes(s.rot ?? 0)))) {
      errors.push(`#${i + 1}: неподдерживаемый размер или поворот оси/колеса`);
      return errors;
    }
    inventory.set(key(s), (inventory.get(key(s)) || 0) - 1);
  }
  if ([...inventory.values()].some(n => n !== 0)) errors.push('Состав набора не совпадает со сборкой');
  // Основание обязательно, только если оно есть в составе набора. Машинка стоит
  // на колёсах и печатается без зелёной подставки.
  const hasBaseplate = set.items.some(item => item.part === 'baseplate');
  if (hasBaseplate && (steps[0].part !== 'baseplate' || Math.abs(steps[0].z) > 0.01 || steps.slice(1).some(s => s.part === 'baseplate'))) {
    errors.push('Нужно одно основание на земле первым шагом');
    return errors;
  }
  const boxes = steps.map(s => legoStepBox(s, heights));
  if (!steps.some((_, i) => Math.abs(boxes[i].z0) < 0.01)) errors.push('Ни одна деталь не стоит на земле');
  const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  const usedAxles = new Set();
  for (let i = 1; i < steps.length; i++) {
    const a = boxes[i];
    if (steps[i].part === 'wheel') {
      const w = steps[i];
      if (![params.side_stud_length, params.wheel_diameter, params.body_clearance, params.stud_height].every(Number.isFinite) || params.side_stud_length <= 0 || params.wheel_diameter <= 0) {
        errors.push(`#${i + 1}: некорректные параметры колеса`);
        continue;
      }
      const rot = w.rot ?? 0;
      const direction = rot === 180 ? 1 : -1;
      const matches = steps.slice(0, i).map((ax, j) => ({ ax, j })).filter(({ ax, j }) => {
        if (ax.part !== 'axle' || (ax.rot ?? 0) !== rot || usedAxles.has(j)) return false;
        const face = (ax.y + (direction > 0 ? ax.h : 0)) * PITCH - direction * params.body_clearance / 2;
        const gap = (w.y * PITCH - face) * direction;
        return Math.abs(w.x * PITCH - (ax.x + ax.w / 2) * PITCH) < 0.01
          && Math.abs(w.z - (ax.z + heights.brick / 2)) < 0.01 && gap > 0 && gap < 1
          && params.side_stud_length > gap && params.side_stud_length < heights.brick - params.roof;
      });
      if (matches.length !== 1) errors.push(`#${i + 1}: колесо не совпадает с единственной свободной осью или шип слишком короткий`);
      const axleIndex = matches.length === 1 ? matches[0].j : -1;
      if (axleIndex >= 0) usedAxles.add(axleIndex);
      // Коробка колеса включает корпус и верхний шип ступицы.
      const inner = w.y * PITCH, outer = inner + direction * (heights.brick + params.stud_height);
      a.y0 = Math.min(inner, outer); a.y1 = Math.max(inner, outer);
      if (a.z0 < -0.01) errors.push(`#${i + 1}: колесо ниже земли`);
      for (let j = 0; j < i; j++) {
        if (j === axleIndex) continue;
        const b = boxes[j];
        if (overlap(a.x0, a.x1, b.x0, b.x1) > 0.001 && overlap(a.y0, a.y1, b.y0, b.y1) > 0.001 && overlap(a.z0, a.z1, b.z0, b.z1) > 0.001) errors.push(`#${i + 1}: колесо пересекает #${j + 1}`);
      }
      continue;
    }
    const cells = [];
    for (let j = 0; j < i; j++) {
      const b = boxes[j];
      if (overlap(a.x0, a.x1, b.x0, b.x1) > 0.001 && overlap(a.y0, a.y1, b.y0, b.y1) > 0.001 && overlap(a.z0, a.z1, b.z0, b.z1) > 0.001) errors.push(`#${i + 1} пересекается с #${j + 1}`);
      if (b.z0 >= a.z1 - 0.01 && overlap(a.x0, a.x1, b.x0, b.x1) > 0.001 && overlap(a.y0, a.y1, b.y0, b.y1) > 0.001) errors.push(`#${i + 1}: путь сверху перекрыт деталью #${j + 1}`);
      if (steps[j].part === 'wheel') continue;
      if (Math.abs(a.z0 - b.z1) >= 0.01) continue;
      for (let x = Math.max(a.x0, b.x0); x < Math.min(a.x1, b.x1); x += PITCH) {
        for (let y = Math.max(a.y0, b.y0); y < Math.min(a.y1, b.y1); y += PITCH) cells.push([x, y]);
      }
    }
    if (cells.length < 2) {
      errors.push(`#${i + 1}: меньше двух шипов ранее установленных деталей`);
      continue;
    }
    const xs = cells.map(c => c[0]), ys = cells.map(c => c[1]);
    if (a.x0 < Math.min(...xs) - PITCH || a.x1 > Math.max(...xs) + 2 * PITCH || a.y0 < Math.min(...ys) - PITCH || a.y1 > Math.max(...ys) + 2 * PITCH) errors.push(`#${i + 1}: выступ за опору более одной ячейки`);
    const unsupported = (a.x1 - a.x0) * (a.y1 - a.y0) / (PITCH * PITCH) - cells.length;
    if (unsupported > 0 && cells.length < 4) errors.push(`#${i + 1}: выступ или мост опирается менее чем на четыре шипа`);
  }
  return errors;
}

// Один шаг сборки: деталь, поставленная на своё место.
class Assembly {
  constructor(heights) {
    this.h = heights;
    this.steps = [];
    this.stageName = '';
  }

  // Этап — имя для строки прогресса («стены», «крыша»); присваивается всем дальнейшим деталям.
  stage(name) {
    this.stageName = name;
  }

  // w, h — размеры детали в ячейках ДО поворота; x, y — куда встаёт левый нижний угол
  // уже повёрнутого основания; z — низ, мм. role — роль из LEGO_ROLES.
  add(part, w, h, x, y, z, { rot = 0, role = 'wall' } = {}) {
    this.steps.push({ part, w, h, x, y, z, rot, role, stage: this.stageName });
  }

  // Кирпич длиной len вдоль X (axis 'x') или вдоль Y (axis 'y'), начиная с клетки from.
  run(part, len, axis, fixed, from, z, options) {
    if (axis === 'x') this.add(part, len, 1, from, fixed, z, options);
    else this.add(part, len, 1, fixed, from, z, { ...options, rot: 90 });
  }
}

// Устаревший генератор домика ниже сохранён для справки; он не используется
// готовыми наборами и не соответствует строгому профилю. Не копировать его.
// Разбить отрезок стены длиной n на детали 4, 3, 2 и (если без него нельзя) 1. Шов нельзя
// класть на позицию из forbidden (перевязка с нижним рядом, перемычка над проёмом), и каждая
// деталь должна хоть одной клеткой стоять на опоре — supported[i] говорит, есть ли она под клеткой i.
// Из допустимых вариантов берётся тот, где меньше деталей, а при равенстве — меньше единичек.
function splitCourse(n, forbidden, supported) {
  const solve = useSupport => {
    const best = Array.from({ length: n + 1 }, () => null);
    best[0] = { pieces: 0, ones: 0, len: 0 };
    for (let i = 1; i <= n; i++) {
      for (const len of [4, 3, 2, 1]) {
        const j = i - len;
        if (j < 0 || !best[j]) continue;
        if (j > 0 && forbidden.has(j)) continue;
        if (useSupport && !supported.slice(j, i).some(Boolean)) continue;
        const candidate = { pieces: best[j].pieces + 1, ones: best[j].ones + (len === 1 ? 1 : 0), len };
        const current = best[i];
        if (!current || candidate.pieces < current.pieces
          || (candidate.pieces === current.pieces && candidate.ones < current.ones)) best[i] = candidate;
      }
    }
    if (!best[n]) return null;
    const lens = [];
    for (let i = n; i > 0; i -= best[i].len) lens.unshift(best[i].len);
    return lens;
  };
  return solve(true) || solve(false);
}

// Стены толщиной в одну ячейку по рядам с перевязкой швов. Чётный ряд: углы принадлежат
// продольным стенам (front/back), нечётный — торцевым (left/right), так угол связывается.
// Проёмы пропускаются; над ними детали кладутся перемычками (шов над проёмом запрещён).
// Проём: { wall, from, to, rows: [первый, последний], role, trim } — клетки from..to-1 вдоль
// стены; role — чем заполнить (дверь, стекло); trim: true — детали стены прямо под проёмом
// и прямо над ним (подоконник и перемычка) становятся обвязкой другого цвета.
function buildWalls(b, { x0, y0, w, d, courses, openings, role = 'wall', stage }) {
  b.stage(stage);
  // Стена: вдоль какой оси идёт и на какой линии стоит.
  const walls = {
    front: { axis: 'x', line: y0 },
    back: { axis: 'x', line: y0 + d - 1 },
    left: { axis: 'y', line: x0 },
    right: { axis: 'y', line: x0 + w - 1 },
  };
  const holeAt = (name, row, cell) => openings.some(o => o.wall === name && o.from <= cell && cell < o.to && o.rows[0] <= row && row <= o.rows[1]);
  // Швы предыдущего ряда каждой стены (в клетках дома) — их нельзя повторять в следующем.
  const seams = { front: new Set(), back: new Set(), left: new Set(), right: new Set() };

  for (let row = 0; row < courses; row++) {
    const z = b.h.base + row * b.h.brick;
    const cornersToX = row % 2 === 0;
    for (const [name, wall] of Object.entries(walls)) {
      const owns = (wall.axis === 'x') === cornersToX;
      const lo = (wall.axis === 'x' ? x0 : y0) + (owns ? 0 : 1);
      const hi = (wall.axis === 'x' ? x0 + w : y0 + d) - (owns ? 0 : 1);

      // Отрезки сплошных клеток этого ряда (между проёмами).
      const runs = [];
      for (let c = lo; c < hi; c++) {
        if (holeAt(name, row, c)) continue;
        const last = runs[runs.length - 1];
        if (last && last[1] === c) last[1] = c + 1;
        else runs.push([c, c + 1]);
      }

      const newSeams = new Set();
      for (const [a, e] of runs) {
        const supported = Array.from({ length: e - a }, (_, i) => !holeAt(name, row - 1, a + i));
        const forbidden = new Set([...seams[name]].filter(p => p > a && p < e).map(p => p - a));
        let at = a;
        newSeams.add(at);
        for (const len of splitCourse(e - a, forbidden, supported)) {
          b.run('brick', len, wall.axis, wall.line, at, z, { role: trimRole(openings, name, row, at, at + len) ? 'trim' : role });
          at += len;
          newSeams.add(at);
        }
      }
      seams[name] = newSeams;

      // Заполнение проёмов этого ряда (дверь, стёкла) — по детали на ряд.
      for (const o of openings) {
        if (o.wall === name && o.rows[0] <= row && row <= o.rows[1]) b.run('brick', o.to - o.from, wall.axis, wall.line, o.from, z, { role: o.role });
      }
    }
  }
}

// Деталь стены [from, to) на ряду row — обвязка, если она стоит прямо под проёмом
// или прямо над ним (рядом с проёмом по горизонтали стена остаётся своего цвета —
// иначе на маленьком фасаде почти все кирпичи станут обвязкой).
function trimRole(openings, name, row, from, to) {
  return openings.some(o => o.wall === name && o.trim
    && o.from < to && from < o.to
    && ((o.rows[0] <= row + 1 && row + 1 <= o.rows[1]) || (o.rows[0] <= row - 1 && row - 1 <= o.rows[1])));
}

// Домик 8×6 на основании 8×8: пять рядов стен в перевязку, дверь, четыре окна и два чердачных,
// двускатная крыша из скатов (два яруса, гребень из пластин) и труба. Перед дверью дорожка.
// Проёмы во всю ширину между столбами в две клетки: тогда стена делится на кирпичи 1×2…1×4,
// а не рассыпается на одиночные.
function houseAssembly(h) {
  const b = new Assembly(h);
  const X0 = 0, Y0 = 2, W = 8, D = 6, COURSES = 5;
  const DOOR = 5; // дверь в клетках DOOR..DOOR+1

  b.stage('основание');
  b.add('baseplate', 8, 8, 0, 0, 0, { role: 'base' });
  b.add('plate', 2, 1, DOOR, 0, h.base, { role: 'path' });
  b.add('plate', 2, 1, DOOR, 1, h.base, { role: 'path' });

  const glass = { rows: [1, 2], role: 'glass', trim: true };
  buildWalls(b, {
    x0: X0, y0: Y0, w: W, d: D, courses: COURSES,
    stage: 'стены, окна и дверь',
    openings: [
      { wall: 'front', from: DOOR, to: DOOR + 2, rows: [0, 3], role: 'door' },
      { wall: 'front', from: 1, to: 3, ...glass },
      { wall: 'back', from: 3, to: 5, ...glass },
      // Боковые окна — ближе к переднему краю: у заднего угла остаётся столб в две клетки.
      { wall: 'left', from: Y0 + 1, to: Y0 + 3, ...glass },
      { wall: 'right', from: Y0 + 1, to: Y0 + 3, ...glass },
    ],
  });

  // Крыша. Скат занимает две клетки в глубину: передняя срезана под 45°, задняя ровная,
  // на ней стоит следующий ярус. Каждый ярус сдвигается к середине на клетку.
  const top = h.base + COURSES * h.brick; // верх стен
  b.stage('крыша');
  for (const x of [0, 2, 4, 6]) {
    b.add('slope', 2, 2, x, Y0, top, { role: 'roof' }); // передний скат, подъём к середине
    b.add('slope', 2, 2, x, Y0 + D - 2, top, { rot: 180, role: 'roof' }); // задний скат
  }
  // Щипцы (торцы под крышей) — по голубому кирпичу: выходит чердачное окно.
  for (const x of [X0, X0 + W - 1]) b.run('brick', 2, 'y', x, Y0 + 2, top, { role: 'glass' });
  for (const x of [0, 2, 4, 6]) {
    b.add('slope', 2, 2, x, Y0 + 1, top + h.brick, { role: 'roof' });
    b.add('slope', 2, 2, x, Y0 + D - 3, top + h.brick, { rot: 180, role: 'roof' });
  }
  const ridge = top + 2 * h.brick;
  // Конёк — две пластины потемнее: закрывают плоскую верхушку и зрительно завершают крышу.
  b.add('plate', 4, 2, 0, Y0 + 2, ridge, { role: 'ridge' });
  b.add('plate', 4, 2, 4, Y0 + 2, ridge, { role: 'ridge' });

  // Труба на коньке: два кирпича и широкая шляпка.
  b.stage('труба');
  const chimneyZ = ridge + h.plate;
  b.add('brick', 1, 1, 5, Y0 + 2, chimneyZ, { role: 'chimney' });
  b.add('brick', 1, 1, 5, Y0 + 2, chimneyZ + h.brick, { role: 'chimney' });
  b.add('plate', 2, 2, 4.5, Y0 + 1.5, chimneyZ + 2 * h.brick, { role: 'chimney' });
  return b.steps;
}

// Развернуть сборку на 180° вокруг вертикали: (x2, y2) — удвоенные координаты центра поворота
// в ячейках. Так перед машинки оказывается со стороны +X — её видно в исходном ракурсе камеры.
function turnedAround(steps, x2, y2) {
  return steps.map(step => {
    const rot = ((step.rot || 0) + 180) % 360;
    if (step.part === 'wheel') return { ...step, x: x2 - step.x, y: y2 - step.y, rot };
    const t = turned(step.w, step.h, step.rot || 0);
    return { ...step, x: x2 - step.x - t.w, y: y2 - step.y - t.h, rot };
  });
}

// Устаревшая машинка сохранена для справки и не используется готовым набором.
// Машинка 12×4 на четырёх колёсах: колёса надеты на боковые шипы кирпичей-осей, над ними
// кузов с наклонным носом, плита-пояс с бамперами и фарами, кабина со стёклами и скатами
// вместо лобового и заднего стекла, крыша из пластины.
function carAssembly(h) {
  const b = new Assembly(h);
  const X0 = 1, Y0 = 1; // кузов: клетки [X0, X0+12) × [Y0, Y0+4), перед слева
  const LEN = 12, WID = 4;
  const GAP = 0.3; // зазор между колесом и стенкой кузова, мм

  const radius = h.wheel / 2;
  // Шип оси — на середине высоты кирпича. Чтобы колесо стояло на земле, его центр (и шип)
  // должен быть на высоте радиуса: отсюда низ кирпичей-осей.
  const axleZ = radius - h.brick / 2;
  const deckZ = axleZ + h.brick;
  const cabinZ = deckZ + h.plate;
  const roofZ = cabinZ + h.brick;

  // Кирпичи-оси: по одному в переднем и заднем углу с каждой стороны, шипом наружу.
  // rot 0 — шип на −Y (ряд Y0), rot 180 — на +Y (ряд Y0 + 3).
  const axles = [[2, 0, 0], [8, 0, 0], [2, WID - 1, 180], [8, WID - 1, 180]];

  // Колёса встают первыми: стоят на земле, дальше в них «вставляются» оси с кузовом.
  b.stage('колёса');
  for (const [ax, row, rot] of axles) {
    const face = rot === 0 ? (Y0 + row) * PITCH - GAP : (Y0 + row + 1) * PITCH + GAP;
    // Колесо: x — центр (середина кирпича-оси), y — внутренний торец, z — центр.
    b.add('wheel', 3, 2, X0 + ax + 1, face / PITCH, radius, { rot, role: 'wheel' });
  }

  // Нижний слой кузова: кирпичи-оси по углам, между ними кирпичи, спереди — два ската носом.
  b.stage('оси и кузов');
  for (const [ax, row, rot] of axles) b.add('axle', 2, 1, X0 + ax, Y0 + row, axleZ, { rot, role: 'body' });
  for (const y of [Y0, Y0 + 2]) b.add('slope', 2, 2, X0, y, axleZ, { rot: 270, role: 'body' }); // нос: подъём к кабине
  for (const x of [2, 6]) b.add('brick', 4, 2, X0 + x, Y0 + 1, axleZ, { role: 'body' });
  b.add('brick', 2, 2, X0 + 10, Y0 + 1, axleZ, { role: 'body' });
  for (const y of [Y0, Y0 + 3]) {
    b.add('brick', 4, 1, X0 + 4, y, axleZ, { role: 'body' });
    b.add('brick', 2, 1, X0 + 10, y, axleZ, { role: 'body' });
  }

  // Пояс из пластин. Бамперы — серые пластины 2×2: наполовину на кирпиче, наполовину на ровной
  // ячейке ската, они связывают нос (и корму) с кузовом по шипам. Фары — на углах скатов:
  // над скошенной ячейкой шипов нет, там деталь повисла бы. Остальное — светлые капот и багажник.
  b.stage('капот и фары');
  b.add('plate', 2, 2, X0 + 1, Y0 + 1, deckZ, { role: 'bumper' });
  b.add('plate', 4, 2, X0 + 3, Y0 + 1, deckZ, { role: 'deck' });
  b.add('plate', 2, 2, X0 + 7, Y0 + 1, deckZ, { role: 'deck' });
  b.add('plate', 2, 2, X0 + 9, Y0 + 1, deckZ, { role: 'bumper' });
  for (const y of [Y0, Y0 + 3]) {
    // Крайние ряды: пластины 1×4 перекрывают сразу ось и соседние кирпичи — иначе ось с колёсами
    // и крайние кирпичи держались бы каждый на своей пластине, без связи с кузовом.
    for (const x of [2, 7]) b.add('plate', 4, 1, X0 + x, y, deckZ, { role: 'deck' });
    b.add('plate', 1, 1, X0 + 6, y, deckZ, { role: 'deck' });
    b.add('plate', 1, 1, X0 + 1, y, deckZ, { role: 'headlight' });
    b.add('plate', 1, 1, X0 + 11, y, deckZ, { role: 'taillight' });
  }

  // Кабина: скаты вместо лобового и заднего стекла, по бокам стёкла, сверху крыша.
  b.stage('кабина');
  for (const y of [Y0 + 1, Y0 + 2]) {
    b.add('slope', 1, 2, X0 + 4, y, cabinZ, { rot: 270, role: 'body' }); // лобовое: подъём к крыше
    b.add('slope', 1, 2, X0 + 6, y, cabinZ, { rot: 90, role: 'body' }); // заднее
  }
  for (const y of [Y0, Y0 + 3]) for (const x of [4, 6]) b.add('brick', 2, 1, X0 + x, y, cabinZ, { role: 'glass' });
  b.stage('крыша');
  b.add('plate', 4, 2, X0 + 5, Y0, roofZ, { rot: 90, role: 'body' }); // 2×4: лежит на ровных частях скатов и стёклах
  return turnedAround(b.steps, 2 * (X0 + LEN / 2), 2 * (Y0 + WID / 2));
}

// Жираф на подставке: четыре ноги, перевязанное туловище и широкая шея.
// Только полные прямоугольные кирпичи: все соединения на общей сетке шипов.
function giraffeAssembly(h) {
  const b = new Assembly(h);
  b.stage('основание');
  b.add('baseplate', 8, 8, 0, 0, 0, { role: 'base' });
  b.stage('ноги');
  for (let row = 0; row < 2; row++) {
    for (const x of [1, 5]) for (const y of [1, 5]) {
      b.add('brick', 2, 2, x, y, h.base + row * h.brick, { role: row ? 'giraffe' : 'spots' });
    }
  }
  const body = h.base + 2 * h.brick;
  b.stage('туловище');
  // Два боковых кирпича-моста опираются на пары ног.
  for (const y of [1, 5]) b.add('brick', 6, 2, 1, y, body, { role: 'giraffe' });
  // Три поперечных кирпича связывают боковые балки между собой.
  for (const x of [1, 3, 5]) b.add('brick', 6, 2, x, 1, body + h.brick, { rot: 90, role: x === 3 ? 'spots' : 'giraffe' });
  const neck = body + 2 * h.brick;
  b.stage('шея');
  for (let row = 0; row < 4; row++) {
    const z = neck + row * h.brick;
    if (row % 2 === 0) b.add('brick', 4, 2, 3, 3, z, { role: 'giraffe' });
    else for (const x of [3, 5]) b.add('brick', 2, 2, x, 3, z, { role: row === 1 && x === 3 ? 'spots' : 'giraffe' });
  }
  b.stage('голова и рожки');
  const head = neck + 4 * h.brick;
  b.add('brick', 4, 2, 4, 3, head, { role: 'giraffe' });
  for (const y of [3, 4]) b.add('plate', 2, 1, 4, y, head + h.brick, { role: 'horns' });
  return b.steps;
}

// Дом на едином основании: чередующиеся длинные стены перекрывают углы.
// Плоская крыша исключает проблемную посадку шипов под наклонной полостью ската.
function strictHouseAssembly(h) {
  const b = new Assembly(h);
  b.stage('основание');
  b.add('baseplate', 8, 8, 0, 0, 0, { role: 'base' });
  b.stage('стены');
  for (let row = 0; row < 4; row++) {
    const z = h.base + row * h.brick;
    if (row % 2 === 0) {
      for (const y of [0, 7]) {
        b.add('brick', 4, 1, 0, y, z, { role: 'wall' });
        b.add('brick', 2, 1, 4, y, z, { role: y === 0 && row === 0 ? 'door' : 'glass' });
        b.add('brick', 2, 1, 6, y, z, { role: 'wall' });
      }
      for (const x of [0, 7]) b.run('brick', 6, 'y', x, 1, z, { role: 'wall' });
    } else {
      for (const y of [0, 7]) b.add('brick', 6, 1, 1, y, z, { role: 'wall' });
      for (const x of [0, 7]) b.run('brick', 8, 'y', x, 0, z, { role: 'wall' });
    }
  }
  const top = h.base + 4 * h.brick;
  b.stage('крыша');
  for (const y of [0, 4]) b.add('plate', 8, 4, 0, y, top, { role: 'roof' });
  b.stage('труба');
  b.add('brick', 2, 2, 4, 3, top + h.plate, { role: 'chimney' });
  return b.steps;
}

// Машинка без подставки: корпус стоит на колёсах, зелёное основание не печатается.
// Нижние пластины подняты ровно настолько, чтобы колёса касались земли (z = 0).
function strictCarAssembly(h) {
  const b = new Assembly(h);
  const y = 2;
  const lift = Math.max(0, h.wheel / 2 - h.brick / 2 - 2 * h.plate);
  b.stage('шасси');
  for (let row = 0; row < 2; row++) b.add('plate', 12, 4, 0, y, lift + row * h.plate, { role: 'deck' });
  const body = lift + 2 * h.plate;
  b.stage('кузов и оси');
  b.add('brick', 12, 2, 0, y + 1, body, { role: 'body' });
  for (const side of [0, 3]) {
    const rot = side ? 180 : 0;
    for (const x of [0, 4, 10]) b.add('brick', x === 4 ? 4 : 2, 1, x, y + side, body, { role: 'body' });
    for (const x of [2, 8]) b.add('axle', 2, 1, x, y + side, body, { rot, role: 'body' });
  }
  const deck = body + h.brick;
  b.stage('капот и кабина');
  b.add('plate', 12, 4, 0, y, deck, { role: 'deck' });
  b.add('brick', 4, 2, 4, y + 1, deck + h.plate, { role: 'glass' });
  b.add('plate', 4, 2, 4, y + 1, deck + h.plate + h.brick, { role: 'body' });
  b.stage('колёса');
  for (const side of [0, 3]) for (const x of [2, 8]) {
    const rot = side ? 180 : 0;
    const face = side ? y + 4 + 0.3 / PITCH : y - 0.3 / PITCH;
    b.add('wheel', 3, 2, x + 1, face, body + h.brick / 2, { rot, role: 'wheel' });
  }
  return b.steps;
}

// Слоник: четыре ноги и опирающийся на основание опущенный хобот.
// Голова соединяет хобот с туловищем, уши стоят на двух боковых опорах.
function elephantAssembly(h) {
  const b = new Assembly(h);
  b.stage('основание');
  b.add('baseplate', 12, 8, 0, 0, 0, { role: 'base' });
  b.stage('ноги');
  for (let row = 0; row < 2; row++) {
    for (const x of [1, 5]) for (const y of [1, 5]) {
      b.add('brick', 2, 2, x, y, h.base + row * h.brick, { role: 'elephant' });
    }
  }
  const body = h.base + 2 * h.brick;
  b.stage('туловище');
  for (const y of [1, 5]) b.add('brick', 6, 2, 1, y, body, { role: 'elephant' });
  for (const x of [1, 3, 5]) b.add('brick', 6, 2, x, 1, body + h.brick, { rot: 90, role: 'elephant' });
  b.stage('хобот');
  for (let row = 0; row < 4; row++) b.add('brick', 2, 2, 9, 3, h.base + row * h.brick, { role: 'elephant' });
  b.stage('голова и уши');
  const head = body + 2 * h.brick;
  b.add('brick', 4, 2, 6, 3, head, { role: 'elephant' });
  for (const y of [1, 5]) b.add('brick', 2, 2, 5, y, head, { role: 'elephantEar' });
  return b.steps;
}

// Состав набора по сборке: сколько каких деталей использовано, крупное впереди.
function itemsFromAssembly(steps) {
  const counts = new Map();
  for (const step of steps) {
    const key = `${step.part}|${step.w}x${step.h}`;
    counts.set(key, (counts.get(key) || 0) + 1);
  }
  const order = Object.keys(LEGO_PART_LABELS);
  return [...counts].map(([key, count]) => {
    const [part, size] = key.split('|');
    const [w, h] = size.split('x').map(Number);
    return { part, w, h, count };
  }).sort((a, b) => order.indexOf(a.part) - order.indexOf(b.part) || b.w * b.h - a.w * a.h || b.w - a.w);
}

const HOUSE_STEPS = strictHouseAssembly(LEGO_DEFAULT_HEIGHTS);
const CAR_STEPS = strictCarAssembly(LEGO_DEFAULT_HEIGHTS);
const GIRAFFE_STEPS = giraffeAssembly(LEGO_DEFAULT_HEIGHTS);
const ELEPHANT_STEPS = elephantAssembly(LEGO_DEFAULT_HEIGHTS);

export const LEGO_SETS = [
  {
    id: 'starter',
    name: 'Стартовый',
    description: 'Универсальный набор: стены, углы, края и немного пластин. С него удобно начать.',
    items: [
      { part: 'brick', w: 4, h: 2, count: 24 },
      { part: 'brick', w: 2, h: 2, count: 16 },
      { part: 'brick', w: 4, h: 1, count: 12 },
      { part: 'brick', w: 2, h: 1, count: 12 },
      { part: 'brick', w: 1, h: 1, count: 8 },
      { part: 'plate', w: 4, h: 2, count: 8 },
      { part: 'plate', w: 2, h: 2, count: 8 },
    ],
  },
  {
    id: 'house',
    name: 'Домик',
    description: 'Дом на основании 8×8: стены в перевязку, цветные дверь и окна, плоская крыша и труба.',
    items: itemsFromAssembly(HOUSE_STEPS),
    assembly: HOUSE_STEPS,
    build: strictHouseAssembly,
    strict: true,
  },
  {
    id: 'car',
    name: 'Машинка',
    description: 'Машинка 12×4 без подставки: кузов, кабина и четыре колеса на боковых шипах.',
    items: itemsFromAssembly(CAR_STEPS),
    assembly: CAR_STEPS,
    build: strictCarAssembly,
    strict: true,
  },
  {
    id: 'giraffe',
    name: 'Жираф',
    description: 'Жираф на основании 8×8: четыре ноги, пятнистое туловище, высокая шея и рожки.',
    items: itemsFromAssembly(GIRAFFE_STEPS),
    assembly: GIRAFFE_STEPS,
    build: giraffeAssembly,
    strict: true,
  },
  {
    id: 'elephant',
    name: 'Слоник Дуду',
    description: 'Слоник на основании: четыре ноги, большие уши и опущенный хобот.',
    items: itemsFromAssembly(ELEPHANT_STEPS),
    assembly: ELEPHANT_STEPS,
    build: elephantAssembly,
    strict: true,
  },
  {
    id: 'plates',
    name: 'Только пластины',
    description: 'Пластины 3,2 мм для перекрытий, полов и точной высоты. Кирпичи не входят.',
    items: [
      { part: 'plate', w: 4, h: 2, count: 20 },
      { part: 'plate', w: 2, h: 2, count: 20 },
      { part: 'plate', w: 4, h: 1, count: 12 },
      { part: 'plate', w: 2, h: 1, count: 12 },
    ],
  },
  {
    id: 'podium',
    name: 'Подиум',
    description: 'Основание 8×8 и облицовка: готовый постамент под небольшую модель.',
    items: [
      { part: 'baseplate', w: 8, h: 8, count: 1 },
      { part: 'brick', w: 4, h: 2, count: 12 },
      { part: 'brick', w: 2, h: 2, count: 8 },
      { part: 'plate', w: 4, h: 2, count: 6 },
      { part: 'plate', w: 2, h: 2, count: 6 },
    ],
  },
  {
    id: 'mini',
    name: 'Мини',
    description: 'Совсем небольшой набор для быстрой сборки и проверки посадки.',
    items: [
      { part: 'brick', w: 2, h: 2, count: 8 },
      { part: 'brick', w: 2, h: 1, count: 8 },
      { part: 'brick', w: 1, h: 1, count: 8 },
      { part: 'plate', w: 2, h: 2, count: 4 },
    ],
  },
];
