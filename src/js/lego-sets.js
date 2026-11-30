// Готовые наборы Lego: что и сколько печатать. Детали задаются типом (part),
// шириной и высотой в ячейках (w — вдоль X, h — вдоль Y) и количеством.
// Наборы не привязаны к цвету: STL бесцветный, цвет выбирается в слайсере.

export const LEGO_PART_LABELS = {
  brick: 'Кирпич',
  plate: 'Пластина',
  baseplate: 'Основание',
};

// Для кирпичей и пластин название как у LEGO — «строки×столбцы» (2×4),
// для основания — «ширина×высота» (8×8).
export function legoSetItemLabel(item) {
  const size = item.part === 'baseplate' ? `${item.w}×${item.h}` : `${item.h}×${item.w}`;
  return `${LEGO_PART_LABELS[item.part] || item.part} ${size}`;
}

export function legoSetTotal(set) {
  return set.items.reduce((sum, item) => sum + item.count, 0);
}

export function legoSetVariants(set) {
  return new Set(set.items.map(item => `${item.part}|${item.w}x${item.h}`)).size;
}

export function legoSetHasAssembly(set) {
  return Array.isArray(set.assembly) && set.assembly.length > 0;
}

// Полная сборка домика: все 113 деталей набора. Это высокая башня 8×8:
// 5 сплошных слоёв кирпичей, 2 слоя 1×N, две крышки из пластин и труба.
// Каждый слой опирается на предыдущий; все детали используются ровно один раз.
function houseAssembly() {
  const steps = [{ part: 'baseplate', w: 8, h: 8, x: 0, y: 0, z: 0 }];
  let z = 2;
  // 5 слоёв: по три полосы 2×4 и одна полоса 2×2.
  for (let layer = 0; layer < 5; layer++) {
    for (const y of [0, 2, 4]) {
      for (const x of [0, 4]) steps.push({ part: 'brick', w: 4, h: 2, x, y, z });
    }
    for (const x of [0, 2, 4, 6]) steps.push({ part: 'brick', w: 2, h: 2, x, y: 6, z });
    z += 9.6;
  }
  // Слой 1×N: пять рядов 1×6 + 1×2 и три ряда по две 1×4.
  for (let y = 0; y < 5; y++) {
    steps.push({ part: 'brick', w: 6, h: 1, x: 0, y, z });
    steps.push({ part: 'brick', w: 2, h: 1, x: 6, y, z });
  }
  for (let y = 5; y < 8; y++) {
    for (const x of [0, 4]) steps.push({ part: 'brick', w: 4, h: 1, x, y, z });
  }
  z += 9.6;
  // Слой 1×N: шесть рядов 1×4, ряд с 1×4+1×2+1×2 и ряд с 1×2+1×1.
  for (let y = 0; y < 6; y++) {
    for (const x of [0, 4]) steps.push({ part: 'brick', w: 4, h: 1, x, y, z });
  }
  steps.push({ part: 'brick', w: 4, h: 1, x: 0, y: 6, z });
  steps.push({ part: 'brick', w: 2, h: 1, x: 4, y: 6, z });
  steps.push({ part: 'brick', w: 2, h: 1, x: 6, y: 6, z });
  steps.push({ part: 'brick', w: 2, h: 1, x: 0, y: 7, z });
  for (let x = 2; x < 8; x++) steps.push({ part: 'brick', w: 1, h: 1, x, y: 7, z });
  z += 9.6;
  // Крышка: полный слой из восьми 2×4 и частичный из двух 2×4 и десяти 2×2.
  for (const y of [0, 2, 4, 6]) {
    for (const x of [0, 4]) steps.push({ part: 'plate', w: 4, h: 2, x, y, z });
  }
  z += 3.2;
  for (const x of [0, 4]) steps.push({ part: 'plate', w: 4, h: 2, x, y: 0, z });
  for (const y of [2, 4]) {
    for (const x of [0, 2, 4, 6]) steps.push({ part: 'plate', w: 2, h: 2, x, y, z });
  }
  for (const x of [0, 2]) steps.push({ part: 'plate', w: 2, h: 2, x, y: 6, z });
  z += 3.2;
  // Труба из оставшихся 1×6, 1×4 и двух 1×2.
  steps.push({ part: 'brick', w: 6, h: 1, x: 0, y: 2, z });
  z += 9.6;
  steps.push({ part: 'brick', w: 4, h: 1, x: 0, y: 2, z });
  z += 9.6;
  steps.push({ part: 'brick', w: 2, h: 1, x: 0, y: 2, z });
  steps.push({ part: 'brick', w: 2, h: 1, x: 2, y: 2, z });
  return steps;
}

