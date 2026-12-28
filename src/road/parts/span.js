// Вантовый мост: два пилона, ванты, парапет, плита полотна. Своей подсветки у него нет: видно то, до чего достают фонари.
import { SIDE } from '../plan.js';
import { hash } from '../../rng.js';
import { Build } from '../build.js';
import { strip, V, TO } from '../strip.js';

const CONC = [0.24, 0.237, 0.23, 0],
  STEEL = [0.36, 0.37, 0.39, 1],
  DARK = [0.05, 0.052, 0.056, 1],
  LEG = [0.3, 0.3, 0.295, 0],
  CABLE = [0.4, 0.4, 0.42, 1];
const XR = 10.9, // м: линия вант справа
  XL = -30.4, // и слева, за встречным полотном
  TOP = 92, // м над полотном
  FRAME = 11.2; // м от оси до колонны рамы

/** Где стоят пилоны: доли длины моста */
export const pylons = q => [0.27, 0.73].map(k => Math.round((q.s0 + (q.s1 - q.s0) * k) / 8) * 8);

export function span(W) {
  deck(W);
  tower(W);
}

function deck(W) {
  const own = { to: TO.WALL_R, sides: 1 << SIDE.DECK },
    // бордюр с наклонной гранью и торец плиты
    curb = [
      [0, 0, CONC],
      [0.07, 0.38, CONC],
      [0.42, 0.4, CONC],
      [0.44, 0.08, CONC],
      [3.1, 0.05, CONC], // служебный проход, в него заделаны ванты
      [3.15, -0.9, CONC],
      [0.6, -2.5, CONC],
    ],
    bar = (x, y, r, d = 1) => [
      [x - r * d, y, STEEL],
      [x - r * 0.4 * d, y + r, STEEL],
      [x + r * 0.4 * d, y + r, STEEL],
      [x + r * d, y, STEEL],
      [x, y - r, STEEL],
      [x - r * d, y, STEEL],
    ];
  W.add(strip(curb, own), W.mStrip, 1);
  for (const [y, r] of [
    [0.66, 0.045],
    [0.88, 0.045],
    [1.14, 0.065],
  ])
    W.add(strip(bar(0.24, y, r), own), W.mStrip, 1);
  // то же за встречным полотном
  const far = { to: TO.OPP, sides: 1 << SIDE.DECK },
    X = -19.9;
  W.add(strip(curb.map(([x, y, c]) => [X - x, y, c]).reverse(), far), W.mStrip, 1);
  W.add(strip(bar(X - 0.24, 1.14, 0.065, -1).reverse(), far), W.mStrip, 1);
  // фигура: край плиты слева, балка снизу и опоры
  const west = { to: TO.WALL_L, sides: 1 << SIDE.DECK };
  W.add(
    strip(
      curb
        .slice(0, 4)
        .concat([
          [0.5, 0.05, CONC],
          [0.52, -1.1, CONC],
        ])
        .map(([x, y, c]) => [-x, y, c])
        .reverse(),
      west,
    ),
    W.mStrip,
    1,
  );
  for (const [y, r] of [
    [0.88, 0.045],
    [1.14, 0.065],
  ])
    W.add(strip(bar(-0.24, y, r, -1).reverse(), west), W.mStrip, 1);
  // опоры стоят через 26 м. Прямо под плитой другая дорога — тогда рама: две колонны по её сторонам и балка над ней
  const pier = new Build().box(0, -1.55, 0, 16.4, 0.9, 1.5, CONC).box(0, -2.3, 0, 9.5, 0.8, 1.3, CONC),
    frame = new Build().box(0, -1.75, 0, 2 * FRAME + 1.6, 1.3, 1.5, CONC),
    lie = (t, s, least) => {
      const q = t.on(s);
      return q.fig && q.fig.high(Math.round(s - q.s0)) > least ? { fig: q.fig, i: Math.round(s - q.s0) } : null;
    };
  for (const x of [-2.6, 2.6]) pier.tube(V(x, -40, 0), V(x, -2.4, 0), 0.62, 0.62, CONC, 16);
  for (const x of [-FRAME, FRAME]) frame.tube(V(x, -40, 0), V(x, -1.6, 0), 0.7, 0.7, CONC, 16);
  const clear = (fig, i, ...at) => at.every(x => fig.free(i, x, 10.2, -1e9, -3));
  W.pool(pier.geo(), W.mInst, 26, 880, 176, (t, k) => {
    const s = k * 26,
      q = lie(t, s, 3.2);
    return q && clear(q.fig, q.i, -2.6, 2.6) && !t.over?.(s) && [0, 0, s, 0, 1, 1, 0, 0];
  });
  W.pool(frame.geo(), W.mInst, 26, 880, 176, (t, k) => {
    const s = k * 26,
      q = lie(t, s, 3.2);
    return q && !clear(q.fig, q.i, -2.6, 2.6) && clear(q.fig, q.i, -FRAME, FRAME) && [0, 0, s, 0, 1, 1, 0, 0];
  });
  const belly = new Build().box(0, -0.75, 0, 17, 0.7, 8.06, CONC);
  W.pool(belly.geo(), W.mInst, 8, 880, 176, (t, k) => {
    const s = k * 8 + 4;
    return lie(t, s, 2.4) && [0.1, 0, s, 0, 1, 1, 0, 0];
  });
  const post = new Build()
      .box(0.24, 0.76, 0, 0.08, 0.76, 0.12, STEEL)
      .box(0.13, 0.55, 0, 0.02, 0.05, 0.1, [1, 0.45, 0.12, 5]),
    on = (t, s) => t.int('TR', s) === SIDE.DECK;
  W.pool(post.geo(), W.mInst, 2.5, 190, 40, (t, k) => on(t, k * 2.5) && [t.sideR(k * 2.5), 0, k * 2.5, 0, 1, 1, 0, 0]);
}

