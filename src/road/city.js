// Из чего стоит проспект: дома кварталов, витрины, вывески, экраны, машины у тротуара. Только числа: картинку строит
// parts/city.js, свет витрин знают все шейдеры, а поток по тем же местам ставит припаркованные машины.
import { Rng, hash, sat } from '../rng.js';
import { BLOCK, LAMP_P } from './plan.js';
import { THING } from './things.js';

export const FACE = 14.15, // где стоит стена домов: метры от оси
  LINE = 10.5, // от середины перекрёстка до угла дома
  SHOP = 7.5, // ширина витрины; на сторону квартала их десять
  ROOM = 28; // глубина угловых домов: за ними вдоль поперечной улицы стоят следующие
/** Как квартал режется на дома, в витринах */
const CUTS = [
  [3, 2, 3, 2],
  [2, 3, 2, 3],
  [4, 3, 3],
  [3, 4, 3],
  [2, 2, 3, 3],
  [5, 2, 3],
  [3, 3, 2, 2],
  [2, 4, 4],
  [2, 2, 2, 4],
];
/** Дом: 0 — кирпич с пожарной лестницей, 1 — светлый камень, 2 — стекло, 3 — бетонная решётка */
export const STYLE = { BRICK: 0, STONE: 1, GLASS: 2, GRID: 3 };
const FLOOR = [3.3, 3.5, 3.7, 3.3];

/** Витрины: надпись, цвет света внутри, что внутри (0 — кафе, 1 — полки, 2 — машины в ряд, 3 — бар), цвет вывески */
export const SHOPS = [
  ['КОФЕ ДАМКА', [1, 0.6, 0.28], 0, '#ffd9a0'],
  ['ПЕКАРНЯ', [1, 0.68, 0.36], 0, '#ffb04a'],
  ['ПРОДУКТЫ 24', [1, 0.93, 0.8], 1, '#38d060'],
  ['АПТЕКА 64', [0.62, 1, 0.74], 1, '#25f07a'],
  ['ПРАЧЕЧНАЯ', [0.66, 0.92, 1], 2, '#4ab8ff'],
  ['БАР ГАМБИТ', [1, 0.16, 0.1], 3, '#ff2a1e'],
  ['ЦВЕТЫ', [1, 0.5, 0.72], 1, '#ff5a9a'],
  ['ВИНИЛ', [1, 0.52, 0.16], 1, '#ff8a1e'],
  ['РАМЁН', [1, 0.42, 0.2], 3, '#ff3a20'],
  ['ЧАСЫ', [1, 0.86, 0.66], 1, '#ffe6bc'],
  ['ТАТУ', [0.66, 0.3, 1], 3, '#b04aff'],
  ['ОПТИКА', [0.86, 0.95, 1], 1, '#8ad8ff'],
  ['ПИЦЦА', [1, 0.55, 0.24], 0, '#ff4a2a'],
  ['ЛОМБАРД', [1, 0.8, 0.3], 1, '#ffc81e'],
  ['КНИГИ', [1, 0.72, 0.42], 1, '#ffd08a'],
  ['ЭНДШПИЛЬ', [0.2, 0.42, 1], 3, '#3a6aff'],
  ['ОТЕЛЬ', [1, 0.7, 0.4], 0, '#ffb45a'],
  ['СУШИ', [1, 0.8, 0.62], 0, '#ff3346'],
  ['КЛЮЧИ', [1, 0.86, 0.5], 1, '#ffd23a'],
  ['БАРБЕР', [0.8, 0.9, 1], 2, '#e8f0ff'],
  ['ТЕАТР', [1, 0.66, 0.25], 0, '#ffa62a'],
  ['ИГРЫ', [0.3, 0.8, 1], 3, '#28e0ff'],
  ['ШАШЛЫК', [1, 0.48, 0.18], 3, '#ff6a1e'],
  ['ШЛЯПЫ', [1, 0.78, 0.55], 1, '#ffe0b8'],
];
/** Вертикальные вывески на кронштейнах: надпись и цвет трубки */
export const BLADES = [
  ['ОТЕЛЬ', '#ff3b2f'],
  ['БАР', '#ff2f7e'],
  ['КИНО', '#ffb02e'],
  ['ПИЦЦА', '#ff5a2a'],
  ['ДЖАЗ', '#38c8ff'],
  ['ЛОМБАРД', '#ffd23a'],
  ['ТЕАТР', '#ff8a2a'],
  ['HOTEL', '#36ffd0'],
  ['СУШИ', '#ff3650'],
  ['ШАШКИ', '#ffffff'],
  ['ПАРКИНГ', '#3a8bff'],
  ['АПТЕКА', '#35ff7a'],
  ['БИЛЬЯРД', '#8f5bff'],
  ['ТАТУ', '#d24bff'],
  ['ГАРАЖ', '#ffb646'],
  ['РАМЁН', '#ff4436'],
];