// Полная сборка машинки: все 34 детали. Кузов 10×4, три слоя и четыре
// одиночных кирпичика сверху; каждый слой лежит на предыдущем.
function carAssembly() {
  const steps = [];
  for (const y of [0, 2]) {
    for (const x of [0, 4]) steps.push({ part: 'plate', w: 4, h: 2, x, y, z: 0 });
    steps.push({ part: 'plate', w: 2, h: 2, x: 8, y, z: 0 });
  }
  for (const z of [3.2, 12.8]) {
    for (const y of [0, 2]) {
      for (const x of [0, 4]) steps.push({ part: 'brick', w: 4, h: 2, x, y, z });
      steps.push({ part: 'brick', w: 2, h: 2, x: 8, y, z });
    }
  }
  for (const y of [0, 1]) {
    for (const x of [0, 4]) steps.push({ part: 'brick', w: 4, h: 1, x, y, z: 22.4 });
  }
  for (const x of [0, 2, 4, 6]) steps.push({ part: 'brick', w: 2, h: 2, x, y: 2, z: 22.4 });
  for (let y = 0; y < 4; y++) steps.push({ part: 'brick', w: 2, h: 1, x: 8, y, z: 22.4 });
  for (const [x, y] of [[0, 0], [9, 0], [0, 3], [9, 3]]) {
    steps.push({ part: 'brick', w: 1, h: 1, x, y, z: 32.0 });
  }
  return steps;
}

const HOUSE_ASSEMBLY = houseAssembly();
const CAR_ASSEMBLY = carAssembly();

export const LEGO_SETS = [
  {
    id: 'starter',
    name: 'Стартовый',
    description: 'Универсальный набор: стены, углы, края и немного пластин. С него удобно начать.',
    items: [
      { part: 'brick', w: 4, h: 2, count: 24 },
      { part: 'brick', w: 2, h: 2, count: 16 },
      { part: 'brick', w: 4, h: 1, count: 12 },
      { part: 'brick', w: 2, h: 1, count: 12 },
      { part: 'brick', w: 1, h: 1, count: 8 },
      { part: 'plate', w: 4, h: 2, count: 8 },
      { part: 'plate', w: 2, h: 2, count: 8 },
    ],
  },
  {
    id: 'house',
    name: 'Домик',
    description: 'Полная сборка из всех 113 деталей: высокий дом-башня с крышей и трубой.',
    items: [
      { part: 'brick', w: 4, h: 2, count: 30 },
      { part: 'brick', w: 2, h: 2, count: 20 },
      { part: 'brick', w: 4, h: 1, count: 20 },
      { part: 'brick', w: 6, h: 1, count: 6 },
      { part: 'brick', w: 2, h: 1, count: 10 },
      { part: 'brick', w: 1, h: 1, count: 6 },
      { part: 'plate', w: 4, h: 2, count: 10 },
      { part: 'plate', w: 2, h: 2, count: 10 },
      { part: 'baseplate', w: 8, h: 8, count: 1 },
    ],
    assembly: HOUSE_ASSEMBLY,
  },
  {
    id: 'car',
    name: 'Машинка',
    description: 'Полная сборка из всех 34 деталей: крупный кузов 10×4 с четырьмя выступами сверху.',
    items: [
      { part: 'brick', w: 4, h: 2, count: 8 },
      { part: 'brick', w: 2, h: 2, count: 8 },
      { part: 'brick', w: 4, h: 1, count: 4 },
      { part: 'brick', w: 2, h: 1, count: 4 },
      { part: 'brick', w: 1, h: 1, count: 4 },
      { part: 'plate', w: 4, h: 2, count: 4 },
      { part: 'plate', w: 2, h: 2, count: 2 },
    ],
    assembly: CAR_ASSEMBLY,
  },
  {
    id: 'plates',
    name: 'Только пластины',
    description: 'Пластины 3,2 мм для перекрытий, полов и точной высоты. Кирпичи не входят.',
    items: [
      { part: 'plate', w: 4, h: 2, count: 20 },
      { part: 'plate', w: 2, h: 2, count: 20 },
      { part: 'plate', w: 4, h: 1, count: 12 },
      { part: 'plate', w: 2, h: 1, count: 12 },
    ],
  },
  {
    id: 'podium',
    name: 'Подиум',
    description: 'Основание 8×8 и облицовка: готовый постамент под небольшую модель.',
    items: [
      { part: 'baseplate', w: 8, h: 8, count: 1 },
      { part: 'brick', w: 4, h: 2, count: 12 },
      { part: 'brick', w: 2, h: 2, count: 8 },
      { part: 'plate', w: 4, h: 2, count: 6 },
      { part: 'plate', w: 2, h: 2, count: 6 },
    ],
  },
  {
    id: 'mini',
    name: 'Мини',
    description: 'Совсем небольшой набор для быстрой сборки и проверки посадки.',
    items: [
      { part: 'brick', w: 2, h: 2, count: 8 },
      { part: 'brick', w: 2, h: 1, count: 8 },
      { part: 'brick', w: 1, h: 1, count: 8 },
      { part: 'plate', w: 2, h: 2, count: 4 },
    ],
  },
];
