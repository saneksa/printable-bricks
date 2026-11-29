// Редактор схемы дороги: SVG-холст (вид сверху), перетаскивание деталей
// с прилипанием к совместным торцам, подсветка открытых концов. Состояние раскладки
// (список деталей) хранится снаружи — редактор читает его через getContext() и
// сообщает об изменениях через колбэки. Локальные кадры разъёмов (piece.frames)
// и контуры (piece.paths) считаются снаружи по дампу скрипта и приходят готовыми.
const SNAP_DIST = 25; // радиус прилипания, мм

// createLayoutEditor({ svg, getContext, onMove, onDrop, onSelect })
//   getContext()  → { pieces, selectedId }
//   onMove(id, x, y)                        — деталь перемещена (каждое движение мыши)
//   onDrop(id, x, y, angle, genderFixes)    — деталь отпущена (genderFixes: {paramKey: пол})
//   onSelect(id | null)                     — выбрана деталь / фон
//   refresh()                               — перерисовать по текущему состоянию
export function createLayoutEditor({ svg, getContext, onMove, onDrop, onSelect }) {
  const NS = 'http://www.w3.org/2000/svg';
  const view = { vx: -60, vy: -60, vw: 600 }; // окно: vx/vy — левый верхний угол (мм), vw — ширина (мм)
  let drag = null;  // { id, grabDX, grabDY, moved, candidate, genderFixes }
  let pan = null;   // { px, py, vx, vy }

  svg.innerHTML = '';
  svg.setAttribute('preserveAspectRatio', 'xMidYMid meet');
  const root = document.createElementNS(NS, 'g');
  root.setAttribute('transform', 'scale(1,-1)'); // геометрия в математических координатах (Y вверх)
  svg.appendChild(root);

  const applyView = () => {
    const aspect = svg.clientHeight ? svg.clientWidth / svg.clientHeight : 1.5;
    svg.setAttribute('viewBox', `${view.vx} ${view.vy} ${view.vw} ${view.vw / aspect}`);
  };

  // Пересчёт экранных координат в мировые. Корень холста масштабирован (1,-1),
  // поэтому вертикаль зеркальна: видимая полоса мира — от −(vy+vh) до −vy.
  const viewHeight = () => {
    const aspect = svg.clientHeight ? svg.clientWidth / svg.clientHeight : 1.5;
    return view.vw / aspect;
  };
  const toWorld = event => {
    const rect = svg.getBoundingClientRect();
    const vh = view.vw / (rect.width / rect.height);
    return {
      x: view.vx + (event.clientX - rect.left) / rect.width * view.vw,
      y: -view.vy - (event.clientY - rect.top) / rect.height * vh,
    };
  };

  function norm(a) { return ((a % 360) + 360) % 360; }

  // Локальные кадры разъёмов детали с фактическими полами из параметров
  function pieceLocalConnectors(piece) {
    if (!piece.frames) return [];
    return piece.frames.map(c => {
      const gender = c.paramKey && piece.params[c.paramKey] !== undefined ? piece.params[c.paramKey] : c.gender;
      return { ...c, gender };
    });
  }

  // Кадры разъёмов детали в мировых координатах (с фактическими полами из параметров)
  function pieceConnectors(piece) {
    const cosA = Math.cos(piece.angle * Math.PI / 180);
    const sinA = Math.sin(piece.angle * Math.PI / 180);
    return pieceLocalConnectors(piece).map(c => ({
      ...c,
      worldX: piece.x + c.x * cosA - c.y * sinA,
      worldY: piece.y + c.x * sinA + c.y * cosA,
      worldAngle: norm(c.angle + piece.angle),
    }));
  }

  function drawPiece(g, piece, selected) {
    for (const p of piece.paths || []) {
      let el;
      if (p.kind === 'straight') {
        el = document.createElementNS(NS, 'line');
        el.setAttribute('x1', p.x1); el.setAttribute('y1', p.y1);
        el.setAttribute('x2', p.x2); el.setAttribute('y2', p.y2);
      } else {
        const a1 = p.a1 * Math.PI / 180, a2 = p.a2 * Math.PI / 180;
        const x1 = p.cx + p.r * Math.cos(a1), y1 = p.cy + p.r * Math.sin(a1);
        const x2 = p.cx + p.r * Math.cos(a2), y2 = p.cy + p.r * Math.sin(a2);
        const sweep = p.a2 > p.a1 ? 1 : 0;
        const large = Math.abs(p.a2 - p.a1) > 180 ? 1 : 0;
        el = document.createElementNS(NS, 'path');
        el.setAttribute('d', `M ${x1} ${y1} A ${p.r} ${p.r} 0 ${large} ${sweep} ${x2} ${y2}`);
      }
      el.setAttribute('fill', 'none');
      el.setAttribute('stroke', selected ? '#2f7de1' : '#8fa0b8');
      el.setAttribute('stroke-width', piece.width || 40);
      el.setAttribute('stroke-linecap', 'butt');
      g.appendChild(el);
    }
  }

  function drawConnectors(g, conns, selected) {
    for (const c of conns) {
      const dot = document.createElementNS(NS, 'circle');
      dot.setAttribute('cx', c.x); dot.setAttribute('cy', c.y);
      dot.setAttribute('r', 4);
      dot.setAttribute('fill', c.gender === 'Male' ? '#2f7de1' : '#e8a13c');
      if (selected) dot.setAttribute('stroke', '#1d5ab0');
      g.appendChild(dot);
    }
  }

  // Подписи торцов выбранной детали: буква A/B/C… (как в панели параметров) + цвет пола.
  // Размер подписи постоянный на экране, поэтому считаем его в миллиметрах от масштаба.
  function drawConnectorLabels(g, conns) {
    const px = svg.clientWidth || 1000;
    const font = Math.max(0.5, (11 * view.vw) / px);
    for (const c of conns) {
      if (!c.letter) continue;
      const a = c.worldAngle * Math.PI / 180;
      const cx = c.worldX + Math.cos(a) * font * 1.9;
      const cy = c.worldY + Math.sin(a) * font * 1.9;
      // Корень холста отражён по Y — разворачиваем подпись обратно, чтобы она читалась.
      const wrap = document.createElementNS(NS, 'g');
      wrap.setAttribute('transform', `translate(${cx} ${cy}) scale(1 -1)`);
      const bubble = document.createElementNS(NS, 'circle');
      bubble.setAttribute('r', font * 0.95);
      bubble.setAttribute('fill', '#ffffff');
      bubble.setAttribute('stroke', c.gender === 'Male' ? '#2f7de1' : '#e8a13c');
      bubble.setAttribute('stroke-width', font * 0.2);
      const text = document.createElementNS(NS, 'text');
      text.setAttribute('text-anchor', 'middle');
      text.setAttribute('dominant-baseline', 'central');
      text.setAttribute('font-size', font * 1.25);
      text.setAttribute('font-weight', '700');
      text.setAttribute('font-family', 'system-ui, sans-serif');
      text.setAttribute('fill', '#1d2b3a');
      text.textContent = c.letter;
      wrap.append(bubble, text);
      g.appendChild(wrap);
    }
  }

  function render() {
    const ctx = getContext();
    root.replaceChildren();
    applyView();
    if (!ctx) return;
    const { pieces, selectedId } = ctx;

    // сетка 18 мм — только в видимой полосе мира
    const grid = document.createElementNS(NS, 'g');
    const step = 18;
    const vh = viewHeight();
    const x0 = Math.floor(view.vx / step) * step;
    const y0 = Math.floor(-(view.vy + vh) / step) * step;
    const x1 = view.vx + view.vw;
    const y1 = -view.vy;
    for (let x = x0; x <= x1; x += step) {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x); l.setAttribute('y1', y0);
      l.setAttribute('x2', x); l.setAttribute('y2', y1);
      l.setAttribute('stroke', '#dde3ea'); l.setAttribute('stroke-width', Math.max(0.4, view.vw / 300));
      grid.appendChild(l);
    }
    for (let y = y0; y <= y1; y += step) {
      const l = document.createElementNS(NS, 'line');
      l.setAttribute('x1', x0); l.setAttribute('y1', y);
      l.setAttribute('x2', x1); l.setAttribute('y2', y);
      l.setAttribute('stroke', '#dde3ea'); l.setAttribute('stroke-width', Math.max(0.4, view.vw / 300));
      grid.appendChild(l);
    }
    root.appendChild(grid);

    for (const piece of pieces) {
      if (!piece.frames) continue; // кадры ещё считаются — деталь появится, когда дамп будет готов
      const g = document.createElementNS(NS, 'g');
      g.dataset.id = piece.id;
      // Положение и поворот детали задаются здесь; пути и разъёмы — в её локальных координатах.
      g.setAttribute('transform', `translate(${piece.x} ${piece.y}) rotate(${piece.angle})`);
      drawPiece(g, piece, piece.id === selectedId);
      drawConnectors(g, pieceLocalConnectors(piece), piece.id === selectedId);
      root.appendChild(g);
    }

    // Подписи торцов — поверх деталей, только у выбранной (иначе холст пестрит).
    const selectedPiece = pieces.find(piece => piece.id === selectedId);
    if (selectedPiece && selectedPiece.frames) {
      const labels = document.createElementNS(NS, 'g');
      drawConnectorLabels(labels, pieceConnectors(selectedPiece));
      root.appendChild(labels);
    }

    if (drag && drag.candidate) {
      const ring = document.createElementNS(NS, 'circle');
      ring.setAttribute('cx', drag.candidate.target.worldX);
      ring.setAttribute('cy', drag.candidate.target.worldY);
      ring.setAttribute('r', 12);
      ring.setAttribute('fill', 'none');
      ring.setAttribute('stroke', '#2fa14e');
      ring.setAttribute('stroke-width', 3);
      root.appendChild(ring);
    }

    // Подсветка торца, который «держат»: именно он стыкуется в первую очередь.
    if (drag && drag.heldIndex != null && drag.heldIndex >= 0) {
      const draggedPiece = pieces.find(piece => piece.id === drag.id);
      const held = draggedPiece && draggedPiece.frames ? pieceConnectors(draggedPiece)[drag.heldIndex] : null;
      if (held) {
        const px = svg.clientWidth || 1000;
        const font = Math.max(0.5, (11 * view.vw) / px);
        const halo = document.createElementNS(NS, 'circle');
        halo.setAttribute('cx', held.worldX);
        halo.setAttribute('cy', held.worldY);
        halo.setAttribute('r', font * 1.25);
        halo.setAttribute('fill', 'none');
        halo.setAttribute('stroke', '#2f7de1');
        halo.setAttribute('stroke-width', font * 0.35);
        halo.setAttribute('stroke-dasharray', `${font * 0.5} ${font * 0.4}`);
        root.appendChild(halo);
      }
    }
  }

  // Поиск ближайшего торца для стыковки. Приоритет — у торца, за который взялись
  // (он ближе всех к курсору): сложную деталь удобно цеплять именно этим концом,
  // а не тем, который случайно оказался ближе к чужому торцу.
  function findSnap(piece, ctx, heldIndex = -1) {
    const myConns = pieceConnectors(piece);
    let best = null;
    let bestHeld = null;
    for (let index = 0; index < myConns.length; index++) {
      const c1 = myConns[index];
      for (const other of ctx.pieces) {
        if (other.id === piece.id || !other.frames) continue;
        for (const c2 of pieceConnectors(other)) {
          const sameGender = c1.gender === c2.gender;
          if (sameGender && !c1.paramKey) continue; // пол не подстроить — такая стыковка невозможна
          const dist = Math.hypot(c1.worldX - c2.worldX, c1.worldY - c2.worldY);
          if (dist >= SNAP_DIST) continue;
          const candidate = { dist, mine: c1, target: c2, sameGender, mineIndex: index };
          // при равном расстоянии предпочитаем готовую пару штекер↔гнездо
          const better = !best || dist < best.dist - 0.001
            || (Math.abs(dist - best.dist) <= 0.001 && best.sameGender && !sameGender);
          if (better) best = candidate;
          if (index === heldIndex && (!bestHeld || dist < bestHeld.dist)) bestHeld = candidate;
        }
      }
    }
    return bestHeld || best;
  }

  // Индекс торца, который «держат»: ближайший к курсору.
  function nearestConnectorIndex(piece, pointer) {
    const conns = pieceConnectors(piece);
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < conns.length; i++) {
      const d = Math.hypot(conns[i].worldX - pointer.x, conns[i].worldY - pointer.y);
      if (d < bestDist) { bestDist = d; best = i; }
    }
    return best;
  }

  svg.addEventListener('pointerdown', event => {
    const targetPiece = event.target.closest('g[data-id]');
    if (!targetPiece) {
      const world = toWorld(event);
      pan = { px: event.clientX, py: event.clientY, vx: view.vx, vy: view.vy, world };
      onSelect(null);
      return;
    }
    const id = Number(targetPiece.dataset.id);
    onSelect(id);
    const ctx = getContext();
    const piece = ctx.pieces.find(p => p.id === id);
    if (!piece) return;
    const world = toWorld(event);
    drag = { id, grabDX: world.x - piece.x, grabDY: world.y - piece.y, moved: false, candidate: null, genderFixes: {} };
    // Захват указателя может не сработать на очень быстром клике — тогда отпускание
    // придёт не на холст; это не повод бросать перетаскивание (страхуемся ниже).
    try { svg.setPointerCapture(event.pointerId); } catch (error) { /* без захвата тоже работает */ }
  });

  // Завершить перетаскивание/панораму. Вызывается и по pointerup, и по страховкам
  // (pointercancel, потеря захвата, движение с отпущенной кнопкой), иначе деталь
  // «залипает» в руке и продолжает ездить за курсором.
  function finishGesture() {
    if (pan) { pan = null; return; }
    if (!drag) return;
    const { id, genderFixes, moved } = drag;
    drag = null;
    if (!moved) { render(); return; } // простой клик — только выбор
    const ctx = getContext();
    const piece = ctx.pieces.find(p => p.id === id);
    if (!piece) { render(); return; }
    onDrop(id, piece.x, piece.y, piece.angle, genderFixes || {});
    render();
  }

  svg.addEventListener('pointerup', finishGesture);
  svg.addEventListener('pointercancel', finishGesture);
  svg.addEventListener('lostpointercapture', finishGesture);

  svg.addEventListener('pointermove', event => {
    // Кнопка уже отпущена, а мы ещё «держим» — браузер не доставил pointerup.
    if ((drag || pan) && event.pointerType === 'mouse' && event.buttons === 0) {
      finishGesture();
      return;
    }
    if (pan) {
      const rect = svg.getBoundingClientRect();
      const scale = view.vw / rect.width;
      view.vx = pan.vx - (event.clientX - pan.px) * scale;
      // вертикаль зеркальна: мышь вниз — мир уезжает вниз, значит vy в SVG-координатах уменьшается
      view.vy = pan.vy - (event.clientY - pan.py) * scale;
      render();
      return;
    }
    if (!drag) return;
    const ctx = getContext();
    const piece = ctx.pieces.find(p => p.id === drag.id);
    if (!piece) return;
    const world = toWorld(event);
    let nx = world.x - drag.grabDX;
    let ny = world.y - drag.grabDY;
    // пробуем прилипнуть: временная позиция и поиск торца с приоритетом «взятого»
    piece.x = nx; piece.y = ny;
    drag.heldIndex = nearestConnectorIndex(piece, world);
    const snap = findSnap(piece, ctx, drag.heldIndex);
    if (snap) {
      // кадр прилипания: мой торец на место чужого, углы противоположны
      const pieceAngle = norm(snap.target.worldAngle + 180 - snap.mine.angle);
      const rad = pieceAngle * Math.PI / 180;
      const cosA = Math.cos(rad), sinA = Math.sin(rad);
      piece.x = snap.target.worldX - (snap.mine.x * cosA - snap.mine.y * sinA);
      piece.y = snap.target.worldY - (snap.mine.x * sinA + snap.mine.y * cosA);
      piece.angle = pieceAngle;
      // Подстройка пола моего разъёма под чужой (штекер ↔ гнездо).
      drag.genderFixes = {};
      if (snap.mine.paramKey && piece.params[snap.mine.paramKey] === snap.target.gender) {
        drag.genderFixes[snap.mine.paramKey] = snap.target.gender === 'Male' ? 'Female' : 'Male';
        piece.params[snap.mine.paramKey] = drag.genderFixes[snap.mine.paramKey];
      }
      drag.candidate = snap;
    } else {
      piece.x = nx; piece.y = ny;
      if (drag.genderFixes && Object.keys(drag.genderFixes).length) {
        for (const [key, value] of Object.entries(drag.genderFixes)) {
          piece.params[key] = value === 'Male' ? 'Female' : 'Male'; // откат подстройки
        }
        drag.genderFixes = {};
      }
      drag.candidate = null;
    }
    drag.moved = true;
    render();
    onMove(piece.id, piece.x, piece.y);
  });

  svg.addEventListener('wheel', event => {
    event.preventDefault();
    const world = toWorld(event);
    const factor = event.deltaY > 0 ? 1.15 : 0.87;
    const svgY = -world.y; // точка под курсором в SVG-координатах (вертикаль зеркальна)
    view.vx = world.x - (world.x - view.vx) * factor;
    view.vy = svgY - (svgY - view.vy) * factor;
    view.vw *= factor;
    render();
  }, { passive: false });

  // Начало мира — внизу холста с запасом: раскладка растёт вверх (mirror по Y).
  view.vy = -viewHeight() + 120;
  applyView();
  return {
    render,
    refresh: render, // синоним: перерисовать по текущему состоянию
    setView: v => { Object.assign(view, v); render(); },
    getView: () => ({ ...view }),
  };
}
