// СБОРКА СТРАНИЦЫ: состояние, редактор формы, панель параметров, построение модели и строка статуса.
//
// Перенос статического сайта (site\js\app.js) на Vite: скрипт модели импортируется как строка,
// оформление подключается здесь же, воркер создаётся по канонической схеме Vite (render-client.js).
import { PRESETS } from './js/presets.js';
import {
  cloneGrid, trimGrid, countCells, countIslands, shapeCode, shapeLabel,
  gridWidth, gridHeight, rotateCW, mirrorX, mirrorY, resizeGrid,
} from './js/grid.js';
import { parseScadDefaults, buildDefs, compatWarnings, bakeScad, PARAM_SCHEMA } from './js/scad-params.js';
import { analyzeStl, plaGrams, formatNumber, fitsPrinter } from './js/stl-utils.js';
import { saveStl, saveText } from './js/download.js';
import { RenderClient } from './js/render-client.js';
import { Viewer } from './js/viewer.js';
import { createEditor } from './js/editor.js';
import { createParamsPanel } from './js/params-ui.js';
import scadSource from './scad/MegaBloks_parametric.scad?raw';
import './styles.css';

const $ = id => document.getElementById(id);

// ---------- Исходные данные ----------
// Скрипт импортируется как строка; значения по умолчанию читаются из него самого.
const source = scadSource;
const defaults = parseScadDefaults(source);

// ---------- Состояние ----------
// grid[y][x]: 0 — пусто, 1 — ячейка с шипом, 2 — ячейка без шипа; y = 0 — передний (нижний) ряд.
// params — значения скалярных параметров скрипта (список — PARAM_SCHEMA в scad-params.js).
const state = { grid: cloneGrid(PRESETS[0].grid()), params: { ...defaults } }; // PRESETS[0] — блок 1×1

