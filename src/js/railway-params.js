// Парсер параметров скрипта BRIO-конфигуратора. Скрипт НЕ входит в репозиторий
// (лицензия автора не разрешает распространение): пользователь загружает его на вкладке
// «Железная дорога», сайт разбирает аннотации и строит панель параметров автоматически.
//
// Формат аннотаций скрипта:
//   Track_Type = "STR";   //[STR:Straight, DSTR:Double Straight, …]  — список «код:Название»
//   Direction  = "Left";  //[Left,Right]                              — варианты без кавычек
//   Con        = "Male";  //["Male","Female"]                         — варианты в кавычках
//   Length     = 54;      //[18:18:252]                               — min:шаг:max
//   Double_Sided = true;  — без аннотации: логический переключатель
//   Preview_Color = "#f7d6a9"; — без вариантов: скрытый параметр (цвет предпросмотра)

import { formatScadValue } from './scad-params.js';

// Русские названия типов деталей (58 штук, по кодам Track_Type)
export const TYPE_RU = {
  STR: 'Прямая', DSTR: 'Двойная прямая', CRV: 'Кривая', DCRV: 'Двойная кривая',
  DSC: 'Кривая «2 в 1»', SHF: 'Сдвиг', DSHF: 'Двойной сдвиг',
  CRO2: 'Перекрёсток двух линий', CRO3: 'Перекрёсток трёх линий', DCCRS: 'Двойной кривой перекрёсток',
  CRX: 'Переезд', SDBX: 'Переезд «одинарный над двойным»', DCRX: 'Двойной переезд',
  OCCX: 'Перекресток пересекающихся кривых', HCX: 'Полукрест с кривой',
  HCXDS: 'Полукрест: кривая + двойная прямая', HCXDC: 'Полукрест: кривая + двойная кривая',
  DHCX: 'Двойной полукрест', CCR: 'Крест с кривой', DCC: 'Двойной крест с кривой',
  ICC: 'Обратный крест с кривой', CXC: 'Крест с кривой веткой', CXS: 'Крест с ответвлением',
  CXTS: 'Крест с двумя ответвлениями', CNX: 'Угловой крест', DCNX: 'Двойной угловой крест',
  SWT2: 'Стрелка 2-путная', DSWT2: 'Двойная стрелка 2-путная', CSW: 'Кривая стрелка',
  PSW2: 'Параллельная стрелка 2-путная', FPSW2: 'Смыкающаяся параллельная стрелка',
  SWT3: 'Стрелка 3-путная', PSW3: 'Параллельная стрелка 3-путная', FSW: 'Смыкающаяся стрелка',
  KSW: 'K-стрелка', DKSW: 'Двойная K-стрелка', CKS: 'Кривая K-стрелка',
  DCKS: 'Двойная кривая K-стрелка', SSW2: 'Разветвление на 2', SSW3: 'Разветвление на 3',
  SSW4: 'Разветвление на 4', SSW5: 'Разветвление на 5', FSW2: 'Смыкающееся разветвление 2',
  FSW3: 'Смыкающееся разветвление 3', TSW: 'T-стрелка', DTSW: 'Двойная T-стрелка',
  SDTSW: 'T-стрелка 1→2', DSTSW: 'T-стрелка 2→1', TRSW: 'Тройная стрелка',
  DTRSW: 'Двойная тройная стрелка', STS: 'Звезда-стрелка', DSTS: 'Двойная звезда-стрелка',
  FPSW: 'Пятиконечная звезда', CCX: 'Скрещивание линий', CCC: 'Кривое скрещивание',
  DBX: 'Двойное скрещивание', PCC: 'Параллельное скрещивание', SFX: 'Снежинка',
};

