// Параметры скрипта MegaBloks_parametric.scad и преобразование состояния сайта в аргументы OpenSCAD.
// Модуль без DOM-зависимостей: его можно импортировать и в браузере, и в Node-тестах.

// Скалярные параметры, которыми управляет сайт. Значения по умолчанию здесь НЕ дублируются:
// они читаются из самого скрипта функцией parseScadDefaults().
// group: part — тип детали; fit — посадка; size — размеры; chassis/wheel/brio — узлы;
// quality — качество; expert — дополнительные (свёрнуты).
// parts — для каких типов деталей (part) параметр имеет смысл; нет поля — для всех.
// compat: true — параметр, изменение которого ломает совместимость с обычными деталями.
export const PARAM_SCHEMA = [
  { key: 'stud_diameter_reduction', label: 'Уменьшение диаметра шипа', group: 'fit', min: 0, max: 1, step: 0.05, unit: 'мм',
    parts: ['block', 'wheel_base'],
    help: 'Полное изменение диаметра шипа, а не радиуса. Начинайте с 0,2 мм и меняйте один параметр за раз.' },
  { key: 'rib_relief', label: 'Ослабление внутренних рёбер', group: 'fit', min: 0, max: 0.5, step: 0.05, unit: 'мм',
    parts: ['block'],
    help: 'Насколько короче становится каждое внутреннее ребро. Больше значение — свободнее посадка.' },
  { key: 'body_height', label: 'Высота корпуса', group: 'size', min: 10, max: 150, step: 0.5, unit: 'мм',
    parts: ['block'],
    help: 'Высота стенок блока без шипов. Потолок полости и шипы переезжают вместе с ним.' },
  { key: 'facets', label: 'Сегментов на окружность', group: 'quality', min: 32, max: 192, step: 16, unit: '',
    help: 'Больше сегментов — глаже шипы, но больше треугольников и медленнее построение.' },
  { key: 'wall', label: 'Толщина стенки корпуса', group: 'expert', min: 0.4, max: 3, step: 0.1, unit: 'мм',
    parts: ['block', 'brio_adapter'],
    help: 'Толщина боковых стенок корпуса.' },
  { key: 'roof', label: 'Толщина крыши корпуса', group: 'expert', min: 0.4, max: 3, step: 0.1, unit: 'мм',
    parts: ['block'],
    help: 'Толщина верхней крышки корпуса — полки, на которой стоят шипы.' },
  { key: 'corner_radius', label: 'Радиус скругления углов', group: 'expert', min: 0.1, max: 15, step: 0.1, unit: 'мм',
    parts: ['block', 'wheel_base', 'brio_adapter'],
    help: 'Радиус скругления вертикальных углов корпуса.' },
  { key: 'stud_diameter', label: 'Диаметр шипа', group: 'expert', min: 10, max: 30, step: 0.1, unit: 'мм', compat: true,
    parts: ['block', 'wheel_base'],
    help: 'В исходной модели 27,16 мм. Изменение ломает совместимость с обычными деталями.' },
  { key: 'stud_height', label: 'Высота шипа', group: 'expert', min: 5, max: 30, step: 0.1, unit: 'мм', compat: true,
    parts: ['block', 'wheel_base'],
    help: 'Общая высота шипа над корпусом.' },
  { key: 'stud_taper_height', label: 'Высота конуса шипа', group: 'expert', min: 0.5, max: 15, step: 0.1, unit: 'мм', compat: true,
    parts: ['block', 'wheel_base'],
    help: 'Высота конусной части в верхней части шипа.' },
  { key: 'stud_taper_radial', label: 'Сужение шипа по радиусу', group: 'expert', min: 0.5, max: 12, step: 0.1, unit: 'мм', compat: true,
    parts: ['block', 'wheel_base'],
    help: 'На столько уменьшается радиус шипа к самому верху.' },
  { key: 'stud_wall', label: 'Толщина стенки шипа', group: 'expert', min: 0.3, max: 3, step: 0.1, unit: 'мм',
    parts: ['block'],
    help: 'Толщина стенки шипа (шип полый внутри).' },
  { key: 'stud_cap', label: 'Толщина крышки шипа', group: 'expert', min: 0.3, max: 3, step: 0.1, unit: 'мм',
    parts: ['block'],
    help: 'Толщина верхней крышечки шипа.' },
  { key: 'rib_width', label: 'Ширина внутреннего ребра', group: 'expert', min: 0.5, max: 5, step: 0.1, unit: 'мм', compat: true,
    parts: ['block', 'brio_adapter'],
    help: 'Ширина внутренних рёбер, которые обжимают шип нижнего блока.' },
  { key: 'rib_depth', label: 'Глубина внутреннего ребра', group: 'expert', min: 0.5, max: 8, step: 0.1, unit: 'мм', compat: true,
    parts: ['block'],
    help: 'На столько ребро выступает внутрь от стенки.' },
  { key: 'rib_offset', label: 'Отступ ребра от центра', group: 'expert', min: 0, max: 12, step: 0.05, unit: 'мм', compat: true,
    parts: ['block', 'brio_adapter'],
    help: 'Расстояние от центра ячейки до ребра.' },
  { key: 'rib_leadin_height', label: 'Высота захода ребра', group: 'expert', min: 0.5, max: 20, step: 0.5, unit: 'мм', compat: true,
    parts: ['block', 'brio_adapter'],
    help: 'Высота плавного скоса в нижней части ребра.' },

  // Колёсное шасси: плита с шипами и защёлкивающимися осями по краям.
  { key: 'chassis_thickness', label: 'Толщина шасси', group: 'chassis', min: 3, max: 15, step: 0.1, unit: 'мм', parts: ['wheel_base'],
    help: 'Толщина плиты шасси без шипов. Оси проходят внутри неё.' },
  { key: 'axle_end_inset', label: 'Отступ крайних осей от торца', group: 'chassis', min: 1, max: 30, step: 0.5, unit: 'мм', parts: ['wheel_base'],
    help: 'Расстояние от торцов шасси до центров крайних осей.' },
  { key: 'axle_max_spacing', label: 'Максимум между осями', group: 'chassis', min: 20, max: 200, step: 1, unit: 'мм', parts: ['wheel_base'],
    help: 'Больше значение — меньше пар колёс. Колёса не должны пересекаться: при ошибке OpenSCAD подскажет.' },
  { key: 'axle_length', label: 'Длина оси', group: 'chassis', min: 5, max: 40, step: 0.5, unit: 'мм', parts: ['wheel_base'],
    help: 'Насколько ось выступает из шасси.' },
  { key: 'axle_diameter', label: 'Диаметр оси', group: 'chassis', min: 2, max: 15, step: 0.1, unit: 'мм', parts: ['wheel_base'],
    help: 'Диаметр оси; должен быть меньше отверстия колеса.' },
  { key: 'axle_head_diameter', label: 'Диаметр головки оси', group: 'chassis', min: 3, max: 20, step: 0.1, unit: 'мм', parts: ['wheel_base'],
    help: 'Головка-защёлка на конце оси: больше отверстия колеса, но меньше двух толщин шасси.' },
  { key: 'axle_head_length', label: 'Длина головки оси', group: 'chassis', min: 0.5, max: 5, step: 0.1, unit: 'мм', parts: ['wheel_base'],
    help: 'Длина конической головки на конце оси.' },
  { key: 'axle_slot_width', label: 'Ширина прорези защёлки', group: 'chassis', min: 0.5, max: 5, step: 0.1, unit: 'мм', parts: ['wheel_base'],
    help: 'Прорезь в оси, чтобы головка сжималась при надевании колеса.' },
  { key: 'axle_slot_depth', label: 'Глубина прорези защёлки', group: 'chassis', min: 2, max: 15, step: 0.5, unit: 'мм', parts: ['wheel_base'],
    help: 'Насколько глубоко прорезь уходит от конца оси внутрь.' },

  // Колесо печатается отдельно и надевается на ось шасси.
  { key: 'wheel_diameter', label: 'Диаметр колеса', group: 'wheel', min: 10, max: 60, step: 0.1, unit: 'мм', parts: ['wheel'],
    help: 'Наружный диаметр колеса.' },
  { key: 'wheel_thickness', label: 'Толщина колеса', group: 'wheel', min: 3, max: 30, step: 0.1, unit: 'мм', parts: ['wheel'],
    help: 'Ширина обода вдоль оси.' },
  { key: 'wheel_bore_diameter', label: 'Отверстие под ось', group: 'wheel', min: 3, max: 20, step: 0.1, unit: 'мм', parts: ['wheel'],
    help: 'Сквозное отверстие: чуть больше оси, но меньше головки-защёлки.' },
  { key: 'wheel_recess_diameter', label: 'Диаметр углубления', group: 'wheel', min: 4, max: 50, step: 0.1, unit: 'мм', parts: ['wheel'],
    help: 'Углубление с наружной стороны, чтобы головка оси не выступала.' },
  { key: 'wheel_recess_depth', label: 'Глубина углубления', group: 'wheel', min: 0.2, max: 10, step: 0.1, unit: 'мм', parts: ['wheel'],
    help: 'Насколько глубоко утоплена головка оси в колесо.' },

  // Неподвижный переходник: снизу шипы Mega Bloks, сверху рельс BRIO.
  { key: 'adapter_height', label: 'Высота корпуса', group: 'brio', min: 10, max: 80, step: 0.5, unit: 'мм', parts: ['brio_adapter'],
    help: 'Высота корпуса с гнёздами Mega Bloks, без рельса.' },
  { key: 'adapter_roof', label: 'Толщина крыши корпуса', group: 'brio', min: 0.5, max: 10, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Крышка корпуса переходника, на ней стоит рельс.' },
  { key: 'adapter_rib_depth', label: 'Глубина рёбер переходника', group: 'brio', min: 2, max: 4.9, step: 0.05, unit: 'мм', parts: ['brio_adapter'],
    help: 'Насколько внутренние рёбра снизу переходника выступают от стенки. Больше — блоки Mega Bloks сидят туже; если деталь надевается с трудом, уменьшите.' },
  { key: 'brio_width', label: 'Ширина рельса', group: 'brio', min: 20, max: 80, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Ширина площадки рельса BRIO; должна помещаться в глубину корпуса.' },
  { key: 'brio_length', label: 'Длина площадки рельса', group: 'brio', min: 10, max: 100, step: 0.5, unit: 'мм', parts: ['brio_adapter'],
    help: 'Длина короткой рельсовой площадки без выступа.' },
  { key: 'brio_height', label: 'Высота рельса', group: 'brio', min: 3, max: 40, step: 0.5, unit: 'мм', parts: ['brio_adapter'],
    help: 'Высота рельсовой площадки над корпусом.' },
  { key: 'brio_groove_spacing', label: 'Расстояние между пазами', group: 'brio', min: 5, max: 60, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Расстояние между боковыми пазами под колёса BRIO.' },
  { key: 'brio_groove_top', label: 'Ширина паза сверху', group: 'brio', min: 0, max: 20, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Ширина паза у верхней кромки рельса.' },
  { key: 'brio_groove_bottom', label: 'Ширина паза внизу', group: 'brio', min: 0.5, max: 20, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Ширина паза у основания рельса.' },
  { key: 'brio_groove_depth', label: 'Глубина паза', group: 'brio', min: 0.5, max: 10, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Насколько паз прорезан в рельс сверху.' },
  { key: 'brio_male_radius', label: 'Радиус штекера BRIO', group: 'brio', min: 1, max: 15, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Круглый штекер на торце рельса.' },
  { key: 'brio_male_neck', label: 'Ширина шейки штекера', group: 'brio', min: 1, max: 15, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Ширина перемычки между площадкой и круглым штекером.' },
  { key: 'brio_male_offset', label: 'Вынос штекера', group: 'brio', min: 2, max: 40, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Насколько штекер выступает за площадку рельса.' },
  { key: 'brio_female_radius', label: 'Радиус гнезда BRIO', group: 'brio', min: 1, max: 15, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Круглое гнездо на противоположном торце рельса.' },
  { key: 'brio_female_neck', label: 'Ширина входа гнезда', group: 'brio', min: 1, max: 15, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Ширина прорези, через которую штекер входит в гнездо.' },
  { key: 'brio_female_offset', label: 'Смещение гнезда', group: 'brio', min: 2, max: 40, step: 0.1, unit: 'мм', parts: ['brio_adapter'],
    help: 'Расстояние от торца площадки до центра гнезда.' },
  { key: 'brio_clearance', label: 'Зазор разъёма BRIO', group: 'brio', min: 0, max: 1, step: 0.05, unit: 'мм', parts: ['brio_adapter'],
    help: 'На сторону: уменьшает штекер и увеличивает гнездо. Начните с 0,1 мм, если рельсы сидят туго.' },
];
export const GROUP_ORDER = ['part', 'fit', 'size', 'chassis', 'wheel', 'brio', 'quality', 'expert'];
export const GROUP_LABELS = {
  part: 'Что строить',
  fit: 'Посадка',
  size: 'Размеры',
  chassis: 'Колёсное шасси',
  wheel: 'Колесо',
  brio: 'Переходник BRIO',
  quality: 'Качество',
  expert: 'Дополнительно (для продвинутых)',
};
// Параметр pitch (шаг 31,5 мм) намеренно НЕ входит в PARAM_SCHEMA: его изменение ломает совместимость.
export const LOCKED_PARAMS = [{ key: 'pitch', label: 'Шаг ячеек', help: 'Зафиксирован для совместимости с остальными деталями.' }];

const SCALAR_KEYS = PARAM_SCHEMA.map(p => p.key);
const READABLE_KEYS = new Set([...SCALAR_KEYS, 'part', 'use_cell_map', 'cell_map', 'cells_x', 'cells_y', 'pitch']);

// Читает значения параметров верхнего уровня из текста скрипта (числа, true/false, массивы — синтаксис совпадает с JSON).
export function parseScadDefaults(source) {
  return parseScadDefaultsFor(
    source,
    [...SCALAR_KEYS, 'part', 'use_cell_map', 'cell_map', 'cells_x', 'cells_y', 'pitch'],
    [...SCALAR_KEYS, 'pitch'],
  );
}

// Разбор параметра-списка OpenSCAD: `part = "block"; // [block:Обычный блок, wheel:Колесо]`.
// Возвращает [{ value, label }] или null, если у параметра нет аннотации.
// В списке с подписями запятая внутри подписи (например, «Кирпич 9,6 мм»)
// не должна резать вариант: такие хвосты приклеиваем к предыдущей подписи.
export function parseScadSelect(source, key) {
  const re = new RegExp(`^${key}\\s*=\\s*[^;]+;\\s*//\\s*\\[([^\\]]*)\\]`, 'm');
  const m = re.exec(source);
  if (!m) return null;
  const unquote = text => {
    const s = text.trim();
    return s.length >= 2 && s.startsWith('"') && s.endsWith('"') ? s.slice(1, -1) : s;
  };
  const segments = m[1].split(',');
  const items = [];
  if (m[1].includes(':')) {
    for (const segment of segments) {
      if (segment.includes(':') || items.length === 0) items.push(segment);
      else items[items.length - 1] += ',' + segment;
    }
  } else {
    items.push(...segments);
  }
  const options = [];
  for (const item of items) {
    const text = item.trim();
    if (!text) continue;
    const colon = text.indexOf(':');
    const value = unquote(colon >= 0 ? text.slice(0, colon) : text);
    const label = colon >= 0 ? text.slice(colon + 1).trim() : value;
    if (value) options.push({ value, label });
  }
  return options.length ? options : null;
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
