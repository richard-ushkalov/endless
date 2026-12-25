// Скелет руки: плечо, локоть-шарнир, предплечье, которое скручивается (лучевая кость вокруг локтевой),
// запястье и пальцы. Всё считается для правой руки; левая — та же рука в зеркальном мире.
// Оси костей: y вдоль кости, z — тыльная сторона, x — ось сгиба. Сгиб — это поворот вокруг -x.
import { Matrix4, Quaternion, Vector3 } from 'three';
import { clamp } from '../rng.js';

export const UPPER = 0,
  FORE0 = 1,
  FORE1 = 2,
  FORE2 = 3,
  HAND = 4,
  TH = 5,
  IX = 8,
  MD = 11,
  RGM = 14,
  RG = 15,
  LTM = 18,
  LT = 19,
  BONES = 22;
export const FINGERS = [
  [TH, TH + 1, TH + 2],
  [IX, IX + 1, IX + 2],
  [MD, MD + 1, MD + 2],
  [RG, RG + 1, RG + 2],
  [LT, LT + 1, LT + 2],
];
const PARENT = {
  [TH]: HAND,
  [TH + 1]: TH,
  [TH + 2]: TH + 1,
  [IX]: HAND,
  [IX + 1]: IX,
  [IX + 2]: IX + 1,
  [MD]: HAND,
  [MD + 1]: MD,
  [MD + 2]: MD + 1,
  [RGM]: HAND,
  [RG]: RGM,
  [RG + 1]: RG,
  [RG + 2]: RG + 1,
  [LTM]: HAND,
  [LT]: LTM,
  [LT + 1]: LT,
  [LT + 2]: LT + 1,
};
const RAD = Math.PI / 180,
  V = () => new Vector3(),
  M4 = () => new Matrix4();
/** Пределы суставов, градусы: насколько сгибается живой палец */
export const LIMIT = b =>
  b === TH
    ? [-15, 45]
    : b === TH + 1
      ? [-8, 60]
      : b === TH + 2
        ? [-15, 85]
        : b === RGM
          ? [0, 10]
          : b === LTM
            ? [0, 18]
            : b - (b >= LT ? LT : b >= RG ? RG : b >= MD ? MD : IX) === 0
              ? [-25, 90]
              : b - (b >= LT ? LT : b >= RG ? RG : b >= MD ? MD : IX) === 1
                ? [0, 108]
                : [-6, 75];

const d = V(),
  e1 = V(),
  e2 = V(),
  E = V(),
  f = V(),
  u = V(),
  h = V(),
  x = V(),
  y = V(),
  z = V(),
  zp = V(),
  t = V(),
  m = M4(),
  q = new Quaternion(),
  hx = V(),
  hy = V(),
  hz = V(),
  S = V(),
  W = V();
const basis = (M, X, Y, Z, P) => M.set(X.x, Y.x, Z.x, P.x, X.y, Y.y, Z.y, P.y, X.z, Y.z, Z.z, P.z, 0, 0, 0, 1);

