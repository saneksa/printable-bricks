// Дескрипторы моделей конструктора. Каждая модель предоставляет единый набор методов,
// через который main.js управляет состоянием, построением и строкой статуса, —
// благодаря этому добавление новой модели не требует правок общей логики.
// Сеточные модели (Блоки, Lego) строятся одним фабричным createGridModel.
import {
  PARAM_SCHEMA, GROUP_ORDER, GROUP_LABELS,
  parseScadDefaults, parseScadDefaultsFor, parseScadSelect, buildDefs, buildGridDefs, compatWarnings, formatScadValue,
} from './js/scad-params.js';
import { PRESETS } from './js/presets.js';
import { cloneGrid, createGrid, trimGrid, gridWidth, gridHeight, countCells, countIslands, shapeCode, shapeLabel, MAX_GRID } from './js/grid.js';
import { formatNumber, plaGrams, fitsPrinter } from './js/stl-utils.js';
import { parseRailwayScript, railwayDefs, railwayCode, railwayStatusLabel, validateRailwayParams } from './js/railway-params.js';
import { parseSlotLetters } from './js/layout-geometry.js';

// ---------------------------------------------------------------------------
// Сеточные модели: фигура — маска ячеек (сетка), параметры — скаляры скрипта.
// ---------------------------------------------------------------------------

function makeGridModel(config) {
  const defaults = config.defaults;
  return {
    id: config.id,
    tabLabel: config.tabLabel,
    needsGrid: true,
    storageKey: config.storageKey,
    maxGrid: config.maxGrid || MAX_GRID,
    schema: config.schema,
    groups: config.groups, // { order: [ключи групп], labels: {ключ: название} } | undefined
    defaults,
    source: config.source,
    color: config.color,
    gridPitch: config.gridPitch,

    initialState() {
      return { grid: cloneGrid(PRESETS[0].grid()), params: { ...defaults } };
    },

    // Восстановление из сохранения/ссылки: null — данные повреждены, берём исходное состояние.
    // Недостающие и нечисловые параметры заменяются значениями по умолчанию: после обновления
    // скрипта в старом сохранении может не быть новых полей, и фигуру из-за этого терять нельзя.
    validateState(raw) {
      try {
        if (!raw || !Array.isArray(raw.grid) || raw.grid.length === 0) return null;
        const cols = raw.grid[0].length;
        const max = config.maxGrid || MAX_GRID;
        if (raw.grid.length > max || cols < 1 || cols > max) return null;
        if (!raw.grid.every(row => row.length === cols && row.every(v => v === 0 || v === 1 || v === 2))) return null;
        const params = { ...defaults };
        for (const p of config.schema) {
          const value = raw.params ? raw.params[p.key] : undefined;
          if (p.kind === 'select') {
            const match = Array.isArray(p.options) && p.options.find(o => String(o.value) === String(value));
            if (match) params[p.key] = String(match.value);
          } else if (typeof value === 'number' && Number.isFinite(value)) {
            params[p.key] = value;
          }
        }
        return { grid: cloneGrid(raw.grid), params };
      } catch (error) {
        return null;
      }
    },

    defs(state, grid) {
      return buildGridDefs(config.scalarKeys, state.params, grid);
    },

    code(state, grid) {
      return `${config.filePrefix}${shapeCode(grid)}`;
    },

    // Строка статуса: имя фигуры, ячейки, габариты, объём, масса, время построения
    statusHtml(state, grid, info, totalMs) {
      const prefix = config.namePrefix ? config.namePrefix(state) : '';
      const shape = config.shapeLabel ? config.shapeLabel(state, grid) : shapeLabel(grid);
      return `<b>${prefix}${shape}</b> · ячеек: ${countCells(grid)} · `
        + `${info.size.map(v => formatNumber(v)).join(' × ')} мм · `
        + `объём ${formatNumber(info.volume / 1000, 2)} см³ · ≈ ${formatNumber(plaGrams(info.volume), 0)} г PLA · `
        + `построено за ${formatNumber(totalMs / 1000, 2)} с`;
    },

    notes(state, grid, info) {
      const notes = [];
      if (countIslands(grid) > 1) notes.push(`Фигура распадается на ${countIslands(grid)} отдельных детали — они выйдут одним STL, но это разные предметы.`);
      if (!fitsPrinter(info.size)) notes.push('Деталь не поместится на стол 220×220 мм — проверьте размеры своего принтера.');
      notes.push(...config.compat(state.params, defaults));
      return notes;
    },

    // Пресеты: меняют сетку (у сеточных моделей «форма» = маска ячеек)
    gridPresets: PRESETS,
    paramPresets: null,
  };
}

