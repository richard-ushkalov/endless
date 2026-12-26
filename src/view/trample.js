// Примятая рожь: где проехала машина, стебли лежат по ходу колёс и больше не встают. Карта — 72 × 128 м вокруг
// своей машины, вдоль дороги она замкнута в кольцо: строки далеко впереди и далеко позади стираются.
import * as THREE from 'three';

const NX = 256,
  NS = 512,
  WX = 72, // м поперёк дороги
  WS = 128; // м вдоль
const R = Math.random;

export class Trample {
  constructor(shared) {
    this.data = new Uint8Array(NX * NS * 4);
    this.tex = new THREE.DataTexture(this.data, NX, NS, THREE.RGBAFormat);
    this.tex.wrapT = THREE.RepeatWrapping;
    this.tex.magFilter = this.tex.minFilter = THREE.LinearFilter;
    this.tex.needsUpdate = true;
    shared.tTramp.value = this.tex;
    this.was = new WeakMap();
  }
  reset(G) {
    this.data.fill(0);
    this.edge = Math.floor((G.car.s / WS) * NS);
    this.dirty = true;
    this.was = new WeakMap();
  }
  draw(G, ds) {
    const T = G.kit.track,
      sc = G.car.s;
    // строка ровно напротив машины по кольцу принадлежит уже новому месту дороги
    const e = Math.floor((sc / WS) * NS);
    if (e !== this.edge) {
      for (let k = Math.max(Math.min(e, this.edge), Math.max(e, this.edge) - NS); k <= Math.max(e, this.edge); k++) {
        const row = (((k + NS / 2) % NS) + NS) % NS;
        this.data.fill(0, row * NX * 4, (row + 1) * NX * 4);
      }
      this.edge = e;
      this.dirty = true;
    }
    if (ds > 0 && Math.max(T.val('RYE', sc - 40), T.val('RYE', sc + 40)) > 0.02) {
      this.press(G, G.car, ds);
      for (const o of G.tr.all)
        if (o.state !== 'off' && Math.abs(o.s - sc) < 50 && o.body?.live) this.press(G, o.body, ds);
    }
    if (this.dirty) {
      this.tex.needsUpdate = true;
      this.dirty = false;
    }
  }
  /** Кузов b ложится на стебли: прямоугольник машины в клетках карты */
  press(G, b, ds) {
    const T = G.kit.track,
      s = b.s,
      { W, L } = b.c,
      e = b.R.elements,
      out = Math.max(T.val('BL', s) - b.x, b.x - T.val('BR', s)) + W / 2;
    if (out < 0 || T.val('RYE', s) < 0.05) return;
    const v = Math.hypot(b.v.x, b.v.z),
      dx = v > 0.5 ? b.v.x / v : 0,
      dz = v > 0.5 ? b.v.z / v : -1,
      kx = NX / WX,
      ks = NS / WS,
      r = Math.hypot(W, L) / 2 + 0.2;
    for (let i = Math.floor((b.x - r + WX / 2) * kx); i <= (b.x + r + WX / 2) * kx; i++)
      for (let j = Math.floor((s - r) * ks); j <= (s + r) * ks; j++) {
        if (i < 0 || i >= NX) continue;
        const px = (i + 0.5) / kx - WX / 2 - b.x,
          pz = -((j + 0.5) / ks - s),
          lx = e[0] * px + e[2] * pz,
          lz = e[6] * px + e[8] * pz;
        if (Math.abs(lx) > W / 2 + 0.05 || Math.abs(lz) > L / 2 + 0.1) continue;
        const o = ((((j % NS) + NS) % NS) * NX + i) * 4;
        if (this.data[o] > 200 && v < 3) continue;
        this.data[o] = 255;
        this.data[o + 1] = 128 + 120 * (dx + lx * 0.12);
        this.data[o + 2] = 128 + 120 * dz;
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
