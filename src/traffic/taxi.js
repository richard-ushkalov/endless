// Фонари «ТАКСИ» на крышах. Свободные светятся, занятые — нет.
import * as THREE from 'three';
import { Build } from '../road/build.js';
import { SIGN } from '../draw/textures.js';
import { part, solid } from '../police/bars.js';

const T = new THREE.Matrix4();
export class Taxi {
  constructor(kit) {
    this.kit = kit;
    const [u0, v0, u1, v1] = SIGN.taxi,
      side = [u0 + (u1 - u0) * 0.03, v0 + (v1 - v0) * 0.8, u0 + (u1 - u0) * 0.05, v0 + (v1 - v0) * 0.86];
    const geo = lit => {
      const b = new Build(),
        c = [1, 1, 1, lit ? 19 : 3],
        K = [0.02, 0.02, 0.022, 0],
        w = 0.255,
        W = 0.235,
        d = 0.078,
        D = 0.034,
        h = 0.022,
        H = 0.15,
        q = (p, uv) => b.quad(...p, c, uv);
      b.box(0, 0.008, 0, 0.4, 0.03, 0.1, K);
      q(
        [
          [w, h, -d],
          [-w, h, -d],
          [-W, H, -D],
          [W, H, -D],
        ],
        [u0, v0, u1, v1],
      );
      q(
        [
          [-w, h, d],
          [w, h, d],
          [W, H, D],
          [-W, H, D],
        ],
        [u0, v0, u1, v1],
      );
      q(
        [
          [w, h, d],
          [w, h, -d],
          [W, H, -D],
          [W, H, D],
        ],
        side,
      );
      q(
        [
          [-w, h, -d],
          [-w, h, d],
          [-W, H, D],
          [-W, H, -D],
        ],
        side,
      );
      q(
        [
          [-W, H, D],
          [W, H, D],
          [W, H, -D],
          [-W, H, -D],
        ],
        side,
      );
      return b;
    };
    this.on = [];
    this.off = [];
    for (const [a, n, l] of [
      [this.on, 6, 1],
      [this.off, 3, 0],
    ]) {
      let m = part(kit, solid(geo(l)));
      a.push(m);
      for (let i = 1; i < n; i++) {
        const x = new THREE.Mesh(m.geometry, m.material);
        x.frustumCulled = false;
        x.visible = false;
        x.matrixAutoUpdate = false;
        x.renderOrder = 2;
        kit.scene.add(x);
        a.push(x);
      }
    }
  }
  draw(all, sc) {
    // all отсортированы по расстоянию
    let i = 0,
      j = 0;
    for (const o of all) {
      const t = o.view.taxi;
      if (!t) continue;
      const d = o.s - sc;
      if (d < -70 || d > 330) continue;
      const m = t === 1 ? this.on[i] : this.off[j];
      if (!m) continue;
      t === 1 ? i++ : j++;
      m.visible = true;
      m.matrix.copy(o.view.mesh.matrix).multiply(T.makeTranslation(0, o.H - 0.012, -0.1));
      m.matrixWorld.copy(m.matrix);
    }
    for (; i < this.on.length; i++) this.on[i].visible = false;
    for (; j < this.off.length; j++) this.off[j].visible = false;
  }
}