// Правила формы для типов детали в скрипте MegaBloks. Скрипт умеет четыре детали:
// обычный блок (маска ячеек), колёсное шасси и переходник BRIO (прямоугольник
// cells_x × cells_y без маски) и колесо (сетка вообще не нужна).
const BLOCK_PART_RULES = {
  block: { grid: 'mask' },
  wheel_base: { grid: 'rect', minX: 2, minY: 1 },
  wheel: { grid: 'none' },
  brio_adapter: { grid: 'rect', minX: 2, minY: 2 },
};
const BLOCK_PART_FALLBACK = [
  { value: 'block', label: 'Обычный блок' },
  { value: 'wheel_base', label: 'Колёсное шасси' },
  { value: 'wheel', label: 'Колесо' },
  { value: 'brio_adapter', label: 'Переходник BRIO' },
];
const SCALAR_KEYS = PARAM_SCHEMA.map(p => p.key);

function blockPartOf(state) {
  return String((state && state.params && state.params.part) || 'block');
}

// Число для имени файла: 22.3 → «22.3», 12.0 → «12».
function fileNumber(value) {
  return String(Number(value).toFixed(1)).replace(/\.0$/, '');
}

export function createBlocksModel(source) {
  const defaults = parseScadDefaults(source);
  const partOptions = parseScadSelect(source, 'part') || BLOCK_PART_FALLBACK;
  const schema = [
    { key: 'part', kind: 'select', label: 'Что строить', group: 'part', options: partOptions,
      help: 'Блок — любая форма на сетке. Шасси и переходник — прямоугольник заданного размера. Колесо строится отдельно и надевается на ось шасси.' },
    ...PARAM_SCHEMA,
  ];
  const model = makeGridModel({
    id: 'blocks',
    tabLabel: 'Блоки',
    source,
    storageKey: 'printable-bricks-v1',
    schema,
    groups: { order: GROUP_ORDER, labels: GROUP_LABELS },
    defaults,
    scalarKeys: SCALAR_KEYS,
    filePrefix: 'MegaBloks_',
    gridPitch: 31.5,
    color: undefined, // фирменный синий блоков
    compat: (params, defs) => compatWarnings(params, defs),
  });

  model.partOptions = partOptions;
  model.partMeta = part => BLOCK_PART_RULES[String(part)] || BLOCK_PART_RULES.block;
  // Сохранение шасси/переходника могло остаться от старой версии с дырками в сетке:
  // при восстановлении сразу приводим его к полному прямоугольнику.
  const baseValidateState = model.validateState;
  model.validateState = raw => {
    const state = baseValidateState(raw);
    if (state) model.enforcePart(state);
    return state;
  };
  model.partLabel = state => {
    const part = blockPartOf(state);
    const option = partOptions.find(o => String(o.value) === part);
    return option ? option.label : part;
  };
  // В панели параметров показываем только то, что относится к выбранной детали.
  model.schemaFor = state => schema.filter(p => !p.parts || p.parts.includes(blockPartOf(state)));
  // Колесу сетка не нужна; шасси и переходнику нужен прямоугольник.
  model.usesGrid = state => model.partMeta(blockPartOf(state)).grid !== 'none';
  // Привести сетку к требованиям детали: прямоугольник (все ячейки с шипом)
  // минимального размера. Возвращает true, если сетка изменилась.
  model.enforcePart = state => {
    const meta = model.partMeta(blockPartOf(state));
    if (meta.grid !== 'rect') return false;
    const w = Math.min(MAX_GRID, Math.max(meta.minX, gridWidth(state.grid) || 0));
    const h = Math.min(MAX_GRID, Math.max(meta.minY, gridHeight(state.grid) || 0));
    const isFull = state.grid.length === h
      && state.grid.every(row => row.length === w && row.every(v => v === 1));
    if (isFull) return false;
    state.grid = createGrid(w, h, 1);
    return true;
  };
  model.defs = (state, grid) => {
    const part = blockPartOf(state);
    const scalar = SCALAR_KEYS.map(key => `${key}=${formatScadValue(state.params[key])}`);
    const partDef = `part=${formatScadValue(part)}`;
    if (part === 'wheel') return [partDef, ...scalar]; // форма колеса сетки не требует
    if (!grid || countCells(grid) === 0) {
      throw new Error(part === 'block' ? 'Нарисуйте хотя бы одну ячейку' : 'Задайте размер детали');
    }
    if (part === 'block') {
      return [partDef, 'use_cell_map=true', `cell_map=${formatScadValue(grid)}`, ...scalar];
    }
    // Шасси и переходник: скрипт принимает только прямоугольник cells_x × cells_y.
    const t = trimGrid(grid);
    return [partDef, 'use_cell_map=false', `cells_x=${gridWidth(t)}`, `cells_y=${gridHeight(t)}`, ...scalar];
  };
  model.code = (state, grid) => {
    const part = blockPartOf(state);
    if (part === 'wheel') {
      return `MegaBloks_wheel_${fileNumber(state.params.wheel_diameter)}x${fileNumber(state.params.wheel_thickness)}`;
    }
    const t = grid ? trimGrid(grid) : null;
    const w = t ? gridWidth(t) : 0;
    const h = t ? gridHeight(t) : 0;
    // Как и у блоков, имя — «строки x столбцы» (1x4 — четыре ячейки вдоль X).
    if (part === 'wheel_base') return `MegaBloks_wheelbase_${h}x${w}`;
    if (part === 'brio_adapter') return `MegaBloks_brio_adapter_${h}x${w}`;
    return `MegaBloks_${shapeCode(grid)}`;
  };
  model.statusHtml = (state, grid, info, totalMs) => {
    const part = blockPartOf(state);
    const detail = part === 'wheel'
      ? `⌀${formatNumber(state.params.wheel_diameter)} × ${formatNumber(state.params.wheel_thickness)} мм`
      : shapeLabel(grid);
    return `<b>${model.partLabel(state)}${detail ? ' ' + detail : ''}</b> · `
      + `${info.size.map(v => formatNumber(v)).join(' × ')} мм · `
      + `объём ${formatNumber(info.volume / 1000, 2)} см³ · ≈ ${formatNumber(plaGrams(info.volume), 0)} г PLA · `
      + `построено за ${formatNumber(totalMs / 1000, 2)} с`;
  };
  model.notes = (state, grid, info) => {
    const part = blockPartOf(state);
    const notes = [];
    if (part === 'block' && countIslands(grid) > 1) {
      notes.push(`Фигура распадается на ${countIslands(grid)} отдельных детали — они выйдут одним STL, но это разные предметы.`);
    }
    if (!fitsPrinter(info.size)) notes.push('Деталь не поместится на стол 220×220 мм — проверьте размеры своего принтера.');
    if (part === 'wheel_base') notes.push('Колёса печатаются отдельно: на каждую пару осей нужно два колеса.');
    notes.push(...compatWarnings(state.params, defaults));
    return notes;
  };
  // Значения для «Скачать SCAD»: те же, что уходят движку, но запечённые в текст скрипта.
  model.exportValues = (state, grid) => {
    const part = blockPartOf(state);
    const values = { ...state.params, part };
    if (part === 'wheel') {
      values.use_cell_map = false;
    } else if (part === 'block') {
      values.use_cell_map = true;
      values.cell_map = grid;
    } else {
      const t = grid ? trimGrid(grid) : null;
      values.use_cell_map = false;
      values.cells_x = t ? gridWidth(t) : 2;
      values.cells_y = t ? gridHeight(t) : 2;
    }
    return values;
  };
  return model;
}

