// Проба: перекрёсток двух лесных дорог, на котором можно свернуть. Поперечная дорога — ещё одна лента со своим лесом,
// она проходит через ось главной на той же высоте. join — метр, на котором дороги сходятся, у каждой свой.
import { Quaternion, Vector3 } from 'three';

const F0 = -1024, // с какого метра начинается любая лента
  UP = new Vector3(0, 1, 0),
  dq = new Quaternion(),
  /** Что переходит от дороги к дороге при обмене сверх того, что уже меняет Track.swap() */
  OWN = ['join', 'range', 'origin', 'only', 'open', 'roofAt', 'over', 'dark', 'avoid', 'unlock'];

export function crossing(kit, G, at, kind = 'alley', half = 420) {
  const T = kit.track,
    N = kit.net;
  T.join = { s: at, main: true };
  T.start(T.seed, T.only);
  const H = T.val('H', at) + Math.PI / 2,
    c = Math.cos(H),
    n = Math.sin(H);
  T.join.side = N.add({
    list: [{ len: 2 * half }],
    shape: kind,
    mood: kind,
    pose: [H, T.val('X', at) - n * half, T.val('Y', at) - 0.015, T.val('Z', at) + c * half],
    half: 4,
    wood: true,
    join: { s: F0 + half, main: false },
  });
}

/** Та же точка на другой дороге: место (x, s) дороги A → место на B. turn — на сколько повернулись оси. near — откуда искать */
export function hop(A, x, s, B, near) {
  const X = A.val('X', s) + A.val('NX', s) * x,
    Z = A.val('Z', s) + A.val('NZ', s) * x;
  let t = near;
  for (let i = 0; i < 24; i++) {
    const h = B.val('H', t),
      d = (X - B.val('X', t)) * Math.sin(h) - (Z - B.val('Z', t)) * Math.cos(h);
    t += d;
    if (Math.abs(d) < 1e-9) break;
  }
  return {
    s: t,
    x: (X - B.val('X', t)) * B.val('NX', t) + (Z - B.val('Z', t)) * B.val('NZ', t),
    turn: A.val('H', s) - B.val('H', t),
  };
}
/** Повернуть вектор вместе с осями дороги */
export function swing(v, turn) {
  const c = Math.cos(turn),
    n = Math.sin(turn),
    { x, z } = v;
  v.x = x * c - z * n;
  v.z = x * n + z * c;
  return v;
}

export class Joins {
  constructor(kit) {
    this.kit = kit;
  }
  after(G) {
    const T = this.kit.track,
      J = T.join,
      c = G.car;
    if (!J?.side || G.state !== 'run') return;
    // свернул тот, кто выехал за край своей дороги и смотрит вдоль боковой
    if (Math.abs(c.s - J.s) < 7 && c.x > T.val('AR', c.s) - 0.6 && c.psi > 0.85 && c.psi < 2.3) this.turn(G, J.side);
  }
  /** Боковая дорога становится своей. Мир стоит на месте, поворачиваются только оси, в которых он записан */
  turn(G, q) {
    const { track: T, world, fx, litter } = this.kit,
      B = q.T,
      c = G.car,
      was = c.s,
      at = T.join.s,
      near = B.join.s,
      move = (x, s) => hop(T, x, s, B, near),
      p = move(c.p.x, -c.p.z);
    c.p.set(p.x, c.p.y, -p.s);
    c.q.premultiply(dq.setFromAxisAngle(UP, -p.turn));
    swing(c.v, p.turn);
    swing(c.w, p.turn);
    for (const l of litter.all) {
      if (!l.on) continue;
      const e = move(l.x, l.s);
      l.x = e.x;
      l.s = e.s;
      l.yaw -= e.turn;
      const cs = Math.cos(e.turn),
        sn = Math.sin(e.turn),
        { vx, vs } = l;
      l.vx = vx * cs + vs * sn;
      l.vs = vs * cs - vx * sn;
    }
    fx.p.length = 0;
    // бывшая главная остаётся видна как боковая
    T.swap(B);
    for (const k of OWN) [T[k], B[k]] = [B[k], T[k]];
    [q.a, q.b] = [at - 420, at + 420];
    B.range = [q.a, q.b];
    T.range = null;
    for (const t of [T, B]) {
      t.pages.clear();
      t.last = -3;
      t.first = t.r0 = null;
    }
    B.join.side = null;
    c.sync();
    c.read();
    G.past += was - c.s;
    litter.k = Math.floor(c.s / 16);
    for (const o of G.tr.all) G.tr.hide(o);
    G.tr.settle();
    G.pl = T.nearest(c.x, c.s);
    G.camS = -1;
    G.xc?.set?.(c.x);
    G.tracks.reset(G);
    G.trample.reset(G);
    G.tr.fill(c, false);
    world.reset();
    q.W.reset();
    G.turned++;
  }
}
