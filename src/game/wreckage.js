// Оторванные детали. Деталь забирает у машины свой кусок модели вместе с вмятинами и дальше летит сама:
// капот планирует, колесо катится, бампер скребёт по асфальту.
import * as THREE from 'three';
import { makeCarMaterials } from '../draw/car/index.js';
import { Debris } from '../sim/debris.js';
import { crushUniforms } from '../draw/crushtex.js';
import { Rng } from '../rng.js';

const MAX = 14,
  M = new THREE.Matrix4(),
  N = new THREE.Matrix4(),
  Q = new THREE.Quaternion(),
  c3 = new Float32Array(3),
  P = new THREE.Vector3(),
  r = new THREE.Vector3(),
  u = new THREE.Vector3();
//            масса, парусность, отскок
const KIND = {
  1: [16, 0.3, 0.3],
  2: [14, 0.26, 0.3],
  3: [7, 0.12, 0.35],
  4: [7, 0.12, 0.35],
  5: [1.3, 0.02, 0.3],
  6: [1.3, 0.02, 0.3],
  12: [2.6, 0.02, 0.25],
  13: [1.4, 0.02, 0.25],
  21: [2.6, 0.02, 0.25],
  22: [1.4, 0.02, 0.25],
};
const kind = id =>
  id >= 7 && id <= 10 ? [22, 0.03, 0.55] : id >= 17 && id <= 20 ? [27, 0.28, 0.28] : KIND[id] || [3, 0.03, 0.3];
/** Какая из подвижных панелей шейдера двигает эту деталь */
const panel = id => (id >= 17 && id <= 20 ? id - 17 : id === 5 || id === 6 ? id - 5 : id >= 1 && id <= 4 ? id + 3 : -1);

/** Треугольники одной детали: общие вершины, свой индекс */
function pieceOf(geo, ids) {
  const cache = (geo.userData.sub ??= {}),
    key = ids.join('_');
  if (cache[key]) return cache[key];
  const A = geo.attributes,
    I = geo.index.array,
    id = A.ids.array,
    pos = A.position.array,
    set = new Set(ids),
    out = [[], []],
    lo = [9, 9, 9],
    hi = [-9, -9, -9];
  for (const g of geo.groups)
    for (let i = g.start; i < g.start + g.count; i += 3) {
      if (!set.has(id[I[i] * 4 + 1])) continue;
      const to = out[g.materialIndex === 1 ? 1 : 0];
      for (let j = 0; j < 3; j++) {
        const v = I[i + j];
        to.push(v);
        for (let k = 0; k < 3; k++) {
          const q = pos[v * 3 + k];
          if (q < lo[k]) lo[k] = q;
          if (q > hi[k]) hi[k] = q;
        }
      }
    }
  const g = new THREE.BufferGeometry();
  for (const k in A) g.setAttribute(k, A[k]);
  g.setIndex(out[0].concat(out[1]));
  g.addGroup(0, out[0].length, 0);
  if (out[1].length) g.addGroup(out[0].length, out[1].length, 1);
  g.boundingSphere = geo.boundingSphere;
  return (cache[key] = {
    g,
    c: lo.map((q, i) => (q + hi[i]) / 2),
    size: lo.map((q, i) => Math.max(0.04, hi[i] - q)),
    n: out[0].length,
  });
}

