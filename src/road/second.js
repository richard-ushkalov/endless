// Проба: сеть лент. У каждой своя ось, своя текстура и свой облегчённый мир в той же сцене.
// Все ленты кладут свои метры в общую сетку, и по ней каждая узнаёт, что над ней, под ней и рядом.
import * as THREE from 'three';
import { Track } from './track.js';
import { World } from './world.js';

const F = v => ({ value: v }),
  C = 16;
export class Net {
  constructor(kit, tex) {
    Object.assign(this, { kit, tex, ribbons: [], cells: new Map() });
  }
  key(x, z) {
    return Math.round(x / C) * 65536 + Math.round(z / C);
  }
  near(x, z, r, f) {
    const n = Math.ceil(r / C);
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++)
        for (const p of this.cells.get(this.key(x + a * C, z + b * C)) ?? [])
          if (Math.hypot(p.x - x, p.z - z) < r && f(p) === false) return;
  }
  /** Положить ленту в сетку */
  put(own, T, a, b, half) {
    for (let s = Math.ceil(a); s <= b; s += 2) {
      const p = { own, s, half, x: T.val('X', s), y: T.val('Y', s), z: T.val('Z', s) },
        k = this.key(p.x, p.z);
      (this.cells.get(k) ?? this.cells.set(k, []).get(k)).push(p);
    }
  }
  /** Есть ли над (dir = 1) или под (−1) метром s чужая лента */
  level(own, T, s, dir, half) {
    let hit = false;
    s -= 1e-6; // последний метр страницы: чтобы не звать следующую, пока строится эта
    const x = T.val('X', s),
      y = T.val('Y', s),
      z = T.val('Z', s);
    this.near(x, z, 34, p => {
      if (p.own === own || Math.hypot(p.x - x, p.z - z) > half + p.half || (p.y - y) * dir < 3) return;
      hit = true;
      return false;
    });
    return hit;
  }
  /** Точка в стороне x от метра s не ближе r к чужому полотну */
  busy(own, T, x, s, r) {
    let hit = false;
    this.near(T.val('X', s) + T.val('NX', s) * x, T.val('Z', s) + T.val('NZ', s) * x, r + 20, p => {
      if (
        p.own === own ||
        Math.hypot(p.x - T.val('X', s) - T.val('NX', s) * x, p.z - T.val('Z', s) - T.val('NZ', s) * x) > r + p.half
      )
        return;
      hit = true;
      return false;
    });
    return hit;
  }
  /** Лента из кусков list; pose — курс и место её начала */
  add({ list, shape = 'knot', mood, pose, lift = 0, open, half = 9, fade = [0, 0], wood = false, join }) {
    const own = this.ribbons.length + 1,
      T = new Track(this.kit.track.seed, { list, shape, mood, lift });
    T.origin = pose;
    T.open = open;
    T.start(this.kit.track.seed, { list, shape, mood, lift });
    const len = T.sections[0].fig.len,
      a = -1024,
      b = a + len;
    T.range = [a, b];
    T.start(this.kit.track.seed, { list, shape, mood, lift });
    this.put(own, T, a, b, half);
    T.roofAt = s => this.level(own, T, s, 1, half + 2);
    T.over = s => this.level(own, T, s, -1, half + 5);
    T.dark = s => s < a + fade[0] || s > b - fade[1];
    const sh = {
      ...this.kit.shared,
      tRoad: F(T.tex),
      tRel: F(T.rel),
      uRd: F(T.rd),
      uS: F(0),
      uTun: F(new THREE.Vector2(1e6, 1e6)),
      uTube: F(new THREE.Vector4(0, 1e6, 1e6, 0)),
      uFork: F(new THREE.Vector4(1e6, 0, 0, 0)),
      uDeck: F(new THREE.Vector2(1e6, 1e6)),
      uOver: F(new THREE.Vector2(1e6, 0)),
      uCross: F(new THREE.Vector4()),
    };
    sh.uJoin = F(new THREE.Vector2(0, 0));
    sh.uMe = F(new THREE.Vector2());
    T.join = join;
    const W = new World(
      this.kit.scene,
      sh,
      wood ? { ...this.tex, woods: this.kit.world.woods } : this.tex,
      wood ? 'wood' : true,
    );
    W.sky.visible = false;
    const q = { own, T, W, sh, a, b, len };
    this.ribbons.push(q);
    return q;
  }
  /** Обстановка главной дороги тоже спрашивает сетку */
  main(T) {
    T.roofAt = s => this.level(0, T, s, 1, 12);
    T.avoid = (x, s, r) => this.busy(0, T, x, s, r);
  }
  update(A, sc) {
    const x = A.val('X', sc),
      z = A.val('Z', sc);
    for (const q of this.ribbons) {
      // ближайший к машине метр ленты; длинный конец окна смотрит вперёд, поэтому лучше стоять у её начала
      let s = q.a,
        best = 1e9;
      for (let t = q.a; t <= q.b; t += 8) {
        const d = Math.hypot(q.T.val('X', t) - x, q.T.val('Z', t) - z);
        if (d < best) {
          best = d;
          s = t;
        }
      }
      const near = s,
        lx = (x - q.T.val('X', near)) * q.T.val('NX', near) + (z - q.T.val('Z', near)) * q.T.val('NZ', near);
      s = Math.min(s, q.a + 150);
      q.W.me = { s: near, x: lx };
      q.sh.uMe.value.set(lx, s - near);
      q.sh.uJoin.value.set(q.T.join ? q.T.join.s - s : 0, q.T.join ? (q.T.join.main ? 1 : 2) : 0);
      q.T.update(s, A, sc);
      q.sh.uS.value = ((s % 4096) + 4096) % 4096;
      q.W.update(q.T, s, 1);
    }
  }
}