// Группы для выпадающего списка типов (порядок и состав)
export const TYPE_GROUPS = [
  ['Прямые', ['STR', 'DSTR']],
  ['Кривые и сдвиги', ['CRV', 'DCRV', 'DSC', 'SHF', 'DSHF']],
  ['Стрелки', ['SWT2', 'DSWT2', 'CSW', 'PSW2', 'FPSW2', 'SWT3', 'PSW3', 'FSW', 'KSW', 'DKSW',
               'CKS', 'DCKS', 'SSW2', 'SSW3', 'SSW4', 'SSW5', 'FSW2', 'FSW3', 'TSW', 'DTSW',
               'SDTSW', 'DSTSW', 'TRSW', 'DTRSW', 'STS', 'DSTS', 'FPSW']],
  ['Крестовины и переезды', ['CRO2', 'CRO3', 'DCCRS', 'CRX', 'SDBX', 'DCRX', 'OCCX', 'HCX',
               'HCXDS', 'HCXDC', 'DHCX', 'CCR', 'DCC', 'ICC', 'CXC', 'CXS', 'CXTS', 'CNX', 'DCNX']],
  ['Скрещивания', ['CCX', 'CCC', 'DBX', 'PCC', 'SFX']],
];

// Русские подписи значений вариантов
const OPTION_RU = {
  Male: 'Штекер', Female: 'Гнездо',
  Left: 'Влево', Right: 'Вправо',
  Short: 'Короткий', Large: 'Большой',
  Square: 'Прямая', Bevel: 'Фаска', Rounded: 'Скругление',
  45: '45°', 90: '90°', 135: '135°', 180: '180°',
};

// Подписи отдельных параметров
const PARAM_LABELS = {
  Track_Type: 'Тип детали',
  Direction: 'Направление поворота',
  Double_Sided: 'Жёлобы с обеих сторон',
  Edge_Type: 'Форма кромки',
  Large_Edge_Radius: 'Радиус больших кромок, мм',
  Small_Edge_Radius: 'Радиус малых кромок, мм',
};

function paramLabel(key) {
  if (PARAM_LABELS[key]) return PARAM_LABELS[key];
  let m = key.match(/_Connector_([A-H])$/);
  if (m) return `Разъём ${m[1]}`;
  if (/_Track_Length$/.test(key) || /CRX_Length$/.test(key)) return 'Длина, мм';
  if (key === 'SSW2_A_Type') return 'Радиус ветки A';
  if (key === 'SSW2_B_Type') return 'Радиус ветки B';
  if (key === 'SSW3_Left_Type') return 'Радиус левой ветки';
  if (key === 'SSW3_Right_Type') return 'Радиус правой ветки';
  if (/_Type$/.test(key)) return 'Радиус кривой';
  if (/_Angle$/.test(key)) return 'Угол, °';
  if (/_Pos$/.test(key)) return 'Положение';
  return key;
}

function optionLabel(value) {
  return OPTION_RU[value] ?? value;
}

// Частые подсказки скрипта — по-русски (остальные остаются как в оригинале)
const HELP_RU = {
  'Brio Lengths (all multiples of 18): 54, 72, 108, 144, 216': 'Длины BRIO кратны 18: 54, 72, 108, 144, 216',
  'Both connectors will be "Male" at length of 18. Only one can be "Female" at length of 36.':
    'При длине 18 оба разъёма — штекеры; при 36 один конец может быть гнездом.',
  'All connectors will be "Male" at length of 18. Connectors on only one side can be "Female" at length of 36.':
    'При длине 18 все разъёмы — штекеры; при 36 разъёмы одной стороны могут быть гнёздами.',
  'All connectors will be "Male" at length of 18. Connectors on only one side can be "Female" at length of 36. Both connectors will be "Male" at length of 18. Only one can be "Female" at length of 36.':
    'При длине 18 все разъёмы — штекеры; при 36 разъёмы одной стороны могут быть гнёздами.',
  'Original Brio Length: 216 (Brio track lengths are multiples of 18)': 'Оригинальная длина BRIO — 216 (длины кратны 18)',
  'All connectors will be "Male" at length of 54.': 'При стандартной длине все разъёмы — штекеры.',
  'Уменьшение диаметра шипа относительно исходной модели, мм.': '',
};
function translateHelp(key, help) {
  if (!help) return '';
  return HELP_RU[help] !== undefined ? HELP_RU[help] : help;
}

// Разбор значения параметра: "строка" | число | true/false
function parseValue(raw) {
  const s = raw.trim();
  if (s.startsWith('"')) return s.slice(1, -1);
  if (s === 'true') return true;
  if (s === 'false') return false;
  const n = Number(s);
  return Number.isFinite(n) ? n : s;
}

