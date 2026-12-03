// СБОРКА СТРАНИЦЫ: вкладки моделей («Блоки», «Железная дорога»), состояние каждой модели,
// редактор формы, панель параметров, построение модели и строка статуса.
//
// Модели описаны в models.js и имеют общий контракт: состояние, схема параметров, defs
// для движка, имя файла, строка статуса, пресеты. Общая логика ниже не знает деталей
// конкретной модели — добавление новой модели не требует её правки.
import {
  cloneGrid, createGrid, trimGrid, countCells, gridWidth, gridHeight, rotateCW, mirrorX, mirrorY, resizeGrid,
} from './js/grid.js';
import { bakeScad, compatWarnings } from './js/scad-params.js';
import { analyzeStl, formatNumber, plaGrams } from './js/stl-utils.js';
import { saveStl, saveText } from './js/download.js';
import { RenderClient } from './js/render-client.js';
import { Viewer } from './js/viewer.js';
import { createEditor } from './js/editor.js';
import { createParamsPanel } from './js/params-ui.js';
import { validateRailwayParams, railwayDefs, railwayStatusLabel } from './js/railway-params.js';
import {
  scriptWithLayoutDump, parseLayoutDump,
  buildConnectorFrames, buildPiecePaths, mergeStl,
} from './js/layout-geometry.js';
import { createLayoutEditor } from './js/layout-editor.js';
import { stlPreview } from './js/thumbs.js';
import { createBlocksModel, createLegoModel, createRailwayModel } from './models.js';
import {
  LEGO_SETS, LEGO_ROLES, legoSetTotal, legoSetVariants, legoSetItemLabel, legoSetHasAssembly,
  buildSetAssembly, legoHeights, legoStepPose, legoSetColorGuide, legoValidateStrict,
} from './js/lego-sets.js';
import { mountBuildStamp } from './js/build-stamp.js';
import { formatRoute, parseRoute } from './js/routing.js';
import blocksSource from './scad/MegaBloks_parametric.scad?raw';
import legoSource from './scad/Lego_parametric.scad?raw';
import './styles.css';

const $ = id => document.getElementById(id);

// Хранилища: состояние каждой модели — под своим ключом; скрипт ж/д пользователь
// загружает вручную (лицензия автора не разрешает распространение), поэтому он тоже
// живёт только в этом браузере.
const SCRIPT_KEY = 'printable-bricks-railway-scad-v1';
const MODEL_KEY = 'printable-bricks-model-v1';

// ---------- Реестр моделей ----------
const models = { blocks: createBlocksModel(blocksSource) };
models.blocks.state = loadModelState(models.blocks) || models.blocks.initialState();
models.blocks.enforcePart?.(models.blocks.state); // сохранение шасси/переходника — всегда прямоугольник
models.lego = createLegoModel(legoSource);
models.lego.state = loadModelState(models.lego) || models.lego.initialState();

let activeId = 'blocks';
// Режимы вкладок хранятся рядом с activeId: маршрут в адресе должен восстановить
// не только вкладку, но и её подрежим (наборы Lego, схема дороги).
let railwayMode = 'piece'; // 'piece' | 'layout'
let legoMode = 'piece'; // 'piece' | 'sets'
let selectedSetId = LEGO_SETS[0].id;
let railwayScript = null;
try { railwayScript = localStorage.getItem(SCRIPT_KEY); } catch (error) { /* хранилище недоступно */ }
if (railwayScript) {
  try {
    registerRailway(railwayScript);
  } catch (error) {
    try { localStorage.removeItem(SCRIPT_KEY); } catch (error2) { /* не критично */ }
  }
}

function registerRailway(script) {
  const model = createRailwayModel(script);
  model.state = loadModelState(model) || model.initialState();
  models.railway = model;
}

function loadModelState(model) {
  try {
    const raw = JSON.parse(localStorage.getItem(model.storageKey));
    return model.validateState(raw);
  } catch (error) {
    return null;
  }
}

// Ссылка на фигуру важнее сохранения: открыв ссылку, нужно показать фигуру из неё.
const HASH_PREFIX = '#m=';
function encodeShare(payload) {
  const bytes = new TextEncoder().encode(JSON.stringify(payload));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeShare(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
let restoredFromLink = false;
let pendingLayoutRaw = null; // раскладка из ссылки: применится, когда скрипт ж/д будет готов
try {
  if (location.hash.startsWith(HASH_PREFIX)) {
    const payload = decodeShare(location.hash.slice(HASH_PREFIX.length));
    const model = payload && models[payload.model];
    if (payload && payload.model === 'railway' && Array.isArray(payload.layout)) {
      pendingLayoutRaw = payload.layout;
      activeId = 'railway';
      restoredFromLink = true;
    }
    if (model) {
      const state = model.validateState(payload);
      if (state) {
        model.state = state;
        activeId = model.id;
        restoredFromLink = true;
      }
    }
  }
} catch (error) {
  restoredFromLink = false;
}
// Адрес #/... задаёт вкладку и её подрежим; он важнее сохранения в localStorage.
// Ссылка на фигуру (#m=...) остаётся отдельным форматом и по-прежнему главнее адреса.
let routeFromUrl = location.hash.startsWith(HASH_PREFIX) ? null : parseRoute(location.hash);
if (routeFromUrl) applyRouteState(routeFromUrl);
if (!restoredFromLink && !routeFromUrl) {
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved && (models[saved] || saved === 'railway')) activeId = saved;
  } catch (error) { /* хранилище недоступно */ }
}

// ---------- Объекты интерфейса ----------
const client = new RenderClient();
const dumpClient = new RenderClient(); // отдельный клиент для дампа раскладки: не отменяется рендерами деталей
const setClient = new RenderClient(); // сборка наборов Lego: не отменяет рендер детали и раскладку
const assemblyClient = new RenderClient(); // пошаговая сборка набора
const viewer = new Viewer($('view'));
function layoutGetContext() {
  if (!models.railway) return null;
  return {
    pieces: layout.pieces,
    selectedId: layout.selectedId,
  };
}
// Мировые кадры разъёмов из локальных (piece.frames считаются по дампу варианта параметров)
function refreshPieceConnectors() {
  for (const piece of layout.pieces) {
    if (!piece.frames) continue;
    const cosA = Math.cos(piece.angle * Math.PI / 180);
    const sinA = Math.sin(piece.angle * Math.PI / 180);
    piece.__conns = piece.frames.map(c => {
      const gender = c.paramKey && piece.params[c.paramKey] !== undefined ? piece.params[c.paramKey] : c.gender;
      return {
        ...c, gender, pieceId: piece.id,
        worldX: piece.x + c.x * cosA - c.y * sinA,
        worldY: piece.y + c.x * sinA + c.y * cosA,
        worldAngle: ((c.angle + piece.angle) % 360 + 360) % 360,
      };
    });
  }
}
const layoutEditor = createLayoutEditor({
  svg: $('layout-canvas'),
  getContext: layoutGetContext,
  onMove: () => {
    // Снимок для «Отменить» — один на перетаскивание, а не на каждый пиксель.
    if (!layout.dragging) { layoutSnapshot(); layout.dragging = true; }
    refreshPieceConnectors();
    setLayoutStatus();
    layoutSave();
  },
  onDrop: (id, x, y, angle, genderFixes) => {
    layout.dragging = false;
    refreshPieceConnectors();
    layoutSave();
    setLayoutStatus();
    if (Object.keys(genderFixes).length) buildLayoutPanel();
  },
  onSelect: id => {
    layout.selectedId = id;
    buildLayoutPanel();
  },
});
const getTool = () => Number(document.querySelector('input[name="tool"]:checked').value);
const editor = createEditor($('editor'), {
  getGrid: () => {
    const model = activeModel();
    return model && model.needsGrid ? model.state.grid : models.blocks.state.grid;
  },
  getTool,
  onChange: () => changed(),
  // Шасси и переходник — всегда прямоугольник: ячейки не рисуются, только размер поля.
  isReadOnly: () => {
    const model = activeModel();
    return !!(model && model.partMeta && model.partMeta(model.state.params.part).grid !== 'mask');
  },
});
let panel = null; // панель параметров пересоздаётся при переключении модели

let version = 0;         // номер текущего состояния; результат устаревшего построения игнорируется
let refitPending = true; // перекадрировать камеру после следующего построения
let timer = null;
let lastGood = null;     // { version, stl, code } — последняя УСПЕШНАЯ модель и состояние, которому она соответствует

function activeModel() {
  return models[activeId];
}

// ---------- Маршрут в адресной строке ----------
// Состояние экрана → канонический хэш. Первый набор Lego не пишем в адрес,
// чтобы каталог открывался коротким #/lego/sets.
function currentRouteHash() {
  const setId = legoMode === 'sets' && selectedSetId !== LEGO_SETS[0].id ? selectedSetId : null;
  return formatRoute({ model: activeId, legoMode, railwayMode, setId });
}

// historyMode: 'push' — новое действие пользователя, 'replace' — заменить текущий адрес,
// false — адрес не трогать (запуск страницы и применение маршрута из истории).
function syncRoute(historyMode = 'push') {
  if (!historyMode) return;
  const hash = currentRouteHash();
  if (location.hash === hash) return;
  const url = `${location.pathname}${location.search}${hash}`;
  try {
    if (historyMode === 'replace') history.replaceState(null, '', url);
    else history.pushState(null, '', url);
  } catch (error) {
    // история недоступна (например, file://) — страница продолжает работать
  }
}

function routeMatches(route) {
  if (route.model !== activeId) return false;
  if (route.model === 'lego') {
    if ((route.legoMode || 'piece') !== legoMode) return false;
    if (legoMode === 'sets') {
      const set = LEGO_SETS.find(item => item.id === route.setId);
      if ((set ? set.id : LEGO_SETS[0].id) !== selectedSetId) return false;
    }
  }
  if (route.model === 'railway' && (route.railwayMode || 'piece') !== railwayMode) return false;
  return true;
}

