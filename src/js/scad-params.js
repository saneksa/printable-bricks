// Параметры скрипта MegaBloks_parametric.scad и преобразование состояния сайта в аргументы OpenSCAD.
// Модуль без DOM-зависимостей: его можно импортировать и в браузере, и в Node-тестах.

// Скалярные параметры, которыми управляет сайт. Значения по умолчанию здесь НЕ дублируются:
// они читаются из самого скрипта функцией parseScadDefaults().
// group: fit — посадка; size — размеры; quality — качество; expert — дополнительные (свёрнуты).
// compat: true — параметр, изменение которого ломает совместимость с обычными деталями.
export const PARAM_SCHEMA = [
  { key: 'stud_diameter_reduction', label: 'Уменьшение диаметра шипа', group: 'fit', min: 0, max: 1, step: 0.05, unit: 'мм',
    help: 'Полное изменение диаметра шипа, а не радиуса. Начинайте с 0,2 мм и меняйте один параметр за раз.' },
  { key: 'rib_relief', label: 'Ослабление внутренних рёбер', group: 'fit', min: 0, max: 0.5, step: 0.05, unit: 'мм',
    help: 'Насколько короче становится каждое внутреннее ребро. Больше значение — свободнее посадка.' },
  { key: 'body_height', label: 'Высота корпуса', group: 'size', min: 10, max: 150, step: 0.5, unit: 'мм',
    help: 'Высота стенок блока без шипов. Потолок полости и шипы переезжают вместе с ним.' },
  { key: 'facets', label: 'Сегментов на окружность', group: 'quality', min: 32, max: 192, step: 16, unit: '',
    help: 'Больше сегментов — глаже шипы, но больше треугольников и медленнее построение.' },
  { key: 'wall', label: 'Толщина стенки корпуса', group: 'expert', min: 0.4, max: 3, step: 0.1, unit: 'мм',
    help: 'Толщина боковых стенок корпуса.' },
  { key: 'roof', label: 'Толщина крыши корпуса', group: 'expert', min: 0.4, max: 3, step: 0.1, unit: 'мм',
    help: 'Толщина верхней крышки корпуса — полки, на которой стоят шипы.' },
  { key: 'corner_radius', label: 'Радиус скругления углов', group: 'expert', min: 0.1, max: 15, step: 0.1, unit: 'мм',
    help: 'Радиус скругления вертикальных углов корпуса.' },
  { key: 'stud_diameter', label: 'Диаметр шипа', group: 'expert', min: 10, max: 30, step: 0.1, unit: 'мм', compat: true,
    help: 'В исходной модели 27,16 мм. Изменение ломает совместимость с обычными деталями.' },
  { key: 'stud_height', label: 'Высота шипа', group: 'expert', min: 5, max: 30, step: 0.1, unit: 'мм', compat: true,
    help: 'Общая высота шипа над корпусом.' },
  { key: 'stud_taper_height', label: 'Высота конуса шипа', group: 'expert', min: 0.5, max: 15, step: 0.1, unit: 'мм', compat: true,
    help: 'Высота конусной части в верхней части шипа.' },
  { key: 'stud_taper_radial', label: 'Сужение шипа по радиусу', group: 'expert', min: 0.5, max: 12, step: 0.1, unit: 'мм', compat: true,
    help: 'На столько уменьшается радиус шипа к самому верху.' },
  { key: 'stud_wall', label: 'Толщина стенки шипа', group: 'expert', min: 0.3, max: 3, step: 0.1, unit: 'мм',
    help: 'Толщина стенки шипа (шип полый внутри).' },
  { key: 'stud_cap', label: 'Толщина крышки шипа', group: 'expert', min: 0.3, max: 3, step: 0.1, unit: 'мм',
    help: 'Толщина верхней крышечки шипа.' },
  { key: 'rib_width', label: 'Ширина внутреннего ребра', group: 'expert', min: 0.5, max: 5, step: 0.1, unit: 'мм', compat: true,
    help: 'Ширина внутренних рёбер, которые обжимают шип нижнего блока.' },
  { key: 'rib_depth', label: 'Глубина внутреннего ребра', group: 'expert', min: 0.5, max: 8, step: 0.1, unit: 'мм', compat: true,
    help: 'На столько ребро выступает внутрь от стенки.' },
  { key: 'rib_offset', label: 'Отступ ребра от центра', group: 'expert', min: 0, max: 12, step: 0.05, unit: 'мм', compat: true,
    help: 'Расстояние от центра ячейки до ребра.' },
  { key: 'rib_leadin_height', label: 'Высота захода ребра', group: 'expert', min: 0.5, max: 20, step: 0.5, unit: 'мм', compat: true,
    help: 'Высота плавного скоса в нижней части ребра.' },
];
export const GROUP_ORDER = ['fit', 'size', 'quality', 'expert'];
export const GROUP_LABELS = { fit: 'Посадка', size: 'Размеры', quality: 'Качество', expert: 'Дополнительно (для продвинутых)' };
// Параметр pitch (шаг 31,5 мм) намеренно НЕ входит в PARAM_SCHEMA: его изменение ломает совместимость.
export const LOCKED_PARAMS = [{ key: 'pitch', label: 'Шаг ячеек', help: 'Зафиксирован для совместимости с остальными деталями.' }];

