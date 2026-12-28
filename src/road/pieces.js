// Готовые куски дороги: прямая, петля, ярус. Кусок — список: len — прямая; R, deg, dir — поворот (dir: 1 — вправо); rise — на
// сколько метров поднимается. walk() превращает список в точки, а линия по точкам сама разводит полотна по высоте, см. line.js.
const RAD = Math.PI / 180;

/** Ярус: дорога отворачивает на 60°, разворачивается и возвращается над собой. go — сколько метров прямой между поворотами,
 *  R — радиус первого; второй выходит таким, чтобы вернуться ровно на ту же ось. long — длина нижней дороги, near — за
 *  сколько метров до её начала верхняя сворачивает */
const tier = (R, go, long, near, d = 1) => [
  { len: long },
  { R, deg: 60, dir: -d },
  { len: go },
  { R: (R * (1 - Math.cos(60 * RAD)) + go * Math.sin(60 * RAD)) / 1.5, deg: 240, dir: d },
  { len: long - near },
  { R: 150, deg: 80, dir: -d },
  { len: 420 },
];
/** Земля вокруг развязки ровная, метров на двести в каждую сторону, а шоссе до и после неё идёт то в гору, то под гору.
 *  Поэтому от витков до стыка с ним должно быть не меньше FLAT метров, иначе земля ляжет поверх шоссе */
const FLAT = 300;
/** Фигуры развязок на трассе. h(n) — случайные числа 0…1 этого места, d — в какую сторону */
const KNOTS = [
  // петля
  (h, d) => {
    const R = 105 + 45 * h(1);
    return [{ len: FLAT + R }, { R, deg: 360, dir: d }, { len: FLAT + 60 + R }];
  },
  // спираль: два витка или два с четвертью друг над другом
  (h, d) => {
    const R = 105 + 30 * h(1);
    return [{ len: FLAT + R }, { R, deg: h(2) < 0.5 ? 720 : 810, dir: d }, { len: FLAT + 160 + R }];
  },
  // восьмёрка: петля в одну сторону, потом в другую
  (h, d) => {
    const R = 100 + 30 * h(1);
    return [
      { len: FLAT + 3 * R },
      { R, deg: 270, dir: d },
      { len: 2.7 * R },
      { R, deg: 270, dir: -d },
      { len: FLAT + 3 * R },
    ];
  },
  (h, d) => tier(130 + 30 * h(1), 110 + 40 * h(2), 760 + 160 * h(3), FLAT, d),
  // змейка с петлёй на конце
  (h, d) => {
    const R = 110 + 30 * h(1);
    return [
      { len: 90 },
      { R: 170, deg: 50, dir: d },
      { R: 170, deg: 100, dir: -d },
      { R: 170, deg: 50, dir: d },
      { len: 120 },
      { R, deg: 360, dir: -d },
      { len: FLAT + 60 + R },
    ];
  },
];
/** Какая развязка попалась */
export const knot = h => KNOTS[(h(0) * KNOTS.length) | 0](h, h(9) < 0.5 ? 1 : -1);

export const PIECES = {
  straight: { t: 'прямая', list: [{ len: 300 }] },
  bend: { t: 'дуга', list: [{ R: 170, deg: 70, dir: 1 }] },
  pin: { t: 'шпилька', list: [{ len: 60 }, { R: 62, deg: 180, dir: 1 }, { len: 60 }] },
  snake: {
    t: 'змейка',
    list: [
      { R: 190, deg: 45, dir: 1 },
      { R: 190, deg: 90, dir: -1 },
      { R: 190, deg: 45, dir: 1 },
    ],
  },
  loop: { t: 'петля', list: [{ len: 150 }, { R: 85, deg: 360, dir: 1 }, { len: 420 }] },
  helix: { t: 'спираль', list: [{ len: 80 }, { R: 95, deg: 810, dir: 1 }, { len: 480 }] },
  eight: {
    t: 'восьмёрка',
    list: [{ len: 190 }, { R: 85, deg: 270, dir: 1 }, { len: 230 }, { R: 85, deg: 270, dir: -1 }, { len: 460 }],
  },
  tier: { t: 'КАД над КАДом', list: tier(120, 100, 760, 90) },
};
/** Кольцо радиуса R вокруг начала координат: его линия замкнута */
export const circle = (R = 120, n = 12) =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    return [-R * Math.cos(a), -R * Math.sin(a), 0];
  });

/** Пройти кусок от места [курс, x, z, высота]. Отдаёт точки, кроме первой */
export function walk(list, [h, x, z, y] = [0, 0, 0, 0]) {
  const P = [],
    go = (d, up) => {
      x += Math.sin(h) * d;
      z -= Math.cos(h) * d;
      y += up;
      P.push([x, z, y]);
    };
  for (const { len = 0, R = 0, deg = 0, dir = 1, rise = 0 } of list) {
    if (R) {
      // хорды дуги: по точке на каждые 30°, на пологих — чаще
      const n = Math.max(2, Math.ceil(deg / 30), Math.ceil((deg * RAD * R) / 60)),
        a = (deg * RAD) / n;
      for (let i = 0; i < n; i++) {
        h += (dir * a) / 2;
        go(2 * R * Math.sin(a / 2), rise / n);
        h += (dir * a) / 2;
      }
    } else {
      // у концов прямой точки ближе, чтобы соседний поворот её не изогнул
      const near = Math.min(24, len / 3),
        n = Math.max(1, Math.round((len - 2 * near) / 110)),
        steps = [near, ...Array(n).fill((len - 2 * near) / n), near];
      for (const d of steps) go(d, (rise * d) / len);
    }
  }
  return P;
}
