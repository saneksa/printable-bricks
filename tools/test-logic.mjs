// Автотест логики сайта в Node (без браузера): модули js/*.js и сквозная проверка через движок OpenSCAD WASM.
// Запуск из папки сайта:   node tools/test-logic.mjs
// Ожидаемый результат:    последняя строка «ALL CHECKS PASSED», код завершения 0.
import { fileURLToPath, pathToFileURL } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';

const siteDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const jsDir = path.join(siteDir, 'src', 'js');
const engineDir = path.join(siteDir, 'public', 'vendor', 'openscad');
const scadPath = path.join(siteDir, 'src', 'scad', 'MegaBloks_parametric.scad');
const imp = f => import(pathToFileURL(path.join(jsDir, f)).href);

const grid = await imp('grid.js');
const { PRESETS } = await imp('presets.js');
const sp = await imp('scad-params.js');
const rp = await imp('railway-params.js');
const routing = await imp('routing.js');
const { analyzeStl, plaGrams, fitsPrinter, formatNumber } = await imp('stl-utils.js');

let failed = 0;
const check = (name, ok, extra = '') => {
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${extra ? ' — ' + extra : ''}`);
  if (!ok) failed++;
};
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const throws = fn => { try { fn(); return false; } catch (e) { return true; } };

const src = fs.readFileSync(scadPath, 'utf8');

// ---------- scad-params: значения по умолчанию читаются из скрипта ----------
const defaults = sp.parseScadDefaults(src);
check('defaults: cells_x=2 cells_y=1 use_cell_map=false', defaults.cells_x === 2 && defaults.cells_y === 1 && defaults.use_cell_map === false);
check('defaults: cell_map — L-образная маска из скрипта', eq(defaults.cell_map, [[1, 0], [1, 0], [1, 1]]));
check('defaults: тип детали block и новые размеры читаются из скрипта',
  defaults.part === 'block' && defaults.chassis_thickness === 7.9 && defaults.wheel_diameter === 22.3
  && defaults.brio_width === 40 && defaults.adapter_height === 26
  && defaults.adapter_rib_depth === 4.5 && defaults.adapter_rib_depth > defaults.rib_depth);
check('scad-select: part — четыре детали с подписями из аннотации',
  eq(sp.parseScadSelect(src, 'part'), [
    { value: 'block', label: 'Обычный блок' },
    { value: 'wheel_base', label: 'Колёсное шасси' },
    { value: 'wheel', label: 'Колесо' },
    { value: 'brio_adapter', label: 'Переходник BRIO' },
  ]));
check('scad-select: у параметра без списка вариантов — null', sp.parseScadSelect(src, 'pitch') === null);
check('scad-select: запятая в подписи (9,6 мм) не режет вариант',
  eq(sp.parseScadSelect('part = "brick"; // [brick:Кирпич 9,6 мм,plate:Пластина 3,2 мм]', 'part'), [
    { value: 'brick', label: 'Кирпич 9,6 мм' },
    { value: 'plate', label: 'Пластина 3,2 мм' },
  ]));
check('defaults: все параметры PARAM_SCHEMA — числа, pitch = 31.5', sp.PARAM_SCHEMA.every(p => typeof defaults[p.key] === 'number') && defaults.pitch === 31.5);
check('PARAM_SCHEMA: у каждого параметра есть группа, подсказка и корректные границы',
  sp.PARAM_SCHEMA.every(p => sp.GROUP_LABELS[p.group] && p.help && p.min < p.max && p.step > 0));
check('PARAM_SCHEMA: pitch не отдаётся пользователю', !sp.PARAM_SCHEMA.some(p => p.key === 'pitch'));
check('formatScadValue: точка, true, массив', sp.formatScadValue(0.1) === '0.1' && sp.formatScadValue(true) === 'true' && sp.formatScadValue([[0, 1], [1, 2]]) === '[[0,1],[1,2]]');

const state = { params: { ...defaults, rib_relief: 0.1, stud_diameter_reduction: 0.2, facets: 64 } };
const cross = PRESETS.find(p => p.id === 'cross').grid();
const defsCross = sp.buildDefs(state, grid.trimGrid(cross));
check('buildDefs: первые два аргумента — use_cell_map и cell_map креста',
  defsCross[0] === 'use_cell_map=true' && defsCross[1] === 'cell_map=[[0,1,0],[1,1,1],[0,1,0]]', defsCross.slice(0, 2).join(' '));
check('buildDefs: не передаёт cells_x, cells_y, pitch', !defsCross.some(d => /^(cells_x|cells_y|pitch)=/.test(d)));
check('buildDefs: передаёт значения посадки', defsCross.includes('rib_relief=0.1') && defsCross.includes('stud_diameter_reduction=0.2') && defsCross.includes('facets=64'));
check('buildDefs: пустая сетка → исключение', throws(() => sp.buildDefs(state, grid.trimGrid(grid.createGrid(3, 3, 0)))) && throws(() => sp.buildDefs(state, null)));

const baked = sp.bakeScad(src, { use_cell_map: true, cell_map: cross, rib_relief: 0.1, facets: 64 });
check('bakeScad: cell_map заменён', baked.includes('cell_map = [[0,1,0],[1,1,1],[0,1,0]];'));
check('bakeScad: фасетки сохраняют подсказку диапазона', baked.includes('facets = 64; // [32:16:192]'));
// Точная сверка: исходник, где блок cell_map из 5 строк схлопнут в одну и заменены 3 строки-параметра.
const srcLines = src.split('\n'), bakedLines = baked.split('\n');
const i0 = srcLines.findIndex(l => l.startsWith('cell_map = ['));
const expected = [...srcLines.slice(0, i0), 'cell_map = [[0,1,0],[1,1,1],[0,1,0]];', ...srcLines.slice(i0 + 5)];
const sub = (lines, prefix, replacement) => { lines[lines.findIndex(l => l.startsWith(prefix))] = replacement; return lines; };
sub(expected, 'use_cell_map = ', 'use_cell_map = true;');
sub(expected, 'rib_relief = ', 'rib_relief = 0.1;');
sub(expected, 'facets = ', 'facets = 64; // [32:16:192]');
check('bakeScad: текст совпадает с ожидаемым до строки', i0 > 0 && eq(bakedLines, expected), `src ${srcLines.length} строк, baked ${bakedLines.length} строк`);
check('bakeScad: неизвестный параметр → исключение', throws(() => sp.bakeScad(src, { nosuch: 1 })));
const reRead = sp.parseScadDefaults(baked);
check('bakeScad: результат снова читается и даёт те же значения', eq(reRead.cell_map, cross) && reRead.rib_relief === 0.1 && reRead.facets === 64 && reRead.use_cell_map === true);

const assertLog = "Could not initialize localization (application path is '/').\nERROR: Assertion '(!use_cell_map || (((len(cell_map) > 0) && (len(cell_map[0]) > 0)) && (min([for(row = cell_map) (((len(row) == len(cell_map[0])) ? 1 : 0))]) == 1)))' failed: \"Маска должна быть непустой и прямоугольной\" in file /input.scad, line 69\nTRACE: called by 'assert' in file /input.scad, line 69\nCurrent top level object is empty.";
check('extractErrorMessage: текст assert', sp.extractErrorMessage(assertLog, 1) === 'Маска должна быть непустой и прямоугольной');
check('extractErrorMessage: запасной текст', sp.extractErrorMessage('', 1) === 'OpenSCAD завершился с ошибкой (код 1).');
check('compatWarnings: настройки по умолчанию — без предупреждений', sp.compatWarnings(defaults, defaults).length === 0);
check('compatWarnings: изменение глубины ребра и шипа −0,4', eq(sp.compatWarnings({ ...defaults, rib_depth: 5, stud_diameter_reduction: 0.4 }, defaults).length, 2));
check('compatWarnings: высота корпуса не считается нарушением совместимости', sp.compatWarnings({ ...defaults, body_height: 80 }, defaults).length === 0);

// ---------- grid ----------
check('пресет «крест» = [[0,1,0],[1,1,1],[0,1,0]] (строка 0 — нижняя, полная)', eq(cross, [[0, 1, 0], [1, 1, 1], [0, 1, 0]]));
check('пресет «L»: нижний ряд полный, левый столбец полный', eq(PRESETS.find(p => p.id === 'L').grid(), [[1, 1, 1], [1, 0, 0], [1, 0, 0]]));
check('countIslands: крест = 1, две ячейки по диагонали = 2', grid.countIslands(cross) === 1 && grid.countIslands(grid.gridFromRows(['#.', '.#'])) === 2);
const big = grid.createGrid(6, 5, 0); big[3][4] = 1; big[1][1] = 2; big[1][2] = 1;
check('trimGrid', eq(grid.trimGrid(big), [[2, 1, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]]) && grid.trimGrid(grid.createGrid(3, 3, 0)) === null);
check('resizeGrid: содержимое остаётся у левого нижнего угла', eq(grid.resizeGrid(cross, 2, 2), [[0, 1], [1, 1]]) && throws(() => grid.resizeGrid(cross, 21, 2)));
check('rotateCW: 4 поворота = исходная фигура', eq(grid.rotateCW(grid.rotateCW(grid.rotateCW(grid.rotateCW(cross)))), cross));
// По часовой стрелке: нижний ряд уходит в левый столбец, левый столбец приходит наверх.
check('rotateCW: L', eq(grid.rotateCW(grid.gridFromRows(['#..', '#..', '###'])), grid.gridFromRows(['###', '#..', '#..'])));
// Неквадратная фигура: верхний ряд '#o.' становится правым столбцом сверху вниз ('#','o','.'), нижний ряд '...' — левым столбцом.
check('rotateCW: неквадратная фигура и смена размеров', eq(grid.rotateCW(grid.gridFromRows(['#o.', '...'])), grid.gridFromRows(['.#', '.o', '..'])));
check('mirrorX', eq(grid.mirrorX(grid.gridFromRows(['#o.', '...'])), grid.gridFromRows(['.o#', '...'])));
check('mirrorY', eq(grid.mirrorY(grid.gridFromRows(['#o.', '...'])), grid.gridFromRows(['...', '#o.'])));
check('lineCells: линия без пропусков и одна точка', eq(grid.lineCells(0, 0, 3, 1), [[0, 0], [1, 0], [2, 1], [3, 1]]) && eq(grid.lineCells(2, 1, 2, 1), [[2, 1]]));
check('shapeCode: 1x4 для полосы 4×1, коды безопасны для имени файла',
  grid.shapeCode(grid.createGrid(4, 1, 1)) === '1x4' && PRESETS.every(p => /^[0-9A-Za-z_]+$/.test(grid.shapeCode(p.grid()))));
check('shapeLabel', grid.shapeLabel(grid.createGrid(4, 1, 1)) === '1×4' && grid.shapeLabel(cross) === '3×3, 5 ячеек' && grid.shapeLabel(grid.createGrid(2, 2, 0)) === 'пустая фигура');
check('все пресеты — прямоугольные и непустые', PRESETS.every(p => { const g = p.grid(); return g.every(row => row.length === g[0].length) && grid.countCells(g) > 0; }));

// ---------- наборы Lego ----------
{
  const ls = await imp('lego-sets.js');
  const parts = new Set(Object.keys(ls.LEGO_PART_LABELS));
  check('наборы Lego: 8 наборов, детали корректны',
    ls.LEGO_SETS.length === 8 && ls.LEGO_SETS.every(set => set.name && set.description
      && set.items.length > 0
      && set.items.every(item => parts.has(item.part) && item.w >= 1 && item.w <= 28
        && item.h >= 1 && item.h <= 28 && item.count > 0 && item.count === Math.floor(item.count))
      && ls.legoSetTotal(set) > 0));
  check('наборы Lego: стартовый состав и подписи',
    ls.LEGO_SETS[0].id === 'starter' && ls.legoSetTotal(ls.LEGO_SETS[0]) === 88
    && ls.legoSetVariants(ls.LEGO_SETS[0]) === 7
    && ls.legoSetItemLabel({ part: 'brick', w: 4, h: 2 }) === 'Кирпич 2×4'
    && ls.legoSetItemLabel({ part: 'baseplate', w: 8, h: 8 }) === 'Основание 8×8'
    && ls.legoSetItemLabel({ part: 'wheel', w: 3, h: 2 }) === 'Колесо');
  const assemblySets = ls.LEGO_SETS.filter(ls.legoSetHasAssembly);
  check('все сборки обязательно используют строгий валидатор',
    assemblySets.every(set => set.strict === true));
  const sizeKey = item => `${item.part}|${item.w}x${item.h}`;
  const assemblyFits = set => {
    const inventory = new Map();
    for (const item of set.items) inventory.set(sizeKey(item), (inventory.get(sizeKey(item)) || 0) + item.count);
    const used = new Map();
    for (const step of set.assembly) {
      if (!parts.has(step.part) || step.w < 1 || step.h < 1 || step.w > 28 || step.h > 28
        || step.x < 0 || step.y < 0 || step.z < 0 || (step.rot || 0) % 90 !== 0) return false;
      used.set(sizeKey(step), (used.get(sizeKey(step)) || 0) + 1);
    }
    for (const [key, count] of inventory) if ((used.get(key) || 0) !== count) return false;
    for (const key of used.keys()) if (!inventory.has(key)) return false;
    return set.assembly.length === ls.legoSetTotal(set);
  };
  check('наборы Lego: сборки используют весь состав',
    assemblySets.map(set => set.id).join(',') === 'house,car,giraffe,elephant' && assemblySets.every(assemblyFits));
  // Валидатор сборки (тот же, что можно вызвать для любой новой модели): детали не
  // пересекаются, каждая крепится по шипам (стоит на шипе снизу, держит деталь сверху,
  // колесо — надето на боковой шип оси; простого примыкания сбоку недостаточно),
  // вся модель связана и что-то стоит на земле. Повороты и колесо на ребре учтены.
  check('наборы Lego: валидатор — сборки домика и машинки корректны',
    assemblySets.every(set => eq(ls.legoValidateAssembly(set.assembly), [])));
  const carSteps = assemblySets.find(set => set.id === 'car').assembly;
  check('наборы Lego: валидатор ловит деталь в воздухе и пересечение',
    ls.legoValidateAssembly([...carSteps, { part: 'plate', w: 1, h: 1, x: 30, y: 30, z: 30, rot: 0, role: 'deck', stage: '' }])
      .some(text => /висит в воздухе/.test(text))
    && ls.legoValidateAssembly(carSteps.map((s, i) => i === 4 ? { ...s, x: 0, y: 3 } : s))
      .some(text => /пересекаются/.test(text)));
  check('наборы Lego: валидатор ловит оторвавшийся узел и колесо мимо оси',
    /распадается/.test(ls.legoValidateAssembly(carSteps.filter(s => s.part !== 'plate')).join('\n'))
    && ls.legoValidateAssembly(carSteps.map(s => (s.part === 'wheel' ? { ...s, x: s.x + 2 } : s)))
      .some(text => /колесо не надето на шип оси/.test(text)));
  const big = ls.legoHeights({ body_height: 12, baseplate_thickness: 3, side_stud_length: 4, wheel_diameter: 30 });
  const tallHouse = ls.buildSetAssembly(assemblySets[0], big);
  const tallCar = ls.buildSetAssembly(assemblySets[1], big);
  const giraffe = assemblySets.find(set => set.id === 'giraffe');
  const tallGiraffe = ls.buildSetAssembly(giraffe, big);
  const { createLegoModel } = await import(pathToFileURL(path.join(siteDir, 'src', 'models.js')).href);
  const strictParams = createLegoModel(fs.readFileSync(path.join(siteDir, 'src', 'scad', 'Lego_parametric.scad'), 'utf8')).defaults;
  const strictCheck = steps => {
    const counts = new Map();
    for (const s of steps) {
      const key = `${s.part}|${s.w}x${s.h}`;
      if (!counts.has(key)) counts.set(key, { part: s.part, w: s.w, h: s.h, count: 0 });
      counts.get(key).count++;
    }
    return ls.legoValidateStrict({ items: [...counts.values()] }, steps, strictParams);
  };
  check('строгий валидатор: все сборки и изменённые высоты',
    assemblySets.every(set => eq(ls.legoValidateStrict(set, set.assembly, strictParams), []))
    && assemblySets.every(set => eq(ls.legoValidateStrict(set, ls.buildSetAssembly(set, big), { ...strictParams, body_height: 12, baseplate_thickness: 3, side_stud_length: 4, wheel_diameter: 30 }), [])));
  const changed = (index, patch) => giraffe.assembly.map((s, i) => i === index ? { ...s, ...patch } : s);
  check('строгий валидатор: отклоняет неверный состав, полушаг, неподдерживаемый тип и длинный шип',
    ls.legoValidateStrict({ items: [] }, giraffe.assembly, strictParams).some(e => /состав/i.test(e))
    && strictCheck(changed(1, { x: 1.5 })).length > 0
    && strictCheck(changed(1, { part: 'slope' })).length > 0
    && ls.legoValidateStrict(giraffe, giraffe.assembly, { ...strictParams, stud_height: 3 }).some(e => /длиннее/.test(e)));
  check('строгий валидатор: отклоняет один шип, отсутствие опоры, пересечение и неверный порядок',
    strictCheck(changed(1, { w: 1, h: 1 })).some(e => /меньше двух/.test(e))
    && strictCheck(changed(1, { z: 20 })).some(e => /меньше двух/.test(e))
    && strictCheck(changed(2, { x: 1, y: 1 })).some(e => /пересекается/.test(e))
    && strictCheck([giraffe.assembly[0], giraffe.assembly[9], ...giraffe.assembly.slice(1, 9), ...giraffe.assembly.slice(10)]).some(e => /меньше двух/.test(e)));
  check('строгий валидатор: отклоняет смещение и преждевременную установку колеса',
    strictCheck(carSteps.map(s => s.part === 'wheel' ? { ...s, x: s.x + 1 } : s)).some(e => /свободной осью/.test(e))
    && strictCheck([carSteps[0], carSteps.find(s => s.part === 'wheel'), ...carSteps.slice(1).filter(s => s !== carSteps.find(w => w.part === 'wheel'))]).some(e => /свободной осью/.test(e))
    && ls.legoValidateStrict(assemblySets[1], carSteps, { ...strictParams, side_stud_length: 0.1 }).some(e => /свободной осью/.test(e))
    && strictCheck(carSteps.map(s => s.part === 'wheel' ? { ...s, rot: 90 } : s)).some(e => /неподдерживаемый/.test(e))
    && strictCheck([...carSteps, carSteps.find(s => s.part === 'wheel')]).some(e => /свободной осью/.test(e)));
  check('наборы Lego: сборка пересчитывается под другие высоты детали и остаётся корректной',
    tallHouse.length === assemblySets[0].assembly.length && tallHouse[1].z === 3 && tallHouse[2].z === 3
    && eq(ls.legoValidateAssembly(tallHouse, big), []) && eq(ls.legoValidateAssembly(tallCar, big), [])
    && tallCar.filter(s => s.part === 'wheel').every(s => Math.abs(s.z - (big.base + 2 * big.plate + big.brick / 2)) < 1e-9)
    && tallGiraffe.length === giraffe.assembly.length && eq(ls.legoValidateAssembly(tallGiraffe, big), []));
  // Для жирафа действуют более строгие правила, чем у общего валидатора: каждая
  // деталь (кроме основания) ставится сверху на >=2 шипа уже установленных деталей.
  // Здесь нет скатов, колёс и смещений на полшага, поэтому пересечение прямоугольных
  // полных сеток точно задаёт число доступных шипов, но не измеряет силу сцепления.
  const giraffeSupports = (steps, heights) => steps.every((upper, i) => {
    if (!Number.isInteger(upper.x) || !Number.isInteger(upper.y)) return false;
    if (i === 0) return upper.part === 'baseplate' && upper.z === 0;
    if (!['brick', 'plate'].includes(upper.part)) return false;
    const box = ls.legoStepBox(upper, heights);
    let studs = 0;
    for (const lower of steps.slice(0, i)) {
      const below = ls.legoStepBox(lower, heights);
      if (Math.abs(below.z1 - box.z0) > 0.01) continue;
      studs += Math.max(0, Math.min(box.x1, below.x1) - Math.max(box.x0, below.x0)) / 8
        * (Math.max(0, Math.min(box.y1, below.y1) - Math.max(box.y0, below.y0)) / 8);
    }
    return studs >= 2;
  });
  check('жираф: каждый шаг на сетке и на двух шипах уже поставленных деталей',
    giraffeSupports(giraffe.assembly, ls.LEGO_DEFAULT_HEIGHTS) && giraffeSupports(tallGiraffe, big)
    && !giraffeSupports(giraffe.assembly.map((s, i) => i === 1 ? { ...s, x: s.x + 0.5 } : s), ls.LEGO_DEFAULT_HEIGHTS)
    && !giraffeSupports([giraffe.assembly[0], giraffe.assembly[9]], ls.LEGO_DEFAULT_HEIGHTS)
    && !giraffeSupports([giraffe.assembly[0], { ...giraffe.assembly[1], w: 1, h: 1 }], ls.LEGO_DEFAULT_HEIGHTS));
  check('жираф: состав и перевязка туловища и шеи',
    giraffe.assembly.length === 23 && giraffe.items.reduce((n, p) => n + p.count, 0) === 23
    && giraffe.assembly.filter(s => s.stage === 'туловище' && s.rot === 90).length === 3
    && giraffe.assembly.filter(s => s.stage === 'шея' && s.w === 4).length === 2
    && giraffe.assembly.filter(s => s.stage === 'шея' && s.w === 2).length === 4);
  const elephant = assemblySets.find(set => set.id === 'elephant');
  const elephantHead = elephant.assembly.find(s => s.stage === 'голова и уши' && s.role === 'elephant');
  check('слоник: состав, хобот и уши',
    elephant.assembly.length === 21 && elephant.items.reduce((n, p) => n + p.count, 0) === 21
    && elephant.assembly.filter(s => s.stage === 'хобот').length === 4
    && elephant.assembly.filter(s => s.role === 'elephantEar').length === 2
    && elephantHead && /слоник — серый/.test(ls.legoSetColorGuide(elephant.assembly)));
  check('слоник: валидатор обнаруживает потерю опоры хобота или головы',
    strictCheck(elephant.assembly.filter((s, i) => !(s.stage === 'хобот' && i === elephant.assembly.findIndex(p => p.stage === 'хобот')))).some(e => /меньше двух/.test(e))
    && strictCheck(elephant.assembly.map(s => s === elephantHead ? { ...s, z: s.z + 1 } : s)).some(e => /меньше двух/.test(e)));
  const wheelPose = ls.legoStepPose(carSteps.find(s => s.part === 'wheel'));
  check('наборы Lego: колесо ставится на ребро, деталь с поворотом 90° — началом в углу',
    wheelPose.tilt === 90
    && eq((({ x, y }) => [x, y])(ls.legoStepPose({ part: 'brick', w: 4, h: 1, x: 2, y: 3, z: 0, rot: 90 })), [24, 24])
    && throws(() => ls.legoStepPose({ part: 'brick', w: 1, h: 1, x: 0, y: 0, z: 0, rot: 45 })));
  check('наборы Lego: подсказка цветов группирует роли по цвету',
    /стены — жёлтый/.test(ls.legoSetColorGuide(assemblySets[0].assembly))
    && /колёса — чёрный/.test(ls.legoSetColorGuide(carSteps)));
}

// ---------- stl-utils ----------
{
  const buf = new ArrayBuffer(84 + 12 * 50); const dv = new DataView(buf); dv.setUint32(80, 12, true);
  const A = [0, 0, 0], B = [1, 0, 0], C = [1, 1, 0], D = [0, 1, 0], E = [0, 0, 1], F = [1, 0, 1], G = [1, 1, 1], H = [0, 1, 1];
  const v = [A, C, B, A, D, C, E, F, G, E, G, H, A, B, F, A, F, E, B, C, G, B, G, F, C, D, H, C, H, G, D, A, E, D, E, H];
  v.forEach((p, i) => { const o = 84 + Math.floor(i / 3) * 50 + 12 + (i % 3) * 12; p.forEach((c, j) => dv.setFloat32(o + j * 4, c, true)); });
  const a = analyzeStl(buf);
  check('analyzeStl: единичный куб (12 треугольников, объём 1)', a.triangles === 12 && eq(a.size, [1, 1, 1]) && Math.abs(a.volume - 1) < 1e-6);
  check('analyzeStl: принимает срез Uint8Array', Math.abs(analyzeStl(new Uint8Array(buf, 0)).volume - 1) < 1e-6);
  check('analyzeStl: отвергает мусор', throws(() => analyzeStl(new Uint8Array([1, 2, 3]))));
}
check('plaGrams / fitsPrinter / formatNumber', Math.abs(plaGrams(10000) - 12.4) < 1e-9 && fitsPrinter([100, 100, 100]) && !fitsPrinter([230, 100, 100])
  && formatNumber(31.5) === '31,5' && formatNumber(983.44) === '983,4' && formatNumber(126) === '126'
  // в ru-RU группы разрядов разделяются неразрывным пробелом: «8 983,4»
  && formatNumber(8983.4).replace(/\s/g, '') === '8983,4');

// ---------- сквозная проверка через движок OpenSCAD WASM (как на сайте) ----------
if (!fs.existsSync(path.join(engineDir, 'openscad.wasm'))) {
  check('файлы движка на месте (vendor/openscad)', false, 'нет openscad.wasm — сначала выполните шаг подготовки vendor');
} else {
  const mod = await import(pathToFileURL(path.join(engineDir, 'openscad.js')).href);
  const wasmBinary = new Uint8Array(fs.readFileSync(path.join(engineDir, 'openscad.wasm')));
  const run = async (source, defs) => {
    const err = [];
    // В Node движку нужны сами байты wasm (fetch по file:// не работает); в браузере он находит их сам.
    const inst = await mod.default({ noInitialRun: true, noExitRuntime: true, printErr: t => err.push(t), locateFile: p => path.join(engineDir, p), wasmBinary });
    inst.FS.writeFile('/input.scad', source);
    const rc = inst.callMain(['/input.scad', '--backend=Manifold', '--export-format=binstl', ...defs.flatMap(d => ['-D', d]), '-o', '/out.stl']);
    let bytes = null;
    if (rc === 0) bytes = new Uint8Array(inst.FS.readFile('/out.stl', { encoding: 'binary' })).slice();
    return { rc, bytes, log: err.join('\n') };
  };
  // Эталоны: шаг 31,5 мм, корпус 37,5, высота с шипом 57,2. Объёмы перемерены 2026-11-29 после правки
  // скрипта (скругление теперь только по внешнему контуру блока, стыки ячеек без сквозных щелей;
  // многодетальные фигуры стали чуть тяжелее, у 1×1 объём не изменился). Измерено этим же конвейером
  // (WASM Manifold, binstl); крест сходится с настольным OpenSCAD: 45013,56 против 45013,48.
  const cases = [
    ['1x1', '1x1', [31.5, 31.5, 57.2], 8983, 10],
    ['2x2', '2x2', [63, 63, 57.2], 36030, 20],
    ['крест', 'cross', [94.5, 94.5, 57.2], 45014, 20],
    ['платформа без шипов 2×3', 'plate', [94.5, 63, 37.5], 45891, 40],
    ['2x4', '2x4', [126, 63, 57.2], 72093, 60],
  ];
  for (const [name, id, size, volume, tol] of cases) {
    const { rc, bytes, log } = await run(src, sp.buildDefs({ params: defaults }, grid.trimGrid(PRESETS.find(p => p.id === id).grid())));
    if (rc !== 0) { check(`e2e ${name}`, false, sp.extractErrorMessage(log, rc)); continue; }
    const a = analyzeStl(bytes);
    check(`e2e ${name}`, a.size.every((s, i) => Math.abs(s - size[i]) < 0.01) && Math.abs(a.volume - volume) <= tol,
      `габариты ${a.size.map(s => s.toFixed(2)).join('x')} (ожидалось ${size.join('x')}), объём ${a.volume.toFixed(0)} (ожидалось ≈${volume}), треугольников ${a.triangles}`);
  }
  const bad = await run(src, ['use_cell_map=true', 'cell_map=[[1,0],[1,0,1]]']);
  check('e2e: рваная маска → код 1 и текст assert', bad.rc !== 0 && sp.extractErrorMessage(bad.log, bad.rc) === 'Маска должна быть непустой и прямоугольной');
  const bakedFull = sp.bakeScad(src, { use_cell_map: true, cell_map: cross, rib_relief: 0.1, facets: 64, stud_diameter_reduction: 0.2 });
  const r1 = await run(bakedFull, []);
  const a1 = analyzeStl(r1.bytes);
  const a2 = analyzeStl((await run(src, defsCross)).bytes);
  check('e2e: запечённый .scad даёт ту же деталь, что аргументы -D', r1.rc === 0 && Math.abs(a1.volume - a2.volume) < 0.5 && eq(a1.size, a2.size), `${a1.volume.toFixed(1)} против ${a2.volume.toFixed(1)}`);
  const islands = await run(src, sp.buildDefs({ params: defaults }, grid.gridFromRows(['#.', '.#'])));
  const a3 = analyzeStl(islands.bytes);
  check('e2e: две ячейки по диагонали — один STL из двух островов', islands.rc === 0 && Math.abs(a3.volume - 2 * 8983) < 10);
  // e2e: мини-скрипт в формате ж/д (загружается пользователем) строится движком через defs парсера
  const mini = `W = 10; //[5:1:20]\nTrack_Type = "box"; //[box:Куб, ball:Шар]\nif (Track_Type == "box") cube(W); else sphere(d = W);\n`;
  try {
    const mparsed = rp.parseRailwayScript(mini);
    const mdefs = rp.railwayDefs({ ...mparsed.defaults, Track_Type: 'ball', W: 20 }, mparsed.schema);
    const mr = await run(mini, mdefs);
    const ma = mr.rc === 0 ? analyzeStl(mr.bytes) : null;
    check('ж/д: e2e мини-скрипта через defs парсера (шар d=20)',
      mr.rc === 0 && ma && Math.abs(ma.size[0] - 20) < 0.1 && Math.abs(ma.volume - (4 / 3) * Math.PI * 1000) < 150,
      mr.rc === 0 ? `объём ${ma.volume.toFixed(0)}` : sp.extractErrorMessage(mr.log, mr.rc));
  } catch (e) {
    check('ж/д: e2e мини-скрипта через defs парсера (шар d=20)', false, String(e.message));
  }
  // ---------- Lego: сеточная модель с собственной схемой ----------
  try {
    const md = await import(pathToFileURL(path.join(siteDir, 'src', 'models.js')).href);
    const legoSrc = fs.readFileSync(path.join(siteDir, 'src', 'scad', 'Lego_parametric.scad'), 'utf8');
    const lego = md.createLegoModel(legoSrc);
    const legoKeys = ['part', 'body_height', 'wall', 'roof', 'body_clearance', 'narrow_wall_extra', 'baseplate_thickness',
                      'slope_front_height', 'side_stud_length', 'wheel_diameter',
                      'stud_diameter_reduction', 'stud_height',
                      'tube_outer_diameter', 'tube_inner_diameter', 'rod_diameter', 'facets'];
    check('Lego: схема без pitch, дефолты из скрипта, 8 групп',
      legoKeys.every(k => lego.schema.some(p => p.key === k))
      && !lego.schema.some(p => p.key === 'pitch')
      && lego.defaults.part === 'brick' && lego.defaults.body_height === 9.6 && lego.defaults.stud_height === 1.7
      && lego.defaults.tube_outer_diameter === 6.44 && lego.defaults.narrow_wall_extra === 0.1
      && lego.defaults.rod_diameter === 3.3 && lego.defaults.baseplate_thickness === 2.0
      && lego.defaults.slope_front_height === 1.6 && lego.defaults.side_stud_length === 3.2
      && lego.defaults.wheel_diameter === 24
      && /pitch\s*=\s*8/.test(legoSrc) // шаг 8 мм зафиксирован в самом скрипте
      && lego.groups.order.length === 8 && lego.maxGrid === 28
      && lego.partOptions.map(o => o.value).join(',') === 'brick,plate,baseplate,slope,axle,wheel'
      && lego.code({ grid: [[1, 1], [1, 1]], params: { ...lego.defaults } }, [[1, 1], [1, 1]]) === 'Lego_2x2');
    check('Lego: у пластины скрыты высота и крыша кирпича, имя файла отдельное',
      !lego.schemaFor({ params: { ...lego.defaults, part: 'plate' } }).some(p => p.key === 'body_height' || p.key === 'roof')
      && lego.schemaFor({ params: { ...lego.defaults, part: 'brick' } }).some(p => p.key === 'body_height')
      && lego.code({ grid: [[1, 1], [1, 1]], params: { ...lego.defaults, part: 'plate' } }, [[1, 1], [1, 1]]) === 'Lego_plate_2x2');
    const baseSchema = lego.schemaFor({ params: { ...lego.defaults, part: 'baseplate' } }).map(p => p.key);
    check('Lego: у основания только поле, шипы и толщина; полость и трубки скрыты',
      baseSchema.includes('baseplate_thickness') && baseSchema.includes('stud_height') && baseSchema.includes('body_clearance')
      && !baseSchema.includes('body_height') && !baseSchema.includes('wall') && !baseSchema.includes('tube_outer_diameter')
      && !baseSchema.includes('rod_diameter') && !baseSchema.includes('narrow_wall_extra')
      && lego.code({ grid: grid.createGrid(4, 2, 1), params: { ...lego.defaults, part: 'baseplate' } }, grid.createGrid(4, 2, 1)) === 'Lego_baseplate_4x2');
    const bigBase = lego.validateState({ grid: grid.createGrid(26, 25, 1), params: { ...lego.defaults, part: 'baseplate' } });
    check('Lego: основание 26×25 сохраняется и приводится к прямоугольнику',
      bigBase && bigBase.grid.length === 25 && bigBase.grid[0].length === 26
      && bigBase.grid.every(row => row.every(v => v === 1)) && bigBase.params.part === 'baseplate');
    const maxBase = lego.validateState({ grid: grid.createGrid(28, 28, 1), params: { ...lego.defaults, part: 'baseplate' } });
    const overBase = lego.validateState({ grid: grid.createGrid(29, 29, 1), params: { ...lego.defaults, part: 'baseplate' } });
    check('Lego: лимит основания — 28×28, больше не принимается',
      maxBase && maxBase.grid.length === 28 && maxBase.grid[0].length === 28 && overBase === null);
    check('grid: resizeGrid соблюдает переданный лимит 28',
      grid.resizeGrid(grid.createGrid(1, 1, 1), 28, 28, 28)[0].length === 28
      && throws(() => grid.resizeGrid(grid.createGrid(1, 1, 1), 29, 29, 28)));
    const notRectBase = { grid: grid.gridFromRows(['#o', '..']), params: { ...lego.defaults, part: 'baseplate' } };
    check('Lego: основание всегда прямоугольник',
      lego.enforcePart(notRectBase) === true && notRectBase.grid.length === 2 && notRectBase.grid[0].length === 2
      && notRectBase.grid.every(row => row.every(v => v === 1)));
    const wheelState = { grid: grid.createGrid(2, 2, 1), params: { ...lego.defaults, part: 'wheel' } };
    check('Lego: скату нужно две ячейки в глубину, колесу сетка не нужна',
      lego.partMeta('slope').grid === 'rect' && lego.partMeta('slope').minY === 2
      && lego.partMeta('wheel').grid === 'none'
      && lego.usesGrid(wheelState) === false
      && lego.usesGrid({ params: { ...lego.defaults, part: 'slope' } }) === true
      && lego.code({ grid: grid.createGrid(2, 2, 1), params: { ...lego.defaults, part: 'slope' } }, grid.createGrid(2, 2, 1)) === 'Lego_slope_2x2'
      && lego.code(wheelState, wheelState.grid) === 'Lego_wheel_24'
      && lego.schemaFor(wheelState).some(p => p.key === 'wheel_diameter')
      && !lego.schemaFor(wheelState).some(p => p.key === 'narrow_wall_extra')
      && !lego.defs(wheelState, null).some(d => d.startsWith('cell_map=')));
    const migratedLego = lego.validateState({ grid: [[1, 1], [1, 1]], params: { ...lego.defaults, tube_outer_diameter: 6.52, rod_diameter: 3.2 } });
    check('Lego: старое сохранение переходит на новые трубку и стержень',
      migratedLego && migratedLego.params.tube_outer_diameter === 6.44 && migratedLego.params.rod_diameter === 3.3
      && migratedLego.params.narrow_wall_extra === 0.1 && migratedLego.params.stud_height === 1.7);
    const st1 = lego.initialState();
    const g1 = grid.trimGrid(st1.grid);
    const l1 = await run(legoSrc, lego.defs(st1, g1));
    const la1 = l1.rc === 0 ? analyzeStl(l1.bytes) : null;
    check('Lego e2e 1×1 — 8×8×11,3, объём ≈479,8',
      l1.rc === 0 && la1 && la1.size.every((s, i) => Math.abs(s - [8, 8, 11.3][i]) < 0.01) && Math.abs(la1.volume - 479.8) < 5,
      l1.rc === 0 ? `объём ${la1.volume.toFixed(1)}, треугольников ${la1.triangles}` : sp.extractErrorMessage(l1.log, l1.rc));
    const st2 = { grid: grid.gridFromRows(['##', '##']), params: { ...lego.defaults } };
    const l2 = await run(legoSrc, lego.defs(st2, grid.trimGrid(st2.grid)));
    const la2 = l2.rc === 0 ? analyzeStl(l2.bytes) : null;
    check('Lego e2e 2×2 — 16×16×11,3, объём ≈1401,4',
      l2.rc === 0 && la2 && la2.size.every((s, i) => Math.abs(s - [16, 16, 11.3][i]) < 0.01) && Math.abs(la2.volume - 1401.4) < 10,
      l2.rc === 0 ? `объём ${la2.volume.toFixed(1)}, треугольников ${la2.triangles}` : sp.extractErrorMessage(l2.log, l2.rc));
    const st3 = { grid: grid.createGrid(4, 1, 1), params: { ...lego.defaults } };
    const l3 = await run(legoSrc, lego.defs(st3, grid.trimGrid(st3.grid)));
    const la3 = l3.rc === 0 ? analyzeStl(l3.bytes) : null;
    check('Lego e2e 1×4 (узкая) — 32×8×11,3',
      l3.rc === 0 && la3 && la3.size.every((s, i) => Math.abs(s - [32, 8, 11.3][i]) < 0.01)
      && Math.abs(la3.volume - 1749.1) < 20,
      l3.rc === 0 ? `размеры ${la3.size.map(s => s.toFixed(2)).join('x')}, объём ${la3.volume.toFixed(1)}` : sp.extractErrorMessage(l3.log, l3.rc));
    const plate2x4 = { grid: grid.createGrid(4, 2, 1), params: { ...lego.defaults, part: 'plate' } };
    const l4 = await run(legoSrc, lego.defs(plate2x4, grid.trimGrid(plate2x4.grid)));
    const la4 = l4.rc === 0 ? analyzeStl(l4.bytes) : null;
    check('Lego e2e пластина 2×4 — 32×16×4,9, объём ≈1200,5',
      l4.rc === 0 && la4 && la4.size.every((s, i) => Math.abs(s - [32, 16, 4.9][i]) < 0.01)
      && Math.abs(la4.volume - 1200.5) < 15,
      l4.rc === 0 ? `размеры ${la4.size.map(s => s.toFixed(2)).join('x')}, объём ${la4.volume.toFixed(1)}` : sp.extractErrorMessage(l4.log, l4.rc));
    const plate1x4 = { grid: grid.createGrid(4, 1, 1), params: { ...lego.defaults, part: 'plate' } };
    const l5 = await run(legoSrc, lego.defs(plate1x4, grid.trimGrid(plate1x4.grid)));
    const la5 = l5.rc === 0 ? analyzeStl(l5.bytes) : null;
    check('Lego e2e пластина 1×4 — 32×8×4,9, объём ≈725,0',
      l5.rc === 0 && la5 && la5.size.every((s, i) => Math.abs(s - [32, 8, 4.9][i]) < 0.01)
      && Math.abs(la5.volume - 725.0) < 10,
      l5.rc === 0 ? `размеры ${la5.size.map(s => s.toFixed(2)).join('x')}, объём ${la5.volume.toFixed(1)}` : sp.extractErrorMessage(l5.log, l5.rc));
    const base2x4 = { grid: grid.createGrid(4, 2, 1), params: { ...lego.defaults, part: 'baseplate' } };
    const l6 = await run(legoSrc, lego.defs(base2x4, grid.trimGrid(base2x4.grid)));
    const la6 = l6.rc === 0 ? analyzeStl(l6.bytes) : null;
    check('Lego e2e основание 2×4 — 32×16×3,7, объём ≈1301,6',
      l6.rc === 0 && la6 && la6.size.every((s, i) => Math.abs(s - [32, 16, 3.7][i]) < 0.01)
      && Math.abs(la6.volume - 1301.6) < 15,
      l6.rc === 0 ? `размеры ${la6.size.map(s => s.toFixed(2)).join('x')}, объём ${la6.volume.toFixed(1)}` : sp.extractErrorMessage(l6.log, l6.rc));
    const slope2x2 = { grid: grid.createGrid(2, 2, 1), params: { ...lego.defaults, part: 'slope' } };
    const l7 = await run(legoSrc, lego.defs(slope2x2, grid.trimGrid(slope2x2.grid)));
    const la7 = l7.rc === 0 ? analyzeStl(l7.bytes) : null;
    check('Lego e2e скат 2×2 — 16×16×11,3, объём ≈1118,6',
      l7.rc === 0 && la7 && la7.size.every((s, i) => Math.abs(s - [16, 16, 11.3][i]) < 0.01)
      && Math.abs(la7.volume - 1118.6) < 15,
      l7.rc === 0 ? `размеры ${la7.size.map(s => s.toFixed(2)).join('x')}, объём ${la7.volume.toFixed(1)}` : sp.extractErrorMessage(l7.log, l7.rc));
    const axle2x2 = { grid: grid.gridFromRows(['##', '##']), params: { ...lego.defaults, part: 'axle' } };
    const l8 = await run(legoSrc, lego.defs(axle2x2, grid.trimGrid(axle2x2.grid)));
    const la8 = l8.rc === 0 ? analyzeStl(l8.bytes) : null;
    check('Lego e2e кирпич-ось 2×2 — 16×19,2×11,3, объём ≈1466,8',
      l8.rc === 0 && la8 && la8.size.every((s, i) => Math.abs(s - [16, 19.2, 11.3][i]) < 0.01)
      && Math.abs(la8.volume - 1466.8) < 15,
      l8.rc === 0 ? `размеры ${la8.size.map(s => s.toFixed(2)).join('x')}, объём ${la8.volume.toFixed(1)}` : sp.extractErrorMessage(l8.log, l8.rc));
    const wheelPart = { grid: grid.createGrid(2, 2, 1), params: { ...lego.defaults, part: 'wheel' } };
    const l9 = await run(legoSrc, lego.defs(wheelPart, null));
    const la9 = l9.rc === 0 ? analyzeStl(l9.bytes) : null;
    check('Lego e2e колесо — ⌀24×11,3, объём ≈1774,3',
      l9.rc === 0 && la9 && la9.size.every((s, i) => Math.abs(s - [24, 24, 11.3][i]) < 0.01)
      && Math.abs(la9.volume - 1774.3) < 15,
      l9.rc === 0 ? `размеры ${la9.size.map(s => s.toFixed(2)).join('x')}, объём ${la9.volume.toFixed(1)}` : sp.extractErrorMessage(l9.log, l9.rc));
    for (const [part, w, h, size] of [['brick', 6, 2, [48, 16, 11.3]], ['baseplate', 8, 8, [64, 64, 3.7]]]) {
      const state = { grid: grid.createGrid(w, h, 1), params: { ...lego.defaults, part } };
      const result = await run(legoSrc, lego.defs(state, state.grid));
      const info = result.rc === 0 ? analyzeStl(result.bytes) : null;
      check(`жираф e2e ${part} ${w}×${h}`, !!info && info.volume > 0 && info.size.every((v, i) => Math.abs(v - size[i]) < 0.01),
        info ? `размеры ${info.size.map(v => v.toFixed(2)).join('x')}` : sp.extractErrorMessage(result.log, result.rc));
    }
    const sets = (await imp('lego-sets.js')).LEGO_SETS.filter(s => s.strict);
    const variants = new Map(sets.flatMap(s => s.items).map(item => [`${item.part}|${item.w}x${item.h}`, item]));
    for (const [key, item] of variants) {
      const state = { grid: grid.createGrid(item.w, item.h, 1), params: { ...lego.defaults, part: item.part } };
      const result = await run(legoSrc, lego.defs(state, state.grid));
      const info = result.rc === 0 ? analyzeStl(result.bytes) : null;
      check(`наборы e2e STL ${key}`, !!info && info.volume > 0 && info.size.every(v => Number.isFinite(v) && v > 0),
        info ? `размеры ${info.size.map(v => v.toFixed(2)).join('x')}` : sp.extractErrorMessage(result.log, result.rc));
    }
  } catch (e) {
    check('Lego: схема и e2e', false, String(e.message));
  }
  // ---------- Блоки: четыре типа детали из обновлённого скрипта ----------
  try {
    const md = await import(pathToFileURL(path.join(siteDir, 'src', 'models.js')).href);
    const blocks = md.createBlocksModel(src);
    const parts = blocks.partOptions.map(o => o.value);
    check('блоки: из аннотации part разобраны 4 детали',
      eq(parts, ['block', 'wheel_base', 'wheel', 'brio_adapter']));
    const keysFor = part => blocks.schemaFor({ params: { part } }).map(p => p.key);
    check('блоки: панель показывает параметры только выбранной детали',
      keysFor('wheel').includes('wheel_diameter') && !keysFor('wheel').includes('chassis_thickness')
      && !keysFor('wheel').includes('stud_diameter')
      && keysFor('wheel_base').includes('chassis_thickness') && !keysFor('wheel_base').includes('wheel_diameter')
      && keysFor('brio_adapter').includes('brio_width') && !keysFor('brio_adapter').includes('axle_length')
      && keysFor('block').includes('body_height') && !keysFor('block').includes('brio_width'));
    check('блоки: у переходника BRIO свои рёбра, параметры шипов ему не показываются',
      keysFor('brio_adapter').includes('adapter_rib_depth') && !keysFor('brio_adapter').includes('rib_depth')
      && !keysFor('brio_adapter').includes('stud_diameter') && !keysFor('brio_adapter').includes('body_height')
      && keysFor('wheel_base').includes('stud_diameter') && !keysFor('wheel_base').includes('rib_depth'));

    const blockState = { grid: grid.trimGrid(PRESETS.find(p => p.id === 'cross').grid()), params: { ...blocks.defaults } };
    const blockDefs = blocks.defs(blockState, blockState.grid);
    check('блоки: defs блока — part="block" и маска ячеек',
      blockDefs[0] === 'part="block"' && blockDefs.includes('use_cell_map=true')
      && blockDefs.includes('cell_map=[[0,1,0],[1,1,1],[0,1,0]]'));

    const baseState = { grid: grid.createGrid(4, 1, 1), params: { ...blocks.defaults, part: 'wheel_base' } };
    const baseDefs = blocks.defs(baseState, baseState.grid);
    check('блоки: defs шасси — прямоугольник cells_x/cells_y без маски',
      baseDefs[0] === 'part="wheel_base"' && baseDefs.includes('use_cell_map=false')
      && baseDefs.includes('cells_x=4') && baseDefs.includes('cells_y=1')
      && !baseDefs.some(d => d.startsWith('cell_map=')));

    const wheelState = { grid: grid.createGrid(3, 2, 0), params: { ...blocks.defaults, part: 'wheel' } };
    const wheelDefs = blocks.defs(wheelState, null);
    check('блоки: колесу сетка не нужна — defs без карты ячеек',
      !blocks.usesGrid(wheelState) && wheelDefs[0] === 'part="wheel"'
      && !wheelDefs.some(d => /^(use_cell_map|cell_map|cells_x|cells_y)=/.test(d)));

    const tooSmall = { grid: grid.createGrid(1, 1, 0), params: { ...blocks.defaults, part: 'brio_adapter' } };
    const changedSize = blocks.enforcePart(tooSmall);
    check('блоки: переходник подтягивается до минимальных 2×2 из полного прямоугольника',
      changedSize && tooSmall.grid.length === 2 && tooSmall.grid[0].length === 2
      && tooSmall.grid.every(row => row.every(v => v === 1)));

    check('блоки: имена файлов — тип и размер, без пробелов',
      blocks.code(blockState, blockState.grid) === 'MegaBloks_3x3_5cells'
      && blocks.code(baseState, baseState.grid) === 'MegaBloks_wheelbase_1x4'
      && blocks.code(wheelState, null) === 'MegaBloks_wheel_22.3x12.6'
      && blocks.code({ grid: grid.createGrid(2, 2, 1), params: { ...blocks.defaults, part: 'brio_adapter' } }, grid.createGrid(2, 2, 1))
        === 'MegaBloks_brio_adapter_2x2');

    const legacy = blocks.validateState({ grid: [[1, 1, 0], [1, 1, 1]], params: { body_height: 40 } });
    check('блоки: старое сохранение без part и новых полей не теряет фигуру',
      legacy && eq(legacy.grid, [[1, 1, 0], [1, 1, 1]]) && legacy.params.part === 'block'
      && legacy.params.body_height === 40 && legacy.params.chassis_thickness === 7.9);
    const badPart = blocks.validateState({ grid: [[1]], params: { part: 'нет такой' } });
    check('блоки: неизвестный тип детали в сохранении заменяется блоком', badPart && badPart.params.part === 'block');
    const rectSaved = blocks.validateState({ grid: [[1, 0], [1, 1]], params: { part: 'wheel_base' } });
    check('блоки: сохранённое шасси с дырками восстанавливается прямоугольником',
      rectSaved && eq(rectSaved.grid, [[1, 1], [1, 1]]));

    const exportBase = blocks.exportValues(baseState, baseState.grid);
    const exportWheel = blocks.exportValues(wheelState, null);
    check('блоки: SCAD-экспорт повторяет форму (прямоугольник / колесо)',
      exportBase.part === 'wheel_base' && exportBase.use_cell_map === false
      && exportBase.cells_x === 4 && exportBase.cells_y === 1
      && exportWheel.part === 'wheel' && exportWheel.use_cell_map === false);
    const rebakedBase = sp.parseScadDefaults(sp.bakeScad(src, exportBase));
    const rebakedWheel = sp.parseScadDefaults(sp.bakeScad(src, exportWheel));
    check('блоки: запечённый SCAD шасси и колеса читается обратно',
      rebakedBase.part === 'wheel_base' && rebakedBase.use_cell_map === false
      && rebakedBase.cells_x === 4 && rebakedBase.cells_y === 1
      && rebakedWheel.part === 'wheel' && rebakedWheel.wheel_diameter === 22.3);

    const cases = [
      ['шасси 4×1', baseState, baseState.grid, [126.2, 59.5, 27.6], 75920],
      ['колесо', wheelState, null, [22.3, 22.3, 12.56], 3832],
      ['переходник BRIO 2×2',
        { grid: grid.createGrid(2, 2, 1), params: { ...blocks.defaults, part: 'brio_adapter' } },
        grid.createGrid(2, 2, 1), [63, 63, 37.98], 38715],
    ];
    for (const [name, st, g, size, volume] of cases) {
      const res = await run(src, blocks.defs(st, g));
      if (res.rc !== 0) { check(`блоки e2e ${name}`, false, sp.extractErrorMessage(res.log, res.rc)); continue; }
      const a = analyzeStl(res.bytes);
      check(`блоки e2e ${name}`,
        a.size.every((s, i) => Math.abs(s - size[i]) < 0.2) && Math.abs(a.volume - volume) <= 120,
        `габариты ${a.size.map(s => s.toFixed(2)).join('x')} (ожидалось ${size.join('x')}), объём ${a.volume.toFixed(0)} (ожидалось ≈${volume})`);
    }
  } catch (e) {
    check('блоки: типы детали, defs и e2e', false, String(e.message));
  }
  // ---------- layout-geometry: дамп и оценщик торцов дороги ----------
  const lg = await imp('layout-geometry.js');
  const LAYOUT_FIXTURE = [
    'TRACK_WIDTH = 40;',
    'CURVE_RADII = [["Short", 90]];',
    'TRACK_COMMAND_SETS = [',
    '  ["STR", [["straight", Straight(length=54, parent=null, conA=STR_Track_Length < 36 ? CT_MALE : STR_Connector_A, conB=STR_Connector_B)]]],',
    '  ["SWT", [',
    '    ["main", Straight(length=144, parent=null, conA=SWT_Connector_A, conB=SWT_Connector_B)],',
    '    ["branch", Curve(curveType="Short", curveDir="Left", curveAngle=45, parent=Parent("main", 0.5, 0, 45), conB=SWT_Connector_B)],',
    '  ]],',
    '];',
  ].join('\n');
  try {
    // Журнал в формате движка: `ECHO: "MBW=", …`, по одной форме на строку,
    // parent — список пар, отсутствующие значения — undef.
    const rawLog = [
      'ECHO: "MBW=", [40, [["Short", 90]]]',
      'ECHO: "MBD=", ["STR", [["straight", ["straight", [["length", 54], ["parent", undef], ["connectorA", "Female"], ["connectorB", "Male"]]]]]]',
      'ECHO: "MBD=", ["CRV", [["curve", ["curve", [["curveType", "Short"], ["curveDir", "Left"], ["curveAngle", 90], ["parent", null], ["connectorA", "Female"], ["connectorB", "Male"]]]]]]',
      'ECHO: "MBD=", ["SWT", [["main", ["straight", [["length", 144], ["parent", null], ["connectorA", "Female"], ["connectorB", "Male"]]]], '
        + '["anchor", ["anchor", [["pos", [46, 0, 0]], ["parent", null]]]], '
        + '["branch", ["curve", [["curveType", "Short"], ["curveDir", "Left"], ["curveAngle", 45], ["parent", [["parentId", "anchor"], ["jointSrc", 0], ["jointDest", 0], ["jointRot", 45]]], ["connectorB", "Male"]]]]]]',
    ].join('\n');
    const dump = lg.parseLayoutDump(rawLog);
    const branchEntry = dump.sets.SWT.find(c => c[0] === 'branch')[1][1];
    const mainEntry = dump.sets.SWT.find(c => c[0] === 'main')[1][1];
    check('схема: парсер читает построчный журнал (MBW=/MBD=, undef→null, parent-пары)',
      dump.width === 40 && dump.radii.Short === 90 && dump.sets.STR && dump.sets.CRV
      && branchEntry.some(([key, value]) => key === 'parent' && value[0][0] === 'parentId' && value[0][1] === 'anchor')
      && mainEntry.some(([key, value]) => key === 'parent' && value === null));
    const letters = lg.parseSlotLetters(LAYOUT_FIXTURE);
    check('схема: буквы разъёмов извлечены (включая тернарники STR)',
      JSON.stringify(letters.STR) === JSON.stringify({ straight: { conA: 'A', conB: 'B' } })
      && letters.SWT.main.conA === 'A' && letters.SWT.main.conB === 'B' && letters.SWT.branch.conB === 'B');
    // Ось пути = внутренний радиус + половина ширины (90 + 20 = 110), угол 0 = +Y.
    const conSTR = lg.buildConnectorFrames(dump, letters, 'STR', {});
    check('схема: торцы прямой A(0,0)180 B(0,54)0 (путь вдоль +Y)',
      conSTR.length === 2 && conSTR[0].letter === 'A' && conSTR[0].x === 0 && conSTR[0].y === 0 && conSTR[0].angle === 180
      && conSTR[1].letter === 'B' && conSTR[1].x === 0 && conSTR[1].y === 54 && conSTR[1].angle === 0,
      JSON.stringify(conSTR.map(c => [c.letter, c.x, c.y, c.angle])));
    const conCRV = lg.buildConnectorFrames(dump, letters, 'CRV', {});
    check('схема: кривая 90° влево R_ось=110 → (−110, 110) уг=90',
      conCRV.length === 2 && Math.abs(conCRV[1].x - -110) < 0.01 && Math.abs(conCRV[1].y - 110) < 0.01 && Math.abs(conCRV[1].angle - 90) < 0.01,
      JSON.stringify(conCRV.map(c => [c.letter, c.x.toFixed(1), c.y.toFixed(1), c.angle])));
    const conSWT = lg.buildConnectorFrames(dump, letters, 'SWT', {});
    check('схема: ветка стрелки через якорь (46,0) и поворот 45° → (−31.78, 32.22) уг=90',
      conSWT.length === 3 && conSWT.some(c => c.letter === 'B' && c.x === 0 && c.y === 144 && c.angle === 0)
      && conSWT.some(c => c.letter === 'B' && Math.abs(c.x - -31.78) < 0.05 && Math.abs(c.y - 32.22) < 0.05 && Math.abs(c.angle - 90) < 0.01),
      JSON.stringify(conSWT.map(c => [c.letter, +c.x.toFixed(2), +c.y.toFixed(2), +c.angle.toFixed(1)])));
    const paths = lg.buildPiecePaths(dump, 'CRV', {});
    check('схема: путь кривой для холста — дуга R_ось=110 с центром (−110, 0)',
      paths.length === 1 && paths[0].kind === 'arc' && Math.abs(paths[0].cx - -110) < 0.01 && Math.abs(paths[0].cy) < 0.01 && Math.abs(paths[0].r - 110) < 0.01,
      JSON.stringify(paths));
    // Контур на холсте обязан начинаться в начале пути и заканчиваться на торце B —
    // для «Влево» и «Вправо» (у Right центр дуги с другой стороны, стартовый угол +180°).
    check('схема: контур кривой начинается в (0,0) и заканчивается на торце B — Left и Right',
      (() => {
        const mkDump = dir => ({
          width: 40,
          radii: { Short: 90 },
          sets: {
            CRV: [['curve', ['curve', [['curveType', 'Short'], ['curveDir', dir], ['curveAngle', 90], ['parent', null], ['connectorA', 'Female'], ['connectorB', 'Male']]]]],
          },
        });
        const fits = dir => {
          const d = mkDump(dir);
          const p = lg.buildPiecePaths(d, 'CRV', {})[0];
          const b = lg.buildConnectorFrames(d, {}, 'CRV', {}).find(c => c.slot === 'conB');
          const rad = Math.PI / 180;
          const s = { x: p.cx + p.r * Math.cos(p.a1 * rad), y: p.cy + p.r * Math.sin(p.a1 * rad) };
          const e = { x: p.cx + p.r * Math.cos(p.a2 * rad), y: p.cy + p.r * Math.sin(p.a2 * rad) };
          return Math.hypot(s.x, s.y) < 1e-6 && Math.hypot(e.x - b.x, e.y - b.y) < 1e-6;
        };
        return fits('Left') && fits('Right');
      })());
    // Стык по СЕРЕДИНЕ кривой (как у «Полудугового переезда» HCX):
    // parent(straight, src=0.5, dest=0.5, rot=90) — середина кривой должна лечь
    // ровно на середину прямой, а не уехать на радиус вверх.
    check('схема: стык по середине кривой кладёт её середину на середину прямой',
      (() => {
        const d = {
          width: 40,
          radii: { Short: 90 },
          sets: {
            HCX: [
              ['straight', ['straight', [['length', 108], ['parent', null], ['connectorA', 'Female'], ['connectorB', 'Male']]]],
              ['curve', ['curve', [['curveType', 'Short'], ['curveDir', 'Left'], ['curveAngle', 90],
                ['parent', [['parentId', 'straight'], ['jointSrc', 0.5], ['jointDest', 0.5], ['jointRot', 90]]],
                ['connectorA', 'Female'], ['connectorB', 'Male']]]],
            ],
          },
        };
        const arc = lg.buildPiecePaths(d, 'HCX', {}).find(p => p.kind === 'arc');
        const rad = Math.PI / 180;
        const midAngle = (arc.a1 + arc.a2) / 2;
        const mid = { x: arc.cx + arc.r * Math.cos(midAngle * rad), y: arc.cy + arc.r * Math.sin(midAngle * rad) };
        const conns = lg.buildConnectorFrames(d, {}, 'HCX', {});
        const near = (slot, x, y) => conns.some(c => c.slot === slot && Math.abs(c.x - x) < 0.05 && Math.abs(c.y - y) < 0.05);
        return Math.hypot(mid.x - 0, mid.y - 54) < 0.05
          && near('conA', 77.8, 21.8) && near('conB', -77.8, 21.8);
      })(), 'середина дуги должна быть в (0,54), торцы — в (±77.8, 21.8)');
    check('схема: склейка STL — счётчик треугольников суммируется',
      (() => {
        const tri = n => { const b = new ArrayBuffer(84 + n * 50); new DataView(b).setUint32(80, n, true); return b; };
        const merged = lg.mergeStl([tri(3), tri(4)]);
        return merged.byteLength === 84 + 7 * 50 && new DataView(merged).getUint32(80, true) === 7;
      })());
    check('схема: склейка STL — тело переносится и поворачивается на место в схеме',
      (() => {
        // один треугольник (0,0), (10,0), (0,10); ставим его в (100,−50) с поворотом 90°
        const body = new ArrayBuffer(84 + 50);
        const src = new DataView(body);
        src.setUint32(80, 1, true);
        [[0, 0], [10, 0], [0, 10]].forEach(([x, y], i) => {
          src.setFloat32(84 + 12 + i * 12, x, true);
          src.setFloat32(84 + 16 + i * 12, y, true);
        });
        const merged = new DataView(lg.mergeStl([body], [{ x: 100, y: -50, angle: 90 }]));
        const placed = [0, 1, 2].map(i => [merged.getFloat32(84 + 12 + i * 12, true), merged.getFloat32(84 + 16 + i * 12, true)]);
        const want = [[100, -50], [100, -40], [90, -50]];
        return placed.every((p, i) => Math.abs(p[0] - want[i][0]) < 1e-3 && Math.abs(p[1] - want[i][1]) < 1e-3);
      })());
  } catch (e) {
    check('схема: дамп и оценщик', false, String(e.message));
  }
}
// Фикстура повторяет формат аннотаций загружаемого пользователем скрипта (сам скрипт
// распространяется отдельно и в репозиторий не входит).
const RAILWAY_FIXTURE = `// Track Customization
Track_Type = "ABC"; //[ABC:Alpha, ABD:Beta delta, CDE:Gamma]
Direction = "Left"; //[Left,Right]
Both = true;
Edge = "Rounded"; // [Square, Bevel, Rounded]
Big_Radius = 1.5; // [1:0.1:1.5]
Tiny_Radius = 0.3; // [0.1:0.1:0.5]
Tint = "#f7d6a9";

/* [Straight] */
// Длина участка, кратна 18
ABC_Length = 54; //[18:18:252]
ABC_Connector_A = "Female"; //["Male","Female"]
ABC_Connector_B = "Male"; //["Male","Female"]

/* [Beta delta] */
ABD_Angle = "45"; //[45,90]
ABD_Type = "Short"; //["Short","Large"]
ABD_Connector_A = "Female"; //["Male","Female"]

module helper() { cube(1); }
helper();
// Служебные присваивания ПОСЛЕ первого module: парсер их не собирает
multiCount = 5;
TRACK_DATA = [[1, 2], [3, 4]];
`;
let rparsed = null;
try { rparsed = rp.parseRailwayScript(RAILWAY_FIXTURE); } catch (error) { rparsed = error; }
check('ж/д: скрипт разбирается без ошибок', rparsed instanceof Error ? false : true, rparsed instanceof Error ? rparsed.message : '');
if (rparsed && !(rparsed instanceof Error)) {
  check('ж/д: 3 типа и ровно 13 параметров — служебные присваивания после module не попали в схему',
    rparsed.trackTypes.length === 3 && rparsed.schema.length === 13
    && !rparsed.schema.some(p => ['multiCount', 'TRACK_DATA'].includes(p.key)),
    `типов ${rparsed.trackTypes.length}, параметров ${rparsed.schema.length}`);
  check('ж/д: диапазон → number, списки → select, логика → bool, цвет → hidden',
    rparsed.schema.find(p => p.key === 'ABC_Length').kind === 'number'
    && rparsed.schema.find(p => p.key === 'ABC_Length').min === 18
    && rparsed.schema.find(p => p.key === 'ABC_Length').max === 252
    && rparsed.schema.find(p => p.key === 'Track_Type').kind === 'select'
    && rparsed.schema.find(p => p.key === 'Direction').kind === 'select'
    && rparsed.schema.find(p => p.key === 'Both').kind === 'bool'
    && rparsed.schema.find(p => p.key === 'Tint').kind === 'hidden');
  check('ж/д: значения select — строки, вариант типа подписан по-русски',
    rparsed.schema.find(p => p.key === 'ABD_Angle').options.every(o => typeof o.value === 'string')
    && rparsed.schema.find(p => p.key === 'ABD_Angle').options[0].label === '45°'
    && rparsed.trackTypes[0].label.includes('Alpha'));
  check('ж/д: параметры привязаны к типу префиксом, остальные глобальные',
    JSON.stringify(rparsed.schema.find(p => p.key === 'ABC_Length').types) === '["ABC"]'
    && JSON.stringify(rparsed.schema.find(p => p.key === 'ABD_Type').types) === '["ABD"]'
    && !rparsed.schema.find(p => p.key === 'Direction').types);
  const defs = rp.railwayDefs({ ...rparsed.defaults, Track_Type: 'ABD', ABD_Angle: '90' }, rparsed.schema);
  check('ж/д: строки в defs в кавычках, числа без кавычек, все параметры на месте',
    defs.includes('Track_Type="ABD"') && defs.includes('ABD_Angle="90"')
    && defs.includes('ABC_Length=54') && defs.includes('Both=true') && defs.includes('Tint="#f7d6a9"')
    && defs.length === rparsed.schema.length);
  check('ж/д: опции типа выбираются по строке, defs сохраняют тип объявления',
    (() => {
      const src = [
        'Track_Type = "AAA"; //[AAA:Alpha, BBB:Beta]',
        'Num_Angle = 90; //[45,90]',
        'Str_Angle = "45"; //[45,90]',
        'Length = 54; //[18:18:252]',
        'module helper() { cube(1); }',
      ].join('\n');
      const parsed = rp.parseRailwayScript(src);
      const defs2 = rp.railwayDefs({ ...parsed.defaults, Num_Angle: '45' }, parsed.schema);
      return defs2.includes('Num_Angle=45') && defs2.includes('Str_Angle="45"') && defs2.includes('Length=54');
    })(), 'число без кавычек, строка в кавычках');
  check('ж/д: имя файла из кода типа и размеров',
    rp.railwayCode({ ...rparsed.defaults, Track_Type: 'ABC', ABC_Length: 144 }, rparsed.schema) === 'BRIO_ABC_144'
    && rp.railwayCode({ ...rparsed.defaults, Track_Type: 'ABD', ABD_Angle: '90' }, rparsed.schema) === 'BRIO_ABD_90');
  check('ж/д: валидация состояния отбрасывает мусор и ограничивает числа',
    JSON.stringify(rp.validateRailwayParams(rparsed.schema, { Track_Type: 'XXX', ABC_Length: 9999, Both: 'yes', Unknown: 1 }).ABC_Length) === '252'
    && rp.validateRailwayParams(rparsed.schema, { Track_Type: 'ABD' }).Track_Type === 'ABD'
    && rp.validateRailwayParams(rparsed.schema, { Track_Type: 'ABD' }).ABC_Length === 54);
  check('ж/д: битый файл распознаётся с понятной ошибкой',
    (() => { try { rp.parseRailwayScript('x = 1; // проверка короткого файла без параметров Track_Type'); return false; } catch (e) { return /Track_Type/.test(e.message); } })());
}

