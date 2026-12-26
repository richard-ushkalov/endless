// Скелет людей: 22 кости. Здесь считаются позы — шаг, стойка, посадка за руль, — а рисует их shade.js.
// Оси фигуры: x вправо, y вверх, вперёд — минус z. Начало — на земле под человеком.
import * as THREE from 'three';

export const B = {
  HIPS: 0,
  WAIST: 1,
  CHEST: 2,
  NECK: 3,
  HEAD: 4,
  CLAV_L: 5,
  ARM_L: 6,
  FORE_L: 7,
  HAND_L: 8,
  CLAV_R: 9,
  ARM_R: 10,
  FORE_R: 11,
  HAND_R: 12,
  THIGH_L: 13,
  SHIN_L: 14,
  FOOT_L: 15,
  TOE_L: 16,
  THIGH_R: 17,
  SHIN_R: 18,
  FOOT_R: 19,
  TOE_R: 20,
  PROP: 21,
};
export const BONES = 22;
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  Q = () => new THREE.Quaternion(),
  D = Math.PI / 180,
  a = V(),
  b = V(),
  c = V(),
  e = V(),
  f = V(),
  g = V(),
  qa = Q(),
  qb = Q(),
  X = V(1, 0, 0),
  Y = V(0, 1, 0),
  Z = V(0, 0, 1),
  M = new THREE.Matrix4(),
  M2 = new THREE.Matrix4();

/** Поворот из осей (u, w): u — точно, w — насколько выйдет */
function basis(u, w, m) {
  a.copy(u).normalize();
  b.copy(w).addScaledVector(a, -w.dot(a)).normalize();
  c.crossVectors(a, b);
  return m.makeBasis(a, b, c);
}

/** Тело: где стоят кости в исходной позе */
export class Body {
  constructor(m, up) {
    this.up = up;
    this.rest = m.rest.map(p => V(...p));
    this.arm = {};
    for (const [k, [grip, u, w]] of Object.entries(m.hand))
      this.arm[k] = {
        grip: V(...grip),
        inv: basis(V(...u), V(...w), new THREE.Matrix4())
          .clone()
          .transpose(),
      };
    this.top = m.top;
  }
}