// Разбор содержимого аннотации [...] в спецификацию поля
function parseAnnotation(content) {
  const text = content.trim();
  // диапазон min:шаг:max — ПЕРВЫМ делом: двоеточия в нём не «код:Название»
  const range = text.match(/^\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)\s*:\s*(-?[\d.]+)\s*$/);
  if (range) {
    const [min, step, max] = range.slice(1).map(Number);
    return { kind: 'number', min, max, step };
  }
  // варианты «код:Название, код:Название» (не меньше двух)
  if (text.includes(':')) {
    const options = text.split(',').map(part => {
      const i = part.indexOf(':');
      if (i < 0) return null;
      return { value: part.slice(0, i).trim(), label: part.slice(i + 1).trim() };
    }).filter(Boolean);
    if (options.length >= 2) return { kind: 'select', options };
  }
  // варианты в кавычках: ["Male","Female"]
  const quoted = [...text.matchAll(/"([^"]+)"/g)].map(m => m[1]);
  if (quoted.length) return { kind: 'select', options: quoted.map(v => ({ value: v, label: optionLabel(v) })) };
  // варианты без кавычек: Left,Right | 45,90. Тип значения решает не этот список,
  // а объявление параметра (45 или "45") — см. parseRailwayScript.
  const plain = text.split(',').map(s => s.trim()).filter(Boolean);
  if (plain.length > 1 && plain.every(s => /^[-\w.#]+$/.test(s))) {
    return { kind: 'select', options: plain.map(v => ({ value: v, label: optionLabel(v) })) };
  }
  return null;
}

// Основной разбор скрипта. Возвращает дескриптор параметров или бросает исключение с текстом ошибки.
export function parseRailwayScript(source) {
  if (typeof source !== 'string' || source.length < 50) throw new Error('Файл скрипта пуст или слишком короткий');
  if (!/Track_Type\s*=/.test(source)) throw new Error('В файле не найден параметр Track_Type — это не скрипт BRIO-конфигуратора');

  const lines = source.split('\n');
  const schema = [];
  let pendingHelp = [];
  for (const line of lines) {
    // Заголовок параметров заканчивается на первом определении модуля/функции —
    // всё дальше это библиотека и логика, служебные присваивания туда не попадают.
    if (/^\s*(module|function|use|include)\b/.test(line)) break;
    const help = line.match(/^\s*\/\/\s*(.+?)\s*$/);
    if (help && !/^\s*\/\/\s*\[/.test(line)) { pendingHelp.push(help[1]); continue; }
    const m = line.match(/^\s*([A-Za-z_]\w*)\s*=\s*("(?:[^"\\]|\\.)*"|[-+]?\d+(?:\.\d+)?|true|false)\s*;\s*(?:\/\/\s*\[(.+)\]\s*)?\s*$/);
    if (!m) { if (line.trim() && !/^\s*\/\//.test(line)) pendingHelp = []; continue; }
    const [, key, rawValue, annotation] = m;
    const value = parseValue(rawValue);
    if (schema.some(p => p.key === key)) continue; // повторное присваивание игнорируем
    const entry = { key, label: paramLabel(key), default: value, help: translateHelp(key, pendingHelp.join(' ').slice(0, 300)) };
    pendingHelp = [];
    const ann = annotation ? parseAnnotation(annotation) : null;
    if (ann) {
      entry.kind = ann.kind;
      if (ann.kind === 'select') {
        entry.options = ann.options;
        // Тип значения берём из объявления: CNX_Angle = 90 (число) → в -D без кавычек,
        // CRV_Angle = "45" (строка) → в кавычках. Скрипт сравнивает их по-разному.
        entry.numeric = typeof value === 'number';
        entry.default = String(value); // в списке значения всегда строки — сравнение в select точное
      } else {
        entry.min = ann.min; entry.max = ann.max; entry.step = ann.step;
        entry.default = value;
      }
    } else if (typeof value === 'boolean') {
      entry.kind = 'bool';
    } else if (typeof value === 'number') {
      entry.kind = 'number';
    } else {
      entry.kind = 'hidden'; // строки без вариантов (например, цвет предпросмотра) — в UI не показываем
    }
    schema.push(entry);
  }

  const typeEntry = schema.find(p => p.key === 'Track_Type');
  if (!typeEntry || typeEntry.kind !== 'select' || typeEntry.options.length < 2) {
    throw new Error('Не удалось разобрать список типов деталей (Track_Type) — проверьте, что это оригинальный скрипт конфигуратора');
  }
  // Коды типов (для привязки параметров вида <КОД>_… к своему типу)
  const codes = typeEntry.options.map(o => String(o.value)).sort((a, b) => b.length - a.length);
  for (const entry of schema) {
    if (entry.key === 'Track_Type') continue;
    const code = codes.find(c => entry.key.startsWith(c + '_'));
    if (code) entry.types = [code];
  }
  // Подписи вариантов типа — по-русски
  for (const option of typeEntry.options) {
    const ru = TYPE_RU[option.value];
    option.label = ru ? `${ru} (${option.value})` : option.label;
  }
  // Группы для выпадающего списка
  const known = new Set(typeEntry.options.map(o => String(o.value)));
  const groups = TYPE_GROUPS
    .map(([label, list]) => ({ label, codes: list.filter(c => known.has(c)) }))
    .filter(g => g.codes.length);
  const grouped = new Set(groups.flatMap(g => g.codes));
  const rest = [...known].filter(c => !grouped.has(c));
  if (rest.length) groups.push({ label: 'Прочее', codes: rest });

  const defaults = Object.fromEntries(schema.map(p => [p.key, p.default]));
  const color = defaults.Preview_Color;
  return { schema, defaults, trackTypes: typeEntry.options, groups, color, source };
}

// Аргументы -D: все параметры скрипта (включая скрытые). Строки — в кавычках,
// числовые наборы вариантов (углы 45/90) — числами: скрипт сравнивает их с числами.
export function railwayDefs(params, schema) {
  const defs = [];
  for (const entry of schema) {
    const value = params[entry.key] !== undefined ? params[entry.key] : entry.default;
    const numeric = entry.kind === 'select' && entry.numeric && Number.isFinite(Number(value));
    defs.push(`${entry.key}=${numeric ? Number(value) : formatScadValue(value)}`);
  }
  return defs;
}

// Имя файла: BRIO_<код типа>_<значения размеров/углов через подчёркивание>
export function railwayCode(params, schema) {
  const parts = ['BRIO', String(params.Track_Type)];
  for (const entry of schema) {
    if (!entry.types || entry.types.length !== 1) continue;
    if (!entry.types[0]) continue;
    if (/_Connector_/.test(entry.key) || /_Type$/.test(entry.key)) continue;
    if (entry.types[0] !== params.Track_Type) continue;
    if (entry.kind === 'number' || entry.kind === 'select') {
      const v = String(params[entry.key] ?? entry.default).replace(/[^\w.-]/g, '');
      if (v) parts.push(v);
    }
  }
  return parts.join('_');
}

// Подпись для строки статуса
export function railwayStatusLabel(params) {
  const code = String(params.Track_Type);
  return `BRIO · ${TYPE_RU[code] || code}`;
}

// Валидация восстановленных параметров: неизвестные ключи отбрасываются,
// числа ограничиваются диапазоном, значения select — только из списка.
export function validateRailwayParams(schema, raw) {
  const clean = {};
  for (const entry of schema) {
    const value = raw ? raw[entry.key] : undefined;
    if (value === undefined) { clean[entry.key] = entry.default; continue; }
    if (entry.kind === 'select') {
      const ok = entry.options.some(o => o.value === value);
      clean[entry.key] = ok ? value : entry.default;
    } else if (entry.kind === 'bool') {
      clean[entry.key] = typeof value === 'boolean' ? value : entry.default;
    } else if (entry.kind === 'number') {
      const n = Number(value);
      if (!Number.isFinite(n)) { clean[entry.key] = entry.default; continue; }
      clean[entry.key] = entry.min !== undefined
        ? Math.min(entry.max, Math.max(entry.min, n))
        : n;
    } else {
      clean[entry.key] = entry.default;
    }
  }
  return clean;
}
