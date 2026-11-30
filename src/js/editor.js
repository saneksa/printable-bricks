// 2D-редактор формы: сетка кнопок-ячеек. Рисование мышью или пальцем с непрерывным ведением,
// правая кнопка — стереть. Сама сетка хранится ВЫШЕ (в состоянии приложения); редактор только
// записывает значения в неё и вызывает onChange.
import { lineCells } from './grid.js';

// createEditor(container, { getGrid, getTool, onChange, isReadOnly })
//   getGrid()  → массив строк grid[y][x] со значениями 0 | 1 | 2 (grid.js)
//   getTool()  → чем рисовать: 1 (с шипом) | 2 (без шипа) | 0 (ластик)
//   onChange() → вызывается после каждого изменения ячеек
//   isReadOnly() → (необязательно) true — сетка только для показа (прямоугольник шасси и т. п.)
// Возвращает { refresh() } — перерисовать после внешнего изменения сетки (пресет, поворот, размер поля).
export function createEditor(container, { getGrid, getTool, onChange, isReadOnly }) {
  let painting = false;   // кнопка мыши зажата
  let paintValue = 1;     // чем рисуем в текущем движении
  let last = null;        // [x, y] последней обработанной ячейки
  const locked = () => !!(isReadOnly && isReadOnly());

  const describe = value => (value === 1 ? 'ячейка с шипом' : value === 2 ? 'ячейка без шипа' : 'пусто');

  // Кнопка ячейки по координатам сетки. В DOM строки идут СВЕРХУ ВНИЗ, а y = 0 — это НИЖНЯЯ строка,
  // поэтому номер строки в DOM равен (rows - 1 - y).
  function cellButton(x, y) {
    const grid = getGrid();
    const rows = grid.length;
    const cols = rows ? grid[0].length : 0;
    return container.children[(rows - 1 - y) * cols + x] || null;
  }

  function showValue(x, y) {
    const value = getGrid()[y][x];
    const button = cellButton(x, y);
    if (!button) return;
    button.className = 'cell' + (value === 1 ? ' cell--stud' : value === 2 ? ' cell--flat' : '');
    button.setAttribute('aria-label', `Столбец ${x + 1}, ряд снизу ${y + 1}: ${describe(value)}`);
  }

  function refresh() {
    const grid = getGrid();
    const rows = grid.length;
    const cols = rows ? grid[0].length : 0;
    // Вписываем сетку в квадратную рамку .editor-box. Для больших полей (основания
    // до 28×28) уменьшаем промежутки, иначе сетка не помещается в рамку.
    const box = container.parentElement;
    const span = Math.max(cols, rows);
    const gap = span > 16 ? 2 : 4;
    const inner = Math.min(box.clientWidth, box.clientHeight) - 12 - (span - 1) * gap;
    const cell = Math.max(4, Math.floor(inner / span));
    container.style.gap = `${gap}px`;
    container.style.setProperty('--cols', cols);
    container.style.setProperty('--rows', rows);
    container.style.setProperty('--cell', `${cell}px`);

    const fragment = document.createDocumentFragment();
    // ВАЖНО: строки идут СНИЗУ ВВЕРХ — первой в DOM ставится строка y = rows - 1 (задний край), последней — y = 0 (передний край).
    for (let y = rows - 1; y >= 0; y--) {
      for (let x = 0; x < cols; x++) {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.x = x;
        button.dataset.y = y;
        fragment.appendChild(button);
      }
    }
    container.replaceChildren(fragment);
    for (let y = 0; y < rows; y++) for (let x = 0; x < cols; x++) showValue(x, y);
  }

  function paint(x, y) {
    const grid = getGrid();
    if (grid[y] === undefined || grid[y][x] === undefined || grid[y][x] === paintValue) return;
    grid[y][x] = paintValue;
    showValue(x, y);
  }

  function cellFromPoint(clientX, clientY) {
    const element = document.elementFromPoint(clientX, clientY);
    const cell = element && element.closest ? element.closest('.cell') : null;
    return cell && container.contains(cell) ? cell : null;
  }

  container.addEventListener('pointerdown', event => {
    const cell = event.target.closest('.cell');
    if (!cell || !container.contains(cell) || locked()) return;
    event.preventDefault(); // не тянуть выделение текста и не прокручивать страницу
    painting = true;
    paintValue = event.button === 2 ? 0 : getTool();
    const x = Number(cell.dataset.x);
    const y = Number(cell.dataset.y);
    paint(x, y);
    last = [x, y];
    // Захват указателя: события продолжают приходить редактору, даже если курсор ушёл за его пределы.
    container.setPointerCapture(event.pointerId);
    onChange();
  });

  container.addEventListener('pointermove', event => {
    if (!painting || locked()) return;
    const cell = cellFromPoint(event.clientX, event.clientY);
    if (!cell) return;
    const x = Number(cell.dataset.x);
    const y = Number(cell.dataset.y);
    if (last && last[0] === x && last[1] === y) return;
    // События приходят дискретно: при быстром движении заполняем ячейки на прямой между двумя событиями.
    for (const [cx, cy] of last ? lineCells(last[0], last[1], x, y) : [[x, y]]) paint(cx, cy);
    last = [x, y];
    onChange();
  });

  // Клик с клавиатуры (Enter или пробел на сфокусированной ячейке): у такого события detail === 0.
  container.addEventListener('click', event => {
    if (event.detail !== 0 || locked()) return;
    const cell = event.target.closest('.cell');
    if (!cell || !container.contains(cell)) return;
    paintValue = getTool();
    paint(Number(cell.dataset.x), Number(cell.dataset.y));
    onChange();
  });

  const stop = () => { painting = false; last = null; };
  container.addEventListener('pointerup', stop);
  container.addEventListener('pointercancel', stop);
  container.addEventListener('lostpointercapture', stop);
  container.addEventListener('contextmenu', event => event.preventDefault());

  new ResizeObserver(() => refresh()).observe(container.parentElement);

  return { refresh };
}