/** Одна поза: повороты костей от исходной позы и места суставов */
export class Pose {
  constructor(body) {
    this.body = body;
    this.q = Array.from({ length: BONES }, Q);
    this.p = Array.from({ length: BONES }, () => V());
    this.l = Array.from({ length: BONES }, Q);
    this.root = V();
  }
  clear() {
    for (const q of this.l) q.identity();
    this.root.copy(this.body.rest[0]);
    return this;
  }
  /** Согнуть сустав: углы в радианах вокруг x (вперёд — плюс для рук и ног), y и z */
  bend(i, x, y = 0, z = 0) {
    const q = this.l[i];
    if (y) q.multiply(qa.setFromAxisAngle(Y, y));
    if (z) q.multiply(qa.setFromAxisAngle(Z, z));
    if (x) q.multiply(qa.setFromAxisAngle(X, x));
    return this;
  }
  /** Расставить кости от i и дальше: родители всегда раньше детей */
  solve(i = 0) {
    const { up, rest } = this.body,
      { q, p, l } = this;
    if (!i) {
      q[0].copy(l[0]);
      p[0].copy(this.root);
      i = 1;
    }
    for (; i < BONES; i++) this.follow(i, up[i], rest, q, p, l);
    return this;
  }
  follow(i, u, rest = this.body.rest, q = this.q, p = this.p, l = this.l) {
    q[i].multiplyQuaternions(q[u], l[i]);
    p[i].subVectors(rest[i], rest[u]).applyQuaternion(q[u]).add(p[u]);
  }
  /** Направить кость i так, чтобы следующая за ней j оказалась в точке t */
  aim(i, j, t) {
    const { rest } = this.body;
    a.subVectors(rest[j], rest[i]).applyQuaternion(this.q[i]).normalize();
    b.subVectors(t, this.p[i]).normalize();
    this.q[i].premultiply(qa.setFromUnitVectors(a, b));
  }
  /** Два звена: i → j → k дотягиваются до точки t, локоть или колено смотрит в сторону pole */
  limb(i, t, pole) {
    const { rest } = this.body,
      j = i + 1,
      k = i + 2,
      L1 = rest[j].distanceTo(rest[i]),
      L2 = rest[k].distanceTo(rest[j]);
    e.subVectors(t, this.p[i]);
    const d = Math.min(e.length(), (L1 + L2) * 0.998);
    e.normalize();
    const x = (d * d + L1 * L1 - L2 * L2) / (2 * d),
      h = Math.sqrt(Math.max(L1 * L1 - x * x, 0));
    f.copy(pole).addScaledVector(e, -pole.dot(e)).normalize();
    g.copy(this.p[i]).addScaledVector(e, x).addScaledVector(f, h);
    this.aim(i, j, g);
    this.follow(j, i);
    e.multiplyScalar(d).add(this.p[i]);
    this.aim(j, k, e);
    this.follow(k, j);
    return this;
  }
  /** Кисть: пальцы смотрят по u, указательный — в сторону w. Половину поворота берёт на себя предплечье, как у живых */
  hand(s, u, w) {
    const i = s === 'L' ? B.HAND_L : B.HAND_R,
      j = i - 1;
    M2.multiplyMatrices(basis(u, w, M), this.body.arm[s].inv);
    this.q[i].setFromRotationMatrix(M2);
    // насколько кисть повёрнута вокруг предплечья
    qa.copy(this.q[j]).invert().premultiply(this.q[i]);
    a.subVectors(this.p[i], this.p[j]).normalize();
    const t = a.x * qa.x + a.y * qa.y + a.z * qa.z,
      ang = 2 * Math.atan2(t, qa.w),
      k = ang > Math.PI ? ang - 2 * Math.PI : ang < -Math.PI ? ang + 2 * Math.PI : ang;
    this.q[j].premultiply(qb.setFromAxisAngle(a, k * 0.5));
    if (s === 'R') this.follow(B.PROP, B.HAND_R);
    return this;
  }
  /** Опустить или поднять тело, чтобы нижняя подошва встала на землю */
  ground(lift = 0) {
    let low = 9;
    for (const [i, h, z] of SOLE) {
      a.copy(this.body.rest[i]);
      a.y = h;
      a.z += z;
      a.sub(this.body.rest[i]).applyQuaternion(this.q[i]).add(this.p[i]);
      low = Math.min(low, a.y);
    }
    const d = lift - low;
    for (const p of this.p) p.y += d;
    return this;
  }
  /**
   * Записать кости строкой row в картинку костей: двойные кватернионы. m — где стоит человек, k — рост.
   * Двойные кватернионы не сминают локти и колени, как обычные матрицы
   */
  write(data, at, m, k) {
    const { rest } = this.body;
    m.decompose(b, qb, c);
    for (let i = 0; i < BONES; i++, at += 8) {
      const q = qa.multiplyQuaternions(qb, this.q[i]);
      a.copy(rest[i]).applyQuaternion(this.q[i]).negate().add(this.p[i]).multiplyScalar(k).applyQuaternion(qb).add(b);
      data[at] = q.x;
      data[at + 1] = q.y;
      data[at + 2] = q.z;
      data[at + 3] = q.w;
      data[at + 4] = 0.5 * (a.x * q.w + a.y * q.z - a.z * q.y);
      data[at + 5] = 0.5 * (-a.x * q.z + a.y * q.w + a.z * q.x);
      data[at + 6] = 0.5 * (a.x * q.y - a.y * q.x + a.z * q.w);
      data[at + 7] = -0.5 * (a.x * q.x + a.y * q.y + a.z * q.z);
    }
  }
}
/** Подошва: кость, высота точки над землёй в исходной позе, сдвиг назад от сустава */
const SOLE = [
  [B.FOOT_L, 0, 0.05],
  [B.FOOT_R, 0, 0.05],
  [B.TOE_L, 0, -0.07],
  [B.TOE_R, 0, -0.07],
];

// Углы суставов за двойной шаг через каждую десятую, градусы: усреднённые записи обычной ходьбы. Ноль — пятка коснулась земли
const HIP = [30, 26, 17, 6, -4, -11, -5, 12, 27, 32, 30, 26, 17],
  KNEE = [6, 17, 17, 9, 5, 11, 36, 61, 53, 20, 6, 17, 17],
  ANKLE = [0, -4, 2, 6, 9, 6, -14, -9, -1, 1, 0, -4, 2];