// Применить состояния маршрута к вкладкам и выбранному набору.
function applyRouteState(route) {
  activeId = route.model;
  if (route.model === 'lego') {
    legoMode = route.legoMode || 'piece';
    if (legoMode === 'sets') {
      const set = LEGO_SETS.find(item => item.id === route.setId);
      selectedSetId = set ? set.id : LEGO_SETS[0].id;
    }
  }
  if (route.model === 'railway') railwayMode = route.railwayMode || 'piece';
}

// Применить маршрут из адреса: кнопки «назад/вперёд» или ручная правка хэша.
function applyRouteFromLocation() {
  const route = parseRoute(location.hash);
  if (!route || routeMatches(route)) return;
  applyRouteState(route);
  switchModel(activeId, { route: false, fresh: true });
}

// Нужна ли сетка активной модели для построения: у колеса формы на сетке нет.
function usesGrid(model = activeModel()) {
  if (!model || !model.needsGrid) return false;
  return typeof model.usesGrid === 'function' ? model.usesGrid(model.state) : true;
}

// Любое изменение состояния активной модели: сохранить, запланировать построение (с паузой,
// чтобы не строить на каждом пикселе движения ползунка).
function changed() {
  saveActive();
  version++;
  syncPresets();
  clearTimeout(timer);
  timer = setTimeout(renderNow, 150);
}

function saveActive() {
  const model = activeModel();
  try {
    if (model) localStorage.setItem(model.storageKey, JSON.stringify(model.state));
    localStorage.setItem(MODEL_KEY, activeId);
  } catch (error) {
    // хранилище недоступно или переполнено — работе страницы это не мешает
  }
}

function renderNow() {
  const model = activeModel();
  if (!model) {
    hideSpinner();
    setNotice('Скрипт железной дороги не загружен — выберите файл .scad в панели слева.');
    return;
  }
  // В режиме наборов одиночную деталь не строим: средняя колонка показывает набор.
  if (activeId === 'lego' && legoMode === 'sets') {
    hideSpinner();
    return;
  }
  const st = model.state;
  let grid = null;
  let defs;
  if (usesGrid(model)) {
    grid = trimGrid(st.grid);
    if (!grid) { hideSpinner(); setNotice('Нарисуйте хотя бы одну ячейку.'); return; }
  }
  try {
    defs = model.defs(st, grid);
  } catch (error) {
    hideSpinner();
    setNotice(error.message);
    return;
  }
  showSpinner('Строю модель…');
  const builtVersion = version;
  const refit = refitPending;
  refitPending = false;
  client.render(model.source, defs, result => {
    $('spinner').hidden = true;
    // Открыта схема дороги: одиночная деталь не нужна — не перебиваем ни 3D, ни статус схемы.
    if (railwayMode === 'layout' && model.id === 'railway') return;
    if (!result.ok) {
      if (result.fatal) setEngineError(result.message);
      else setError(result.message);
      return;
    }
    if (refit) viewer.userMoved = false; // форма задана заново (пресет, поворот…) — показать её целиком
    viewer.setModel(result.stl);
    const info = analyzeStl(result.stl);
    lastGood = { version: builtVersion, stl: result.stl, code: model.code(st, grid) };
    const notes = model.notes(st, grid, info);
    if (model.compatWarnings) notes.push(...compatWarnings(st.params, model.defaults));
    setStatus(model.statusHtml(st, grid, info, result.totalMs), notes);
  });
}

// ---------- Строка статуса и плашки ----------
function syncExport() {
  const model = activeModel();
  $('btn-export-stl').disabled = !lastGood || lastGood.version !== version;
  const noShape = !model || (usesGrid(model) && countCells(trimGrid(model.state.grid)) === 0);
  $('btn-export-scad').disabled = noShape;
}
function showSpinner(text = 'Строю модель…') {
  $('spinner-text').textContent = text;
  $('spinner').hidden = false;
}
function hideSpinner() {
  $('spinner').hidden = true;
}
// Сразу убрать старую модель и показать, что строится новая. Вызывается при
// переключении вкладок/маршрутов, а не при каждом изменении параметров.
function beginBuild(text = 'Строю модель…') {
  viewer.clearModel();
  showSpinner(text);
  $('status-line').textContent = text;
  $('warning').hidden = true;
  $('error').hidden = true;
  $('btn-export-stl').disabled = true;
  $('btn-export-scad').disabled = true;
}
function setStatus(html, notes = []) {
  $('status-line').innerHTML = html;
  $('warning').hidden = notes.length === 0;
  $('warning').textContent = notes.join('\n');
  $('error').hidden = true;
  syncExport();
}
function setNotice(text) {
  $('status-line').textContent = text;
  $('warning').hidden = true;
  $('error').hidden = true;
  syncExport();
}
function setError(text) {
  $('status-line').textContent = 'Не удалось построить модель. Исправьте настройки и попробуйте ещё раз.';
  $('error').textContent = text;
  $('error').hidden = false;
  $('warning').hidden = true;
  syncExport();
}
// Движок не запустился вовсе (а не отклонил параметры): ползунками это не исправить.
function setEngineError(text) {
  setError(
    `Движок OpenSCAD не запустился (${text}).\n`
    + 'Обновите страницу (F5). Если не поможет: запустите сайт командой yarn start, '
    + 'а не двойным щелчком по index.html, и проверьте, что файлы '
    + 'vendor/openscad/openscad.js и openscad.wasm на месте.',
  );
  // Строка статуса тоже не должна отправлять пользователя крутить настройки.
  $('status-line').textContent = 'Модель не построена: не запустился движок. Что делать — в красном сообщении выше.';
}

// ---------- Панель параметров ----------
function buildPanel() {
  const model = activeModel();
  if (!model) { $('params').replaceChildren(); panel = null; return; }
  panel = createParamsPanel($('params'), {
    // У моделей с несколькими деталями (Блоки) панель показывает только параметры выбранной.
    schema: model.schemaFor ? model.schemaFor(model.state) : model.schema,
    groupOrder: model.groups && model.groups.order,
    groupLabels: model.groups && model.groups.labels,
    get: key => model.state.params[key],
    set: (key, value) => {
      model.state.params[key] = value;
      if (key === 'Track_Type') { syncRailwayTypeSelect(); panel.refresh(); } // видимость параметров типа
      if (key === 'part') {
        // Другая деталь — другой набор параметров и требований к форме.
        model.enforcePart?.(model.state);
        buildPanel();
        syncFieldSize();
        syncShapeControls();
        editor.refresh();
        renderPresets();
        refitPending = true;
      }
      changed();
    },
    isVisible: key => {
      if (key === 'Track_Type') return false; // выбор типа — большой список слева, в панели он лишний
      if (key === 'part') return true;        // тип детали виден всегда
      const entry = model.schema.find(p => p.key === key);
      if (!entry) return true;
      if (entry.kind === 'hidden') return false; // служебные (цвет предпросмотра и т. п.)
      if (!entry.types) return true;
      return entry.types.includes(String(model.state.params.Track_Type));
    },
  });
}

// ---------- Пресеты ----------
function renderPresets() {
  const model = activeModel();
  const blocksBox = $('presets');
  const railBox = $('railway-presets');
  blocksBox.replaceChildren();
  railBox.replaceChildren();
  if (!model) return;
  const gridMode = model.partMeta ? model.partMeta(model.state.params.part).grid : 'mask';
  if (model.needsGrid) {
    // Пресеты формы есть только у обычного блока: шасси и переходник — прямоугольники,
    // их размер задаётся полями «Поле, ячеек».
    if (gridMode !== 'mask') return;
    for (const preset of model.gridPresets) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset';
      button.dataset.id = preset.id;
      button.textContent = preset.label;
      button.title = preset.title;
      button.__preset = preset;
      button.addEventListener('click', () => {
        if (activeModel() !== model) return;
        model.state.grid = cloneGrid(preset.grid());
        syncFieldSize();
        editor.refresh();
        refitPending = true;
        changed();
      });
      blocksBox.append(button);
    }
  } else {
    for (const preset of model.paramPresets) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'preset';
      button.textContent = preset.label;
      button.title = `Тип: ${preset.label}`;
      button.__preset = preset;
      button.addEventListener('click', () => {
        if (activeId !== 'railway') return;
        model.state.params = validateRailwayParams(model.schema, { ...model.defaults, ...preset.params });
        syncRailwayTypeSelect();
        panel.refresh();
        refitPending = true;
        changed();
      });
      railBox.append(button);
    }
  }
}

// Подсветить пресет, соответствующий текущей фигуре/типу
function syncPresets() {
  const model = activeModel();
  if (!model) return;
  if (model.needsGrid) {
    const gridMode = model.partMeta ? model.partMeta(model.state.params.part).grid : 'mask';
    if (gridMode !== 'mask') return; // у шасси/переходника пресетов формы нет
    const current = JSON.stringify(trimGrid(model.state.grid));
    for (const button of $('presets').children) {
      button.classList.toggle('preset--active', JSON.stringify(trimGrid(button.__preset.grid())) === current);
    }
  } else {
    // Пресет активен, если все его ключевые параметры совпадают с текущими
    for (const button of $('railway-presets').children) {
      const presetParams = Object.entries(button.__preset.params);
      const matches = presetParams.every(([key, value]) => String(model.state.params[key]) === String(value));
      button.classList.toggle('preset--active', matches);
    }
  }
}

// ---------- Выбор типа детали в режиме «Одна деталь»: палитра с превью ----------
function buildPiecePalette(model) {
  const box = $('piece-palette');
  if (box.dataset.built === '1' && paletteModel === model) { syncRailwayTypeSelect(); return; }
  buildPalette(box, model, type => {
    model.state.params.Track_Type = type;
    syncRailwayTypeSelect();
    panel.refresh();
    refitPending = true;
    changed();
  }, code => code === String(model.state.params.Track_Type));
  box.dataset.built = '1';
  syncRailwayTypeSelect();
}

