// Паспорта ходовой части. Пружины и стабилизаторы заданы не жёсткостью, а поведением: частотой хода
// подвески (Гц) и креном на 1 g — эти числа можно сверить с замерами настоящих машин.
const G = 9.81;

//          масса   цт     перед  частоты хода     крен    отбой/сжатие  сцепление
const CARS = {
  hero: {
    m: 1650,
    h: 0.52,
    wf: 0.52,
    ff: 1.42,
    fr: 1.62,
    roll: 4.0,
    zb: 0.26,
    zr: 0.46,
    mu: 1.0,
    wide: 1.09,
    wing: 0.24,
  }, // сзади шины шире; сплиттер и спойлер: на 200 км/ч прижимают на четверть тонны
  sedan: { m: 1450, h: 0.55, wf: 0.57, ff: 1.22, fr: 1.42, roll: 6.2, zb: 0.22, zr: 0.36, mu: 0.92 },
  hatch: { m: 1180, h: 0.55, wf: 0.61, ff: 1.28, fr: 1.52, roll: 6.6, zb: 0.21, zr: 0.34, mu: 0.9 },
  suv: { m: 1950, h: 0.7, wf: 0.54, ff: 1.18, fr: 1.38, roll: 7.0, zb: 0.21, zr: 0.34, mu: 0.88 },
  old: { m: 1080, h: 0.56, wf: 0.53, ff: 1.12, fr: 1.3, roll: 8.6, zb: 0.15, zr: 0.24, mu: 0.8 },
  van: { m: 2300, h: 0.95, wf: 0.52, ff: 1.4, fr: 1.75, roll: 7.5, zb: 0.2, zr: 0.32, mu: 0.84 },
  truck: { m: 15000, h: 1.7, wf: 0.4, ff: 1.45, fr: 1.85, roll: 5.0, zb: 0.18, zr: 0.3, mu: 0.72 },
  bus: { m: 11500, h: 1.3, wf: 0.38, ff: 1.1, fr: 1.15, roll: 5.6, zb: 0.18, zr: 0.3, mu: 0.74 },
};
const BIG = { truck: { axle_f: 6.95, axle_r: -5.36, track: 1.03 }, bus: { axle_f: 3.35, axle_r: -2.55, track: 1.05 } };

/** Полный набор чисел для расчёта. meta — размеры из модели: колёса физики стоят там же, где нарисованы */
export function chassis(type, meta) {
  const c = CARS[type] || CARS.sedan,
    g = { ...meta, ...(BIG[type] || {}) };
  const base = g.axle_f - g.axle_r,
    tr = g.track,
    big = !!BIG[type];
  const mu = c.m * 0.027; // неподрессоренная масса на колесо
  const corner = [(c.m * c.wf) / 2, (c.m * (1 - c.wf)) / 2]; // сколько машины держит одно колесо
  const k = [c.ff, c.fr].map((f, i) => (2 * Math.PI * f) ** 2 * corner[i]);
  const cr = k.map((q, i) => 2 * Math.sqrt(q * corner[i]));
  const hrc = big ? [0.35, 0.45] : [0.05, 0.1],
    arm = c.h - (hrc[0] + hrc[1]) / 2;
  const need = (c.m * G * arm) / (c.roll / 57.2958) + c.m * G * arm,
    own = (k[0] + k[1]) * 2 * tr * tr;
  const bar = Math.max(0, need - own) / (8 * tr * tr); // стабилизаторы добирают крен до паспортного
  const load0 = (c.m * G) / 4,
    kt = load0 / (big ? 0.028 : 0.0165);
  return {
    type,
    big,
    m: c.m,
    h: c.h,
    cz: -g.axle_f + base * (1 - c.wf),
    L: g.L,
    W: g.W,
    H: g.H,
    base,
    track: tr,
    R: g.wheel_r,
    a: base * (1 - c.wf),
    b: base * c.wf,
    zf: -g.axle_f,
    zr: -g.axle_r,
    I: [
      c.m * (0.262 * g.L) ** 2 * (big ? 1.1 : 1),
      c.m * (0.27 * g.L) ** 2,
      c.m * (0.335 * g.W) ** 2 * (big ? 1.5 : 1),
    ],
    mu: c.mu,
    load0,
    mw: mu,
    Iw: mu * 0.62 * g.wheel_r ** 2,
    kt,
    ct: 2 * 0.06 * Math.sqrt(kt * mu),
    load: [corner[0] * G, corner[1] * G],
    spring: k,
    arb: [bar * 1.18, bar * 0.82],
    bump: cr.map(q => q * c.zb),
    rebound: cr.map(q => q * c.zr),
    hrc,
    stop: big ? 0.09 : 0.062,
    droop: big ? -0.1 : -0.085,
    peakX: 0.105,
    peakY: big ? 0.16 : 0.128,
    wide: c.wide || 1.03,
    wing: c.wing || 0, // пик: 10 % проскальзывания и 7.3° увода
    relaxX: 0.12 + g.wheel_r * 0.1,
    relaxY: g.wheel_r * 1.05,
    brake: [((c.m * G * 0.72 * g.wheel_r) / 2) * 1.32, ((c.m * G * 0.4 * g.wheel_r) / 2) * 1.1],
  };
}

/** Мотор и коробка своей машины: битурбо V8, шесть передач, задний привод */
export const ENGINE = {
  // об/мин → Н·м при полном газе
  torque: [
    [600, 220],
    [1000, 330],
    [1500, 450],
    [2200, 560],
    [3000, 600],
    [4500, 610],
    [5500, 580],
    [6300, 510],
    [6900, 440],
    [7300, 330],
    [7600, 0],
  ],
  idle: 780,
  redline: 6900,
  limit: 7200,
  inertia: 0.19,
  lag: 0.2,
  gears: { [-1]: -3.7, 0: 0, 1: 3.86, 2: 2.4, 3: 1.58, 4: 1.19, 5: 1.0, 6: 0.84 },
  final: 3.15,
  eff: 0.93,
  clutch: 1250,
  drag: 0.5,
  roll: 0.012,
  lift: 0.05,
};
export function torqueAt(rpm) {
  const t = ENGINE.torque;
  if (rpm <= t[0][0]) return t[0][1];
  if (rpm >= t[t.length - 1][0]) return 0;
  let i = 1;
  while (t[i][0] < rpm) i++;
  const [r0, a] = t[i - 1],
    [r1, b] = t[i];
  return a + ((b - a) * (rpm - r0)) / (r1 - r0);
}