function tower(W) {
  const b = new Build(),
    /** Нога сужается кверху и наклонена внутрь */
    leg = x => {
      const N = 12,
        at = y => {
          const t = (y + 18) / (TOP + 18);
          return { x: x + (x > 0 ? -1 : 1) * 3.4 * Math.max(0, y / TOP) ** 1.5, w: 2.1 - 0.75 * t, d: 2.7 - 1.0 * t };
        };
      for (let i = 0; i < N; i++) {
        const y0 = -18 + ((TOP + 18) * i) / N,
          y1 = -18 + ((TOP + 18) * (i + 1)) / N,
          p = at(y0),
          q = at(y1);
        for (const [ax, az, bx, bz] of [
          [-1, 1, 1, 1],
          [1, 1, 1, -1],
          [1, -1, -1, -1],
          [-1, -1, -1, 1],
        ])
          b.quad(
            [p.x + ax * p.w, y0, az * p.d],
            [p.x + bx * p.w, y0, bz * p.d],
            [q.x + bx * q.w, y1, bz * q.d],
            [q.x + ax * q.w, y1, az * q.d],
            LEG,
          );
      }
      return at;
    },
    r = leg(XR + 2.3),
    l = leg(XL - 2.3);
  for (const [y, h] of [
    [-3.4, 3],
    [37, 3.4],
    [70, 2.6],
    [TOP - 3, 2],
  ]) {
    const a = l(y).x,
      c = r(y).x;
    b.box((a + c) / 2, y, 0, c - a, h, 2.9, LEG);
  }
  const place = (t, k, j) => {
    for (const q of new Set([t.on(k * 400), t.on(k * 400 + 399)])) {
      if (q.type !== 'bridge') continue;
      for (const s of pylons(q)) if (Math.floor(s / 400) === k && !j--) return [0, 0, s, 0, 1, 1, 0, 0];
    }
    return null;
  };
  const both = (geo, ahead, behind) => W.pool(geo, W.mInst, 400, ahead, behind, place, 0, 2);
  both(b.geo(), 520, 200);
  // веер вант: от верха пилона к краям плиты через 11 м
  const c = new Build(),
    N = 15;
  for (const [x, a] of [
    [XR, r],
    [XL, l],
  ])
    for (const dir of [-1, 1])
      for (let i = 0; i < N; i++) {
        const z = dir * (13 + i * 11.2),
          y = 40 + 46 * (i / (N - 1)) ** 0.8;
        c.tube(V(x, 0.3, z), V(a(y).x, y, dir * 1.2), 0.1, 0.1, CABLE, 5);
        c.tube(
          V(x, 0.2, z),
          V(x + ((a(y).x - x) * 2.6) / y, 2.8, z - (dir * 2.6 * Math.abs(z)) / y),
          0.17,
          0.15,
          DARK,
          7,
        );
      }
  both(c.geo(), 520, 200);
}