const SCALAR_KEYS = PARAM_SCHEMA.map(p => p.key);
const READABLE_KEYS = new Set([...SCALAR_KEYS, 'use_cell_map', 'cell_map', 'cells_x', 'cells_y', 'pitch']);

// Читает значения параметров верхнего уровня из текста скрипта (числа, true/false, массивы — синтаксис совпадает с JSON).
export function parseScadDefaults(source) {
  return parseScadDefaultsFor(
    source,
    [...SCALAR_KEYS, 'use_cell_map', 'cell_map', 'cells_x', 'cells_y', 'pitch'],
    [...SCALAR_KEYS, 'pitch'],
  );
}

// То же для произвольного набора ключей (скрипты других моделей). numericKeys —
// подмножество keys, чьи значения обязаны быть числами.
export function parseScadDefaultsFor(source, keys, numericKeys = keys) {
  const wanted = new Set(keys);
  const defaults = {};
  const re = /^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*([^;]*);/gm;
  let m;
  while ((m = re.exec(source))) {
    if (!wanted.has(m[1])) continue;
    try {
      defaults[m[1]] = JSON.parse(m[2]);
    } catch (e) {
      throw new Error(`Не удалось прочитать значение параметра ${m[1]} из скрипта`);
    }
  }
  for (const key of numericKeys) {
    if (typeof defaults[key] !== 'number') throw new Error(`В скрипте не найден числовой параметр ${key}`);
  }
  return defaults;
}

export function formatScadValue(value) {
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Недопустимое числовое значение параметра');
    return String(value); // всегда с точкой, независимо от локали
  }
  if (typeof value === 'string') return `"${value}"`; // строковые параметры -D (тип детали и т. п.)
  if (Array.isArray(value)) return '[' + value.map(formatScadValue).join(',') + ']';
  throw new Error('Недопустимый тип значения параметра');
}

// Аргументы -D для OpenSCAD: сайт всегда работает через cell_map (прямоугольник — частный случай маски).
// grid — уже обрезанная до габаритов фигуры маска (trimGrid), либо null/пустая → исключение.
export function buildDefs(state, grid) {
  return buildGridDefs(SCALAR_KEYS, state.params, grid);
}

// То же для произвольного набора скалярных ключей (скрипты других сеточных моделей).
export function buildGridDefs(scalarKeys, params, grid) {
  if (!grid || countFilled(grid) === 0) throw new Error('Нарисуйте хотя бы одну ячейку');
  const defs = ['use_cell_map=true', `cell_map=${formatScadValue(grid)}`];
  for (const key of scalarKeys) defs.push(`${key}=${formatScadValue(params[key])}`);
  return defs;
}

// Готовый .scad с записанными в него текущими значениями параметров (для открытия в настольном OpenSCAD).
// values — объект { имя_параметра: значение }; меняются только строки «имя = значение;» в начале строки.
export function bakeScad(source, values) {
  let out = source;
  for (const [name, value] of Object.entries(values)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) throw new Error(`Недопустимое имя параметра: ${name}`);
    // ВАЖНО: в шаблонной строке \s превратился бы в просто s, поэтому слэши удвоены.
    const re = new RegExp(`^(${name}\\s*=\\s*)[^;]*?;`, 'm');
    if (!re.test(out)) throw new Error(`В скрипте не найден параметр ${name}`);
    out = out.replace(re, (_, prefix) => `${prefix}${formatScadValue(value)};`);
  }
  return out;
}

// Достаёт понятное пользователю сообщение об ошибке из журнала OpenSCAD.
export function extractErrorMessage(log, rc) {
  const lines = String(log || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  const errorLines = lines.filter(l => /^(ERROR|TRACE):/.test(l));
  for (const line of errorLines) {
    const m = /failed:\s*"(.*)"\s+in file/.exec(line) || /ERROR:\s*(.+?)\s+in file/.exec(line);
    if (m && m[1]) return m[1];
  }
  if (errorLines.length) return errorLines[0].replace(/^ERROR:\s*/, '');
  return `OpenSCAD завершился с ошибкой (код ${rc}).`;
}

// Предупреждения о нестандартных настройках (показываются жёлтой плашкой, построение не блокируют).
export function compatWarnings(params, defaults) {
  const warnings = [];
  for (const p of PARAM_SCHEMA) {
    if (p.compat && params[p.key] !== defaults[p.key]) {
      warnings.push(`Изменён параметр «${p.label}»: блок может не подойти к обычным деталям.`);
    }
  }
  if (params.stud_diameter_reduction > 0.3) warnings.push('Шипы уменьшены больше чем на 0,3 мм — соединение может стать слишком свободным.');
  return warnings;
}

// Служебные строки, которые не нужно показывать пользователю.
export function isNoiseLine(line) {
  const s = line.trim();
  return !s || s.startsWith('Could not initialize localization') || s.startsWith('Geometries in cache')
    || s.startsWith('Geometry cache size') || s.startsWith('CGAL Polyhedrons in cache') || s.startsWith('CGAL cache size')
    || s.startsWith('Top level object is') || /^Status:/.test(s) || /^Genus:/.test(s) || /^Vertices:/.test(s) || /^Facets:/.test(s)
    || s.startsWith('Current top level object is empty');
}

function countFilled(grid) {
  let n = 0;
  for (const row of grid) for (const v of row) if (v) n++;
  return n;
}