export class Rig {
  constructor(meta) {
    this.meta = meta;
    const row = a => M4().set(...a);
    this.a = meta.arm;
    this.b = meta.fore;
    this.inv = meta.bind.map(a => row(a).invert());
    this.open = {};
    for (const b in meta.open) this.open[b] = row(meta.open[b]);
    this.world = Array.from({ length: BONES }, M4);
    this.skin = new Float32Array(BONES * 12);
    this.angle = new Float32Array(BONES * 2); // сгиб и отведение каждого сустава, градусы
    this.phi = -0.4;
    this.elbow = V();
    this.twist = 1.4;
    this.flex = 0;
    this.dev = 0;
    this.crack = { b: 0, n: V() };
  }
  /** Локоть, скручивание предплечья и запястье по плечу S0 и положению кисти H (матрица) */
  solve(S0, H, dt) {
    const A = this.a,
      B = this.b;
    S.copy(S0);
    W.setFromMatrixPosition(H);
    H.extractBasis(hx, hy, hz);
    d.copy(W).sub(S);
    let L = d.length();
    const far = A + B - 0.012;
    if (L > far) {
      const k = Math.min(L - far, 0.09);
      S.addScaledVector(d, k / L);
      d.copy(W).sub(S);
      L = d.length();
    }
    const k = Math.max(1, L / (A + B - 0.004)),
      a = A * k,
      b = B * k;
    this.shoulder ??= V();
    this.shoulder.copy(S); // тянется — плечо подаётся вперёд
    d.divideScalar(L);
    const ca = clamp((a * a + L * L - b * b) / (2 * a * L), -1, 1),
      r = a * Math.sqrt(1 - ca * ca);
    e1.set(0, -1, 0).addScaledVector(d, d.y).normalize();
    e2.crossVectors(d, e1);
    this.C = t
      .copy(S)
      .addScaledVector(d, a * ca)
      .clone();
    this.r = r;
    this.L = L;
    // локоть может описывать дугу вокруг линии «плечо — запястье»: ищем, где кисти удобнее
    let best = 1e9,
      p = this.phi;
    for (let i = 0; i < 15; i++) {
      const g = -1.75 + i * 0.16,
        c = this.cost(g, a, b);
      if (c < best) {
        best = c;
        p = g;
      }
    }
    {
      const c0 = this.cost(p - 0.08, a, b),
        c1 = this.cost(p + 0.08, a, b),
        q = c0 + c1 - 2 * best;
      if (q > 1e-6) p += 0.04 * clamp((c0 - c1) / q, -1, 1);
    }
    this.phi += (p - this.phi) * (dt > 0 ? 1 - Math.exp(-13 * dt) : 1);
    this.cost(this.phi, a, b);
    this.elbow.copy(E);
    this.build(E, W, H);
  }
  /** Рука без хозяина: локоть там, куда его занесло */
  free(S0, E0, H) {
    S.copy(S0);
    E.copy(E0);
    W.setFromMatrixPosition(H);
    H.extractBasis(hx, hy, hz);
    (this.shoulder ??= V()).copy(S);
    this.elbow.copy(E);
    this.wrist(E, W);
    this.build(E, W, H);
  }
  /** Насколько неудобна рука при повороте локтя phi */
  cost(phi, a, b) {
    E.copy(this.C)
      .addScaledVector(e1, this.r * Math.cos(phi))
      .addScaledVector(e2, this.r * Math.sin(phi));
    this.wrist(E, W);
    const p = this.twist / RAD,
      over = p < 15 ? 15 - p : p > 150 ? p - 150 : 0,
      fl = this.flex / RAD,
      dv = this.dev / RAD,
      fo = Math.max(0, Math.abs(fl + 12) - 42),
      dо = Math.max(0, dv - 18, -26 - dv);
    return (
      over * over * 0.02 +
      ((p - 85) / 60) ** 2 +
      ((fl + 12) / 30) ** 2 +
      ((dv + 4) / 17) ** 2 +
      fo * fo * 0.01 +
      dо * dо * 0.02 +
      ((phi + 0.42) / 0.55) ** 2 * 0.9
    );
  }
  /** Углы скручивания и запястья для локтя E */
  wrist(E, W) {
    f.copy(W).sub(E).normalize();
    u.copy(E).sub(S).normalize();
    h.crossVectors(u, f);
    if (h.lengthSq() < 1e-6) h.set(1, 0, 0);
    h.normalize();
    x.copy(h).negate();
    z.crossVectors(x, f);
    zp.copy(hz).addScaledVector(f, -hz.dot(f)).normalize();
    let p = -Math.atan2(t.crossVectors(z, zp).dot(f), z.dot(zp));
    if (p < -Math.PI / 2) p += 2 * Math.PI;
    this.twist = p; // от ладони вверх (0) до ладони вниз (около 165)
    y.crossVectors(zp, f);
    /* ось сгиба запястья */ this.flex = Math.asin(clamp(-hy.dot(zp), -1, 1));
    this.dev = Math.atan2(-hy.dot(y.crossVectors(f, zp)), hy.dot(f));
  }
  /** Матрицы костей. Перелом: предплечье гнётся посередине на угол crack.b */
  build(E0, W0, H) {
    const w = this.world,
      tw = this.twist - this.meta.twist,
      K = this.crack;
    x.copy(h).negate();
    u.copy(E0).sub(S).normalize();
    z.crossVectors(x, u);
    basis(w[UPPER], x, u, z, S);
    z.crossVectors(x, f).normalize();
    const X = hx,
      Z = hz; // оси предплечья без скручивания
    const put = (i, k, bend) => {
      q.setFromAxisAngle(f, -tw * k);
      X.copy(x).applyQuaternion(q);
      Z.copy(z).applyQuaternion(q);
      basis(w[i], X, f, Z, E0);
      if (bend) {
        t.copy(E0).addScaledVector(f, this.b * 0.52);
        q.setFromAxisAngle(K.n, bend);
        m.makeRotationFromQuaternion(q);
        m.setPosition(t.x, t.y, t.z);
        w[i].premultiply(M4().makeTranslation(-t.x, -t.y, -t.z)).premultiply(m);
      }
    };
    put(FORE0, 0, 0);
    put(FORE1, 0.5, K.b * 0.5);
    put(FORE2, 1, K.b);
    w[HAND].copy(H);
    if (K.b) {
      q.setFromAxisAngle(K.n, K.b);
      m.makeRotationFromQuaternion(q);
      t.copy(E0).addScaledVector(f, this.b * 0.52);
      m.setPosition(t.x, t.y, t.z);
      w[HAND].premultiply(M4().makeTranslation(-t.x, -t.y, -t.z)).premultiply(m);
    }
    this.fingers();
  }
  /** Пальцы по углам в angle */
  fingers(hand = this.world[HAND], list = null) {
    const w = this.world,
      A = this.angle;
    for (let b = TH; b < BONES; b++) {
      if (list && !list.includes(b)) continue;
      const fl = A[b * 2] * RAD,
        dv = A[b * 2 + 1] * RAD,
        cf = Math.cos(fl),
        sf = -Math.sin(fl),
        cd = Math.cos(dv),
        sd = Math.sin(dv);
      m.set(cd, -sd * cf, sd * sf, 0, sd, cd * cf, -cd * sf, 0, 0, sf, cf, 0, 0, 0, 0, 1);
      w[b].multiplyMatrices(PARENT[b] === HAND ? hand : w[PARENT[b]], this.open[b]).multiply(m);
    }
  }
  /** Матрицы для шейдера: три строки на кость */
  pack() {
    const s = this.skin;
    for (let b = 0; b < BONES; b++) {
      const e = m.multiplyMatrices(this.world[b], this.inv[b]).elements,
        o = b * 12;
      for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) s[o + r * 4 + c] = e[c * 4 + r];
    }
    return s;
  }
}