// ---------------------------------------------------------------------------
// «Lego»: кирпичик LEGO-совместимый — та же сетка, другой скрипт и параметры.
// ---------------------------------------------------------------------------

// Схема параметров Lego (значения по умолчанию читаются из скрипта).
// Шаг 8 мм (pitch) намеренно не показывается — это стандарт LEGO, его изменение ломает совместимость.
const LEGO_PARAM_SCHEMA = [
  { key: 'stud_diameter_reduction', label: 'Уменьшение диаметра шипа', unit: 'мм', group: 'fit', compat: true,
    min: 0, max: 0.6, step: 0.05,
    help: 'Уменьшение полного диаметра шипа; больше — свободнее посадка. Начинайте с 0,1 мм.' },
  { key: 'stud_height', label: 'Длина шипа', unit: 'мм', group: 'fit',
    min: 0.8, max: 3, step: 0.05,
    help: 'Высота шипа над корпусом. Чуть длиннее — глубже входит в нижнюю деталь и держит сильнее.' },
  { key: 'narrow_wall_extra', label: 'Усиление стенки у узких деталей', unit: 'мм', group: 'fit',
    min: 0, max: 0.4, step: 0.05,
    help: 'Дополнительная толщина внутренней стенки у деталей 1×1 и 1×N. Больше — крепче держатся, но труднее надеваются.' },
  { key: 'baseplate_thickness', label: 'Толщина основания', unit: 'мм', group: 'base',
    min: 1, max: 4, step: 0.1,
    help: 'Толщина поля основания без шипов. 2 мм — как у вашей тестовой пластины.' },
  { key: 'body_height', label: 'Высота корпуса', unit: 'мм', group: 'size',
    min: 4, max: 24, step: 0.1,
    help: 'Высота стенок кирпичика без шипов.' },
  { key: 'wall', label: 'Толщина стенки', unit: 'мм', group: 'size', compat: true,
    min: 0.8, max: 3, step: 0.1,
    help: 'Влияет на прочность и на посадку нижних креплений у однорядных участков.' },
  { key: 'roof', label: 'Толщина крыши', unit: 'мм', group: 'size', compat: true,
    min: 0.8, max: 3, step: 0.1,
    help: 'Потолок внутренней полости; при печати требует мостов.' },
  { key: 'body_clearance', label: 'Зазор корпуса', unit: 'мм', group: 'size', compat: true,
    min: 0, max: 1, step: 0.05,
    help: 'Уменьшает полную ширину и длину корпуса, не меняя шаг шипов.' },
  { key: 'tube_outer_diameter', label: 'Наружный ⌀ трубки', unit: 'мм', group: 'mount', compat: true,
    min: 4, max: 8, step: 0.01,
    help: 'Полая трубка в промежутке между четырьмя шипами. Меньше — свободнее посадка.' },
  { key: 'tube_inner_diameter', label: 'Внутренний ⌀ трубки', unit: 'мм', group: 'mount', compat: true,
    min: 2, max: 6.5, step: 0.01,
    help: 'Отверстие трубки под шип перевёрнутой детали.' },
  { key: 'rod_diameter', label: '⌀ стержня', unit: 'мм', group: 'mount', compat: true,
    min: 1, max: 5, step: 0.01,
    help: 'Сплошной стержень в коридоре шириной в одну ячейку. Толще — крепче держатся узкие детали 1×N.' },
  { key: 'facets', label: 'Сегментов на окружность', group: 'quality',
    min: 24, max: 192, step: 12,
    help: 'Больше сегментов — глаже шипы и трубки, но медленнее построение.' },
];

