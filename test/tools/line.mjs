// Линия от руки становится дорогой: точки → плавная линия → кривизна и уклон на каждый метр → ось движка.
// Печатает, насколько дорога повторила рисунок. Проба для мастерской (docs/road.md). node test/tools/line.mjs
import { Road } from '../../src/road/road.js';
import { hash } from '../../src/rng.js';

/** Точки [x, z, y] через неровные промежутки → плавная линия с шагом 1 м */
function line(P, soft = 12) {
  const cr = (a, b, c, d, t) =>
    0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
  let raw = [];
  for (let i = 0; i < P.length - 1; i++) {
    const a = P[Math.max(0, i - 1)],
      b = P[i],
      c = P[i + 1],
      d = P[Math.min(P.length - 1, i + 2)],
      n = Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 4);
    for (let j = 0; j < n; j++) raw.push([0, 1, 2].map(k => cr(a[k], b[k], c[k], d[k], j / n)));
  }
  const step = q => {
    const o = [q[0]];
    let need = 1,
      acc = 0;
    for (let i = 1; i < q.length; i++) {
      let [x0, z0, y0] = q[i - 1];
      const [x1, z1, y1] = q[i];
      let L = Math.hypot(x1 - x0, z1 - z0);
      while (acc + L >= need) {
        const t = (need - acc) / L;
        x0 += (x1 - x0) * t;
        z0 += (z1 - z0) * t;
        y0 += (y1 - y0) * t;
        o.push([x0, z0, y0]);
        L = Math.hypot(x1 - x0, z1 - z0);
        acc = 0;
      }
      acc += L;
    }
    return o;
  };
  let q = step(raw);
  for (let pass = 0; pass < 3; pass++) {
    const w = soft;
    q = q.map((p, i) => {
      const r = Math.min(w, i, q.length - 1 - i);
      let s = [0, 0, 0];
      for (let j = -r; j <= r; j++) for (let k = 0; k < 3; k++) s[k] += q[i + j][k];
      return s.map(v => v / (2 * r + 1));
    });
    q = step(q);
  }
  return q;
}
/** Курс и уклон на каждый метр линии */
function shape(q) {
  const n = q.length - 1,
    H = [],
    G = [];
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let h = Math.atan2(q[i + 1][0] - q[i][0], -(q[i + 1][1] - q[i][1]));
    while (h - prev > Math.PI) h -= 2 * Math.PI;
    while (h - prev < -Math.PI) h += 2 * Math.PI;
    H.push(h);
    G.push(q[i + 1][2] - q[i][2]);
    prev = h;
  }
  return { n, H, G };
}
// «Рука»: размашистая линия с кольцом и подъёмом, точки через 25–60 м с дрожью
const pts = [];
let x = 0,
  z = 0,
  h = 0,
  y = 0,
  s = 0;
const turn = u =>
  u < 300
    ? 0
    : u < 300 + 471
      ? (1 / 75) * Math.min(1, (u - 300) / 40, (771 - u) / 40)
      : u < 1000
        ? 0
        : 0.004 * Math.sin((u - 1000) / 90);
let next = 0;
for (let u = 0; u < 1800; u++) {
  if (u >= next) {
    pts.push([x + (hash(7, u) - 0.5) * 3, z + (hash(8, u) - 0.5) * 3, y + (hash(9, u) - 0.5) * 0.4]);
    next = u + 22 + hash(5, u) * 14;
  }
  h += turn(u);
  x += Math.sin(h);
  z -= Math.cos(h);
  y += u > 300 && u < 771 ? 8.5 / 471 : u > 1100 && u < 1500 ? -8.5 / 400 : 0;
}
const q = line(pts),
  S = shape(q);
// подставляем линию движку вместо первого участка
const T = new Road(1, 'hw');
const sec = T.sections[0];
const at = s => Math.max(0, Math.min(S.n - 1, Math.floor(s - 200)));
const dh = i => (i > 0 ? S.H[i] - S.H[i - 1] : S.H[0]);
sec.k = s => {
  const i = Math.floor(s) - 200;
  return i >= 0 && i < S.n ? dh(i) : 0;
};
sec.g = s => {
  const i = Math.floor(s) - 200;
  return i >= 0 && i < S.n ? S.G[i] : 0;
};
sec.s1 = 6000;
T.joints.length = 1;
let e = 0,
  em = 0,
  ey = 0,
  km = 0,
  gm = 0;
const X0 = T.val('X', 200),
  Z0 = T.val('Z', 200),
  Y0 = T.val('Y', 200);
for (let i = 0; i < S.n; i++) {
  const dx = T.val('X', 200 + i) - X0 - (q[i][0] - q[0][0]),
    dz = T.val('Z', 200 + i) - Z0 - (q[i][1] - q[0][1]),
    dy = T.val('Y', 200 + i) - Y0 - (q[i][2] - q[0][2]);
  const d = Math.hypot(dx, dz);
  e = Math.max(e, d);
  em += d;
  ey = Math.max(ey, Math.abs(dy));
  if (i > 40 && i < S.n - 40) {
    km = Math.max(km, Math.abs(dh(i)));
    gm = Math.max(gm, Math.abs(S.G[i]));
  }
}
console.log(
  `точек ${pts.length}, линия ${S.n} м; движок отошёл от рисунка: в среднем ${((em / S.n) * 100).toFixed(1)} см, не больше ${(e * 100).toFixed(1)} см, по высоте ${(ey * 100).toFixed(1)} см; радиус от ${(1 / km).toFixed(0)} м, уклон до ${(gm * 100).toFixed(1)} %`,
);