// Шапка режима «Одна деталь»: превью и имя выбранной детали + подсветка в палитре.
function syncRailwayTypeSelect() {
  const model = activeModel();
  if (!model || model.id !== 'railway') return;
  const code = String(model.state.params.Track_Type);
  const option = model.parsed.trackTypes.find(o => String(o.value) === code);
  $('piece-current-name').textContent = option ? option.label : code;
  const img = $('piece-current-img');
  const url = thumbCache.get(code);
  img.src = url || '';
  img.hidden = !url;
  for (const card of document.querySelectorAll('#piece-palette .piece-card')) {
    card.classList.toggle('piece-card--active', card.dataset.type === code);
  }
}

// Средняя колонка: 3D-вид или холст схемы. В режиме схемы можно посмотреть собранную
// дорогу в 3D (кнопка «Показать в 3D») — тогда показываем 3D, но остаёмся в схеме.
let layoutPreview = false;
function applyMiddleColumn() {
  const layoutActive = activeId === 'railway' && railwayMode === 'layout' && !!models.railway;
  const setsActive = activeId === 'lego' && legoMode === 'sets';
  const preview = layoutActive && layoutPreview;
  $('view').hidden = layoutActive && !preview;
  $('layout-view').hidden = !layoutActive || preview;
  $('hint-piece').hidden = layoutActive || setsActive;
  $('hint-sets').hidden = !setsActive;
  $('hint-layout').hidden = !layoutActive;
  $('export-actions').hidden = layoutActive || setsActive;
  $('btn-back-to-layout').hidden = !preview;
}

// Левая колонка «Выберите форму» зависит от типа детали: у блока — рисование маски,
// у шасси и переходника — только размер прямоугольника, у колеса сетка не нужна.
function syncShapeControls() {
  const model = activeModel();
  const meta = model && model.partMeta ? model.partMeta(model.state.params.part) : { grid: 'mask' };
  const mode = meta.grid || 'mask';
  const rect = mode === 'rect';
  const none = mode === 'none';
  const showEditor = !none && meta.editor !== false;
  $('presets').hidden = rect || none;
  $('grid-size').hidden = none;
  $('shape-tools').hidden = rect || none;
  $('shape-editor').hidden = !showEditor;
  $('shape-editor').classList.toggle('editor-box--locked', rect);
  $('shape-buttons').hidden = rect || none;
  $('shape-hint').hidden = none;
  $('part-hint').hidden = !none;
  $('grid-size-label').textContent = model && model.sizeLabel ? model.sizeLabel(model.state) : 'Поле, ячеек:';
  if (none) {
    const label = model && model.partLabel ? model.partLabel(model.state) : 'Эта деталь';
    $('part-hint').textContent = `${label}: форма задаётся только размерами в панели справа — сетка не нужна.`;
  }
  if (!none) {
    $('shape-hint').textContent = model && model.shapeHint
      ? model.shapeHint(meta, model.state)
      : rect
        ? 'Шасси и переходник — прямоугольник: задайте размер поля, ячейки заполнятся сами.'
        : 'Нижний ряд — передний край блока. Правая кнопка мыши стирает.';
  }
}

// ---------- Переключение вкладок ----------
function switchModel(id, { route = 'push', fresh = null } = {}) {
  if (id !== 'railway' && !models[id]) return;
  const modelChanged = fresh === null ? id !== activeId : fresh;
  activeId = id;
  stopAssembly(true);
  setBuildToken++; // отменить незавершённый предпросмотр набора
  const model = activeModel();
  for (const tabId of ['blocks', 'lego', 'railway']) {
    $(`tab-${tabId}`).classList.toggle('tab--active', id === tabId);
  }
  // Редактор сетки общий для всех сеточных моделей (Блоки, Lego)
  $('blocks-controls').hidden = !(model && model.needsGrid);
  $('lego-mode-toggle').hidden = id !== 'lego';
  $('railway-controls').hidden = id !== 'railway';
  $('railway-upload').hidden = !!models.railway;
  $('railway-setup').hidden = !models.railway || railwayMode === 'layout';
  $('railway-layout').hidden = !models.railway || railwayMode !== 'layout';
  $('railway-mode-piece').classList.toggle('tab--active', railwayMode === 'piece');
  $('railway-mode-layout').classList.toggle('tab--active', railwayMode === 'layout');
  const layoutActive = id === 'railway' && railwayMode === 'layout' && !!models.railway;
  if (!layoutActive) layoutPreview = false;
  applyLegoMode();
  applyMiddleColumn();
  viewer.setBodyColor(model && model.color);
  viewer.setGridVisible(usesGrid(model));
  if (model && model.needsGrid) viewer.setGridPitch(model.gridPitch);
  $('railway-mode-toggle').hidden = !models.railway;
  if (modelChanged) {
    if (id === 'railway' && !models.railway) {
      // Скрипт ж/д ещё не загружен: строить нечего, но старую модель показывать нельзя.
      viewer.clearModel();
      hideSpinner();
      setNotice('Скрипт железной дороги не загружен — выберите файл .scad в панели слева.');
    } else if (id === 'railway' && layoutActive) {
      // Средняя колонка — холст схемы; 3D-модель прошлой вкладки больше не нужна.
      viewer.clearModel();
      hideSpinner();
    } else if (!(id === 'lego' && legoMode === 'sets')) {
      beginBuild();
    }
  }
  if (id === 'lego' && legoMode === 'sets') {
    renderSetCards();
    renderSetDetails();
    previewLegoSet(currentLegoSet());
    syncRoute(route);
    return;
  }
  renderPresets();
  buildPanel();
  if (layoutActive) {
    buildLayoutPanel();
    layoutEditor.refresh();
    setLayoutStatus();
  } else {
    if (model) {
      if (model.needsGrid) { syncFieldSize(); }
      syncShapeControls();
      if (model.needsGrid) editor.refresh();
      if (id === 'railway') buildPiecePalette(model);
    }
  }
  // Детали ж/д рендерятся по своим событиям (установка скрипта, изменение параметров, выход
  // из режима схемы) — переключение вкладок не должно отменять дамп/рендер схемы.
  if (id === 'railway' && railwayMode === 'piece' && model) changed();
  else if (id !== 'railway') changed();
  else layoutSave();
  syncRoute(route);
}

// ---------- Режимы вкладок ----------
let setBuildToken = 0; // отменяет устаревший предпросмотр набора
const setStlCache = new Map(); // ключ (набор + параметры) → Promise<{merged, info, ...}>
const assemblyCache = new Map(); // ключ (набор + параметры) → Promise<{instances, steps}>
let assemblyTimer = null;
let assemblyToken = 0;
const SET_BED_WIDTH = 200; // виртуальный стол для раскладки деталей набора, мм
const SET_MARGIN = 4;
const SET_GAP = 4;

function setRailwayMode(mode, { route = 'push' } = {}) {
  const modeChanged = railwayMode !== mode;
  railwayMode = mode;
  layoutPreview = false;
  $('railway-mode-piece').classList.toggle('tab--active', mode === 'piece');
  $('railway-mode-layout').classList.toggle('tab--active', mode === 'layout');
  $('railway-setup').hidden = mode !== 'piece';
  $('railway-layout').hidden = mode !== 'layout';
  const layoutActive = railwayMode === 'layout';
  applyMiddleColumn();
  if (modeChanged) {
    if (layoutActive) {
      viewer.clearModel();
      hideSpinner();
    } else {
      beginBuild();
    }
  }
  if (layoutActive) {
    buildLayoutPanel();
    refreshPieceConnectors();
    layoutEditor.refresh();
    setLayoutStatus();
    layoutSave();
    for (const piece of layout.pieces) refreshPieceGeometry(piece);
  } else {
    const model = models.railway;
    if (model) buildPiecePalette(model);
    buildPanel();
    changed();
  }
  syncRoute(route);
}
$('railway-mode-piece').addEventListener('click', () => setRailwayMode('piece'));
$('railway-mode-layout').addEventListener('click', () => {
  // Смена вкладки и режима — одно действие: в истории остаётся один адрес.
  if (activeId !== 'railway') switchModel('railway', { route: false });
  setRailwayMode('layout');
});

// ---------- Lego: готовые наборы ----------
function currentLegoSet() {
  return LEGO_SETS.find(set => set.id === selectedSetId) || LEGO_SETS[0];
}

function setSetProgress(text) {
  const el = $('set-progress');
  if (el) el.textContent = text || '';
}

function renderSetCards() {
  const box = $('set-list');
  box.replaceChildren();
  for (const set of LEGO_SETS) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'set-card' + (set.id === selectedSetId ? ' set-card--active' : '');
    card.title = set.description;
    const name = document.createElement('span');
    name.className = 'set-card__name';
    name.textContent = set.name;
    const meta = document.createElement('span');
    meta.className = 'set-card__meta';
    meta.textContent = `${legoSetTotal(set)} деталей · ${legoSetVariants(set)} видов`;
    card.append(name, meta);
    card.addEventListener('click', () => selectLegoSet(set.id));
    box.append(card);
  }
}