const LEGO_GROUPS = {
  order: ['form', 'fit', 'size', 'base', 'mount', 'quality'],
  labels: { form: 'Что строить', fit: 'Посадка', size: 'Размеры', base: 'Основание', mount: 'Нижнее крепление', quality: 'Качество' },
};

export function createLegoModel(source) {
  const partOptions = parseScadSelect(source, 'part') || [
    { value: 'brick', label: 'Кирпич' },
    { value: 'plate', label: 'Пластина' },
    { value: 'baseplate', label: 'Основание' },
  ];
  const schema = [
    { key: 'part', kind: 'select', label: 'Что строить', group: 'form', options: partOptions,
      help: 'Кирпич — обычная деталь высотой 9,6 мм. Пластина — тонкая, 3,2 мм. Основание — поле 2 мм с шипами сверху и плоским низом.' },
    ...LEGO_PARAM_SCHEMA,
  ];
  const numericKeys = LEGO_PARAM_SCHEMA.map(p => p.key);
  const defaults = parseScadDefaultsFor(source, ['part', ...numericKeys], numericKeys);
  const model = makeGridModel({
    id: 'lego',
    tabLabel: 'Lego',
    source,
    storageKey: 'printable-bricks-lego-v1',
    maxGrid: 28, // основание до 28×28 ячеек (224×224 мм)
    schema,
    groups: LEGO_GROUPS,
    defaults,
    scalarKeys: ['part', ...numericKeys],
    filePrefix: 'Lego_',
    gridPitch: 8,
    color: '#f2cd37', // классический жёлтый
    namePrefix: state => {
      const part = String(state.params.part);
      return part === 'plate' ? 'Пластина ' : part === 'baseplate' ? 'Основание ' : '';
    },
    // У основания ширина и высота важнее «строк×столбцов»: показываем X×Y.
    shapeLabel: (state, grid) => String(state.params.part) === 'baseplate'
      ? `${gridWidth(grid)}×${gridHeight(grid)}`
      : shapeLabel(grid),
    compat: (params, defs) => {
      const part = String(params.part);
      const hiddenForBase = new Set(['body_height', 'roof', 'wall', 'narrow_wall_extra',
        'tube_outer_diameter', 'tube_inner_diameter', 'rod_diameter']);
      return LEGO_PARAM_SCHEMA
        .filter(p => p.compat && params[p.key] !== defs[p.key]
          && !(part === 'baseplate' && hiddenForBase.has(p.key))
          && !(part === 'plate' && (p.key === 'body_height' || p.key === 'roof')))
        .map(p => `Изменён параметр «${p.label}»: посадка может отличаться от заводских деталей LEGO.`);
    },
  });
  model.partOptions = partOptions;
  // У пластины и основания часть параметров кирпича не используется.
  model.schemaFor = state => {
    const part = String(state.params.part);
    if (part === 'baseplate') {
      const hidden = new Set(['body_height', 'roof', 'wall', 'narrow_wall_extra',
        'tube_outer_diameter', 'tube_inner_diameter', 'rod_diameter']);
      return schema.filter(p => !hidden.has(p.key));
    }
    if (part === 'plate') {
      return schema.filter(p => p.key !== 'body_height' && p.key !== 'roof' && p.key !== 'baseplate_thickness');
    }
    return schema.filter(p => p.key !== 'baseplate_thickness');
  };
  // Основание — всегда прямоугольник; ширина и высота задаются полем ячеек.
  model.partMeta = part => String(part) === 'baseplate'
    ? { grid: 'rect', minX: 1, minY: 1, editor: false }
    : { grid: 'mask' };
  model.enforcePart = state => {
    if (String(state.params.part) !== 'baseplate') return false;
    const w = Math.max(1, Math.min(model.maxGrid, gridWidth(state.grid) || 0));
    const h = Math.max(1, Math.min(model.maxGrid, gridHeight(state.grid) || 0));
    const isFull = state.grid.length === h
      && state.grid.every(row => row.length === w && row.every(v => v === 1));
    if (isFull) return false;
    state.grid = createGrid(w, h, 1);
    return true;
  };
  model.shapeHint = (meta, state) => {
    if (meta.grid !== 'rect') return 'Нижний ряд — передний край кирпичика. Правая кнопка мыши стирает.';
    const w = gridWidth(state.grid);
    const h = gridHeight(state.grid);
    return `Основание: ${w} × ${h} ячеек = ${w * 8} × ${h * 8} мм. Ячейки заполняются сами.`;
  };
  model.sizeLabel = state => String(state.params.part) === 'baseplate'
    ? 'Ширина × высота, ячеек:'
    : 'Поле, ячеек:';
  const baseCode = model.code;
  model.code = (state, grid) => {
    const part = String(state.params.part);
    if (part === 'baseplate') return `Lego_baseplate_${gridWidth(grid)}x${gridHeight(grid)}`;
    if (part === 'plate') return `Lego_plate_${shapeCode(grid)}`;
    return baseCode(state, grid);
  };
  // Миграция сохранений: в старой версии наружный диаметр трубки был 6,52 мм,
  // а стержень узких деталей — 3,2 мм. Если пользователь их не менял, подставляем
  // новые значения — иначе правка скрипта не подействует на сохранённые кирпичики.
  const baseValidateState = model.validateState;
  model.validateState = raw => {
    const state = baseValidateState(raw);
    if (state && raw && raw.params) {
      if (raw.params.tube_outer_diameter === 6.52) state.params.tube_outer_diameter = defaults.tube_outer_diameter;
      if (raw.params.rod_diameter === 3.2) state.params.rod_diameter = defaults.rod_diameter;
    }
    if (state) model.enforcePart(state);
    return state;
  };
  return model;
}