/** Насколько квартал i близок к середине проспекта: там экраны и стекло, по краям кирпич */
export const heart = (q, i) => sat(1.25 - 1.6 * Math.abs((i + 1) / q.cross.length - 0.5) * 2 + 0.25);

/** Дома квартала i участка q по обе стороны */
export function lots(q, i) {
  const all = (q.lots ??= new Map());
  let a = all.get(i);
  if (a) return a;
  all.set(i, (a = []));
  const h = heart(q, i);
  for (const side of [-1, 1]) {
    const r = new Rng(q.seed + i * 131 + (side + 1) * 977);
    let s = q.cross[0] + i * BLOCK + LINE,
      m = 0;
    for (const w of r.pick(CUTS)) {
      const u = r.next(),
        len = w * SHOP,
        style =
          u < 0.66 - 0.52 * h
            ? STYLE.BRICK
            : u < 0.84 - 0.36 * h
              ? STYLE.STONE
              : u < 0.92 - 0.2 * h
                ? STYLE.GRID
                : STYLE.GLASS,
        n = [4 + r.int(4), 7 + r.int(8), 10 + r.int(14), 8 + r.int(8)][style],
        ends = (m === 0 ? 1 : 0) | (m + w === 10 ? 2 : 0);
      a.push({
        side,
        m, // первая витрина
        w, // сколько витрин
        ends, // 1 — дом стоит на углу в начале квартала, 2 — в конце
        s: s + len / 2,
        len,
        style,
        H: 4.6 + n * FLOOR[style],
        D: ends ? ROOM : 16 + r.range(0, 8),
        seed: r.next() * 0.98 + 0.01,
        step: style === STYLE.STONE && n > 9 ? 4.6 + (5 + r.int(3)) * FLOOR[style] : 0, // с какой высоты дом отступает
        tank: style < 2 && n < 13 && r.next() < 0.7,
      });
      s += len;
      m += w;
    }
  }
  return a;
}

/** Что в витрине m квартала i: номер из SHOPS или −1 — закрыто на ночь */
export function shopAt(q, i, side, m) {
  if (hash(q.seed + i, 5100 + side, m) < 0.26 - 0.16 * heart(q, i)) return -1;
  return (hash(q.seed + i, 5200 + side, m) * SHOPS.length) | 0;
}

/** Вывески на кронштейнах: сторона, метр, высота низа, номер надписи */
export function blades(q, i) {
  const o = [];
  for (const l of lots(q, i)) {
    const k = hash(q.seed + i, 5300 + l.side, l.m);
    if (k > 0.5 + 0.35 * heart(q, i)) continue;
    const c = (hash(q.seed + i, 5400 + l.side, l.m) * BLADES.length) | 0;
    o.push({
      side: l.side,
      s: l.s + (k < 0.3 ? -1 : 1) * (l.len / 2 - 1.1),
      y: 5.1 + 3 * hash(q.seed + i, 5500 + l.side, l.m),
      c,
      h: BLADES[c][0].length * 1.02 + 0.5,
    });
  }
  return o;
}

