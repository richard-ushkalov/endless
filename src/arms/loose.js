// Рука, которую сорвало с руля: дальше её несёт инерция. Локоть, запястье и ладонь — тяжёлые точки на
// связках неизменной длины. Что сломалось, решает скорость, с которой рука встретила препятствие.
import { Quaternion, Vector3 } from 'three';
import { clamp, damp } from '../rng.js';
import { IX, LT, MD, RG, TH } from './rig.js';
import { LIMP } from './grasp.js';

const V = () => new Vector3(),
  RAD = Math.PI / 180,
  PALM = 0.088,
  E = 0,
  W = 1,
  K = 2;
const SIZE = [0.047, 0.036, 0.038],
  LIGHT = [1 / 2.1, 1 / 1.1, 1 / 0.55]; // толщина точек и насколько легко их сдвинуть
/** Скорость удара, м/с, при которой ломаются пальцы, запястье и предплечье */
export const BREAK = { fingers: 4.2, wrist: 6.6, arm: 7.6 };
const d = V(),
  n = V(),
  X = V(),
  Y = V(),
  f = V(),
  mid = V(),
  Q = new Quaternion();

export class Loose {
  constructor(arm, walls, x0) {
    Object.assign(this, { arm, walls, x0 });
    this.p = [V(), V(), V()];
    this.o = [V(), V(), V()];
    this.v = [V(), V(), V()];
    this.z = V();
    this.hurt = new Float32Array(44);
    this.reset();
  }
  reset() {
    this.on = false;
    this.t = this.force = 0;
    this.broken = { fingers: 0, wrist: 0, arm: 0 };
    this.hurt.fill(0);
    this.curl = this.cv = this.bend = this.bv = this.hit = 0;
    this.arm.rig.crack.b = 0;
  }

  /** Отпустил руль: v — скорость, которую рука уже набрала относительно салона, seed 0…1 — чтобы руки летели по-разному */
  let(v, seed) {
    const g = this.arm.rig,
      H = this.arm.H;
    this.on = true;
    this.t = 0;
    this.seed = seed;
    this.p[E].copy(g.elbow);
    this.p[W].setFromMatrixPosition(H);
    H.extractBasis(X, Y, this.z);
    this.p[K].copy(this.p[W]).addScaledVector(Y, PALM);
    this.ang = Float32Array.from(g.angle);
    this.spin = (seed - 0.5) * 7;
    // рука крутится вокруг плеча, и летящая вперёд кисть уходит вверх; подушка подбивает её ещё сильнее
    const go = v.length(),
      front = go > 0.5 ? clamp(-v.z / go, 0, 1) : 0,
      up = 1.3 + front * (3.5 + 1.1 * seed) + 0.1 * Math.min(12, go);
    [0.34, 0.86, 1.05].forEach((k, i) => {
      this.v[i].copy(v).multiplyScalar(k * 0.8);
      this.v[i].y += k * up;
      this.v[i].x += k * (0.5 + 0.9 * seed) * front;
    });
    this.force = go * (0.72 + 0.6 * seed);
    for (const i of [K, W, 3]) this.crunch(i, this.force * [0, 0.86, 1, 0.7][i]);
  }

  /** Точка q упёрлась: выталкиваем, гасим скольжение и запоминаем силу удара. from — где она была до шага */
  push(q, r, from, h, i) {
    const s = this.arm.side,
      L = this.walls,
      cx = this.x0 + s * q.x;
    let dist = L.at(cx, q.y, q.z) - r;
    if (dist < 0) {
      n.copy(L.out(L.at, cx, q.y, q.z));
      n.x *= s;
      d.copy(q).sub(from);
      const vn = -d.dot(n) / h;
      if (vn > 2) this.crunch(i, vn);
      q.addScaledVector(n, Math.min(-dist, 0.03));
      d.copy(q).sub(from);
      d.addScaledVector(n, -d.dot(n));
      q.addScaledVector(d, -0.05);
    }
    dist = L.bag(this.x0 + s * q.x, q.y, q.z) - r * 0.5;
    if (dist < 0) {
      n.copy(L.out(L.bag, this.x0 + s * q.x, q.y, q.z));
      n.x *= s;
      n.y += 0.35;
      n.normalize();
      const k = Math.min(-dist, 4.6 * h - d.copy(q).sub(from).dot(n));
      if (k > 0) q.addScaledVector(n, k);
    } // подушка толкает не быстрее, чем надувается ткань
  }
  crunch(i, v) {
    const b = this.broken,
      H = this.hurt,
      s = this.seed;
    this.hit = Math.max(this.hit, v);
    if (i === K && v > BREAK.fingers && !b.fingers) {
      b.fingers = 1;
      H[(RG + 1) * 2 + 1] = -24 - 14 * s;
      H[RG * 2] = -30;
      H[LT * 2] = -44;
      H[(LT + 1) * 2 + 1] = -30 * s;
      H[(LT + 1) * 2] = -34;
      if (s > 0.5) {
        H[MD * 2] = -26;
        H[(IX + 1) * 2 + 1] = 26;
      }
    }
    if ((i === W || i === K) && v > BREAK.wrist && !b.wrist) {
      b.wrist = 1;
      H[TH * 2 + 1] = 18;
    }
    if ((i === W || i === 3) && v > BREAK.arm * (0.9 + 0.3 * s) && !b.arm) {
      b.arm = 1;
      this.bv = 7;
    }
  }

