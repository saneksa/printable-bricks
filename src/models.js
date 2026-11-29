// Дескрипторы моделей конструктора. Каждая модель предоставляет единый набор методов,
// через который main.js управляет состоянием, построением и строкой статуса, —
// благодаря этому добавление новой модели не требует правок общей логики.
import { PARAM_SCHEMA, buildDefs, parseScadDefaults } from './js/scad-params.js';
import { PRESETS } from './js/presets.js';
import { cloneGrid, trimGrid, countCells, countIslands, shapeCode, shapeLabel } from './js/grid.js';
import { formatNumber, plaGrams, fitsPrinter } from './js/stl-utils.js';
import { parseRailwayScript, railwayDefs, railwayCode, railwayStatusLabel, validateRailwayParams } from './js/railway-params.js';

// ---------------------------------------------------------------------------
// «Блоки»: фигура — маска ячеек (сетка), параметры — скаляры скрипта
// ---------------------------------------------------------------------------

export function createBlocksModel(source) {
  const defaults = parseScadDefaults(source);
  return {
    id: 'blocks',
    tabLabel: 'Блоки',
    needsGrid: true,
    compatWarnings: true,
    storageKey: 'printable-bricks-v1',
    schema: PARAM_SCHEMA,
    defaults,
    source,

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
        for (const p of PARAM_SCHEMA) {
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
      return buildDefs(state, grid);
    },

    code(state, grid) {
      return `MegaBloks_${shapeCode(grid)}`;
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
      return notes;
    },

    // Пресеты: меняют сетку (у блоков «форма» = маска ячеек)
    gridPresets: PRESETS,
    paramPresets: null,
  };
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
    compatWarnings: false,
    storageKey: 'printable-bricks-railway-v1',
    schema: parsed.schema,
    defaults: parsed.defaults,
    source: scriptSource,
    color: parsed.color,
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
