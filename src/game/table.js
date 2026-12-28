// Таблица рекордов. Сети у игры пока нет, поэтому здесь двенадцать выдуманных водителей: на них видно, как всё будет
// работать. Настоящая таблица — такой же список, нужно будет только его загрузить.
//   score — очки, dist — метры, car — на чём ехал, paint — цвет в линейных величинах, face — картинка из assets/faces
export const TABLE = [
  { name: 'Север', score: 186400, dist: 41900, car: 'hero', paint: [0.021, 0.022, 0.026], face: 'tail' },
  { name: 'dozhd_', score: 142900, dist: 35200, car: 'hero', paint: [0.33, 0.34, 0.35], face: 'drops' },
  { name: '109-й км', score: 118250, dist: 30800, car: 'sedan', paint: [0.03, 0.05, 0.12], face: 'tunnel' },
  { name: 'Мята', score: 96700, dist: 26100, car: 'hatch', paint: [0.05, 0.12, 0.09], face: 'wood' },
  { name: 'sova77', score: 78300, dist: 22700, car: 'hero', paint: [0.3, 0.02, 0.016], face: 'lamp' },
  { name: 'Тихий', score: 61950, dist: 18900, car: 'suv', paint: [0.024, 0.025, 0.028], face: 'dash' },
  { name: 'kolesnik', score: 47600, dist: 15300, car: 'sedan', paint: [0.42, 0.42, 0.4], face: 'wheel' },
  { name: 'Леся', score: 35200, dist: 12050, car: 'hatch', paint: [0.34, 0.09, 0.02], face: 'hood' },
  { name: 'Гвоздь', score: 24800, dist: 9100, car: 'old', paint: [0.3, 0.05, 0.03], face: 'rust' },
  { name: 'nochnik', score: 16100, dist: 6400, car: 'sedan', paint: [0.1, 0.105, 0.11], face: 'road' },
  { name: 'Пятый ряд', score: 9400, dist: 4150, car: 'suv', paint: [0.31, 0.32, 0.33], face: 'lines' },
  { name: 'Лис', score: 4700, dist: 2300, car: 'hatch', paint: [0.36, 0.15, 0.02], face: 'rye' },
];
/** Какое место занимает этот результат: 1 — лучший */
export const placeOf = score => 1 + TABLE.filter(q => q.score >= score).length;
/** Вся таблица вместе с лучшим заездом игрока, сверху вниз */
export function ladder(best) {
  const all = TABLE.map(q => ({ ...q }));
  if (best?.score) all.push({ name: 'ты', score: best.score, dist: best.dist, me: true });
  return all.sort((a, b) => b.score - a.score || (a.me ? 1 : -1));
}