/** Большие экраны: на углу — лицом к едущим, на стене — к мостовой. turn — сколько четвертей оборота */
export function screens(q, i) {
  const o = [],
    h = heart(q, i);
  for (const l of lots(q, i)) {
    const r = new Rng(q.seed + i * 53 + l.m * 7 + (l.side + 1) * 311);
    if (l.ends & 1 && i >= 0 && r.next() < 0.25 + 0.7 * h) {
      const w = r.range(8, 13),
        t = Math.min(r.range(8, 16), l.H - 9);
      if (t > 4)
        o.push({
          x: l.side * (FACE + 0.6 + w / 2),
          y: 6.6 + r.range(0, 2),
          s: l.s - l.len / 2 - 0.35,
          w,
          h: t,
          turn: 0,
          k: r.next(),
        });
    }
    if (r.next() < 0.75 * h * h) {
      const w = l.len - 2.4,
        t = Math.min(r.range(5, 13), l.H - 9);
      if (t > 4) o.push({ x: l.side * (FACE - 0.3), y: 6.4, s: l.s, w, h: t, turn: l.side < 0 ? 1 : 3, k: r.next() });
    }
  }
  return o;
}

/** Места у тротуара через 6,4 м. Занято ли место k у стороны side и кем: { type, seed, s, x, yaw } или null */
export const BAY = 6.4;
const KINDS = ['sedan', 'hatch', 'sedan', 'suv', 'hatch', 'suv', 'van', 'old', 'sedan', 'hatch'];
export function bay(road, side, k) {
  const s = (k + 0.5) * BAY,
    q = road.on(s),
    c = q.cross;
  if (!c?.length || s < c[0] - 80 || s > c[c.length - 1] + 82) return null;
  const d = ((((s - c[0]) % BLOCK) + BLOCK) % BLOCK) - BLOCK / 2; // от середины квартала
  if (Math.abs(d) > BLOCK / 2 - 20) return null; // у перекрёстка стоять нельзя
  const h = a => hash(q.seed, 5600 + a + side, k);
  if (h(0) > 0.72 || (h(9) < 0.5 && Math.abs(d - (side > 0 ? 14 : -14)) < 7)) return null; // пустые места и остановка
  return {
    type: KINDS[(h(20) * KINDS.length) | 0],
    seed: (h(40) * 1e6) | 0,
    s: s + (h(60) - 0.5) * 0.8,
    x: side * (8.2 + (h(80) - 0.5) * 0.24),
    yaw: (h(100) - 0.5) * 0.05,
  };
}

/** Леса над тротуаром стоят у старых домов: по секции на витрину */
export const shed = l => l.style < 2 && l.seed < 0.17;
/** Остановка на стороне side: середина или 0 */
export const stopAt = (q, i, side) =>
  hash(q.seed + i, 5900 + side) < 0.5 ? q.cross[0] + (i + 0.5) * BLOCK + side * 14 : 0;
/** Спуск в метро: { side, s } или null */
export const metro = (q, i) =>
  i >= 0 && i % 3 === q.seed % 3
    ? { side: hash(q.seed + i, 5911) < 0.5 ? -1 : 1, s: q.cross[0] + i * BLOCK + LINE + 7 }
    : null;