// ---------- routing: адреса вкладок и подрежимов ----------
check('routing: #/blocks, #/lego и #/railway разбираются в вкладки',
  eq(routing.parseRoute('#/blocks'), { model: 'blocks' })
  && eq(routing.parseRoute('#/lego'), { model: 'lego', legoMode: 'piece' })
  && eq(routing.parseRoute('#/railway'), { model: 'railway', railwayMode: 'piece' }));
check('routing: #/lego/sets и выбранный набор попадают в маршрут',
  eq(routing.parseRoute('#/lego/sets'), { model: 'lego', legoMode: 'sets', setId: null })
  && eq(routing.parseRoute('#/lego/sets/house'), { model: 'lego', legoMode: 'sets', setId: 'house' }));
check('routing: #/railway/layout — режим схемы, неизвестные адреса — null',
  eq(routing.parseRoute('#/railway/layout'), { model: 'railway', railwayMode: 'layout' })
  && routing.parseRoute('#m=abc') === null && routing.parseRoute('#/unknown') === null
  && routing.parseRoute('#/railway/piece') === null);
check('routing: formatRoute даёт канонические адреса и кодирует id набора',
  routing.formatRoute({ model: 'blocks' }) === '#/blocks'
  && routing.formatRoute({ model: 'lego', legoMode: 'piece' }) === '#/lego'
  && routing.formatRoute({ model: 'lego', legoMode: 'sets' }) === '#/lego/sets'
  && routing.formatRoute({ model: 'lego', legoMode: 'sets', setId: 'a b' }) === '#/lego/sets/a%20b'
  && routing.parseRoute('#/lego/sets/a%20b').setId === 'a b'
  && routing.formatRoute({ model: 'railway', railwayMode: 'layout' }) === '#/railway/layout');

console.log(failed ? `\n${failed} CHECK(S) FAILED` : '\nALL CHECKS PASSED');
process.exit(failed ? 1 : 0);
