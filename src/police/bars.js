// Свет на полицейских машинах: балка на крыше, магнитный маячок у машин без надписей, вспышки в решётке.
import * as THREE from 'three';
import { Build } from '../road/build.js';
import { sat } from '../rng.js';
import { glow } from './strobe.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  BLUE = [0.03, 0.16, 1, 18],
  RED = [1, 0.03, 0.014, 18],
  DARK = [0.014, 0.014, 0.016, 0],
  STEEL = [0.36, 0.37, 0.39, 1],
  CLEAR = [0.5, 0.53, 0.56, 1],
  DECK = -0.12; // где на крыше стоит балка, м назад от середины машины

/** Низкая светодиодная балка: четыре модуля на сторону спереди и сзади, угловые — на торцах */
function bar(phase) {
  const b = new Build(),
    W = 0.6;
  for (const x of [-0.42, 0.42]) b.box(x, 0.012, 0, 0.07, 0.03, 0.2, STEEL);
  b.box(0, 0.036, 0, 2 * W, 0.02, 0.3, DARK);
  b.box(0, 0.108, 0, 2 * W - 0.05, 0.012, 0.25, DARK);
  for (const side of [-1, 1]) {
    const c = side < 0 ? BLUE : RED;
    for (let i = 0; i < 4; i++) {
      const x = side * (0.095 + i * 0.128);
      for (const z of [-0.128, 0.128]) b.box(x, 0.074, z, 0.112, 0.048, 0.03, c, { uv: [i, phase, i, phase] });
    }
    b.box(side * (W - 0.02), 0.074, 0, 0.034, 0.05, 0.2, c);
  }
  b.box(0, 0.074, 0, 0.06, 0.05, 0.22, CLEAR);
  return tag(b, phase);
}
/** Маячок на магните и вспышки за решёткой и под задним стеклом */
function mag(phase, nose, tail) {
  const b = new Build();
  b.tube(V(-0.3, 0, 0), V(-0.3, 0.03, 0), 0.075, 0.072, DARK, 14)
    .tube(V(-0.3, 0.03, 0), V(-0.3, 0.1, 0), 0.06, 0.05, BLUE, 14)
    .tube(V(-0.3, 0.1, 0), V(-0.3, 0.118, 0), 0.05, 0.008, BLUE, 14);
  for (const [x, c] of [
    [-0.2, BLUE],
    [0.2, RED],
  ]) {
    b.box(x, nose[0], nose[1], 0.13, 0.03, 0.02, c);
    b.box(x, tail[0], tail[1], 0.15, 0.03, 0.03, c);
  }
  return tag(b, phase);
}
/** Номер модуля и фаза машины едут в uv каждой вершины */
function tag(b, phase) {
  for (let i = 0; i < b.u.length; i += 2) {
    b.u[i] = Math.min(3, Math.max(0, Math.round((Math.abs(b.p[(i / 2) * 3]) - 0.095) / 0.128)));
    b.u[i + 1] = phase;
  }
  return b;
}
/** Геометрия без экземпляров: у каждой машины своя матрица */
export function solid(b) {
  const s = b.geo(),
    g = new THREE.BufferGeometry();
  for (const k of ['position', 'normal', 'col', 'uv']) g.setAttribute(k, s.attributes[k]);
  g.setIndex(s.index);
  return g;
}
export function part(kit, geo) {
  const m = new THREE.Mesh(geo, kit.world.mObj);
  m.frustumCulled = false;
  m.visible = false;
  m.matrixAutoUpdate = false;
  m.renderOrder = 2;
  kit.scene.add(m);
  return m;
}

export class Bars {
  constructor(kit, n) {
    this.kit = kit;
    this.top = {};
    this.sets = Array.from({ length: n }, (_, i) => {
      const phase = (i * 0.37) % 1;
      return {
        phase,
        bar: part(kit, solid(bar(phase))),
        mag: part(kit, solid(mag(phase, [0.6 - 1.42, -2.38 - DECK], [1.03 - 1.42, 1.66 - DECK]))),
      };
    });
  }
  /** Высота крыши под балкой: берём из самой модели */
  roof(type) {
    if (this.top[type]) return this.top[type];
    const p = this.kit.models[type].lod.attributes.position;
    let y = 0;
    for (let i = 0; i < p.count; i++)
      if (Math.abs(p.getX(i)) < 0.6 && Math.abs(p.getZ(i) - DECK) < 0.35) y = Math.max(y, p.getY(i));
    return (this.top[type] = y);
  }
  begin() {
    for (const s of this.sets) s.bar.visible = s.mag.visible = false;
    this.best = null;
  }
  /** o — машина, i — её набор ламп, on — мигает, hidden — без надписей. sc — путь камеры */
  put(G, o, i, on, hidden) {
    const S = this.sets[i],
      m = hidden ? S.mag : S.bar;
    if (hidden && !on) return;
    m.visible = true;
    m.matrix.copy(o.view.mesh.matrix).multiply(M.makeTranslation(0, this.roof(o.type) - 0.012, DECK));
    m.matrixWorld.copy(m.matrix);
    m.material = on ? this.kit.world.mObj : this.kit.world.mOff;
    if (!on) return;
    const d = o.s - G.car.s;
    if (Math.abs(d) > 560) return;
    const T = this.kit.track,
      li = this.kit.pipe.lights,
      [r, b] = glow(G.t, S.phase),
      up = o.state === 'loose' ? Math.max(0, o.body.p.y - o.body.cy) : 0,
      y = this.roof(o.type) + 0.1 + up;
    T.place(o.x + (r - b) * 0.3, y, d, G.bd);
    // издалека маячок — яркая точка в дымке, вблизи ореол не должен заливать кадр
    const k = 0.05 + 0.95 * sat((Math.abs(d) - 12) / 110);
    if (d > -6)
      li.push({
        x: G.bd.x,
        y: G.bd.y,
        z: G.bd.z,
        k: 0,
        r: k * (620 * r + 15 * b),
        g: k * (14 * r + 100 * b),
        b: k * (8 * r + 760 * b),
        d: Math.abs(d),
      });
    if (Math.abs(d) < 110) {
      const q = 120 * sat((110 - Math.abs(d)) / 40);
      this.kit.spots.add(
        T,
        o.x,
        y + 0.25,
        d,
        q * (r + 0.04 * b),
        q * (0.02 * r + 0.17 * b),
        q * (0.012 * r + 1.15 * b),
        2.2,
      );
    }
    if (!this.best || Math.abs(d) < Math.abs(this.best.d)) this.best = { d, x: o.x, y: y + 0.22, r, b, o };
  }
}
const M = new THREE.Matrix4();