// ---------------------------------------------------------------------------
// «Железная дорога»: скрипт BRIO-конфигуратора загружается пользователем вручную
// (лицензия автора не разрешает распространение, поэтому в репозитории его нет).
// Фигура — выбор типа детали; параметры генерируются из аннотаций скрипта.
// ---------------------------------------------------------------------------

// Быстрый доступ к ходовым деталям: значения записываются в параметры как есть,
// незнакомые ключи отбрасываются валидацией схемы.
const RAILWAY_PARAM_PRESETS = [
  { label: 'Прямая', params: { Track_Type: 'STR', STR_Track_Length: 108 } },
  { label: 'Двойная прямая', params: { Track_Type: 'DSTR', DSTR_Track_Length: 216 } },
  { label: 'Кривая 45°', params: { Track_Type: 'CRV', CRV_Type: 'Short', CRV_Angle: '45' } },
  { label: 'Кривая 90°', params: { Track_Type: 'CRV', CRV_Type: 'Short', CRV_Angle: '90' } },
  { label: 'Стрелка', params: { Track_Type: 'SWT2', SWT2_Type: 'Large' } },
  { label: 'Переезд', params: { Track_Type: 'CRX', CRX_Length: 108 } },
  { label: 'Скрещивание', params: { Track_Type: 'CCX' } },
];