/** Гладкая кривая через эти точки */
function curve(T, u) {
  u = (u - Math.floor(u)) * 10;
  const i = u | 0,
    t = u - i,
    p = T[(i + 9) % 10],
    q = T[i],
    r = T[i + 1],
    s = T[i + 2];
  return (q + 0.5 * t * (r - p + t * (2 * p - 5 * q + 4 * r - s + t * (3 * (q - r) + s - p)))) * D;
}

/**
 * Шаг. u — доля двойного шага, w — { size: размах, run: 0 шаг … 1 бег, arms: мах руками, turn: куда смотрит голова }.
 * За двойной шаг при размахе 1 человек проходит 1,42 м
 */
export const STRIDE = 1.42;
export function walk(p, u, { size = 1, run = 0, arms = 1, turn = 0, nod = 0 } = {}) {
  p.clear();
  const s = Math.sin(u * 2 * Math.PI),
    k = Math.cos(u * 2 * Math.PI);
  p.bend(B.HIPS, -run * 0.16, -0.08 * k * size, 0.05 * s * size);
  p.bend(B.WAIST, -0.03 - run * 0.08, 0.07 * k * size, -0.05 * s * size);
  p.bend(B.CHEST, -0.02, 0.09 * k * size, -0.02 * s * size);
  p.bend(B.NECK, 0.03 + run * 0.1 - nod * 0.4, -0.04 * k * size + turn * 0.4);
  p.bend(B.HEAD, run * 0.1 - nod * 0.6, -0.04 * k * size + turn * 0.6);
  for (const [i, d, side] of [
    [B.THIGH_L, 0, -1],
    [B.THIGH_R, 0.5, 1],
  ]) {
    const v = u + d;
    p.bend(i, (curve(HIP, v) + 0.02) * size * (1 + run * 0.55) + run * 0.12, 0, -side * 0.02);
    p.bend(i + 1, -(curve(KNEE, v) * (0.35 + 0.65 * size) * (1 + run * 0.5) + run * 0.25));
    p.bend(i + 2, curve(ANKLE, v) * size);
    p.bend(i + 3, Math.max(0, curve(ANKLE, v) < -0.08 ? -curve(ANKLE, v) * 1.6 : 0));
  }
  const m = size * arms * (1 + run * 0.9);
  p.bend(B.ARM_L, (-k * 0.34 - 0.04) * m, 0, -0.03).bend(B.FORE_L, 0.12 + (0.16 - k * 0.12) * m + run * 1.2 * arms);
  p.bend(B.ARM_R, (k * 0.34 - 0.04) * m, 0, 0.03).bend(B.FORE_R, 0.12 + (0.16 + k * 0.12) * m + run * 1.2 * arms);
  p.root.x += 0.018 * s * size;
  return p.solve().ground(run * 0.05 * Math.max(0, -Math.cos(u * 4 * Math.PI)));
}

/** Стоит: переносит вес с ноги на ногу и дышит. t — секунды, seed — чей это ритм */
export function stand(p, t, seed, { turn = 0, nod = 0, arms = 1 } = {}) {
  p.clear();
  const T = t * 0.16 + seed * 50,
    w = Math.sin(T + 1.4 * Math.sin(T * 0.37)),
    lean = Math.sign(w) * Math.min(1, Math.abs(w) * 1.7),
    br = Math.sin(t * 1.5 + seed * 40) * 0.012;
  p.root.x += lean * 0.035;
  p.root.y -= 0.012 + 0.012 * Math.abs(lean);
  p.bend(B.HIPS, 0, lean * 0.05, lean * 0.045);
  p.bend(B.WAIST, -0.02 + br * 0.4, 0, -lean * 0.05);
  p.bend(B.CHEST, br, -lean * 0.05 + turn * 0.12, -lean * 0.012);
  p.bend(B.NECK, -br - nod * 0.4, turn * 0.36).bend(B.HEAD, -nod * 0.6, turn * 0.52, lean * 0.02);
  p.bend(B.ARM_L, 0.03 * arms + br, 0, -0.02).bend(B.FORE_L, 0.1 * arms);
  p.bend(B.ARM_R, 0.03 * arms + br, 0, 0.02).bend(B.FORE_R, 0.1 * arms);
  p.solve();
  for (const [i, s] of [
    [B.THIGH_L, -1],
    [B.THIGH_R, 1],
  ]) {
    const r = p.body.rest[i + 2];
    foot.set(r.x + s * 0.02, r.y, r.z - (s === (lean > 0 ? 1 : -1) ? 0 : 0.05 * Math.abs(lean)));
    p.limb(i, foot, KNEE_POLE);
    p.q[i + 2].setFromAxisAngle(Y, -s * 0.12);
    p.follow(i + 3, i + 2);
  }
  return p;
}
const foot = V(),
  KNEE_POLE = V(0, 0.1, -1),
  hold = V(),
  pole = V(),
  u1 = V(),
  w1 = V();