/** Проба в отладочной сборке: главный КАД прямо, второй над ним в две стороны, петля и дуга съезда. at — метр пересечения */
export function knot(kit, G, at = 900) {
  const T = kit.track,
    N = kit.net,
    up = 8,
    H = Math.PI / 2,
    half = 700,
    x = 13, // ось съезда от оси главной дороги
    R = 65, // петля
    r = 120, // дуга
    F0 = -1024; // с какого метра начинается любая лента
  T.only = 'over';
  delete T.roofAt;
  delete T.avoid;
  T.open = {
    r: [
      [at - r - 153, at - r - 3],
      [at + 13, at + 88],
    ],
  };
  T.start(G.seed ?? 34034, 'over');
  const P = (e, n, y = 0) => [T.val('X', at) + e, T.val('Y', at) + y, T.val('Z', at) - n],
    mid = F0 + half;
  N.add({
    list: [{ len: 2 * half }],
    pose: [-H, ...P(half, 0, up)],
    lift: up,
    open: { r: [[mid - 150, mid + 40]] },
  });
  N.add({
    list: [{ len: 2 * half }],
    pose: [H, ...P(-half, -20, up)],
    lift: up,
    open: { r: [[mid + 90, mid + 260]] },
  });
  N.add({
    list: [{ len: 46 }, { R, deg: 270, dir: 1, rise: up }, { len: 76 }],
    shape: 'slip',
    pose: [0, ...P(x, x + R - R / 4 - 46, 0.03)],
    half: 5,
    open: {
      l: [
        [F0, F0 + 62],
        [F0 + 362, 1e6],
      ],
    },
    fade: [60, 90],
  });
  N.add({
    list: [{ len: 70 }, { R: r, deg: 90, dir: 1, rise: up }, { len: 110 }],
    shape: 'slip',
    pose: [0, ...P(x, -20 - x - r - 22.5 - 70, 0.03)],
    half: 5,
    open: {
      l: [
        [F0, F0 + 90],
        [F0 + 288, 1e6],
      ],
    },
    fade: [70, 90],
  });
  N.put(0, T, at - 900, at + 900, 11);
  N.main(T);
  T.pages.clear();
  T.last = -3;
  T.first = null;
  G.reset(G.seed ?? 34034);
  kit.world.reset();
}
