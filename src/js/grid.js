// Сетка фигуры. Индексация как в cell_map скрипта: grid[y][x], y — строка, x — столбец.
// Значения: 0 — пусто, 1 — ячейка с шипом, 2 — ячейка без шипа.
// Ориентация: строка y = 0 — передний край (в 2D-редакторе рисуется НИЖНЕЙ строкой), x растёт слева направо.
// Модуль без DOM-зависимостей.

export const MAX_GRID = 20; // как и диапазон [1:20] в скрипте

export function createGrid(w, h, fill = 0) {
  return Array.from({ length: h }, () => Array(w).fill(fill));
}
export function cloneGrid(g) {
  return g.map(row => row.slice());
}
export function gridWidth(g) { return g.length ? g[0].length : 0; }
export function gridHeight(g) { return g.length; }

// Изменение размера сетки; содержимое остаётся привязанным к левому нижнему углу (x = 0, y = 0).
// max — предел для конкретной модели (у Lego допускаются большие основания).
export function resizeGrid(g, w, h, max = MAX_GRID) {
  if (w < 1 || h < 1 || w > max || h > max) throw new Error(`Размер сетки должен быть от 1 до ${max}`);
  const out = createGrid(w, h);
  for (let y = 0; y < Math.min(h, g.length); y++) {
    for (let x = 0; x < Math.min(w, g[0].length); x++) out[y][x] = g[y][x];
  }
  return out;
}

// Обрезает пустые строки и столбцы по краям. Возвращает null, если сетка пуста.
export function trimGrid(g) {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (let y = 0; y < g.length; y++) {
    for (let x = 0; x < g[y].length; x++) {
      if (!g[y][x]) continue;
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    }
  }
  if (minX === Infinity) return null;
  const out = createGrid(maxX - minX + 1, maxY - minY + 1);
  for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) out[y - minY][x - minX] = g[y][x];
  return out;
}

export function countCells(g) {
  let n = 0;
  for (const row of g) for (const v of row) if (v) n++;
  return n;
}

// Число отдельных «островов» (соединение только по сторонам, без диагоналей).
export function countIslands(g) {
  const h = g.length, w = h ? g[0].length : 0;
  const seen = createGrid(w, h, false);
  let islands = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!g[y][x] || seen[y][x]) continue;
      islands++;
      const stack = [[x, y]];
      seen[y][x] = true;
      while (stack.length) {
        const [cx, cy] = stack.pop();
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = cx + dx, ny = cy + dy;
          if (nx >= 0 && ny >= 0 && nx < w && ny < h && g[ny][nx] && !seen[ny][nx]) {
            seen[ny][nx] = true;
            stack.push([nx, ny]);
          }
        }
      }
    }
  }
  return islands;
}

export function mirrorX(g) { return g.map(row => row.slice().reverse()); }
export function mirrorY(g) { return g.slice().reverse(); }
// Поворот на 90° по часовой стрелке (если смотреть сверху на 2D-редактор: нижний ряд уходит в левый столбец,
// левый столбец приходит наверх). То же самое, что поворот на -90° вокруг Z в модели.
export function rotateCW(g) {
  const h = g.length, w = h ? g[0].length : 0;
  const out = createGrid(h, w); // ширина и высота меняются местами
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out[w - 1 - x][y] = g[y][x];
  return out;
}

// Все ячейки от (x0,y0) до (x1,y1) включительно (алгоритм Брезенхэма) — для непрерывного рисования мышью.
export function lineCells(x0, y0, x1, y1) {
  const cells = [];
  let dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
  let err = dx + dy;
  for (;;) {
    cells.push([x0, y0]);
    if (x0 === x1 && y0 === y1) break;
    const e2 = 2 * err;
    if (e2 >= dy) { err += dy; x0 += sx; }
    if (e2 <= dx) { err += dx; y0 += sy; }
  }
  return cells;
}

// Пресет → сетка. Строки пишутся СВЕРХУ ВНИЗ, как фигура выглядит на рисунке:
// первая строка — верхняя (задний край), последняя — нижняя (передний край, y = 0).
// '#' или '1' — ячейка с шипом, 'o' или '2' — ячейка без шипа, '.' или ' ' — пусто.
export function gridFromRows(rows) {
  const h = rows.length, w = rows[0].length;
  const g = createGrid(w, h);
  for (let r = 0; r < h; r++) {
    if (rows[r].length !== w) throw new Error('Все строки пресета должны быть одинаковой длины');
    for (let x = 0; x < w; x++) {
      const ch = rows[r][x];
      g[h - 1 - r][x] = (ch === '1' || ch === '#') ? 1 : (ch === '2' || ch === 'o') ? 2 : 0;
    }
  }
  return g;
}

// Код фигуры для имени файла и заголовка: «1x4» для полного прямоугольника — по соглашению проекта
// (cells_x = 4, cells_y = 1), то есть <строки>x<столбцы>. Для непрямоугольной фигуры добавляется число ячеек: «3x3_5cells».
export function shapeCode(g) {
  const t = trimGrid(g);
  if (!t) return 'empty';
  const h = t.length, w = t[0].length;
  const cells = countCells(t);
  return cells === w * h ? `${h}x${w}` : `${h}x${w}_${cells}cells`;
}

// Название фигуры для интерфейса: «1×4» или «3×3, 5 ячеек».
export function shapeLabel(g) {
  const t = trimGrid(g);
  if (!t) return 'пустая фигура';
  const h = t.length, w = t[0].length;
  const cells = countCells(t);
  return cells === w * h ? `${h}×${w}` : `${h}×${w}, ${cells} ячеек`;
}
