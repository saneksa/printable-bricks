// Дескрипторы моделей конструктора. Каждая модель предоставляет единый набор методов,
// через который main.js управляет состоянием, построением и строкой статуса, —
// благодаря этому добавление новой модели не требует правок общей логики.
// Сеточные модели (Блоки, Lego) строятся одним фабричным createGridModel.
import {
  PARAM_SCHEMA, GROUP_ORDER, GROUP_LABELS,
  parseScadDefaults, parseScadDefaultsFor, buildDefs, buildGridDefs, compatWarnings,
} from './js/scad-params.js';
import { PRESETS } from './js/presets.js';
import { cloneGrid, countCells, countIslands, shapeCode, shapeLabel } from './js/grid.js';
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
    schema: config.schema,
    groups: config.groups, // { order: [ключи групп], labels: {ключ: название} } | undefined
    defaults,
    source: config.source,
    color: config.color,
    gridPitch: config.gridPitch,

    initialState() {
      return { grid: cloneGrid(PRESETS[0].grid()), params: { ...defaults } };
    },

    // Восстановление из сохранения/ссылки: null — данные повреждены, берём исходное состояние
    validateState(raw) {
      try {
        if (!raw || !Array.isArray(raw.grid) || raw.grid.length === 0) return null;
        const cols = raw.grid[0].length;
        if (raw.grid.length > 20 || cols < 1 || cols > 20) return null;
        if (!raw.grid.every(row => row.length === cols && row.every(v => v === 0 || v === 1 || v === 2))) return null;
        const params = { ...defaults };
        for (const p of config.schema) {
          const value = raw.params && raw.params[p.key];
          if (typeof value !== 'number' || !Number.isFinite(value)) return null;
          params[p.key] = value;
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
      return `<b>${shapeLabel(grid)}</b> · ячеек: ${countCells(grid)} · `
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

export function createBlocksModel(source) {
  const defaults = parseScadDefaults(source);
  return makeGridModel({
    id: 'blocks',
    tabLabel: 'Блоки',
    source,
    storageKey: 'printable-bricks-v1',
    schema: PARAM_SCHEMA,
    groups: { order: GROUP_ORDER, labels: GROUP_LABELS },
    defaults,
    scalarKeys: PARAM_SCHEMA.map(p => p.key),
    filePrefix: 'MegaBloks_',
    gridPitch: 31.5,
    color: undefined, // фирменный синий блоков
    compat: (params, defs) => compatWarnings(params, defs),
  });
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
    help: 'Полая трубка в промежутке между четырьмя шипами.' },
  { key: 'tube_inner_diameter', label: 'Внутренний ⌀ трубки', unit: 'мм', group: 'mount', compat: true,
    min: 2, max: 6.5, step: 0.01,
    help: 'Отверстие трубки под шип перевёрнутой детали.' },
  { key: 'rod_diameter', label: '⌀ стержня', unit: 'мм', group: 'mount', compat: true,
    min: 1, max: 5, step: 0.01,
    help: 'Сплошной стержень в коридоре шириной в одну ячейку.' },
  { key: 'facets', label: 'Сегментов на окружность', group: 'quality',
    min: 24, max: 192, step: 12,
    help: 'Больше сегментов — глаже шипы и трубки, но медленнее построение.' },
];

const LEGO_GROUPS = {
  order: ['fit', 'size', 'mount', 'quality'],
  labels: { fit: 'Посадка', size: 'Размеры', mount: 'Нижнее крепление', quality: 'Качество' },
};

export function createLegoModel(source) {
  const scalarKeys = LEGO_PARAM_SCHEMA.map(p => p.key);
  const defaults = parseScadDefaultsFor(source, scalarKeys);
  return makeGridModel({
    id: 'lego',
    tabLabel: 'Lego',
    source,
    storageKey: 'printable-bricks-lego-v1',
    schema: LEGO_PARAM_SCHEMA,
    groups: LEGO_GROUPS,
    defaults,
    scalarKeys,
    filePrefix: 'Lego_',
    gridPitch: 8,
    color: '#f2cd37', // классический жёлтый
    compat: (params, defs) => LEGO_PARAM_SCHEMA
      .filter(p => p.compat && params[p.key] !== defs[p.key])
      .map(p => `Изменён параметр «${p.label}»: посадка может отличаться от заводских деталей LEGO.`),
  });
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