/** Мелочь у бордюра: n — мест на сторону квартала, p — как часто занято, x — метров от оси, turn — лицом к мостовой */
const LITTER = {
  hydrant: { n: 2, p: 0.8, x: 9.85 },
  bin: { n: 3, p: 0.6, x: 10.0 },
  bags: { n: 4, p: 0.5, x: 10.1 },
  press: { n: 2, p: 0.6, x: 10.15, turn: 1 },
  kiosk: { n: 1, p: 0.5, x: 10.1 },
  meter: { n: 7, p: 0.8, x: 9.6 },
  stack: { n: 1, p: 0.45, x: 8.1 }, // оранжевая труба, из которой валит пар
};
const NAMES = Object.keys(LITTER);
/** Вся мелочь квартала i */
export function litter(q, i) {
  const all = (q.litter ??= new Map());
  let o = all.get(i);
  if (o) return o;
  all.set(i, (o = []));
  NAMES.forEach((kind, id) => {
    const L = LITTER[kind];
    for (const side of [-1, 1])
      for (let k = 0; k < L.n; k++) {
        const h = a => hash(q.seed + i, 5800 + id * 7 + side + a * 3, k);
        if (h(0) > L.p) continue;
        let s = q.cross[0] + i * BLOCK + LINE + 3 + ((k + 0.15 + 0.7 * h(1)) * 69) / L.n;
        if (kind === 'stack') s = q.cross[0] + i * BLOCK + (h(1) < 0.5 ? 16 : 79); // там, где стоянка запрещена
        // не в фонарном столбе и не в павильоне
        const lamp = (s / LAMP_P - (side > 0 ? 0.5 : 0) + 1e3) % 1;
        if (Math.min(lamp, 1 - lamp) * LAMP_P < THING[kind].r + 0.5) s += 1.6;
        if (Math.abs(s - stopAt(q, i, side)) < 4) continue;
        const { r, h: H, hold } = THING[kind];
        o.push({
          kind,
          x: side * L.x,
          y: kind === 'stack' ? 0 : 0.15,
          s,
          r,
          h: H,
          hold,
          turn: L.turn ? (side < 0 ? 1 : 3) : 0,
          k: h(2),
          gone: false,
        });
      }
  });
  return o;
}

/** Столбы проспекта между метрами a и b */
export function posts(road, a, b) {
  const o = [],
    q = road.on(a),
    put = (x, s, r, h) => {
      if (s >= a && s < b) o.push({ x, s, r, h });
    };
  if (!q.cross?.length || road.on(b) !== q) return o;
  for (let k = Math.floor(a / LAMP_P); k <= Math.ceil(b / LAMP_P); k++) {
    put(-9.95, k * LAMP_P, 0.14, 9);
    put(9.95, (k + 0.5) * LAMP_P, 0.14, 9);
  }
  const i0 = Math.floor((a - q.cross[0]) / BLOCK);
  for (let i = i0; i <= i0 + 1; i++) {
    if (i < -1 || i >= q.cross.length) continue;
    const c = q.cross[0] + i * BLOCK;
    if (i >= 0) for (const x of [-9.95, 9.95]) put(x, c + 6.9, 0.16, 6);
    for (const l of lots(q, i))
      if (shed(l))
        for (let k = 0; k <= l.w * 2; k++) put(l.side * (FACE - 3.9), l.s - l.len / 2 + 0.15 + k * 3.6, 0.05, 3);
    for (const side of [-1, 1]) {
      const s = stopAt(q, i, side);
      if (s) for (const d of [-2, 2]) for (const e of [-0.65, 0.55]) put(side * (11.2 - e), s + d, 0.06, 2.5);
    }
    const m = metro(q, i);
    if (m)
      for (let k = 0; k <= 8; k++)
        for (const e of [-0.95, 0.95]) put(m.side * 11.9 + e, m.s - 2.6 + k * 0.65, 0.05, 1.1);
  }
  return o;
}

const fract = x => x - Math.floor(x);
/** hash2() из draw/glsl.js: по нему дорожный шейдер решает, где есть люк */
const hash2 = (x, y) => {
  const q = [x, y, x].map(e => fract(e * 0.1031)),
    d = q[0] * (q[1] + 33.33) + q[1] * (q[2] + 33.33) + q[2] * (q[0] + 33.33);
  return fract((q[0] + q[1] + 2 * d) * (q[2] + d));
};
/** Люки, из которых идёт пар, между метрами a и b. Сами крышки рисует road/shade/road.js */
export function vents(road, a, b) {
  const q = road.on(a),
    o = [];
  if (!q.cross?.length) return o;
  for (let l = 0; l < 4; l++)
    for (let k = Math.floor((a + l * 11.3) / 41) - 1; ; k++) {
      const s = k * 41 + 20 - l * 11.3;
      if (s >= b) break;
      if (s >= a && hash2(k, l) < 0.55 && hash(q.seed, 5950 + l, k) < 0.4) o.push({ x: road.laneX(l, s) + 0.35, s });
    }
  return o;
}
