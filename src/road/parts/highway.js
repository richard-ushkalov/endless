// Обстановка шоссе: фонари, отбойники, рамки с камерами и их знак, путепроводы, мачты. Рекламы, заправок и зелёных
// указателей здесь нет намеренно: куда ведёт дорога, пишут только чёрные таблички из parts/board.js.
import { lampShift } from '../fork.js';
import { LAMP_P, SIDE } from '../plan.js';
import { hash, lerp } from '../../rng.js';
import { SIGN } from '../../draw/textures.js';
import { Build } from '../build.js';
import { bridgeGeo, overCars } from '../bridge.js';
import { strip, V, TO } from '../strip.js';
import { LOT } from '../lot.js';

const hw = (t, s) => t.on(s).type === 'hw',
  RAILED = { hw: 1, fork: 1, ramp: 1 }; // где справа стоят фонари

export function highway(W) {
  // бетонный отбойник посередине и волна справа
  const C = [0.27, 0.262, 0.245, 0],
    M = [0.42, 0.43, 0.45, 1],
    X = -0.65;
  const nj = s => [
    [X + 0.34 * s, 0, C],
    [X + 0.3 * s, 0.08, C],
    [X + 0.15 * s, 0.33, C],
    [X + 0.085 * s, 0.92, C],
    [X - 0.085 * s, 0.92, C],
  ];
  const median = { to: TO.WALL_L, sides: 1 << SIDE.MEDIAN };
  W.add(strip(nj(1).reverse(), median), W.mStrip, 1);
  // обход справа налево вниз: нормали наружу; верхняя грань одна, две копии в одной плоскости мерцают
  W.add(strip(nj(-1).slice(0, 4), median), W.mStrip, 1);
  const wave = (x, s, c = M) => [
    [x, 0.44, c],
    [x - 0.055 * s, 0.49, c],
    [x - 0.055 * s, 0.53, c],
    [x - 0.012 * s, 0.58, c],
    [x - 0.055 * s, 0.63, c],
    [x - 0.055 * s, 0.67, c],
    [x, 0.745, c],
  ];
  W.cast(W.add(strip(wave(0.12, 1), { to: TO.WALL_R, sides: 1 << SIDE.RAIL }), W.mStrip, 1));
  // на съезде с развилки отбойник и слева: за ним земля и главная дорога
  W.cast(W.add(strip(wave(-0.12, -1).reverse(), { to: TO.WALL_L, sides: 1 << SIDE.RAIL }), W.mStrip, 1));
  W.add(strip(wave(-18.75, -1).reverse(), { to: TO.OPP, sides: 1 << SIDE.MEDIAN }), W.mStrip, 1);
  const G = [0.33, 0.34, 0.35, 1],
    H = [1, 1, 1, 2];
  const lampA = new Build();
  lampA
    .tube(V(-8.95, 0.9, 0), V(-8.95, 9.9, 0), 0.105, 0.075, G)
    .tube(V(-8.95, 9.85, 0), V(-5.9, 10.45, 0), 0.05, 0.04, G, 6)
    .tube(V(-8.95, 9.85, 0), V(-11.9, 10.45, 0), 0.05, 0.04, G, 6)
    .box(-5.5, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
    .box(-12.3, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
  const lampB = new Build();
  lampB
    .tube(V(11.3, -0.2, 0), V(11.3, 9.9, 0), 0.11, 0.075, G)
    .tube(V(11.3, 9.85, 0), V(9.1, 10.45, 0), 0.05, 0.04, G, 6)
    .box(8.7, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
  const lampC = new Build(); // за встречным полотном
  lampC
    .tube(V(-29.2, -0.2, 0), V(-29.2, 9.9, 0), 0.11, 0.075, G)
    .box(-26.8, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
    .tube(V(-29.2, 9.85, 0), V(-27.1, 10.45, 0), 0.05, 0.04, G, 6);
  /** Здесь есть свет, а место столба, x, не занято другим витком той же дороги */
  const free = (t, s, x = 0) => {
    if (t.dark?.(s) || t.at(s, 'lamp') < 0.02 || t.tunnelAt(s) || t.tunnelAt(s + 14) || t.tunnelAt(s - 14))
      return false;
    const { fig, s0 } = t.on(s);
    return !fig || !x || fig.free(Math.round(s - s0), x, 9.6, -4, 13);
  };
  W.pool(
    lampA.geo(),
    W.mInst,
    LAMP_P,
    840,
    130,
    (t, k) =>
      free(t, k * LAMP_P, -8.95) &&
      (t.on(k * LAMP_P).shape.opp || t.on(k * LAMP_P).fig) && [0, 0, k * LAMP_P, 0, 1, 1, 0, 0],
  );
  W.pool(lampB.geo(), W.mInst, LAMP_P, 840, 130, (t, k) => {
    const s = (k + 0.5) * LAMP_P,
      q = t.on(s);
    if (!free(t, s, 11.3) || !(RAILED[q.type] || q.fig) || (s > LOT.dark[0] && s < LOT.dark[1])) return null;
    const x = q.type === 'fork' ? lampShift(s - q.nose) : 0;
    return x !== null && [x, 0, s, 1, 1, 1, 0, 0];
  });
  W.pool(
    lampC.geo(),
    W.mInst,
    LAMP_P,
    840,
    130,
    (t, k) =>
      free(t, (k + 0.5) * LAMP_P) &&
      (hw(t, (k + 0.5) * LAMP_P) || t.on((k + 0.5) * LAMP_P).type === 'fork') && [
        0,
        0,
        (k + 0.5) * LAMP_P,
        1,
        1,
        1,
        0,
        0,
      ],
  );
  // стойки отбойника с катафотами
  const post = new Build()
    .box(0.22, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1])
    .box(0.06, 0.6, 0.0, 0.02, 0.06, 0.12, [1, 0.3, 0.05, 5]);
  const nearby = (geo, ahead, fn) => W.near(W.cast(W.pool(geo, W.mInst, 4, ahead, 40, fn)));
  nearby(post.geo(), 330, (t, k) => {
    const s = k * 4;
    return t.int('TR', s) === SIDE.RAIL && !t.tunnelAt(s) && [t.sideR(s), 0, s, 0, 1, 1, 0, 0];
  });
  nearby(post.geo(), 330, (t, k) => {
    const s = k * 4;
    return t.int('TL', s) === SIDE.RAIL && [t.sideL(s), 0, s, 0, 1, 1, 0, 12]; // та же стойка, повёрнутая спиной
  });
  const mid = new Build().box(-0.5, 0.8, 0, 0.03, 0.07, 0.1, [1, 0.85, 0.6, 5]);
  nearby(mid.geo(), 330, (t, k) => {
    const s = k * 4;
    return t.int('TL', s) === SIDE.MEDIAN && !t.tunnelAt(s) && [t.sideL(s), 0, s, 0, 1, 1, 0, 0];
  });
  // лесная дорога: белые столбики с отражателем и катафоты на осевой. Ночью они горят раньше, чем видно саму дорогу.
  // Где стоят столбики, решает road/decor.js: их можно сбить
  const old = (t, s) => t.on(s).type === 'grove' || t.on(s).type === 'alley',
    stub = new Build()
      .box(0, -0.1, 0, 0.11, 1.0, 0.06, [0.62, 0.62, 0.6, 0])
      .box(0, 0.72, 0.035, 0.07, 0.13, 0.012, [1, 0.93, 0.8, 5])
      .box(0, 0.72, -0.035, 0.07, 0.13, 0.012, [1, 0.35, 0.08, 5]);
  W.things('stub', stub, 3, 380, 60);
  const eye = new Build().box(0, 0, 0, 0.1, 0.018, 0.1, [1, 0.72, 0.12, 5]);
  W.pool(eye.geo(), W.mInst, 12, 300, 30, (t, k) => {
    const s = k * 12;
    return old(t, s) && !(t.join && Math.abs(s - t.join.s) < 7) && [0, 0.004, s, 0, 1, 1, 0, 0];
  });
  const far = new Build().box(-18.85, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1]);
  nearby(far.geo(), 250, (t, k) => {
    const s = k * 4;
    return t.int('TL', s) === SIDE.MEDIAN && !t.tunnelAt(s) && [t.val('OX', s), 0, s, 0, 1, 1, 0, 0];
  });
  // знак «фотовидеофиксация» и сама рамка
  const sg = (n, w, h) => {
    const b = new Build();
    b.tube(V(0, -0.3, -0.05), V(0, 2.9, -0.05), 0.035, 0.035, [0.35, 0.36, 0.37, 1], 6).box(
      0,
      2.75,
      0,
      w,
      h,
      0.03,
      [0.2, 0.2, 0.2, 1],
      { col: [1, 1, 1, 3], uv: SIGN[n] },
    );
    return b.geo();
  };
  W.pool(sg('cam', 1.1, 1.1), W.mInst, 1900, 420, 30, (t, k) => t.camGate(k) && [11.9, 0, t.camSign(k), 0, 1, 1, 0, 0]);
  {
    // рамка с камерами: по корпусу и ИК-прожектору на полосу
    const b = new Build(),
      s = [0.3, 0.31, 0.33, 1],
      w = [0.6, 0.61, 0.6, 0];
    b.tube(V(-8.95, 0.8, 0), V(-8.95, 6.9, 0), 0.13, 0.11, s)
      .tube(V(11.4, -0.2, 0), V(11.4, 6.9, 0), 0.14, 0.12, s)
      .box(1.2, 6.86, 0, 20.5, 0.16, 0.16, s);
    for (const x of [-5.4, -1.8, 1.8, 5.4])
      b.box(x, 6.64, 0.02, 0.05, 0.3, 0.05, s)
        .box(x, 6.42, 0.16, 0.22, 0.24, 0.56, w, { col: [0.012, 0.012, 0.014, 0] })
        .box(x, 6.57, 0.24, 0.27, 0.02, 0.66, w)
        .box(x + 0.36, 6.42, 0.1, 0.26, 0.22, 0.15, [0.05, 0.05, 0.055, 0], { col: [1, 1, 1, 13] })
        .box(x + 0.36, 6.64, 0.02, 0.04, 0.3, 0.04, s);
    b.box(11.4, 1.5, 0.24, 0.42, 0.7, 0.26, w);
    W.pool(b.geo(), W.mInst, 1900, 900, 60, (t, k) => {
      const g = t.camGate(k);
      return g && [0, 0, g, 0, 1, 1, 0, 0];
    });
  }
  // путепроводы
  W.pool(bridgeGeo(), W.mInst, 3100, 880, 90, (t, k) => {
    const s = t.bridge(k);
    return s && [0, 0, s, 0, 1, 1, 0, 0];
  });
  for (const d of [1, -1])
    W.pool(overCars(d), W.mInst, 3100, 880, 60, (t, k) => {
      const s = t.bridge(k);
      return s && [0, 0, s, 0, 1, 1, hash(t.seed, 63 + d, k), d > 0 ? 3 : 4];
    });
}
