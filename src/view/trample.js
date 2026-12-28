// Примятая рожь: где проехала машина, стебли лежат по её ходу. Карта — квадрат 64 × 64 м вокруг своей машины, замкнутый в
// кольцо и привязанный к миру, а не к дороге: свернул на новую дорогу — колея за спиной осталась на месте.
import * as THREE from 'three';
import { SPAN } from '../road/shade/crop.js';

const N = 256,
  K = N / SPAN, // клеток на метр
  R = Math.random,
  at = { x: 0, z: 0 },
  mod = a => ((a % N) + N) % N;

export class Trample {
  constructor(shared) {
    this.data = new Uint8Array(N * N * 4);
    this.tex = new THREE.DataTexture(this.data, N, N, THREE.RGBAFormat);
    this.tex.wrapS = this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    shared.tTramp.value = this.tex;
  }
  reset() {
    this.data.fill(0);
    this.i = null;
    this.dirty = true;
  }
  draw(G, ds) {
    const T = G.kit.track,
      c = G.car,
      sc = c.s;
    this.shift(T.spot(G.fly ? 0 : c.x, G.at, at));
    if (ds > 0 && this.near(T, sc)) {
      this.press(G, c, ds);
      for (const o of G.tr.all)
        if (o.state !== 'off' && Math.abs(o.s - sc) < 30 && o.body?.live) this.press(G, o.body, ds);
    }
    if (this.dirty) {
      this.tex.needsUpdate = true;
      this.dirty = false;
    }
  }
  near(T, s) {
    return [-20, 20].some(d => T.rye(-1, s + d) + T.rye(1, s + d) > 0.02);
  }
  /** Карта едет за машиной: строки и столбцы, которые открылись впереди, ещё не примяты */
  shift({ x, z }) {
    const i = Math.floor(x * K),
      j = Math.floor(z * K),
      { data } = this;
    if (this.i === null || Math.abs(i - this.i) >= N || Math.abs(j - this.j) >= N) {
      if (this.i !== null) data.fill(0);
      this.dirty = true;
    } else {
      const strip = (now, was, clear) => {
        const d = Math.sign(now - was);
        for (let k = was; k !== now; k += d) clear(mod(k + d + (d * N) / 2));
        if (d) this.dirty = true;
      };
      strip(i, this.i, k => {
        for (let r = 0; r < N; r++) data.fill(0, (r * N + k) * 4, (r * N + k + 1) * 4);
      });
      strip(j, this.j, k => data.fill(0, k * N * 4, (k + 1) * N * 4));
    }
    this.i = i;
    this.j = j;
  }
  /** Кузов b ложится на стебли: колёса прижимают их к земле, между колёс они потом немного поднимаются */
  press(G, b, ds) {
    const T = G.kit.track,
      s = b.s,
      { W, L, track = 0.75 } = b.c,
      side = b.x > 0 ? 1 : -1;
    if (T.rye(side, s) < 0.05) return;
    const out = (side > 0 ? b.x - T.val('BR', s) : T.val('BL', s) - b.x) + W / 2;
    if (out < 0) return;
    const e = b.R.elements,
      h = T.val('H', s),
      ch = Math.cos(h),
      sh = Math.sin(h),
      turn = (x, z) => [ch * x - sh * z, sh * x + ch * z], // из осей дороги в оси мира
      [rx, rz] = turn(e[0], e[2]),
      [bx, bz] = turn(e[6], e[8]),
      v = Math.hypot(b.v.x, b.v.z),
      [dx, dz] = v > 0.5 ? turn(b.v.x / v, b.v.z / v) : [-bx, -bz],
      { x: X, z: Z } = T.spot(b.x, s, at),
      r = Math.hypot(W, L) / 2 + 0.2,
      D = this.data;
    for (let i = Math.floor((X - r) * K); i <= (X + r) * K; i++)
      for (let j = Math.floor((Z - r) * K); j <= (Z + r) * K; j++) {
        const px = (i + 0.5) / K - X,
          pz = (j + 0.5) / K - Z,
          lx = rx * px + rz * pz,
          lz = bx * px + bz * pz;
        if (Math.abs(lx) > W / 2 + 0.04 || lz < 0.35 - L / 2 || lz > L / 2 + 0.1) continue;
        const o = (mod(j) * N + mod(i)) * 4,
          k = Math.abs(Math.abs(lx) - track) < 0.2 ? 255 : 165;
        if (D[o] >= k && v < 3) continue;
        D[o] = Math.max(D[o], k);
        D[o + 1] = 128 + 120 * dx;
        D[o + 2] = 128 + 120 * dz;
        this.dirty = true;
      }
    if (out > 0.3 && v > 4) this.chaff(G, b, v, Math.min(1, out / W), ds);
  }
  /** Ободранные колосья и солома летят из-под бампера */
  chaff(G, b, v, k, ds) {
    const F = G.kit.fx,
      e = b.R.elements,
      { W, L } = b.c;
    if (Math.abs(b.s - G.car.s) > 45) return;
    for (let q = ds * Math.min(140, v * 8) * k + R(); q >= 1; q--) {
      const lx = (R() - 0.5) * W * 1.05,
        lz = -L / 2 + 0.2;
      F.add({
        kind: 3,
        x: b.x + e[0] * lx + e[6] * lz,
        y: 0.7 + 0.7 * R(),
        z: -b.s + e[2] * lx + e[8] * lz,
        vx: b.v.x * 0.5 + (R() - 0.5) * 6,
        vy: 1.5 + 4 * R(),
        vz: b.v.z * (0.45 + 0.3 * R()),
        size: 0.012 + 0.024 * R(),
        life: 0.8 + 0.8 * R(),
        a: 1,
        r: 0.5,
        g: 0.37,
        b: 0.15,
        vr: (R() - 0.5) * 20,
        drag: 2.2,
        grav: 5,
      });
    }
  }
}