// ---------- Сохранение в браузере ----------
// Состояние сохраняется в localStorage после каждого изменения и восстанавливается при следующем открытии.
const STORAGE_KEY = 'printable-bricks-v1';
// Проверяет сохранённые данные и применяет их. При чём угодно странном возвращает false и ничего не меняет.
function applySaved(saved) {
  try {
    if (!saved || !Array.isArray(saved.grid) || saved.grid.length === 0) return false;
    const cols = saved.grid[0].length;
    if (saved.grid.length > 20 || cols < 1 || cols > 20) return false;
    if (!saved.grid.every(row => row.length === cols && row.every(v => v === 0 || v === 1 || v === 2))) return false;
    const params = { ...defaults };
    for (const p of PARAM_SCHEMA) {
      const value = saved.params && saved.params[p.key];
      if (typeof value !== 'number' || !Number.isFinite(value)) return false;
      params[p.key] = value;
    }
    state.grid = cloneGrid(saved.grid);
    state.params = params;
    return true;
  } catch (error) {
    return false;
  }
}
function loadSaved() {
  try {
    return applySaved(JSON.parse(localStorage.getItem(STORAGE_KEY)));
  } catch (error) {
    return false; // хранилище недоступно или данные повреждены — начинаем с исходной фигуры
  }
}
function saveState() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ grid: state.grid, params: state.params }));
  } catch (error) {
    // хранилище недоступно или переполнено — работе страницы это не мешает
  }
}
// ---------- Ссылка на фигуру ----------
// Состояние упаковывается в адрес после #m= (base64 в URL-безопасном алфавите).
const HASH_PREFIX = '#m=';
function encodeState() {
  const bytes = new TextEncoder().encode(JSON.stringify({ grid: state.grid, params: state.params }));
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function decodeState(text) {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, ch => ch.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}
// Ссылка важнее сохранения: открыв ссылку, нужно показать фигуру из неё.
let restoredFromLink = false;
try {
  restoredFromLink = location.hash.startsWith(HASH_PREFIX)
    && applySaved(decodeState(location.hash.slice(HASH_PREFIX.length)));
} catch (error) {
  restoredFromLink = false;
}
if (!restoredFromLink) loadSaved();

// ---------- Объекты интерфейса ----------
const client = new RenderClient();
const viewer = new Viewer($('view'));
const getTool = () => Number(document.querySelector('input[name="tool"]:checked').value);
const editor = createEditor($('editor'), { getGrid: () => state.grid, getTool, onChange: () => changed() });
const panel = createParamsPanel($('params'), {
  get: key => state.params[key],
  set: (key, value) => { state.params[key] = value; changed(); },
});

let version = 0;         // номер текущего состояния; результат устаревшего построения игнорируется
let refitPending = true; // перекадрировать камеру после следующего построения
let timer = null;
let lastGood = null;     // { version, stl, info, code } — последняя УСПЕШНАЯ модель и состояние, которому она соответствует

// Любое изменение состояния: запомнить номер версии и запланировать построение (с паузой, чтобы не строить на каждом пикселе движения ползунка).
function changed() {
  saveState();
  version++;
  syncPresets();
  clearTimeout(timer);
  timer = setTimeout(renderNow, 150);
}

function renderNow() {
  const grid = trimGrid(state.grid);
  if (!grid) { setNotice('Нарисуйте хотя бы одну ячейку.'); return; }
  let defs;
  try {
    defs = buildDefs(state, grid);
  } catch (error) {
    setNotice(error.message);
    return;
  }
  $('spinner').hidden = false;
  const builtVersion = version;
  const refit = refitPending;
  refitPending = false;
  client.render(source, defs, result => {
    $('spinner').hidden = true;
    if (!result.ok) {
      if (result.fatal) setEngineError(result.message);
      else setError(result.message);
      return;
    }
    if (refit) viewer.userMoved = false; // форма задана заново (пресет, поворот…) — показать её целиком
    viewer.setModel(result.stl);
    const info = analyzeStl(result.stl);
    lastGood = { version: builtVersion, stl: result.stl, info, code: shapeCode(grid) };

    const notes = [];
    if (countIslands(grid) > 1) notes.push(`Фигура распадается на ${countIslands(grid)} отдельных детали — они выйдут одним STL, но это разные предметы.`);
    if (!fitsPrinter(info.size)) notes.push('Деталь не поместится на стол 220×220 мм — проверьте размеры своего принтера.');
    notes.push(...compatWarnings(state.params, defaults));
    setStatus(
      `<b>${shapeLabel(grid)}</b> · ячеек: ${countCells(grid)} · ${info.size.map(v => formatNumber(v)).join(' × ')} мм · `
      + `объём ${formatNumber(info.volume / 1000, 2)} см³ · ≈ ${formatNumber(plaGrams(info.volume), 0)} г PLA · `
      + `построено за ${formatNumber(result.totalMs / 1000, 2)} с`,
      notes,
    );
  });
}

// Кнопки скачивания. STL отдаётся только для модели, соответствующей ТЕКУЩЕМУ состоянию;
// SCAD — для любой непустой фигуры (движок его не строит).
function syncExport() {
  $('btn-export-stl').disabled = !lastGood || lastGood.version !== version;
  $('btn-export-scad').disabled = countCells(state.grid) === 0;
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
    + 'Обновите страницу (F5). Если не поможет: запускайте сайт через start.bat или командой '
    + 'node tools\\serve.mjs, а не двойным щелчком по index.html, и проверьте, что файлы '
    + 'vendor\\openscad\\openscad.js и openscad.wasm на месте.',
  );
  // Строка статуса тоже не должна отправлять пользователя крутить настройки.
  $('status-line').textContent = 'Модель не построена: не запустился движок. Что делать — в красном сообщении выше.';
}

// Подсветить тот пресет, чья форма в точности совпадает с текущей. Пустые ряды и столбцы по краям не считаются.
function syncPresets() {
  const current = JSON.stringify(trimGrid(state.grid));
  for (const button of $('presets').children) {
    const preset = PRESETS.find(p => p.id === button.dataset.id);
    button.classList.toggle('preset--active', JSON.stringify(trimGrid(preset.grid())) === current);
  }
}