function renderSetDetails() {
  const set = currentLegoSet();
  const box = $('params');
  box.replaceChildren();
  panel = null;
  if (!set) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Выберите набор слева.';
    box.append(hint);
    return;
  }
  const title = document.createElement('h3');
  title.className = 'set-title';
  title.textContent = set.name;
  const desc = document.createElement('p');
  desc.className = 'set-desc';
  desc.textContent = set.description;
  const list = document.createElement('ul');
  list.className = 'set-items';
  for (const item of set.items) {
    const row = document.createElement('li');
    const label = document.createElement('span');
    label.textContent = legoSetItemLabel(item);
    const count = document.createElement('span');
    count.textContent = `${item.count} шт.`;
    row.append(label, count);
    list.append(row);
  }
  const total = document.createElement('p');
  total.className = 'set-total';
  total.textContent = `Всего: ${legoSetTotal(set)} деталей, ${legoSetVariants(set)} видов`;
  const demo = document.createElement('p');
  demo.className = 'hint';
  demo.hidden = !legoSetHasAssembly(set);
  if (legoSetHasAssembly(set)) {
    demo.textContent = `Сборка использует весь набор целиком. Цвета в анимации — подсказка, каким цветом печатать: ${legoSetColorGuide(set.assembly)}.`;
  }
  const actions = document.createElement('div');
  actions.className = 'set-actions';
  const download = document.createElement('button');
  download.type = 'button';
  download.className = 'button button--primary';
  download.textContent = 'Скачать STL набора';
  download.addEventListener('click', () => downloadLegoSet(set, download));
  const assemblyButton = document.createElement('button');
  assemblyButton.type = 'button';
  assemblyButton.className = 'button';
  assemblyButton.textContent = 'Показать сборку';
  assemblyButton.hidden = !legoSetHasAssembly(set);
  if (!assemblyButton.hidden) {
    assemblyButton.title = 'Пошаговая сборка всего набора';
  }
  assemblyButton.addEventListener('click', () => startAssembly(set, assemblyButton));
  const listButton = document.createElement('button');
  listButton.type = 'button';
  listButton.className = 'button';
  listButton.textContent = 'Список деталей';
  listButton.addEventListener('click', () => downloadSetList(set));
  actions.append(download, assemblyButton, listButton);
  const progress = document.createElement('p');
  progress.id = 'set-progress';
  progress.className = 'set-progress';
  const fit = document.createElement('p');
  fit.className = 'hint';
  fit.textContent = 'Посадка берётся из настроек детали: шипы, трубки, стержень.';
  box.append(title, desc, list, total, demo, actions, progress, fit);
}

function buildSetStl(set, onProgress) {
  const lego = models.lego;
  if (!lego) return Promise.reject(new Error('Модель Lego не загружена'));
  const cacheKey = `${set.id}|${JSON.stringify(lego.state.params)}`;
  if (setStlCache.has(cacheKey)) return setStlCache.get(cacheKey);
  const promise = (async () => {
    const baseParams = { ...lego.state.params };
    if (set.strict) {
      const problems = legoValidateStrict(set, buildSetAssembly(set, legoHeights(baseParams)), baseParams);
      if (problems.length) throw new Error(`Набор не прошёл строгую проверку: ${problems.join('; ')}`);
    }
    // Один рендер на каждый уникальный тип/размер: копии только расставляются.
    const unique = new Map();
    for (const item of set.items) unique.set(`${item.part}|${item.w}x${item.h}`, item);
    const variants = new Map();
    let done = 0;
    for (const [key, item] of unique) {
      if (onProgress) onProgress(`Строю детали набора: ${done + 1} из ${unique.size}…`);
      const grid = createGrid(item.w, item.h, 1);
      const defs = lego.defs({ params: { ...baseParams, part: item.part } }, grid);
      variants.set(key, await renderOnce(lego.source, defs, setClient));
      done++;
    }
    // Раскладка «полками» на виртуальном столе: детали не пересекаются,
    // а слайсер потом разобьёт STL на отдельные тела.
    const buffers = [];
    const placements = [];
    let x = SET_MARGIN;
    let y = SET_MARGIN;
    let rowHeight = 0;
    for (const item of set.items) {
      const stl = variants.get(`${item.part}|${item.w}x${item.h}`);
      // Колесо в STL лежит диском: его след на столе равен диаметру, а не ячейкам шага.
      const disc = item.part === 'wheel' ? baseParams.wheel_diameter : 0;
      const w = disc || item.w * 8;
      const h = disc || item.h * 8;
      for (let i = 0; i < item.count; i++) {
        if (x + w > SET_BED_WIDTH - SET_MARGIN) {
          x = SET_MARGIN;
          y += rowHeight + SET_GAP;
          rowHeight = 0;
        }
        buffers.push(stl);
        placements.push({ x, y, angle: 0 });
        x += w + SET_GAP;
        rowHeight = Math.max(rowHeight, h);
      }
    }
    const merged = mergeStl(buffers, placements);
    return { merged, info: analyzeStl(merged), parts: legoSetTotal(set), variants: unique.size };
  })();
  setStlCache.set(cacheKey, promise);
  promise.catch(() => setStlCache.delete(cacheKey));
  if (setStlCache.size > 6) {
    for (const key of setStlCache.keys()) {
      if (key !== cacheKey) { setStlCache.delete(key); break; }
    }
  }
  return promise;
}

function showSetPreview(set, data) {
  stopAssembly(true);
  hideSpinner();
  viewer.userMoved = false;
  viewer.setModel(data.merged);
  const size = data.info.size.map(v => formatNumber(v)).join(' × ');
  setStatus(`<b>Набор «${set.name}»</b> · ${data.parts} деталей · ${data.variants} видов · `
    + `${size} мм · объём ${formatNumber(data.info.volume / 1000, 2)} см³ · ≈ ${formatNumber(plaGrams(data.info.volume), 0)} г PLA`);
  setSetProgress('');
}

async function previewLegoSet(set) {
  stopAssembly(true);
  beginBuild('Строю набор…');
  const token = ++setBuildToken;
  setSetProgress('Строю набор…');
  try {
    const data = await buildSetStl(set, text => {
      if (token === setBuildToken) setSetProgress(text);
    });
    if (token !== setBuildToken || activeId !== 'lego' || legoMode !== 'sets') return;
    showSetPreview(set, data);
  } catch (error) {
    if (token === setBuildToken) {
      const message = `Не удалось построить набор: ${error.message}`;
      hideSpinner();
      setSetProgress(message);
      setError(message);
    }
  }
}

async function downloadLegoSet(set, button) {
  if (!set) return;
  button.disabled = true;
  setSetProgress('Строю набор…');
  try {
    const data = await buildSetStl(set, setSetProgress);
    saveStl(data.merged, `Lego_set_${set.id}_${data.parts}дет.stl`);
    if (activeId === 'lego' && legoMode === 'sets') showSetPreview(set, data);
    setSetProgress('STL набора скачан. В слайсере разбейте его на части.');
  } catch (error) {
    setSetProgress(`Не удалось построить набор: ${error.message}`);
  } finally {
    button.disabled = false;
  }
}

function downloadSetList(set) {
  const lines = [
    `Lego-набор «${set.name}»: всего ${legoSetTotal(set)} деталей, ${legoSetVariants(set)} видов`,
    set.description,
    '',
    ...set.items.map(item => `${legoSetItemLabel(item)} — ${item.count} шт.`),
    ...(legoSetHasAssembly(set) ? ['', `Цвета (как в анимации): ${legoSetColorGuide(set.assembly)}.`] : []),
    '',
    'Скачайте STL набора и в слайсере разбейте его на отдельные части.',
  ];
  saveText(lines.join('\n'), `Lego_set_${set.id}.txt`);
}

function stopAssembly(clear = true) {
  assemblyToken++;
  if (assemblyTimer) {
    clearTimeout(assemblyTimer);
    assemblyTimer = null;
  }
  if (clear) viewer.clearAssembly();
  $('btn-view-skeleton').disabled = false;
}

function buildAssemblyParts(set) {
  if (!legoSetHasAssembly(set)) return Promise.reject(new Error('Для этого набора нет сборки'));
  const lego = models.lego;
  const cacheKey = `assembly|${set.id}|${JSON.stringify(lego.state.params)}`;
  if (assemblyCache.has(cacheKey)) return assemblyCache.get(cacheKey);
  const promise = (async () => {
    const baseParams = { ...lego.state.params };
    // Сборка считается по текущим размерам детали: если пользователь поменял высоту корпуса
    // или толщину основания, детали встанут на новую высоту, а не на прежнюю.
    const heights = legoHeights(baseParams);
    const assembly = buildSetAssembly(set, heights);
    if (set.strict) {
      const problems = legoValidateStrict(set, assembly, baseParams);
      if (problems.length) throw new Error(`Сборка не прошла строгую проверку: ${problems.join('; ')}`);
    }
    const unique = new Map();
    for (const step of assembly) unique.set(`${step.part}|${step.w}x${step.h}`, step);
    const stls = new Map();
    let done = 0;
    for (const [key, step] of unique) {
      setSetProgress(`Строю детали сборки: ${done + 1} из ${unique.size}…`);
      const grid = createGrid(step.w, step.h, 1);
      const defs = lego.defs({ params: { ...baseParams, part: step.part } }, grid);
      stls.set(key, await renderOnce(lego.source, defs, assemblyClient));
      done++;
    }
    const instances = assembly.map((step, index) => ({
      stl: stls.get(`${step.part}|${step.w}x${step.h}`),
      ...legoStepPose(step, heights),
      color: LEGO_ROLES[step.role] && LEGO_ROLES[step.role].color,
      stage: step.stage,
      step: index,
    }));
    return { instances, steps: assembly.length, variants: unique.size };
  })();
  assemblyCache.set(cacheKey, promise);
  promise.catch(() => assemblyCache.delete(cacheKey));
  if (assemblyCache.size > 4) {
    for (const key of assemblyCache.keys()) {
      if (key !== cacheKey) { assemblyCache.delete(key); break; }
    }
  }
  return promise;
}

