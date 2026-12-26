// Местный свет: лампа на шпильке, автоматы с напитками, навес заправки, маячки. Источников вдоль дороги много,
// шейдеры считают несколько самых заметных из тех, что рядом.
import * as THREE from 'three';
import { Q } from '../draw/quality.js';

export const SPOTS = 6;
const v = new THREE.Vector3();

export class Spots {
  constructor(shared) {
    this.at = shared.uSpot.value;
    this.color = shared.uSpotC.value;
    this.count = shared.uSpotN;
    this.list = [];
  }
  begin() {
    this.n = 0;
  }
  /**
   * T — дорога; x, y, d — место: поперёк, над полотном, метры вперёд от машины. Цвет — сразу с силой.
   * size — размер светильника, down=1 — светит только вниз
   */
  add(T, x, y, d, r, g, b, size = 1.5, down = 0) {
    T.place(x, y, d, v);
    const o = (this.list[this.n++] ??= {}),
      k = Math.max(r, g, b);
    o.x = v.x;
    o.y = v.y;
    o.z = v.z;
    o.r = r;
    o.g = g;
    o.b = b;
    o.size = size * size;
    o.down = down;
    o.w = k / (v.x * v.x + v.y * v.y + v.z * v.z * 0.5 + 60);
  }
  end() {
    const L = this.list;
    for (let i = this.n; i < L.length; i++) L[i].w = 0;
    L.sort((p, q) => q.w - p.w);
    // чем ближе источник к тому, кто уже не поместился, тем он слабее: иначе свет включался бы рывком
    const edge = Math.max(L[Q.spots]?.w || 0, 0.004);
    let n = 0;
    for (; n < Q.spots && L[n]?.w > edge; n++) {
      const o = L[n],
        k = 1 - (edge / o.w) ** 2;
      this.at[n].set(o.x, o.y, o.z, o.size);
      this.color[n].set(o.r * k, o.g * k, o.b * k, o.down);
    }
    this.count.value = n;
  }
}
