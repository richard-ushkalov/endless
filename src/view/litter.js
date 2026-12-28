// Опавшие листья. Они лежат на дороге, срываются с тех же деревьев, что стоят рядом, летят по ветру и по воздуху от
// машин, падают и остаются лежать там, где упали. Каждый — своя маленькая сетка с листом своей породы.
import * as THREE from 'three';
import { hash, lerp, noise1, sat } from '../rng.js';
import { CELL, LEAFY, plants } from '../road/grove.js';
import { LEAVES } from '../grow/leaf.js';
import { litterMat } from '../road/shade/wood.js';

const N = 2600,
  AHEAD = 5, // клеток впереди и позади, в которых лежат отдельные листья
  BEHIND = 2,
  FALL = 1.15, // м/с: с такой скоростью лист падает в тихом воздухе
  R = Math.random;
const SIZE = { maple: 0.15, oak: 0.125, birch: 0.066, linden: 0.105 }; // м, длина листа

/** Лист: два ряда граней, сложен по жилке и чуть скручен */
function sheet() {
  const g = new THREE.InstancedBufferGeometry(),
    p = [],
    u = [],
    n = [],
    idx = [];
  for (let j = 0; j <= 3; j++)
    for (let i = -1; i <= 1; i++) {
      const t = j / 3;
      p.push(i * 0.62, 0.05 + 0.16 * Math.abs(i) + 0.12 * (2 * t - 1) ** 2, 0.68 - 1.36 * t);
      n.push(-0.35 * i, 0.93, 0);
      u.push((i + 1) / 2, t);
    }
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 2; i++) {
      const o = j * 3 + i;
      idx.push(o, o + 1, o + 3, o + 1, o + 4, o + 3);
    }
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(u, 2));
  g.setIndex(idx);
  return g;
}