export function createRailwayModel(scriptSource) {
  const parsed = parseRailwayScript(scriptSource);
  return {
    id: 'railway',
    tabLabel: 'Железная дорога',
    needsGrid: false,
    storageKey: 'printable-bricks-railway-v1',
    schema: parsed.schema,
    defaults: parsed.defaults,
    source: scriptSource,
    color: parsed.color,
    slotLetters: parseSlotLetters(scriptSource),
    parsed,

    initialState() {
      return { params: { ...parsed.defaults } };
    },

    validateState(raw) {
      if (!raw || typeof raw !== 'object' || typeof raw.params !== 'object') return null;
      return { params: validateRailwayParams(parsed.schema, raw.params) };
    },

    defs(state) {
      return railwayDefs(state.params, parsed.schema);
    },

    code(state) {
      return railwayCode(state.params, parsed.schema);
    },

    statusHtml(state, grid, info, totalMs) {
      return `<b>${railwayStatusLabel(state.params)}</b> · `
        + `${info.size.map(v => formatNumber(v)).join(' × ')} мм · `
        + `объём ${formatNumber(info.volume / 1000, 2)} см³ · ≈ ${formatNumber(plaGrams(info.volume), 0)} г PLA · `
        + `построено за ${formatNumber(totalMs / 1000, 2)} с`;
    },

    notes(state, grid, info) {
      return fitsPrinter(info.size)
        ? []
        : ['Деталь не поместится на стол 220×220 мм — проверьте размеры своего принтера.'];
    },

    gridPresets: null,
    paramPresets: RAILWAY_PARAM_PRESETS,
  };
}