async function startAssembly(set, button) {
  if (!legoSetHasAssembly(set)) return;
  stopAssembly(true);
  setBuildToken++; // отменить незавершённый предпросмотр набора
  const token = ++assemblyToken;
  // Сборка начинается с обычного вида; «скелет» можно включить сразу после
  // создания группы деталей, не дожидаясь конца анимации.
  viewer.setSkeleton(false);
  $('btn-view-skeleton').classList.remove('button--active');
  $('btn-view-skeleton').setAttribute('aria-pressed', 'false');
  $('btn-view-skeleton').disabled = true; // пока строятся STL деталей
  button.disabled = true;
  setSetProgress(`Готовлю сборку «${set.name}»…`);
  try {
    const data = await buildAssemblyParts(set);
    if (token !== assemblyToken || activeId !== 'lego' || legoMode !== 'sets') return;
    viewer.setAssembly(data.instances);
    $('btn-view-skeleton').disabled = false; // скелет доступен уже во время анимации
    viewer.revealAssemblyStep(0);
    const total = data.instances.length;
    setStatus(`<b>Сборка «${set.name}»</b> · весь набор, ${total} деталей`);
    let step = 1; // следующая деталь, которая появится
    // В строке прогресса — этап, к которому относится последняя поставленная деталь.
    const progress = done => {
      const stage = !done && data.instances[step - 1] && data.instances[step - 1].stage;
      return `Сборка «${set.name}»: ${done ? 'готово' : `${step} из ${total}`}${stage ? ` · ${stage}` : ''}`;
    };
    const finish = () => {
      assemblyTimer = null;
      setSetProgress(progress(true));
      $('btn-view-skeleton').disabled = false;
    };
    setSetProgress(progress());
    if (data.steps <= 1) {
      finish();
      return;
    }
    // Детали идут потоком; между этапами (стены → крыша) — пауза, чтобы смена этапа читалась.
    const interval = data.steps > 60 ? 90 : 240;
    const next = () => {
      if (token !== assemblyToken) {
        assemblyTimer = null;
        return;
      }
      if (step >= data.steps) {
        finish();
        return;
      }
      const stageChanged = data.instances[step].stage !== data.instances[step - 1].stage;
      assemblyTimer = setTimeout(next, interval + (stageChanged ? 450 : 0));
      viewer.revealAssemblyStep(step);
      step++;
      setSetProgress(progress());
    };
    assemblyTimer = setTimeout(next, interval);
  } catch (error) {
    if (token === assemblyToken) setSetProgress(`Не удалось собрать: ${error.message}`);
    $('btn-view-skeleton').disabled = false;
  } finally {
    button.disabled = false;
  }
}

function selectLegoSet(id, { route = 'push' } = {}) {
  if (!LEGO_SETS.some(set => set.id === id)) return;
  selectedSetId = id;
  stopAssembly(true);
  renderSetCards();
  renderSetDetails();
  setBuildToken++;
  previewLegoSet(currentLegoSet());
  syncRoute(route);
}

function applyLegoMode() {
  const model = activeModel();
  const isLego = !!model && model.id === 'lego';
  const sets = isLego && legoMode === 'sets';
  $('lego-mode-toggle').hidden = !isLego;
  $('lego-mode-piece').classList.toggle('tab--active', !sets);
  $('lego-mode-sets').classList.toggle('tab--active', sets);
  $('lego-sets').hidden = !sets;
  $('btn-share').hidden = sets;
  $('btn-reset-params').hidden = sets;
  $('params-title-text').textContent = sets ? 'Состав набора' : 'Настройте';
  $('shape-title-text').textContent = sets ? 'Выберите набор' : 'Выберите форму';
  if (sets) {
    for (const id of ['presets', 'grid-size', 'shape-tools', 'shape-editor', 'shape-buttons', 'shape-hint', 'part-hint']) {
      $(id).hidden = true;
    }
  }
  applyMiddleColumn();
}

function setLegoMode(mode, { route = 'push' } = {}) {
  if (activeId !== 'lego') return;
  if (legoMode === mode) { syncRoute(route); return; }
  stopAssembly(true);
  legoMode = mode;
  applyLegoMode();
  if (mode === 'sets') {
    renderSetCards();
    renderSetDetails();
    previewLegoSet(currentLegoSet());
  } else {
    beginBuild();
    setBuildToken++;
    setSetProgress('');
    syncFieldSize();
    syncShapeControls();
    editor.refresh();
    renderPresets();
    buildPanel();
    refitPending = true;
    changed();
  }
  syncRoute(route);
}

$('lego-mode-piece').addEventListener('click', () => setLegoMode('piece'));
$('lego-mode-sets').addEventListener('click', () => setLegoMode('sets'));

// ---------- Схема дороги: состояние ----------
const layout = { pieces: [], selectedId: null, nextId: 1, undoStack: [] };
const LAYOUT_STORAGE_KEY = 'printable-bricks-layout-v1';
// Только сохраняемые данные детали: кадры и пути пересчитываются из скрипта.
function layoutData() {
  return layout.pieces.map(p => ({
    id: p.id, type: p.type, params: p.params, x: p.x, y: p.y, angle: p.angle,
  }));
}
function layoutSnapshot() {
  layout.undoStack.push(JSON.stringify(layoutData()));
  if (layout.undoStack.length > 25) layout.undoStack.shift();
}
function layoutSave() {
  try { localStorage.setItem(LAYOUT_STORAGE_KEY, JSON.stringify(layoutData())); } catch (error) { /* хранилище недоступно */ }
}
function layoutLoad() {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUT_STORAGE_KEY));
    if (Array.isArray(raw)) {
      layout.pieces = raw;
      // id сохранённых деталей могут быть больше 1 — продолжаем нумерацию после максимума
      layout.nextId = layout.pieces.reduce((max, p) => Math.max(max, Number(p.id) || 0), 0) + 1;
    }
  } catch (error) { /* повреждено — начинаем с пустой */ }
}
function layoutChanged() {
  layoutSave();
  refreshPieceConnectors();
  setLayoutStatus();
  layoutEditor.render();
}

// Проверка раскладки из ссылки: незнакомые типы и битые координаты отбрасываются.
function normalizeLayout(raw) {
  const model = models.railway;
  if (!model || !Array.isArray(raw)) return null;
  const types = new Set(model.parsed.trackTypes.map(t => String(t.value)));
  const pieces = [];
  for (const p of raw) {
    if (!p || typeof p !== 'object' || !types.has(String(p.type))) continue;
    if (![p.x, p.y, p.angle].every(v => typeof v === 'number' && Number.isFinite(v))) continue;
    const type = String(p.type);
    pieces.push({
      id: pieces.length + 1,
      type,
      params: validateRailwayParams(model.schema, { ...model.defaults, ...(p.params || {}), Track_Type: type }),
      x: p.x,
      y: p.y,
      angle: p.angle,
    });
  }
  return pieces.length ? pieces : null;
}

// Отложенная раскладка из ссылки (или ожидающая загрузки скрипта).
function applyPendingLayout() {
  if (!pendingLayoutRaw || !models.railway) return false;
  const pieces = normalizeLayout(pendingLayoutRaw);
  pendingLayoutRaw = null;
  if (!pieces) return false;
  layout.pieces = pieces;
  layout.nextId = pieces.length + 1;
  layoutSave();
  // Адрес обновит запуск страницы: ссылка #m= важнее и не должна замениться раньше времени.
  switchModel('railway', { route: false });
  setRailwayMode('layout', { route: false });
  for (const piece of layout.pieces) refreshPieceGeometry(piece);
  return true;
}

// ---------- Дампы раскладки ----------
// Дамп командных наборов зависит от параметров детали (длины, углы, типы кривых),
// поэтому считается на каждый уникальный вариант «тип+параметры»: скрипт с echo-дампом
// прогоняется через движок с -D подстановками значений пользователя. Пол разъёмов на
// геометрию не влияет — из defs он исключён, чтобы варианты, отличающиеся только полом,
// не плодили дампы. Дампы идут очередью на одном клиенте: render() отменяет предыдущий
// запуск, поэтому параллелить нельзя. Отдельный клиент (dumpClient) нужен, чтобы
// рендеры деталей (client) дамп не отменяли.
let layoutDumpTail = Promise.resolve();
const layoutGeomCache = new Map(); // defs-ключ варианта → Promise<{frames, paths}>

function runLayoutDump(defs) {
  const model = models.railway;
  const run = layoutDumpTail.then(() => new Promise((resolve, reject) => {
    dumpClient.render(scriptWithLayoutDump(model.source), defs, result => {
      try {
        if (!result.ok) throw new Error(result.message || 'движок вернул ошибку');
        resolve(parseLayoutDump(result.log));
      } catch (error) {
        reject(error);
      }
    });
  }));
  layoutDumpTail = run.then(() => {}, () => {});
  return run;
}

function ensurePieceGeometry(piece) {
  const model = models.railway;
  if (!model) return Promise.reject(new Error('Скрипт не загружен'));
  const defs = railwayDefs(piece.params, model.schema)
    .filter(def => !/_Connector_[A-H]=/.test(def)); // пол разъёма геометрию не меняет
  const key = defs.join('\n');
  if (!layoutGeomCache.has(key)) {
    const promise = runLayoutDump(defs).then(dump => ({
      width: dump.width,
      frames: buildConnectorFrames(dump, model.slotLetters, piece.type, piece.params),
      paths: buildPiecePaths(dump, piece.type, piece.params),
    })).catch(error => {
      layoutGeomCache.delete(key);
      throw error;
    });
    layoutGeomCache.set(key, promise);
  }
  return layoutGeomCache.get(key);
}

// Пересчитать кадры детали (с паузой — ползунки параметра меняют значение много раз подряд)
function refreshPieceGeometry(piece) {
  clearTimeout(piece.__geomTimer);
  piece.__geomTimer = setTimeout(() => {
    ensurePieceGeometry(piece).then(geom => {
      if (piece.frames === geom.frames && piece.paths === geom.paths) return;
      piece.width = geom.width;
      piece.frames = geom.frames;
      piece.paths = geom.paths;
      refreshPieceConnectors();
      setLayoutStatus();
      layoutEditor.render();
    }).catch(error => setNotice(`Не удалось разобрать форму «${piece.type}»: ${error.message}`));
  }, 100);
}

// ---------- Палитра деталей с превью ----------
// Превью строятся из того же STL, что печатается: движок прогоняет форму с параметрами
// по умолчанию, картинка кэшируется в localStorage (ключ — скрипт). Рендерим ЛЕНИВО:
// только карточки, которые реально видны на экране, по одной — иначе первый проход
// стоил бы 58 построений движком (~1–1,5 минуты CPU) сразу при открытии вкладки.
const thumbClient = new RenderClient(); // отдельный клиент: не отменяет рендеры деталей
const THUMB_KEY = 'printable-bricks-thumbs-v2';
const thumbCache = new Map(); // тип → data-URL
const thumbWanted = new Set(); // типы, для которых превью нужно (карточка в зоне видимости)
let thumbRunning = false;
let thumbJob = null;