/** Правая рука держит зонт: кулак у груди, купол над головой. lean — куда его кренит ветер */
export function umbrella(p, lean = 0) {
  const c1 = p.p[B.CHEST];
  p.limb(B.ARM_R, hold.set(c1.x + 0.15, c1.y - 0.12, c1.z - 0.24), pole.set(0.7, -1, 0.5));
  p.hand('R', u1.set(-0.5, 0.05, -0.85), w1.set(-0.15, 1, 0.1));
  p.q[B.PROP].setFromAxisAngle(Z, 0.2 + lean * 0.25).multiply(qa.setFromAxisAngle(X, -0.1));
  return p;
}
/** Смотрит в телефон: он в левой руке перед грудью */
export function phone(p) {
  const c1 = p.p[B.CHEST];
  p.limb(B.ARM_L, hold.set(c1.x - 0.05, c1.y - 0.02, c1.z - 0.27), pole.set(-0.6, -1, 0.35));
  return p.hand('L', u1.set(0.12, 0.8, -0.55), w1.set(-0.94, 0.12, 0));
}
/** Жезл: k — 0 рука опущена, 1 поднята с приказом остановиться */
export function baton(p, k, t) {
  if (k < 0.01) return p;
  const s = p.p[B.ARM_R],
    sw = Math.sin(t * 5.2) * 0.14 * k;
  hold.set(s.x + 0.2 + 0.16 * k + sw, s.y - 0.44 + 0.56 * k, s.z - 0.12 - 0.26 * k);
  p.limb(B.ARM_R, hold, pole.set(0.8, -0.8, 0.5));
  return p.hand('R', u1.set(0.25, 0.75 * k - 0.4, -0.75), w1.set(sw * 2.2, 0.9, -0.35 + 0.9 * (1 - k)));
}
/** Руки в карманах или на груди: стоять на ветру иначе никто не станет */
export function pockets(p) {
  for (const [i, s] of [
    [B.ARM_L, -1],
    [B.ARM_R, 1],
  ]) {
    const h = p.p[B.HIPS];
    p.limb(i, hold.set(h.x + s * 0.2, h.y + 0.02, h.z - 0.1), pole.set(s * 0.9, -0.2, 0.8));
    p.hand(s < 0 ? 'L' : 'R', u1.set(-s * 0.35, -0.85, -0.35), w1.set(-s * 0.3, 0.1, -0.95));
  }
  return p;
}

/**
 * Сидит за столиком: стул позади начала координат, стол впереди. cup — 0 руки лежат на столе, 1 подносит кружку;
 * lean — наклон к столу
 */
export function sit(p, { look = 0, nod = 0, cup = 0, lean = 0 } = {}) {
  const { rest } = p.body;
  p.clear();
  p.bend(B.HIPS, 0.1 - lean * 0.2)
    .bend(B.WAIST, -0.1 - lean * 0.12)
    .bend(B.CHEST, -0.1 - lean * 0.1, look * 0.1);
  p.bend(B.NECK, 0.02 - nod * 0.4, look * 0.4).bend(B.HEAD, 0.06 + lean * 0.2 - nod * 0.6, look * 0.5);
  a.addVectors(rest[B.THIGH_L], rest[B.THIGH_R]).multiplyScalar(0.5);
  p.root
    .subVectors(rest[0], a)
    .applyQuaternion(p.l[0])
    .add(b.set(0, 0.565, 0.05));
  p.solve();
  for (const [i, s] of [
    [B.THIGH_L, -1],
    [B.THIGH_R, 1],
  ]) {
    p.limb(i, foot.set(s * 0.13, rest[i + 2].y, -0.36 - 0.05 * s), pole.set(s * 0.12, 1, -0.6));
    p.q[i + 2].setFromAxisAngle(Y, -s * 0.12);
    p.follow(i + 3, i + 2);
  }
  for (const [i, s] of [
    [B.ARM_L, -1],
    [B.ARM_R, 1],
  ]) {
    const k = s > 0 ? cup : 0;
    p.limb(i, hold.set(s * (0.17 - 0.07 * k), 0.815 + 0.27 * k, -0.4 + 0.12 * k), pole.set(s * 0.8, -0.8, 0.45));
    p.hand(s < 0 ? 'L' : 'R', u1.set(-s * 0.45, 0.35 * k - 0.05, -0.85), w1.set(-s * (1 - k), 0.15 + k, 0));
  }
  return p;
}