// ---------- Пресеты ----------
function syncFieldSize() {
  $('grid-width').value = gridWidth(state.grid);
  $('grid-depth').value = gridHeight(state.grid);
}
// Кнопки преобразования меняют сетку целиком: перерисовать поле и перекадрировать камеру.
function transformGrid(transform) {
  state.grid = transform(state.grid);
  syncFieldSize();
  editor.refresh();
  refitPending = true;
  changed();
}
$('presets').replaceChildren(...PRESETS.map(preset => {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'preset';
  button.dataset.id = preset.id;
  button.textContent = preset.label;
  button.title = preset.title;
  button.addEventListener('click', () => transformGrid(() => cloneGrid(preset.grid())));
  return button;
}));

// ---------- Размер поля ----------
// Меняется по событию change (число введено целиком); содержимое остаётся у левого нижнего угла.
function resizeField() {
  const clamp = (id, fallback) => Math.min(20, Math.max(1, Math.round(Number($(id).value) || fallback)));
  const width = clamp('grid-width', gridWidth(state.grid));
  const depth = clamp('grid-depth', gridHeight(state.grid));
  state.grid = resizeGrid(state.grid, width, depth);
  transformGrid(grid => grid);
}
$('grid-width').addEventListener('change', resizeField);
$('grid-depth').addEventListener('change', resizeField);

// ---------- Кнопки ----------
const fillAll = value => grid => grid.map(row => row.map(() => value));
$('btn-fill').addEventListener('click', () => transformGrid(fillAll(1)));
$('btn-clear').addEventListener('click', () => transformGrid(fillAll(0)));
$('btn-rotate').addEventListener('click', () => transformGrid(rotateCW));
$('btn-mirror-x').addEventListener('click', () => transformGrid(mirrorX));
$('btn-mirror-y').addEventListener('click', () => transformGrid(mirrorY));
$('btn-fit').addEventListener('click', () => viewer.frame());

// ---------- Запуск ----------
syncFieldSize();
editor.refresh();
changed();

// ---------- Скачивание ----------
// STL — это ровно та модель, что показана в 3D: строить её заново не нужно.
$('btn-export-stl').addEventListener('click', () => {
  if (!lastGood || lastGood.version !== version) return;
  saveStl(lastGood.stl, `MegaBloks_${lastGood.code}.stl`);
});
// SCAD — копия скрипта с записанными в него текущими значениями: открывается в настольном OpenSCAD.
$('btn-export-scad').addEventListener('click', () => {
  const grid = trimGrid(state.grid);
  if (!grid) return;
  // ВАЖНО: use_cell_map и cell_map стоят ПОСЛЕ ...state.params. Иначе их перезаписали бы значения
  // из state.params, а там лежит маска по умолчанию из скрипта.
  const scad = bakeScad(source, { ...state.params, use_cell_map: true, cell_map: grid });
  saveText(scad, `MegaBloks_${shapeCode(grid)}.scad`);
});

// ---------- Сброс ----------
// «Сбросить настройки»: только параметры, форма не меняется.
$('btn-reset-params').addEventListener('click', () => {
  state.params = { ...defaults };
  panel.refresh(); // поля панели читают значения через get() — их достаточно перерисовать
  changed();
});
// «Начать заново»: параметры и форма (блок 1×1). Спрашиваем подтверждение: нарисованное будет потеряно.
$('btn-reset-all').addEventListener('click', () => {
  if (!window.confirm('Вернуть форму и настройки к исходным? Текущая фигура будет потеряна.')) return;
  state.params = { ...defaults };
  panel.refresh();
  transformGrid(() => cloneGrid(PRESETS[0].grid()));
});

$('btn-share').hidden = false;
$('btn-share').addEventListener('click', async () => {
  const url = `${location.origin}${location.pathname}${HASH_PREFIX}${encodeState()}`;
  try {
    await navigator.clipboard.writeText(url);
    $('btn-share').textContent = 'Ссылка скопирована';
  } catch (error) {
    window.prompt('Скопируйте ссылку вручную:', url); // буфер обмена недоступен
  }
  setTimeout(() => { $('btn-share').textContent = 'Скопировать ссылку на фигуру'; }, 2000);
});

// Отладочный интерфейс для автоматических проверок (PLAN_SITE.md, этап 10). На работу страницы не влияет.
window.__mb = {
  state,
  viewer,
  defaults,
  renderNow,
  get lastGood() { return lastGood; },
  defs: () => buildDefs(state, trimGrid(state.grid)),
};