function scriptSignature(text) {
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${(hash >>> 0).toString(36)}-${text.length}`;
}

function loadThumbCache(model) {
  if (!model) return;
  try {
    const raw = JSON.parse(localStorage.getItem(THUMB_KEY));
    if (raw && raw.signature === scriptSignature(model.source) && raw.items) {
      for (const [type, url] of Object.entries(raw.items)) thumbCache.set(type, url);
    }
  } catch (error) { /* повреждённый кэш — просто перегенерируем */ }
}

function saveThumbCache(model) {
  if (!model || !thumbCache.size) return;
  try {
    localStorage.setItem(THUMB_KEY, JSON.stringify({
      signature: scriptSignature(model.source),
      items: Object.fromEntries(thumbCache),
    }));
  } catch (error) { /* хранилище переполнено — превью останутся в памяти */ }
}

// Очередь: одна деталь за раз, между ними отдаём поток браузеру.
async function runThumbQueue() {
  if (thumbRunning) return;
  thumbRunning = true;
  const model = models.railway;
  while (thumbWanted.size && model && models.railway === model) {
    const type = thumbWanted.values().next().value;
    thumbWanted.delete(type);
    if (thumbCache.has(type)) continue;
    setPaletteProgress(true);
    try {
      const params = { ...model.defaults, Track_Type: type };
      const stl = await renderOnce(model.source, railwayDefs(params, model.schema), thumbClient);
      const url = stlPreview(stl, { color: model.color || '#f0d2a8' });
      if (url) {
        thumbCache.set(type, url);
        refreshPaletteImage(type);
      }
    } catch (error) { /* форма не построилась — карточка останется с заглушкой */ }
    await new Promise(resolve => setTimeout(resolve, 0));
  }
  thumbRunning = false;
  setPaletteProgress(false);
  saveThumbCache(model);
  thumbJob = Promise.resolve();
}

function requestThumb(type) {
  if (!type || thumbCache.has(type) || thumbWanted.has(type)) return;
  thumbWanted.add(type);
  thumbJob = thumbJob || runThumbQueue();
}

// Карточка просит превью, только когда попала в видимую область палитры.
const thumbObserver = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    thumbObserver.unobserve(entry.target);
    requestThumb(entry.target.dataset.thumbType);
  }
}, { rootMargin: '160px' });

function setPaletteProgress(active) {
  const el = $('palette-status');
  if (!el) return;
  el.hidden = !active;
  if (active) el.textContent = 'Готовлю превью видимых деталей…';
}

function refreshPaletteImage(type) {
  const url = thumbCache.get(type);
  if (!url) return;
  for (const img of document.querySelectorAll(`img[data-thumb-type="${type}"]`)) {
    img.src = url;
    img.parentElement.classList.remove('piece-card--pending');
  }
}

// Карточка палитры: картинка детали + короткое имя.
function pieceCard(option) {
  const code = String(option.value);
  const label = String(option.label);
  const name = label.replace(/\s*\([^)]*\)\s*$/, '');
  const card = document.createElement('button');
  card.type = 'button';
  card.className = 'piece-card';
  card.dataset.type = code;
  card.title = `${name} · ${code}`;
  card.setAttribute('aria-label', `Добавить деталь: ${name}`);
  const img = document.createElement('img');
  img.alt = '';
  img.dataset.thumbType = code;
  img.width = 84;
  img.height = 63;
  const url = thumbCache.get(code);
  if (url) img.src = url;
  else {
    card.classList.add('piece-card--pending');
    thumbObserver.observe(img); // превью попросим, когда карточка попадёт в кадр
  }
  const caption = document.createElement('span');
  caption.className = 'piece-card__name';
  caption.textContent = name;
  card.append(img, caption);
  return card;
}

let paletteModel = null;
function buildPalette(box, model, onPick, isActive) {
  const byCode = new Map(model.parsed.trackTypes.map(o => [String(o.value), o]));
  box.replaceChildren();
  for (const group of model.parsed.groups) {
    const codes = group.codes.filter(code => byCode.has(code));
    if (!codes.length) continue;
    const title = document.createElement('p');
    title.className = 'palette__group';
    title.textContent = group.label;
    box.append(title);
    const grid = document.createElement('div');
    grid.className = 'palette__grid';
    for (const code of codes) {
      const card = pieceCard(byCode.get(code));
      if (isActive && isActive(code)) card.classList.add('piece-card--active');
      card.addEventListener('click', () => onPick(code));
      grid.append(card);
    }
    box.append(grid);
  }
  paletteModel = model;
  // Превью запрашиваются наблюдателем по мере попадания карточек в кадр.
}

// ---------- Панель и статус режима схемы ----------
function buildLayoutPanel() {
  const model = models.railway;
  const palette = $('layout-palette');
  if (palette.dataset.built !== '1' || paletteModel !== model) {
    buildPalette(palette, model, type => addPieceToLayout(type));
    palette.dataset.built = '1';
  }
  const selected = layout.pieces.find(p => p.id === layout.selectedId);
  if (selected) {
    panel = createParamsPanel($('params'), {
      schema: model.schema,
      groupOrder: model.groups && model.groups.order,
      groupLabels: model.groups && model.groups.labels,
      get: key => selected.params[key],
      set: (key, value) => {
        selected.params[key] = value;
        refreshPieceGeometry(selected); // длина/угол меняют геометрию — пересчитать кадры
        layoutChanged();
      },
      isVisible: key => {
        if (key === 'Track_Type') return false;
        const entry = model.schema.find(p => p.key === key);
        if (!entry) return true;
        if (entry.kind === 'hidden') return false;
        if (!entry.types) return true;
        return entry.types.includes(String(selected.params.Track_Type));
      },
    });
  } else {
    panel = null;
    $('params').replaceChildren();
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = 'Выберите деталь на схеме — её параметры появятся здесь.';
    $('params').appendChild(hint);
  }
  syncLayoutActions();
}

// Кнопки, которым нужна выбранная деталь.
function syncLayoutActions() {
  const has = layout.selectedId !== null && layout.pieces.some(p => p.id === layout.selectedId);
  $('btn-layout-delete').disabled = !has;
  $('btn-layout-rotate-left').disabled = !has;
  $('btn-layout-rotate-right').disabled = !has;
}

function setLayoutStatus() {
  if (layout.pieces.some(p => !p.frames)) { $('status-line').textContent = 'Разбираю формы деталей…'; return; }
  const open = layoutOpenEnds();
  $('status-line').textContent = `Деталей: ${layout.pieces.length} · Открытых торцов: ${open.length}`;
  renderLayoutEnds(open);
}

// Панель под палитрой: сколько торцов свободно и где ближайшая пара для стыковки.
function renderLayoutEnds(open = layoutOpenEnds()) {
  const el = $('layout-ends');
  if (!layout.pieces.length) {
    el.textContent = '';
    el.hidden = true;
    return;
  }
  const males = open.filter(c => c.gender === 'Male').length;
  const parts = [`Свободных торцов: ${open.length} (штекеров ${males}, гнёзд ${open.length - males})`];
  let best = null;
  for (let i = 0; i < open.length; i++) {
    for (let j = i + 1; j < open.length; j++) {
      const a = open[i], b = open[j];
      if (a.pieceId === b.pieceId || a.gender === b.gender) continue;
      const d = Math.hypot(a.worldX - b.worldX, a.worldY - b.worldY);
      if (!best || d < best.d) best = { d, a, b };
    }
  }
  if (best) parts.push(`ближайший свободный торец другой детали — ${Math.round(best.d)} мм`);
  el.textContent = parts.join(' · ');
  el.hidden = false;
}

// Открытые торцы: не заняты другими деталями. Совместные торцы смотрят в
// противоположные стороны (разница углов 180°), поэтому проверяем именно это.
function layoutConnectorsAll() {
  const model = models.railway;
  const all = [];
  for (const piece of layout.pieces) {
    for (const c of piece.__conns || []) all.push(c);
  }
  return all;
}
function layoutOpenEnds() {
  const all = layoutConnectorsAll();
  const open = [];
  for (const c of all) {
    const mate = all.find(o => o.pieceId !== c.pieceId
      && Math.hypot(o.worldX - c.worldX, o.worldY - c.worldY) < 0.5
      && Math.abs(Math.abs(norm180(o.worldAngle - c.worldAngle)) - 180) < 1
      && o.gender !== c.gender);
    if (!mate) open.push(c);
  }
  return open;
}
function norm180(a) { a = ((a % 360) + 360) % 360; return a > 180 ? a - 360 : a; }

// ---------- Кнопки схемы ----------
// Свободное место на холсте: ближайшая ячейка сетки, где ещё нет детали.
function freeSpot() {
  for (let i = 0; i < 400; i++) {
    const x = 40 + (i % 10) * 70;
    const y = -40 - Math.floor(i / 10) * 70;
    if (!layout.pieces.some(p => Math.hypot(p.x - x, p.y - y) < 45)) return { x, y };
  }
  return { x: 40, y: -40 };
}

function addPieceToLayout(type) {
  const model = models.railway;
  if (!model || !type) return;
  layoutSnapshot();
  const spot = freeSpot();
  const piece = {
    id: layout.nextId++,
    type: String(type),
    params: { ...model.defaults, Track_Type: String(type) },
    x: spot.x,
    y: spot.y,
    angle: 0,
  };
  layout.pieces.push(piece);
  layout.selectedId = piece.id;
  buildLayoutPanel();
  layoutEditor.render();
  layoutChanged();
  refreshPieceGeometry(piece);
}
// Удаление выбранной детали — общая функция для кнопки и клавиши Delete/Backspace.
function deleteSelectedPiece() {
  if (layout.selectedId === null) return false;
  layoutSnapshot();
  layout.pieces = layout.pieces.filter(p => p.id !== layout.selectedId);
  layout.selectedId = null;
  buildLayoutPanel();
  layoutEditor.render();
  layoutChanged();
  return true;
}

function undoLayout() {
  if (!layout.undoStack.length) return false;
  layout.pieces = JSON.parse(layout.undoStack.pop());
  layout.selectedId = null;
  buildLayoutPanel();
  layoutEditor.render();
  layoutChanged();
  for (const piece of layout.pieces) refreshPieceGeometry(piece);
  return true;
}

$('btn-layout-delete').addEventListener('click', () => deleteSelectedPiece());
$('btn-layout-undo').addEventListener('click', () => undoLayout());
$('btn-layout-clear').addEventListener('click', () => {
  if (!layout.pieces.length) return;
  layoutSnapshot();
  layout.pieces = [];
  layout.selectedId = null;
  buildLayoutPanel();
  layoutEditor.render();
  layoutChanged();
});
// Горячие клавиши схемы: Delete/Backspace — удалить выбранную, Ctrl+Z — отменить,
// Esc — снять выбор. В полях ввода (длина, радиусы) клавиши не перехватываем.
window.addEventListener('keydown', event => {
  if (activeId !== 'railway' || railwayMode !== 'layout') return;
  const target = event.target;
  if (target && target.closest && target.closest('input, select, textarea, [contenteditable="true"]')) return;
  if (event.ctrlKey || event.metaKey) {
    if (!event.shiftKey && !event.altKey && event.key.toLowerCase() === 'z') {
      if (undoLayout()) event.preventDefault();
    }
    return;
  }
  if (event.altKey) return;
  if (event.key === 'Delete' || event.key === 'Backspace') {
    if (deleteSelectedPiece()) event.preventDefault();
  } else if (event.key === 'Escape' && layout.selectedId !== null) {
    layout.selectedId = null;
    buildLayoutPanel();
    layoutEditor.render();
    event.preventDefault();
  }
});
// Поворот выбранной детали на 15°: нужен для свободных (непристыкованных) деталей.
function rotateSelected(step) {
  const piece = layout.pieces.find(p => p.id === layout.selectedId);
  if (!piece) return;
  layoutSnapshot();
  piece.angle = ((piece.angle + step) % 360 + 360) % 360;
  layoutChanged();
}
$('btn-layout-rotate-left').addEventListener('click', () => rotateSelected(-15));
$('btn-layout-rotate-right').addEventListener('click', () => rotateSelected(15));
$('btn-layout-fit').addEventListener('click', () => layoutFit());
function layoutFit() {
  if (!layout.pieces.length) return;
  let minX = 1e9, minY = 1e9, maxX = -1e9, maxY = -1e9;
  for (const piece of layout.pieces) {
    const half = (piece.width || 40) / 2;
    for (const p of piece.paths || []) {
      const pts = p.kind === 'straight'
        ? [{ x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 }]
        : [{ x: p.cx + p.r, y: p.cy }, { x: p.cx - p.r, y: p.cy }, { x: p.cx, y: p.cy + p.r }, { x: p.cx, y: p.cy - p.r }];
      for (const pt of pts) {
        const w = rotP2(pt, piece.angle);
        const x = piece.x + w.x, y = piece.y + w.y;
        minX = Math.min(minX, x - half); maxX = Math.max(maxX, x + half);
        minY = Math.min(minY, y - half); maxY = Math.max(maxY, y + half);
      }
    }
  }
  if (minX > maxX) return;
  const pad = 30;
  const width = Math.max(maxX - minX + pad * 2, 120);
  const height = Math.max(maxY - minY + pad * 2, 120);
  const svg = $('layout-canvas');
  const aspect = svg.clientHeight ? svg.clientWidth / svg.clientHeight : 1.5;
  const vw = Math.max(width, height * aspect);
  const vh = vw / aspect;
  // Корень холста зеркален по Y, поэтому верхняя граница мира — это −vy.
  layoutEditor.setView({
    vx: (minX + maxX) / 2 - vw / 2,
    vy: -maxY - (vh - height) / 2,
    vw,
  });
}
function rotP2(p, aDeg) {
  const a = aDeg * Math.PI / 180;
  return { x: p.x * Math.cos(a) - p.y * Math.sin(a), y: p.x * Math.sin(a) + p.y * Math.cos(a) };
}
$('btn-change-script-2').addEventListener('click', () => $('railway-script-file').click());

// ---------- Экспорт дороги ----------
// Текстовый чек-лист деталей: что и в каком количестве печатать.
$('btn-layout-parts').addEventListener('click', () => {
  const model = models.railway;
  if (!model || !layout.pieces.length) return;
  const variants = new Map();
  for (const piece of layout.pieces) {
    const key = piece.type + '|' + JSON.stringify(piece.params);
    const entry = variants.get(key) || { piece, count: 0 };
    entry.count++;
    variants.set(key, entry);
  }
  const lines = [`Схема дороги: деталей ${layout.pieces.length}, вариантов ${variants.size}`, ''];
  for (const { piece, count } of variants.values()) {
    lines.push(`${railwayStatusLabel(piece.params)} — ${count} шт.`);
  }
  lines.push('', 'В слайсере разбейте STL дороги на части и разложите по столам.');
  saveText(lines.join('\n'), `BRIO_layout_${layout.pieces.length}дет.txt`);
});

// Кеш построенных вариантов деталей между экспортами/предпросмотром: тип+параметры → STL.
const layoutStlCache = new Map();

// Собирает один STL всей схемы: одинаковые варианты строятся один раз, тело
// вставляется столько раз, сколько таких деталей в раскладке.
async function buildLayoutStl(onProgress) {
  const model = models.railway;
  const variants = new Map(); // ключ → { piece, count }
  for (const piece of layout.pieces) {
    const key = piece.type + '|' + JSON.stringify(piece.params);
    const entry = variants.get(key) || { piece, count: 0 };
    entry.count++;
    variants.set(key, entry);
  }
  const total = variants.size;
  let done = 0;
  for (const [key, { piece }] of variants) {
    if (layoutStlCache.has(key)) continue;
    if (onProgress) onProgress(`Строю детали: ${done + 1} из ${total}…`);
    const defs = railwayDefs(piece.params, model.schema);
    layoutStlCache.set(key, await renderOnce(model.source, defs));
    done++;
  }
  const buffers = [];
  const placements = [];
  for (const piece of layout.pieces) {
    const key = piece.type + '|' + JSON.stringify(piece.params);
    buffers.push(layoutStlCache.get(key));
    placements.push({ x: piece.x, y: piece.y, angle: piece.angle });
  }
  return { merged: mergeStl(buffers, placements), total };
}

// Показать собранную дорогу в 3D. Строит детали (из кеша — сразу), переключает
// среднюю колонку на 3D; «К схеме» возвращает холст.
async function showLayoutPreview() {
  if (!layout.pieces.length) return;
  if (layout.pieces.some(piece => !piece.frames)) {
    setNotice('Подождите: формы деталей ещё разбираются.');
    return;
  }
  const preview = $('btn-layout-preview');
  const exportButton = $('btn-layout-stl');
  preview.disabled = true;
  exportButton.disabled = true;
  try {
    const { merged, total } = await buildLayoutStl(text => { $('status-line').textContent = text; });
    setLayoutPreview(true);
    viewer.resize(); // 3D-панель только что показана — пересчитать размер холста
    viewer.userMoved = false;
    viewer.setModel(merged);
    $('status-line').textContent = `Предпросмотр дороги: ${layout.pieces.length} деталей · ${total} вариантов`;
  } catch (error) {
    setLayoutPreview(false);
    setError(`Не удалось построить дорогу: ${error.message}`);
  }
  preview.disabled = false;
  exportButton.disabled = false;
}

// Переключение средней колонки в предпросмотр и обратно.
function setLayoutPreview(on) {
  if (layoutPreview === on) { applyMiddleColumn(); return; }
  layoutPreview = on;
  applyMiddleColumn();
  if (!on) {
    layoutEditor.refresh();
    setLayoutStatus();
  }
}

$('btn-layout-preview').addEventListener('click', () => showLayoutPreview());
$('btn-back-to-layout').addEventListener('click', () => setLayoutPreview(false));

$('btn-layout-stl').addEventListener('click', async () => {
  const model = models.railway;
  if (!model || !layout.pieces.length) return;
  const button = $('btn-layout-stl');
  button.disabled = true;
  const progress = $('layout-progress');
  progress.hidden = false;
  try {
    const { merged, total } = await buildLayoutStl(text => { progress.textContent = text; });
    saveStl(merged, `BRIO_layout_${layout.pieces.length}дет.stl`);
    progress.hidden = true;
    // Сразу показать дорогу в 3D: в режиме схемы иначе результат не видно.
    setLayoutPreview(true);
    viewer.resize();
    viewer.userMoved = false;
    viewer.setModel(merged);
    setNotice(`Готово: ${layout.pieces.length} деталей, ${total} уникальных вариантов — STL скачан.`);
  } catch (error) {
    progress.hidden = true;
    setError(`Не удалось построить дорогу: ${error.message}`);
  }
  button.disabled = false;
});

function renderOnce(source, defs, renderClient = client) {
  return new Promise((resolve, reject) => {
    renderClient.render(source, defs, result => {
      if (result.ok) resolve(result.stl);
      else reject(new Error(result.message || 'движок вернул ошибку'));
    });
  });
}

// ---------- Сеточные модели: размер поля и преобразования сетки ----------
function activeGridModel() {
  const model = activeModel();
  return model && model.needsGrid ? model : null;
}
function syncFieldSize() {
  const model = activeGridModel();
  if (!model) return;
  const grid = model.state.grid;
  const max = model.maxGrid || 20;
  $('grid-width').max = String(max);
  $('grid-depth').max = String(max);
  $('grid-width').value = gridWidth(grid);
  $('grid-depth').value = gridHeight(grid);
}
function transformGrid(transform) {
  const model = activeGridModel();
  if (!model) return;
  model.state.grid = transform(model.state.grid);
  syncFieldSize();
  editor.refresh();
  refitPending = true;
  changed();
}
function resizeField() {
  const model = activeGridModel();
  if (!model) return;
  const max = model.maxGrid || 20;
  const clamp = (id, fallback) => Math.min(max, Math.max(1, Math.round(Number($(id).value) || fallback)));
  const width = clamp('grid-width', gridWidth(model.state.grid));
  const depth = clamp('grid-depth', gridHeight(model.state.grid));
  model.state.grid = resizeGrid(model.state.grid, width, depth, max);
  model.enforcePart?.(model.state); // шасси/переходник/основание — только полный прямоугольник
  transformGrid(grid => grid);
  syncShapeControls(); // подсказка с новыми размерами в миллиметрах
}
$('grid-width').addEventListener('change', resizeField);
$('grid-depth').addEventListener('change', resizeField);

const fillAll = value => grid => grid.map(row => row.map(() => value));
$('btn-fill').addEventListener('click', () => transformGrid(fillAll(1)));
$('btn-clear').addEventListener('click', () => transformGrid(fillAll(0)));
$('btn-rotate').addEventListener('click', () => transformGrid(rotateCW));
$('btn-mirror-x').addEventListener('click', () => transformGrid(mirrorX));
$('btn-mirror-y').addEventListener('click', () => transformGrid(mirrorY));

// ---------- Кнопки просмотра ----------
$('btn-fit').addEventListener('click', () => viewer.frame());
$('btn-view-iso').addEventListener('click', () => viewer.setView('iso'));
$('btn-view-top').addEventListener('click', () => viewer.setView('top'));
$('btn-view-front').addEventListener('click', () => viewer.setView('front'));
$('btn-view-bottom').addEventListener('click', () => viewer.setView('bottom'));
$('btn-view-skeleton').addEventListener('click', event => {
  const button = event.currentTarget;
  const on = viewer.toggleSkeleton();
  button.classList.toggle('button--active', on);
  button.setAttribute('aria-pressed', String(on));
});

// ---------- Вкладки ----------
$('tab-blocks').addEventListener('click', () => switchModel('blocks'));
$('tab-lego').addEventListener('click', () => switchModel('lego'));
$('tab-railway').addEventListener('click', () => switchModel('railway'));

// ---------- Загрузка скрипта ж/д ----------
function installRailwayScript(script) {
  const model = createRailwayModel(script);
  models.railway = model;
  model.state = loadModelState(model) || model.initialState();
  // команды нового скрипта другие — кеш геометрии схемы больше не годится
  layoutGeomCache.clear();
  layoutStlCache.clear();
  thumbCache.clear();
  thumbWanted.clear();
  thumbJob = null;
  $('layout-palette').dataset.built = '';
  loadThumbCache(model);
  for (const piece of layout.pieces) { delete piece.frames; delete piece.paths; }
  refreshPieceConnectors();
  railwayScript = script;
  try {
    localStorage.setItem(SCRIPT_KEY, script);
  } catch (error) {
    // хранилище переполнено — скрипт не сохранится между сессиями, но сейчас работает
  }
  switchModel('railway', { route: false, fresh: true });
  changed(); // построить деталь из нового скрипта (switchModel для ж/д построение не запускает)
  if (pendingLayoutRaw) {
    applyPendingLayout(); // ссылка содержала раскладку, а скрипт загрузили только сейчас
  }
  syncRoute('push');
  return model;
}
$('btn-load-script').addEventListener('click', () => $('railway-script-file').click());
$('btn-change-script').addEventListener('click', () => $('railway-script-file').click());
$('railway-script-file').addEventListener('change', async event => {
  const file = event.target.files && event.target.files[0];
  event.target.value = ''; // чтобы можно было выбрать тот же файл повторно
  if (!file) return;
  let script;
  try {
    script = await file.text();
  } catch (error) {
    setError('Не удалось прочитать файл скрипта.');
    return;
  }
  let model;
  try {
    model = installRailwayScript(script);
  } catch (error) {
    setError(`Скрипт не подошёл: ${error.message}`);
    return;
  }
  setNotice(`Скрипт загружен: ${model.parsed.trackTypes.length} типов деталей.`);
});

// ---------- Сброс ----------
$('btn-reset-params').addEventListener('click', () => {
  const model = activeModel();
  if (!model) return;
  // Тип детали не сбрасываем: на «Колесе» кнопка должна вернуть размеры колеса, а не увести на блок.
  const keepPart = model.state.params.part;
  model.state.params = { ...model.defaults };
  if (keepPart !== undefined) model.state.params.part = keepPart;
  model.enforcePart?.(model.state);
  buildPanel(); // у блоков от типа детали зависит набор параметров
  if (model.needsGrid) { syncFieldSize(); syncShapeControls(); editor.refresh(); renderPresets(); }
  if (model.id === 'railway') syncRailwayTypeSelect();
  refitPending = true;
  changed();
});
$('btn-reset-all').addEventListener('click', () => {
  const model = activeModel();
  if (!model) return;
  if (!window.confirm('Вернуть форму и настройки к исходным? Текущая фигура будет потеряна.')) return;
  if (activeId === 'lego' && legoMode === 'sets') setLegoMode('piece');
  model.state = model.initialState();
  model.enforcePart?.(model.state);
  buildPanel();
  if (model.needsGrid) { syncFieldSize(); syncShapeControls(); editor.refresh(); renderPresets(); }
  if (model.id === 'railway') syncRailwayTypeSelect();
  refitPending = true;
  changed();
});

// ---------- Скачивание ----------
// STL — это ровно та модель, что показана в 3D: строить её заново не нужно.
$('btn-export-stl').addEventListener('click', () => {
  if (!lastGood || lastGood.version !== version) return;
  saveStl(lastGood.stl, `${lastGood.code}.stl`);
});
// SCAD — копия скрипта с записанными в него текущими значениями: открывается в настольном OpenSCAD.
$('btn-export-scad').addEventListener('click', () => {
  const model = activeModel();
  if (!model) return;
  if (model.needsGrid) {
    const grid = trimGrid(model.state.grid);
    const needGrid = usesGrid(model);
    if (needGrid && !grid) return;
    // ВАЖНО: use_cell_map и cell_map (или cells_x/cells_y) стоят ПОСЛЕ ...state.params:
    // в state.params лежит маска по умолчанию из скрипта, её нельзя оставлять в готовом файле.
    const values = model.exportValues
      ? model.exportValues(model.state, grid)
      : { ...model.state.params, use_cell_map: true, cell_map: grid };
    saveText(bakeScad(model.source, values), `${model.code(model.state, grid)}.scad`);
  } else {
    saveText(bakeScad(model.source, model.state.params), `${model.code(model.state)}.scad`);
  }
});

// ---------- Ссылка на фигуру ----------
$('btn-share').hidden = false;
$('btn-share').addEventListener('click', async () => {
  const model = activeModel();
  if (!model) return;
  let payload;
  if (railwayMode === 'layout' && model.id === 'railway' && layout.pieces.length) {
    // В режиме схемы ссылка несёт всю раскладку: тип, положение и только изменённые
    // относительно значений по умолчанию параметры (иначе ссылка вырастает в килобайты).
    const defaults = model.defaults;
    payload = {
      model: 'railway',
      layout: layout.pieces.map(p => {
        const params = {};
        for (const [key, value] of Object.entries(p.params)) {
          if (defaults[key] !== value) params[key] = value;
        }
        return { type: p.type, params, x: +p.x.toFixed(2), y: +p.y.toFixed(2), angle: +p.angle.toFixed(2) };
      }),
    };
  } else {
    payload = { model: model.id, params: model.state.params };
    if (model.needsGrid) payload.grid = model.state.grid;
  }
  const url = `${location.origin}${location.pathname}${HASH_PREFIX}${encodeShare(payload)}`;
  try {
    await navigator.clipboard.writeText(url);
    $('btn-share').textContent = 'Ссылка скопирована';
  } catch (error) {
    window.prompt('Скопируйте ссылку вручную:', url); // буфер обмена недоступен
  }
  setTimeout(() => { $('btn-share').textContent = 'Скопировать ссылку на фигуру'; }, 2000);
});

// ---------- Запуск ----------
mountBuildStamp(); // время подставлено Vite при сборке
layoutLoad();
loadThumbCache(models.railway); // превью деталей из прошлой сессии
syncFieldSize();
editor.refresh();
switchModel(activeId, { route: false, fresh: true });
applyPendingLayout(); // раскладка из ссылки #m= важнее сохранённой
syncRoute('replace'); // канонический адрес; ссылка #m= уже применена к состоянию
window.addEventListener('popstate', applyRouteFromLocation);
window.addEventListener('hashchange', applyRouteFromLocation); // ручная правка хэша

// Отладочный интерфейс для автоматических проверок. На работу страницы не влияет.
window.__mb = {
  get state() { const model = activeModel(); return model ? model.state : null; },
  get model() { return activeModel(); },
  get models() { return models; },
  get defaults() { return models.blocks.defaults; },
  viewer,
  renderNow,
  get lastGood() { return lastGood; },
  get layout() { return layout; },
  layoutEditor,
  layoutFit,
  get editing() { return { id: activeId, legoMode, railwayMode, selectedSetId }; },
  get route() { return location.hash; },
  defs: () => {
    const model = activeModel();
    if (!model) return [];
    const grid = model.needsGrid ? trimGrid(model.state.grid) : null;
    return model.defs(model.state, grid);
  },
  // Отладочная установка скрипта ж/д (тот же путь, что у кнопки загрузки): true или текст ошибки
  loadRailwayScript: script => {
    try {
      const model = installRailwayScript(script);
      setNotice(`Скрипт загружен: ${model.parsed.trackTypes.length} типов деталей.`);
      return true;
    } catch (error) {
      return String(error.message);
    }
  },
};