export class Litter {
  constructor(world, sh, pic) {
    this.w = world;
    const g = sheet();
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    this.b = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    for (const q of [this.a, this.b]) q.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', this.a);
    g.setAttribute('iB', this.b);
    this.m = world.add(g, litterMat(sh, pic), 3);
    this.all = Array.from({ length: N }, () => ({ on: 0 }));
    this.reset();
  }
  reset() {
    for (const q of this.all) q.on = 0;
    this.next = 0;
    this.k = null;
    this.due = 0;
    this.live = this.fly = 0;
  }
  /** Ось дороги сместилась на dx */
  slide(dx) {
    for (const q of this.all) if (q.on) q.x += dx;
  }
  /** Свободное место; кончились — берём самый старый из лежащих */
  take() {
    for (let i = 0; i < N; i++) {
      const q = this.all[(this.next = (this.next + 1) % N)];
      if (!q.on) return q;
    }
    return this.all[(this.next = (this.next + 1) % N)];
  }
  put(q, kind, x, y, s, on) {
    q.on = on; // 1 — лежит, 2 — летит
    q.x = x;
    q.y = y;
    q.s = s;
    q.vx = q.vy = q.vs = 0;
    q.row = Math.max(0, LEAVES.indexOf(kind));
    q.col = (R() * 8) | 0;
    q.size = SIZE[kind] * (0.75 + 0.5 * R());
    q.yaw = R() * 6.283;
    q.dir = R() * 6.283;
    q.tilt = on === 1 ? (R() - 0.5) * 0.5 : R() * 6.283;
    q.spin = (R() - 0.5) * 9;
    q.turn = (R() - 0.5) * 6;
    q.drag = 3.2 + 3 * R();
    return q;
  }
  /** Разложить листья в новой клетке: породы — от деревьев этой клетки */
  strew(T, k) {
    const s0 = k * CELL,
      leaf = T.val('LEAF', s0 + 8),
      near = [...plants(T, k).all, ...plants(T, k - 1).all].filter(e => LEAFY[e.base] && Math.abs(e.x) < 16);
    if (leaf < 0.02 || !near.length || T.tunnelAt(s0)) return;
    for (let i = Math.round(leaf * 380); i > 0; i--) {
      const s = s0 + R() * CELL,
        L = T.val('AL', s),
        E = T.val('AR', s),
        // к краям гуще, посередине реже
        u = R(),
        x = R() < 0.55 ? lerp(L, E, u) : R() < 0.5 ? L + 1.6 * u * u - 0.4 : E - 1.6 * u * u + 0.4;
      this.put(this.take(), LEAFY[near[(R() * near.length) | 0].base], x, 0.004, s, 1);
    }
  }
  /** Лист сорвало с дерева: откуда именно, решает крона */
  shed(T, s0, wx, ws) {
    const k = Math.floor((s0 + 6 + 74 * R()) / CELL),
      near = plants(T, k).all.filter(e => LEAFY[e.base] && !e.far);
    if (!near.length) return;
    const e = near[(R() * near.length) | 0],
      low = e.base === 'arch' || e.base === 'hazel',
      side = Math.sign(e.x) || 1,
      q = this.put(
        this.take(),
        LEAFY[e.base],
        e.x - side * (R() * (low ? 3 : 4.5)),
        e.y + (low ? 1.5 + 2.4 * R() : 3.6 + 6 * R()),
        e.s + (R() - 0.5) * 5,
        2,
      );
    q.vx = wx * 0.4;
    q.vs = -ws * 0.4;
    q.vy = -0.4;
  }
  /** Машина вырывает листья из ковра под собой: чем быстрее едет, тем больше */
  rip(T, w, sc, dt) {
    const v = Math.abs(w.z),
      s = sc - w.y,
      g = Math.sign(w.z);
    if (w.w <= 0 || v < 7 || s - sc > 90) return;
    const leaf = T.val('LEAF', s),
      near = plants(T, Math.floor(s / CELL)).all.filter(e => LEAFY[e.base] && !e.far);
    if (leaf < 0.05 || !near.length) return;
    for (let n = dt * leaf * v * 9 + R(); n >= 1; n--) {
      const u = R() * 2 - 1,
        q = this.put(
          this.take(),
          LEAFY[near[(R() * near.length) | 0].base],
          w.x + u * (w.w + 0.35),
          0.03 + 0.25 * R(),
          s - g * (1.2 + 1.6 * R()),
          2,
        );
      q.vx = u * (0.6 + 0.05 * v);
      q.vs = g * v * (0.15 + 0.3 * R());
      q.vy = 0.8 + v * 0.17 * R();
      q.spin = (R() - 0.5) * (10 + v);
    }
  }
  draw(G, ds) {
    const T = G.kit.track,
      sc = G.car.s,
      k0 = Math.floor(sc / CELL),
      wind = G.wind,
      wake = this.w.woods.wake,
      base = this.w._b;
    if (this.k === null || Math.abs(k0 - this.k) > AHEAD) {
      for (const q of this.all) q.on = 0;
      for (let k = k0 - BEHIND; k <= k0 + AHEAD; k++) this.strew(T, k);
    } else for (let k = this.k + 1; k <= k0; k++) this.strew(T, k + AHEAD);
    this.k = Math.max(k0, this.k ?? k0);
    const force = Math.hypot(wind.x, wind.z),
      wood = T.val('LEAF', sc + 20) * (1 - T.tunNear(0));
    if (ds > 0 && wood > 0.02) {
      // порыв срывает листья пригоршнями
      this.due += ds * (3 + 34 * wood) * (0.25 + 1.5 * wind.gust * sat(0.3 + force / 10));
      for (; this.due >= 1; this.due--) this.shed(T, sc, wind.x, wind.z);
    }
    const stick = G.kit.shared.uWet.value; // мокрый лист прилип: его поднимет не всякая машина
    if (ds > 0) for (const w of wake) this.rip(T, w, sc, ds * (1 - stick));
    const A = this.a.array,
      B = this.b.array;
    let n = 0;
    this.fly = 0;
    for (const q of this.all) {
      if (!q.on) continue;
      const d = q.s - sc;
      if (d < -40 || d > 96) {
        q.on = 0;
        continue;
      }
      if (ds > 0) this.move(q, ds, T, sc, wind, wake, stick, G.t);
      const o = n++ * 4;
      if (q.on === 2) this.fly++;
      A[o] = q.x;
      A[o + 1] = q.y;
      A[o + 2] = q.s - base;
      A[o + 3] = q.row * 8 + q.col;
      B[o] = q.yaw;
      B[o + 1] = q.dir;
      B[o + 2] = q.tilt;
      B[o + 3] = q.size;
    }
    this.live = n;
    this.m.geometry.instanceCount = n;
    this.m.visible = n > 0;
    this.a.needsUpdate = this.b.needsUpdate = true;
  }
  move(q, dt, T, sc, wind, wake, stick, t) {
    // воздух в этой точке: ветер, у земли он слабее, и след машин
    const shear = 0.18 + 0.82 * sat(q.y / 2.5);
    let ax = wind.x * shear,
      as = -wind.z * shear,
      ay = 0,
      lift = 0;
    for (const w of wake) {
      if (w.w <= 0) continue;
      const v = Math.abs(w.z);
      if (v < 2) continue;
      const g = Math.sign(w.z),
        dx = q.x - w.x,
        back = (sc - w.y - q.s) * g; // метров позади середины машины
      if (back < -3.2 || back > 26 || Math.abs(dx) > w.w + 3) continue;
      const out = Math.max(Math.abs(dx) - w.w, 0),
        E =
          v *
          Math.exp(-out / 0.75) *
          Math.exp(-q.y / 1.3) *
          (back < -1.6 ? (back + 3.2) / 1.6 : Math.exp(-Math.max(back - 2, 0) / (1.8 + 0.16 * v)));
      as += g * E * 0.42;
      ax += (dx < 0 ? -1 : 1) * E * (back < 1 ? 0.3 : 0.1) + E * 0.16 * noise1(t * 7 + q.yaw * 9, 61);
      ay += E * (back > 1.2 ? 0.24 : 0.06) * (0.6 + 0.8 * noise1(t * 5 + q.dir * 7, 62));
      lift = Math.max(lift, E);
    }
    if (q.on === 1) {
      const pull = Math.max(lift, Math.hypot(ax, as) * 0.8);
      // сорвать лежащий лист: сухой летит от лёгкого порыва, мокрый держится
      if (pull < lerp(2.4, 14, stick) * (0.6 + 0.9 * hash(q.col, q.row, (q.size * 1e4) | 0))) return;
      q.on = 2;
      q.vy = 0.5 + 0.05 * pull * R();
      q.spin = (R() - 0.5) * (8 + pull);
    }
    const k = 1 - Math.exp(-q.drag * dt),
      // лист планирует: падает зигзагом
      flat = Math.abs(Math.cos(q.tilt));
    q.vx += (ax + 0.9 * Math.sin(q.tilt) * Math.cos(q.dir) - q.vx) * k;
    q.vs += (as + 0.9 * Math.sin(q.tilt) * Math.sin(q.dir) - q.vs) * k;
    q.vy += (ay - FALL * (1.35 - 0.6 * flat) - q.vy) * k;
    q.x += q.vx * dt;
    q.s += q.vs * dt;
    q.y += q.vy * dt;
    q.yaw += q.turn * dt;
    q.tilt += (q.spin + 2.2 * noise1(t * 1.7 + q.dir * 5, 63)) * dt;
    const L = T.val('BL', q.s),
      E = T.val('BR', q.s),
      floor = (q.x < L || q.x > E ? T.ground(q.x, q.s) : 0) + 0.004;
    if (q.y < floor) {
      q.y = floor;
      const v = Math.hypot(q.vx, q.vs);
      if (v < 1.3 || R() < stick * 0.4) {
        q.on = 1;
        q.vx = q.vs = q.vy = 0;
        // лёг плашмя той стороной, какой упал
        q.tilt = Math.round(q.tilt / Math.PI) * Math.PI + (R() - 0.5) * 0.45;
      } else {
        // катится по асфальту, подпрыгивая
        q.vy = v * 0.1 * R();
        q.vx *= 0.82;
        q.vs *= 0.82;
        q.spin = (R() - 0.5) * (6 + 2 * v);
      }
    }
  }
}
