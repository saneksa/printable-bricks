// Мини-превью детали: изометрический рендер бинарного STL в canvas → data-URL.
// Нужно для палитры в левой колонке: вместо названий в списке — как деталь выглядит.
// Рендер свой, без three.js: ортографическая изометрия + z-буфер + простое освещение.

const COS30 = Math.cos(Math.PI / 6);
const SIN30 = 0.5;
const LIGHT = (() => {
  const v = [0.35, -0.45, 0.82];
  const len = Math.hypot(...v);
  return v.map(c => c / len);
})();

// Проекция точки модели (z — вверх) в экранные координаты и «глубину» вдоль взгляда.
function project(x, y, z) {
  return {
    x: (x - y) * COS30,
    y: (x + y) * SIN30 - z,
    d: x + y + z, // больше = ближе к зрителю
  };
}

function parseStl(buf) {
  const view = new DataView(buf);
  const count = view.getUint32(80, true);
  const tris = new Float32Array(count * 9);
  for (let i = 0; i < count; i++) {
    const base = 84 + i * 50 + 12;
    for (let v = 0; v < 3; v++) {
      const o = base + v * 12;
      tris[i * 9 + v * 3] = view.getFloat32(o, true);
      tris[i * 9 + v * 3 + 1] = view.getFloat32(o + 4, true);
      tris[i * 9 + v * 3 + 2] = view.getFloat32(o + 8, true);
    }
  }
  return { tris, count };
}

function shadeColor(hex, k) {
  const r = parseInt(hex.slice(1, 3), 16);
  const g = parseInt(hex.slice(3, 5), 16);
  const b = parseInt(hex.slice(5, 7), 16);
  const m = v => Math.max(0, Math.min(255, Math.round(v * k)));
  return [m(r), m(g), m(b)];
}

// stl — ArrayBuffer бинарного STL; возвращает data-URL картинки (или null, если пусто).
export function stlPreview(stl, { width = 168, height = 126, color = '#f0d2a8' } = {}) {
  let parsed;
  try {
    parsed = parseStl(stl);
  } catch (error) {
    return null;
  }
  const { tris, count } = parsed;
  if (!count) return null;

  // 1) габарит проекции
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const pts = new Float32Array(count * 3 * 3); // экранные x, y и глубина
  for (let i = 0; i < count; i++) {
    for (let v = 0; v < 3; v++) {
      const o = i * 9 + v * 3;
      const p = project(tris[o], tris[o + 1], tris[o + 2]);
      const k = (i * 3 + v) * 3;
      pts[k] = p.x; pts[k + 1] = p.y; pts[k + 2] = p.d;
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
  }
  const spanX = Math.max(maxX - minX, 1e-6);
  const spanY = Math.max(maxY - minY, 1e-6);
  const pad = 0.09;
  const scale = Math.min((width * (1 - 2 * pad)) / spanX, (height * (1 - 2 * pad)) / spanY);
  const ox = (width - spanX * scale) / 2 - minX * scale;
  const oy = (height - spanY * scale) / 2 - minY * scale;

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(width, height);
  const depth = new Float32Array(width * height).fill(-Infinity);
  const data = img.data;

  for (let i = 0; i < count; i++) {
    const k = i * 9;
    const a = pts[i * 9], b = pts[i * 9 + 3], c = pts[i * 9 + 6];
    // отбраковка вырожденных
    const area = (b - a) * (pts[i * 9 + 7] - pts[i * 9 + 1]) - (pts[i * 9 + 4] - a) * (c - pts[i * 9 + 1]);
    if (Math.abs(area) < 1e-9) continue;

    // нормаль в системе модели для освещения
    const ax = tris[k], ay = tris[k + 1], az = tris[k + 2];
    const bx = tris[k + 3], by = tris[k + 4], bz = tris[k + 5];
    const cx = tris[k + 6], cy = tris[k + 7], cz = tris[k + 8];
    const ux = bx - ax, uy = by - ay, uz = bz - az;
    const vx = cx - ax, vy = cy - ay, vz = cz - az;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const nlen = Math.hypot(nx, ny, nz) || 1;
    nx /= nlen; ny /= nlen; nz /= nlen;
    if (nz < 0) { nx = -nx; ny = -ny; nz = -nz; }
    const lambert = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
    const [r, g, bl] = shadeColor(color, 0.45 + 0.62 * lambert);

    // экранные координаты треугольника
    const x0 = pts[i * 9] * scale + ox, y0 = pts[i * 9 + 1] * scale + oy, d0 = pts[i * 9 + 2];
    const x1 = pts[i * 9 + 3] * scale + ox, y1 = pts[i * 9 + 4] * scale + oy, d1 = pts[i * 9 + 5];
    const x2 = pts[i * 9 + 6] * scale + ox, y2 = pts[i * 9 + 7] * scale + oy, d2 = pts[i * 9 + 8];

    const minPX = Math.max(0, Math.floor(Math.min(x0, x1, x2)));
    const maxPX = Math.min(width - 1, Math.ceil(Math.max(x0, x1, x2)));
    const minPY = Math.max(0, Math.floor(Math.min(y0, y1, y2)));
    const maxPY = Math.min(height - 1, Math.ceil(Math.max(y0, y1, y2)));
    const den = (y1 - y2) * (x0 - x2) + (x2 - x1) * (y0 - y2);
    if (Math.abs(den) < 1e-9) continue;

    for (let py = minPY; py <= maxPY; py++) {
      const sy = py + 0.5;
      for (let px = minPX; px <= maxPX; px++) {
        const sx = px + 0.5;
        const w0 = ((y1 - y2) * (sx - x2) + (x2 - x1) * (sy - y2)) / den;
        const w1 = ((y2 - y0) * (sx - x2) + (x0 - x2) * (sy - y2)) / den;
        const w2 = 1 - w0 - w1;
        if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
        const d = w0 * d0 + w1 * d1 + w2 * d2;
        const pixel = py * width + px;
        if (d <= depth[pixel]) continue;
        depth[pixel] = d;
        const o = pixel * 4;
        data[o] = r; data[o + 1] = g; data[o + 2] = bl; data[o + 3] = 255;
      }
    }
  }

  ctx.putImageData(img, 0, 0);
  return canvas.toDataURL('image/png');
}
