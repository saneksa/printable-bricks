// СБОРКА СТРАНИЦЫ: вкладки моделей («Блоки», «Железная дорога»), состояние каждой модели,
// редактор формы, панель параметров, построение модели и строка статуса.
//
// Модели описаны в models.js и имеют общий контракт: состояние, схема параметров, defs
// для движка, имя файла, строка статуса, пресеты. Общая логика ниже не знает деталей
// конкретной модели — добавление новой модели не требует её правки.
import {
  cloneGrid, trimGrid, countCells, gridWidth, gridHeight, rotateCW, mirrorX, mirrorY, resizeGrid,
} from './js/grid.js';
import { bakeScad, compatWarnings } from './js/scad-params.js';
import { analyzeStl } from './js/stl-utils.js';
import { saveStl, saveText } from './js/download.js';
import { RenderClient } from './js/render-client.js';
import { Viewer } from './js/viewer.js';
import { createEditor } from './js/editor.js';
import { createParamsPanel } from './js/params-ui.js';
import { validateRailwayParams } from './js/railway-params.js';
import { createBlocksModel, createLegoModel, createRailwayModel } from './models.js';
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
models.lego = createLegoModel(legoSource);
models.lego.state = loadModelState(models.lego) || models.lego.initialState();

let activeId = 'blocks';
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
try {
  if (location.hash.startsWith(HASH_PREFIX)) {
    const payload = decodeShare(location.hash.slice(HASH_PREFIX.length));
    const model = payload && models[payload.model];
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
if (!restoredFromLink) {
  try {
    const saved = localStorage.getItem(MODEL_KEY);
    if (saved && (models[saved] || saved === 'railway')) activeId = saved;
  } catch (error) { /* хранилище недоступно */ }
}

// ---------- Объекты интерфейса ----------
const client = new RenderClient();
const viewer = new Viewer($('view'));
const getTool = () => Number(document.querySelector('input[name="tool"]:checked').value);
const editor = createEditor($('editor'), {
  getGrid: () => {
    const model = activeModel();
    return model && model.needsGrid ? model.state.grid : models.blocks.state.grid;
  },
  getTool,
  onChange: () => changed(),
});
let panel = null; // панель параметров пересоздаётся при переключении модели

let version = 0;         // номер текущего состояния; результат устаревшего построения игнорируется
let refitPending = true; // перекадрировать камеру после следующего построения
let timer = null;
let lastGood = null;     // { version, stl, code } — последняя УСПЕШНАЯ модель и состояние, которому она соответствует

function activeModel() {
  return models[activeId];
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
    setNotice('Скрипт железной дороги не загружен — выберите файл .scad в панели слева.');
    return;
  }
  const st = model.state;
  let grid = null;
  let defs;
  if (model.needsGrid) {
    grid = trimGrid(st.grid);
    if (!grid) { setNotice('Нарисуйте хотя бы одну ячейку.'); return; }
  }
  try {
    defs = model.defs(st, grid);
  } catch (error) {
    setNotice(error.message);
    return;
  }
  $('spinner').hidden = false;
  const builtVersion = version;
  const refit = refitPending;
  refitPending = false;
  client.render(model.source, defs, result => {
    $('spinner').hidden = true;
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
  const noShape = !model || (model.needsGrid && countCells(trimGrid(model.state.grid)) === 0);
  $('btn-export-scad').disabled = noShape;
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
    schema: model.schema,
    groupOrder: model.groups && model.groups.order,
    groupLabels: model.groups && model.groups.labels,
    get: key => model.state.params[key],
    set: (key, value) => {
      model.state.params[key] = value;
      if (key === 'Track_Type') { syncRailwayTypeSelect(); panel.refresh(); } // видимость параметров типа
      changed();
    },
    isVisible: key => {
      if (key === 'Track_Type') return false; // выбор типа — большой список слева, в панели он лишний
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
  if (model.needsGrid) {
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

// ---------- Выпадающий список типов ж/д ----------
function buildRailwayTypeSelect(model) {
  const select = $('railway-type');
  select.replaceChildren();
  const byCode = new Map(model.parsed.trackTypes.map(o => [String(o.value), o]));
  for (const group of model.parsed.groups) {
    const og = document.createElement('optgroup');
    og.label = group.label;
    for (const code of group.codes) {
      const option = byCode.get(code);
      if (!option) continue;
      const el = document.createElement('option');
      el.value = String(option.value);
      el.textContent = option.label;
      og.append(el);
    }
    select.append(og);
  }
  select.value = String(model.state.params.Track_Type);
  select.onchange = () => {
    model.state.params.Track_Type = select.value;
    panel.refresh();
    changed();
  };
}
function syncRailwayTypeSelect() {
  const model = activeModel();
  if (model && model.id === 'railway') $('railway-type').value = String(model.state.params.Track_Type);
}

// ---------- Переключение вкладок ----------
function switchModel(id) {
  if (id !== 'railway' && !models[id]) return;
  activeId = id;
  const model = activeModel();
  for (const tabId of ['blocks', 'lego', 'railway']) {
    $(`tab-${tabId}`).classList.toggle('tab--active', id === tabId);
  }
  // Редактор сетки общий для всех сеточных моделей (Блоки, Lego)
  $('blocks-controls').hidden = !(model && model.needsGrid);
  $('railway-controls').hidden = id !== 'railway';
  $('railway-upload').hidden = !!models.railway;
  $('railway-setup').hidden = !models.railway;
  viewer.setBodyColor(model && model.color);
  viewer.setGridVisible(!!(model && model.needsGrid));
  if (model && model.needsGrid) viewer.setGridPitch(model.gridPitch);
  renderPresets();
  buildPanel();
  if (model) {
    if (model.needsGrid) { syncFieldSize(); editor.refresh(); }
    if (id === 'railway') buildRailwayTypeSelect(model);
  }
  changed();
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
  const clamp = (id, fallback) => Math.min(20, Math.max(1, Math.round(Number($(id).value) || fallback)));
  const width = clamp('grid-width', gridWidth(model.state.grid));
  const depth = clamp('grid-depth', gridHeight(model.state.grid));
  model.state.grid = resizeGrid(model.state.grid, width, depth);
  transformGrid(grid => grid);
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

// ---------- Вкладки ----------
$('tab-blocks').addEventListener('click', () => switchModel('blocks'));
$('tab-lego').addEventListener('click', () => switchModel('lego'));
$('tab-railway').addEventListener('click', () => switchModel('railway'));

// ---------- Загрузка скрипта ж/д ----------
function installRailwayScript(script) {
  const model = createRailwayModel(script);
  models.railway = model;
  model.state = loadModelState(model) || model.initialState();
  railwayScript = script;
  try {
    localStorage.setItem(SCRIPT_KEY, script);
  } catch (error) {
    // хранилище переполнено — скрипт не сохранится между сессиями, но сейчас работает
  }
  switchModel('railway');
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
  model.state.params = { ...model.defaults };
  panel.refresh();
  if (model.id === 'railway') syncRailwayTypeSelect();
  changed();
});
$('btn-reset-all').addEventListener('click', () => {
  const model = activeModel();
  if (!model) return;
  if (!window.confirm('Вернуть форму и настройки к исходным? Текущая фигура будет потеряна.')) return;
  model.state = model.initialState();
  panel.refresh();
  if (model.needsGrid) { syncFieldSize(); editor.refresh(); }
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
    if (!grid) return;
    // ВАЖНО: use_cell_map и cell_map стоят ПОСЛЕ ...state.params. Иначе их перезаписали бы значения
    // из state.params, а там лежит маска по умолчанию из скрипта.
    saveText(bakeScad(model.source, { ...model.state.params, use_cell_map: true, cell_map: grid }), `${model.code(model.state, grid)}.scad`);
  } else {
    saveText(bakeScad(model.source, model.state.params), `${model.code(model.state)}.scad`);
  }
});

// ---------- Ссылка на фигуру ----------
$('btn-share').hidden = false;
$('btn-share').addEventListener('click', async () => {
  const model = activeModel();
  if (!model) return;
  const payload = { model: model.id, params: model.state.params };
  if (model.needsGrid) payload.grid = model.state.grid;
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
syncFieldSize();
editor.refresh();
switchModel(activeId);

// Отладочный интерфейс для автоматических проверок. На работу страницы не влияет.
window.__mb = {
  get state() { const model = activeModel(); return model ? model.state : null; },
  get model() { return activeModel(); },
  get models() { return models; },
  get defaults() { return models.blocks.defaults; },
  viewer,
  renderNow,
  get lastGood() { return lastGood; },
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
