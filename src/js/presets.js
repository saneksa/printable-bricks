// Готовые формы. rows пишутся сверху вниз (первая строка — верхняя), символы: '#' с шипом, 'o' без шипа, '.' пусто.
// label — короткая надпись на кнопке, title — подсказка при наведении.
import { gridFromRows, createGrid } from './grid.js';

function rect(w, h) { return createGrid(w, h, 1); }

export const PRESETS = [
  { id: '1x1', label: '1×1', title: 'Блок 1×1 — с него начинают тест посадки', grid: () => rect(1, 1) },
  { id: '1x2', label: '1×2', title: 'Блок 1×2', grid: () => rect(2, 1) },
  { id: '1x3', label: '1×3', title: 'Блок 1×3', grid: () => rect(3, 1) },
  { id: '1x4', label: '1×4', title: 'Блок 1×4', grid: () => rect(4, 1) },
  { id: '2x2', label: '2×2', title: 'Блок 2×2', grid: () => rect(2, 2) },
  { id: '2x3', label: '2×3', title: 'Блок 2×3', grid: () => rect(3, 2) },
  { id: '2x4', label: '2×4', title: 'Блок 2×4', grid: () => rect(4, 2) },
  { id: '4x4', label: '4×4', title: 'Блок 4×4', grid: () => rect(4, 4) },
  { id: 'L', label: 'Уголок', title: 'Уголок (L): габариты 3×3, 5 ячеек', grid: () => gridFromRows(['#..', '#..', '###']) },
  { id: 'T', label: 'Т-форма', title: 'Т-образный блок: габариты 3×3, 5 ячеек', grid: () => gridFromRows(['###', '.#.', '.#.']) },
  { id: 'cross', label: 'Крест', title: 'Крест: габариты 3×3, 5 ячеек', grid: () => gridFromRows(['.#.', '###', '.#.']) },
  { id: 'U', label: 'П-форма', title: 'П-образный блок: габариты 3×3, 7 ячеек', grid: () => gridFromRows(['#.#', '#.#', '###']) },
  { id: 'step', label: 'Ступенька', title: 'Ступенька: габариты 2×3, 5 ячеек', grid: () => gridFromRows(['##.', '###']) },
  { id: 'S', label: 'Зигзаг', title: 'S-образный (зигзаг): габариты 3×3, 5 ячеек', grid: () => gridFromRows(['.##', '##.', '#..']) },
  { id: 'plate', label: 'Платформа', title: 'Платформа 2×3 без шипов', grid: () => gridFromRows(['ooo', 'ooo']) },
];
