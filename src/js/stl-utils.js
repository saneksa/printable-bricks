// Анализ бинарного STL: габариты, объём, число треугольников. Модуль без DOM-зависимостей.

// input — ArrayBuffer или Uint8Array (допустим срез). Бросает исключение, если это не бинарный STL.
export function analyzeStl(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  if (bytes.length < 84) throw new Error('STL пуст или повреждён');
  // DataView привязывается к buffer, поэтому учитываем смещение среза.
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const triangles = dv.getUint32(80, true);
  if (84 + triangles * 50 !== bytes.length) throw new Error('Ожидался бинарный STL');
  const min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
  let volume = 0;
  const p = [0, 0, 0], q = [0, 0, 0], r = [0, 0, 0];
  for (let i = 0; i < triangles; i++) {
    // раскладка: 80 байт заголовок, uint32 число треугольников, затем по 50 байт на треугольник
    // (12 байт нормаль + 3 вершины по 12 байт + 2 байт атрибуты)
    const o = 84 + i * 50 + 12;
    for (let k = 0; k < 3; k++) {
      const v = k === 0 ? p : k === 1 ? q : r;
      v[0] = dv.getFloat32(o + k * 12, true);
      v[1] = dv.getFloat32(o + k * 12 + 4, true);
      v[2] = dv.getFloat32(o + k * 12 + 8, true);
      for (let c = 0; c < 3; c++) {
        if (v[c] < min[c]) min[c] = v[c];
        if (v[c] > max[c]) max[c] = v[c];
      }
    }
    // знакопеременная сумма тетраэдров относительно начала координат
    volume += (p[0] * (q[1] * r[2] - q[2] * r[1]) - p[1] * (q[0] * r[2] - q[2] * r[0]) + p[2] * (q[0] * r[1] - q[1] * r[0])) / 6;
  }
  return { triangles, min, max, size: max.map((v, i) => v - min[i]), volume: Math.abs(volume) };
}

// Оценка массы детали из PLA (плотность 1,24 г/см³). Модель уже полая, поэтому объём STL ≈ объём пластика.
export function plaGrams(volumeMm3) {
  return volumeMm3 / 1000 * 1.24;
}

// Помещается ли деталь на типовой стол принтера 220×220 мм при высоте 250 мм.
export function fitsPrinter(size, bed = [220, 220, 250]) {
  return size[0] <= bed[0] && size[1] <= bed[1] && size[2] <= bed[2];
}

// Число в русском формате: 31,5 (а в аргументах OpenSCAD всегда точка — см. formatScadValue).
export function formatNumber(value, digits = 1) {
  return Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 0, maximumFractionDigits: digits });
}