export class Wreckage {
  constructor(kit) {
    this.kit = kit;
    this.items = [];
    this.pool = [];
  }
  clear(seed = 1) {
    for (const o of this.items) this.release(o);
    this.items.length = 0;
    this.rng = new Rng(seed * 11 + 5);
  }
  release(o) {
    o.mesh.visible = false;
    o.metal?.dispose();
    o.metal = null;
    this.pool.push(o);
  }
  take() {
    if (this.items.length >= MAX) this.release(this.items.shift());
    if (this.pool.length) return this.pool.pop();
    const m = makeCarMaterials(this.kit.shared, this.kit.decal),
      mesh = new THREE.Mesh(this.kit.models.sedan.lod, [m.solid, m.glass]);
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.visible = false;
    this.kit.scene.add(mesh);
    return { mesh, u: m.u, b: null, metal: null };
  }
  /** Оторвать деталь id от машины: view — как выглядит, b — тело, f — навеска */
  tear(view, b, f, id) {
    const ids = [id];
    if ((id === 17 || id === 18) && f.mirrors[id - 17]?.st !== 2) {
      ids.push(id - 12);
      f.mirrors[id - 17].st = 2;
      f.hide |= 1 << (id - 12);
    } // дверь уходит вместе с зеркалом
    const p = pieceOf(this.kit.models[view.type].geo, ids);
    if (!p.n) return null;
    const o = this.take(),
      U = o.u,
      S = view.u,
      wheel = id >= 7 && id <= 10;
    for (const k of [
      'uWheelR',
      'uTrack',
      'uAx5',
      'uDirt',
      'uSeed',
      'uPlate',
      'uLivery',
      'uLiv',
      'uHero',
      'uPane',
      'uHalfL',
      'uPlateY',
      'uTailX',
      'uTailY',
      'uBig',
      'uBadge',
      'uGlassH',
    ])
      U[k].value = S[k].value;
    for (const k of ['uAx', 'uColor', 'uColor2', 'uEmb', 'uFuel', 'uTone']) U[k].value.copy(S[k].value);
    for (let i = 0; i < 4; i++) {
      U.uWh.value[i].copy(S.uWh.value[i]);
      U.uWo.value[i].copy(S.uWo.value[i]);
      if (wheel) {
        U.uWh.value[i].set(0, 0, 0, 0);
        U.uWo.value[i].set(0, 0);
      }
    }
    U.uLights.value.set(0, 0, 0, 0);
    U.uBroken.value.set(1, 1, 1, 1);
    U.uBeams.value.set(0, 0, 0, 0);
    U.uOpen.value = 0;
    U.uBuckle.value = id === 1 ? S.uBuckle.value : 0;
    U.uSpinV.value = 0;
    U.uSpeed.value = 0;
    if (view.metal) {
      view.metal.sync();
      o.metal = view.metal.freeze();
      o.metal.bind(U);
    } else for (const [k, v] of Object.entries(crushUniforms())) U[k].value = v.value;
    // откуда летит: середина детали с учётом вмятины и того, как она была открыта
    b.crush.at(...p.c, c3);
    const c = p.c.map((q, i) => q + (wheel ? 0 : c3[i])),
      k = panel(id);
    M.copy(view.mesh.matrix);
    const e = b.R.elements,
      z0 = b.cz,
      h = b.cy;
    M.set(
      e[0],
      e[3],
      e[6],
      b.p.x - e[3] * h - e[6] * z0,
      e[1],
      e[4],
      e[7],
      b.p.y - e[4] * h - e[7] * z0,
      e[2],
      e[5],
      e[8],
      b.p.z - e[5] * h - e[8] * z0,
      0,
      0,
      0,
      1,
    );
    if (k >= 0 && (S.uOpen.value >> k) & 1) M.multiply(S.uPan.value[k]);
    if (wheel) {
      const w = b.wheels[id - 7];
      M.multiply(N.makeTranslation(w.dx || 0, w.comp, w.dz || 0));
    }
    const [m, drag, bounce] = kind(id),
      d = (o.b = new Debris(wheel ? [p.size[0], b.c.R * 2, b.c.R * 2] : p.size, m, {
        drag,
        bounce,
        disc: wheel ? b.c.R : 0,
      }));
    d.surface = this.kit.surface;
    d.p.set(...c).applyMatrix4(M);
    d.q.setFromRotationMatrix(M);
    d.sync();
    r.copy(d.p).sub(b.p);
    b.velocityAt(r, d.v);
    d.w.copy(b.w);
    const rng = this.rng,
      rnd = () => rng.next() - 0.5,
      out = Math.sign(p.c[0]) * (Math.abs(p.c[0]) > 0.4 ? 1 : 0);
    u.set(e[0], e[1], e[2]);
    d.v.addScaledVector(u, out * (1 + 2.5 * rng.next()));
    d.v.x += rnd() * 1.6;
    d.v.y += 0.8 + 2.2 * rng.next();
    d.v.z += rnd() * 1.6;
    if (wheel) d.w.addScaledVector(u, -b.wheels[id - 7].om);
    else {
      const a = f.doors[id - 17]?.da || 0,
        s = id <= 2 ? 0.7 : 1.4;
      u.set(rnd() * 5, rnd() * 5 + a * (f.doors[id - 17]?.s || 0) * 0.6, rnd() * 5).multiplyScalar(s);
      d.w.add(u);
    }
    o.c = c;
    o.id = id;
    o.t = 0;
    o.mesh.geometry = p.g;
    o.mesh.visible = true;
    this.items.push(o);
    return o;
  }
  /** Ось дороги сместилась; что осталось на прежней, пропадает */
  slide(dx, gone) {
    this.items = this.items.filter(o => {
      if (gone(o.b.p.x, -o.b.p.z)) return this.release(o);
      o.b.p.x += dx;
      return true;
    });
  }
  step(dt, on) {
    for (const o of this.items) {
      o.t += dt;
      o.b.on = on;
      o.b.step(dt);
    }
  }
  draw(sc) {
    for (const o of this.items) {
      const m = o.mesh.matrix;
      m.compose(P.set(o.b.p.x, o.b.p.y, o.b.p.z + sc), o.b.q, u.set(1, 1, 1)).multiply(
        N.makeTranslation(-o.c[0], -o.c[1], -o.c[2]),
      );
      o.mesh.matrixWorld.copy(m);
      this.kit.track.frame(-m.elements[14], o.u.uFr.value);
    }
  }
}
