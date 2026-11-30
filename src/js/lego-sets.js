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

// Пошаговая сборка домика 8×8: основание, два ряда стен, крыша и труба.
// z — низ детали в мм: основание 2 мм, кирпич 9,6 мм, пластина 3,2 мм.
function houseWalls(z, door = false) {
  return [
    // Передняя стена: с проёмом двери 2×2 ячейки или сплошная.
    ...(door
      ? [
          { part: 'brick', w: 4, h: 1, x: 0, y: 0, z },
          { part: 'brick', w: 2, h: 1, x: 6, y: 0, z },
        ]
      : [
          { part: 'brick', w: 4, h: 1, x: 0, y: 0, z },
          { part: 'brick', w: 4, h: 1, x: 4, y: 0, z },
        ]),
    { part: 'brick', w: 4, h: 1, x: 0, y: 7, z },
    { part: 'brick', w: 4, h: 1, x: 4, y: 7, z },
    { part: 'brick', w: 1, h: 4, x: 0, y: 1, z },
    { part: 'brick', w: 1, h: 2, x: 0, y: 5, z },
    { part: 'brick', w: 1, h: 4, x: 7, y: 1, z },
    { part: 'brick', w: 1, h: 2, x: 7, y: 5, z },
  ];
}

const HOUSE_ASSEMBLY = [
  { part: 'baseplate', w: 8, h: 8, x: 0, y: 0, z: 0 },
  ...houseWalls(2, true),
  ...houseWalls(11.6, true),
  ...[0, 4].flatMap(x => [0, 2, 4, 6].map(y => ({ part: 'plate', w: 4, h: 2, x, y, z: 21.2 }))),
  { part: 'brick', w: 2, h: 2, x: 5, y: 5, z: 24.4 },
  { part: 'brick', w: 2, h: 2, x: 5, y: 5, z: 34.0 },
];

// Пошаговая сборка машинки 8×4: шасси, кузов, капот, кабина и крыша кабины.
const CAR_ASSEMBLY = [
  ...[0, 4].flatMap(x => [0, 2].map(y => ({ part: 'plate', w: 4, h: 2, x, y, z: 0 }))),
  ...[0, 4].flatMap(x => [0, 2].map(y => ({ part: 'brick', w: 4, h: 2, x, y, z: 3.2 }))),
  { part: 'brick', w: 2, h: 2, x: 0, y: 0, z: 12.8 },
  { part: 'brick', w: 2, h: 2, x: 2, y: 0, z: 12.8 },
  { part: 'brick', w: 2, h: 2, x: 2, y: 2, z: 12.8 },
  { part: 'brick', w: 2, h: 2, x: 4, y: 2, z: 12.8 },
  { part: 'plate', w: 2, h: 2, x: 2, y: 2, z: 22.4 },
  { part: 'plate', w: 2, h: 2, x: 4, y: 2, z: 22.4 },
];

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
    description: 'Много 2×4 и 1×4 для стен, пластины для перекрытий и основание под пол.',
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
    description: 'Небольшой набор для машинки, тележки или другой компактной модели.',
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