  /** S — плечо, jolt — прирост скорости относительно салона за кадр (с силой тяжести) */
  step(dt, S, jolt) {
    if (dt <= 0) return;
    this.t += dt;
    const g = this.arm.rig,
      a = g.a,
      b = g.b,
      p = this.p,
      N = Math.max(1, Math.ceil(dt / 0.0035)),
      h = dt / N,
      wl = this.broken.wrist ? 92 : 62,
      far = Math.sqrt(b * b + PALM * PALM + 2 * b * PALM * Math.cos(wl * RAD)),
      near = 0.19;
    for (let k = 0; k < N; k++) {
      p.forEach((q, i) => {
        const v = this.v[i].addScaledVector(jolt, 1 / N).multiplyScalar(1 - 1.8 * h),
          sp = v.length();
        if (sp > 16) v.multiplyScalar(16 / sp);
        this.o[i].copy(q);
        q.addScaledVector(v, h);
      });
      for (let it = 0; it < 6; it++) {
        link(S, 0, p[E], 1, a);
        link(p[E], LIGHT[E], p[W], LIGHT[W], b);
        link(p[W], LIGHT[W], p[K], LIGHT[K], PALM);
        if (d.copy(p[K]).sub(p[E]).length() < far) link(p[E], LIGHT[E], p[K], LIGHT[K], far);
        if (d.copy(p[W]).sub(S).length() < near) link(S, 0, p[W], 1, near);
        const e = p[E],
          w = p[W];
        if (e.z > S.z + 0.19) e.z = S.z + 0.19;
        if (w.z > S.z + 0.04) w.z = S.z + 0.04; // плечо не выворачивается: рука не уходит за спину, локоть — за голову и поперёк груди
        if (e.y > S.y + 0.07) e.y = S.y + 0.07;
        if (e.x < S.x - 0.1) e.x = S.x - 0.1;
        if (w.x < S.x - 0.36) w.x = S.x - 0.36;
        for (let i = 0; i < 3; i++) this.push(p[i], SIZE[i], this.o[i], h, i);
        mid.copy(p[E]).lerp(p[W], 0.55);
        X.copy(mid);
        Y.copy(this.o[E]).lerp(this.o[W], 0.55);
        this.push(mid, 0.042, Y, h, 3);
        mid.sub(X);
        if (mid.lengthSq() > 0) {
          p[E].addScaledVector(mid, 0.8);
          p[W].addScaledVector(mid, 1.1);
        }
      }
      for (let i = 0; i < 3; i++) this.v[i].copy(p[i]).sub(this.o[i]).divideScalar(h);
      d.copy(this.v[K])
        .sub(this.v[W])
        .multiplyScalar(Math.min(1, 16 * h));
      this.v[K].addScaledVector(d, -0.7);
      this.v[W].addScaledVector(d, 0.3);
      d.copy(this.v[W])
        .sub(this.v[E])
        .multiplyScalar(Math.min(1, 4 * h));
      this.v[W].addScaledVector(d, -0.6);
      this.v[E].addScaledVector(d, 0.4); // мышцы и связки гасят болтанку
    }
    this.pose(dt, S, jolt);
  }
  /** По трём точкам — матрицы кисти, пальцев и сломанного предплечья */
  pose(dt, S, jolt) {
    const g = this.arm.rig,
      H = this.arm.H,
      [e, w, k] = this.p;
    Y.copy(k).sub(w).normalize();
    this.z.addScaledVector(Y, -this.z.dot(Y)).normalize();
    f.copy(w).sub(e).normalize();
    const over = g.twist < 0.1 ? g.twist - 0.1 : g.twist > 2.9 ? g.twist - 2.9 : 0;
    this.spin *= Math.exp(-4 * dt);
    Q.setFromAxisAngle(
      f,
      clamp((g.twist - 1.35) * Math.min(1, 2.2 * dt) + over * Math.min(1, 25 * dt) + this.spin * dt, -0.4, 0.4),
    );
    this.z.applyQuaternion(Q);
    this.z.addScaledVector(Y, -this.z.dot(Y)).normalize();
    X.crossVectors(Y, this.z);
    H.makeBasis(X, Y, this.z).setPosition(w);
    this.bv +=
      ((this.broken.arm ? 0.6 + 0.12 * this.seed : 0) - this.bend) * 260 * dt -
      this.bv * 9 * dt +
      (this.broken.arm ? Math.min(3, jolt.length()) * 0.3 * (this.seed - 0.4) : 0);
    this.bend = clamp(this.bend + this.bv * dt, 0, 0.95);
    g.crack.b = this.bend;
    g.crack.n.copy(this.z).applyAxisAngle(f, 1.1 + this.seed);
    this.cv += (-this.curl * 160 - this.cv * 13) * dt + jolt.dot(this.z) * 5;
    this.curl = clamp(this.curl + this.cv * dt, -26, 34);
    const A = g.angle,
      T = this.ang;
    for (let i = 10; i < 44; i++) {
      T[i] = damp(T[i], LIMP[i], 7, dt);
      A[i] = T[i] + (i & 1 ? 0 : -this.curl * (i < 16 ? 0.4 : 1)) + this.hurt[i];
    }
    g.free(S, e, H);
  }
}
/** Держит расстояние между двумя точками; ma, mb — насколько каждая подвижна */
function link(A, ma, B, mb, len) {
  d.copy(B).sub(A);
  const L = d.length() || 1e-6,
    k = (L - len) / (L * (ma + mb));
  A.addScaledVector(d, k * ma);
  B.addScaledVector(d, -k * mb);
}