const rimC = V(),
  rimV = V(),
  rimN = V(),
  at = V(),
  rad = V(),
  tan = V();
/**
 * За рулём. seat — точка между тазобедренными суставами, rim — [x, y, z, радиус, наклон] в осях машины;
 * wheel — поворот руля, look — куда смотрит, sway — куда тянет тело: { x: вбок, z: вперёд }
 */
export function drive(p, seat, rim, { wheel = 0, look = 0, nod = 0, x = 0, z = 0, hands = true } = {}) {
  const { rest } = p.body,
    lean = 0.35 - z * 0.35;
  p.clear();
  p.bend(B.HIPS, lean, 0, -x * 0.12);
  p.bend(B.WAIST, -0.07 - z * 0.1, 0, -x * 0.12);
  p.bend(B.CHEST, -0.12 - z * 0.12, look * 0.1, -x * 0.1);
  p.bend(B.NECK, -0.09 + z * 0.1 - nod * 0.4, look * 0.4, x * 0.08);
  p.bend(B.HEAD, -0.12 + z * 0.1 - nod * 0.6, look * 0.5, x * 0.12);
  a.addVectors(rest[B.THIGH_L], rest[B.THIGH_R]).multiplyScalar(0.5);
  p.root.subVectors(rest[0], a).applyQuaternion(p.l[0]).add(b.fromArray(seat));
  p.solve();
  for (const [i, s] of [
    [B.THIGH_L, -1],
    [B.THIGH_R, 1],
  ]) {
    p.limb(i, foot.set(seat[0] + s * 0.16, seat[1] - 0.24, seat[2] - 0.74), pole.set(s * 0.35, 1, -0.3));
    p.q[i + 2].setFromAxisAngle(X, 0.55);
    p.follow(i + 3, i + 2);
  }
  if (!rim) {
    // пассажир: руки на коленях
    for (const [i, s] of [
      [B.ARM_L, -1],
      [B.ARM_R, 1],
    ]) {
      p.limb(i, hold.set(seat[0] + s * 0.1, seat[1] + 0.13, seat[2] - 0.28), pole.set(s, -0.5, 0.3));
      p.hand(s < 0 ? 'L' : 'R', u1.set(-s * 0.35, -0.12, -0.9), w1.set(-s, 0.2, 0));
    }
    return p;
  }
  const R = rim[3],
    t = rim[4];
  rimC.fromArray(rim);
  rimV.set(0, Math.cos(t), -Math.sin(t));
  rimN.set(0, Math.sin(t), Math.cos(t));
  const turn = Math.max(-1.15, Math.min(1.15, wheel));
  for (const [i, s] of [
    [B.ARM_L, -1],
    [B.ARM_R, 1],
  ]) {
    if (!hands) break;
    const psi = (s > 0 ? 0.26 : Math.PI - 0.26) - turn;
    rad.set(Math.cos(psi), 0, 0).addScaledVector(rimV, Math.sin(psi));
    tan.set(-Math.sin(psi), 0, 0).addScaledVector(rimV, Math.cos(psi)).multiplyScalar(s);
    at.copy(rimC).addScaledVector(rad, R);
    hold.copy(at).addScaledVector(rimN, 0.055).addScaledVector(rad, 0.022).addScaledVector(rimV, -0.035);
    p.limb(i, hold, pole.set(s * 0.75, -0.75, 0.2));
    u1.copy(at)
      .addScaledVector(tan, 0.02)
      .addScaledVector(rimN, -0.012)
      .addScaledVector(rad, 0.016)
      .sub(p.p[i + 2]);
    p.hand(s < 0 ? 'L' : 'R', u1, w1.copy(tan).multiplyScalar(0.9).addScaledVector(rad, -0.35));
  }
  return p;
}
