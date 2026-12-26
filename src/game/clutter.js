// Сбитая мелочь: урны, счётчики, гидранты, знаки. Стоит неподвижно, пока до неё не дотронутся; дальше летит
// отдельным телом. Здесь же то, что из неё бьёт: вода из гидранта и пар из люков.
import * as THREE from 'three';
import { Debris } from '../sim/debris.js';
import { THING } from '../road/things.js';
import { douse } from '../view/plumes.js';
import { vents } from '../road/city.js';
import { clamp, hash, sat } from '../rng.js';

const MAX = 18,
  R = Math.random,
  r = new THREE.Vector3(),
  v = new THREE.Vector3(),
  J = new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0),
  one = new THREE.Vector3(1, 1, 1),
  T = new THREE.Matrix4();

export class Clutter {
  constructor(kit) {
    this.kit = kit;
    this.road = kit.track;
    this.flat = {}; // геометрия по виду предмета
    this.fly = Array.from({ length: MAX }, () => {
      const mesh = new THREE.Mesh(undefined, kit.world.mObj);
      mesh.frustumCulled = mesh.matrixAutoUpdate = mesh.visible = false;
      mesh.renderOrder = 2;
      kit.scene.add(mesh);
      return { mesh, b: null, h: 0 };
    });
  }
  reset() {
    this.n = 0;
    this.jets = [];
    for (const f of this.fly) {
      f.b = null;
      f.mesh.visible = false;
    }
  }
  form(kind) {
    if (this.flat[kind]) return this.flat[kind];
    const s = this.kit.world.forms[kind].geo(),
      g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'col', 'uv']) g.setAttribute(k, s.attributes[k]);
    g.setIndex(s.index);
    return (this.flat[kind] = g);
  }

  /** Ось дороги сместилась; что осталось на прежней, пропадает */
  slide(dx, gone) {
    this.jets = this.jets.filter(j => !gone(j.x, j.s));
    for (const j of this.jets) j.x += dx;
    for (const f of this.fly) {
      if (!f.b) continue;
      if (gone(f.b.p.x, -f.b.p.z)) {
        f.b = null;
        f.mesh.visible = false;
      } else f.b.p.x += dx;
    }
  }
  step(G, dt) {
    for (const f of this.fly) if (f.b) f.b.step(dt, 3);
    this.touch(G, G.car);
    for (const o of G.tr.all) if (o.state === 'loose' && !o.body.asleep) this.touch(G, o.body);
  }
  /** Дотянулся ли кузов b до чего-нибудь */
  touch(G, b) {
    const s = b.s,
      x = b.x,
      e = b.R.elements,
      reach = b.reach + 0.6;
    for (let k = Math.floor((s - reach) / 32); k <= Math.floor((s + reach) / 32); k++)
      for (const o of this.road.things(k)) {
        if (o.gone || Math.abs(o.s - s) > reach + o.r || Math.abs(o.x - x) > reach + o.r) continue;
        const dx = o.x - x,
          dz = s - o.s,
          lx = e[0] * dx + e[2] * dz,
          lz = e[6] * dx + e[8] * dz;
        if (Math.abs(lx) < b.c.W / 2 + o.r && Math.abs(lz) < b.c.L / 2 + o.r) this.hit(G, o, b, lx, lz);
      }
  }
  hit(G, o, b, lx, lz) {
    const t = THING[o.kind],
      { W, L } = b.c,
      px = clamp(lx, -W / 2, W / 2),
      pz = clamp(lz, -L / 2, L / 2),
      py = Math.min(0.5, o.h * 0.6),
      e = b.R.elements;
    r.set(e[0] * px + e[6] * pz, o.y + py - b.p.y, e[2] * px + e[8] * pz);
    b.velocityAt(r, v);
    v.y = 0;
    const sp = v.length(),
      M = b.m;
    if (sp < 0.4 || 0.5 * M * sp * sp < (t.hold || 0) * 1.3) return; // держится: дальше это просто столб
    o.gone = true;
    this.kit.world.refresh();
    const dv = Math.min(sp * 0.6, (t.hold || 0) / (M * sp) + (1.2 * t.mass * sp) / (M + t.mass));
    J.copy(v).multiplyScalar((-dv * M) / sp);
    b.impulse(r, J);
    b.jolt.add(J);
    b.shock.add(J);
    const deep = Math.min(0.2, (t.hold || 0) / 9e4 + (t.mass * sp) / 9e3);
    if (deep > 0.015)
      b.crush.push(
        px,
        py + 0.15,
        pz,
        Math.abs(lx) > W / 2 - 0.1 ? -Math.sign(px) * deep : 0,
        0,
        Math.abs(lz) > L / 2 - 0.3 ? -Math.sign(pz) * deep : 0,
        0.3,
      );
    this.launch(o, t, b, sp, lx);
    if (t.jet) this.jets.push({ x: o.x, s: o.s });
    const near = Math.exp(-Math.abs(o.s - G.car.s) / 40),
      fx = this.kit.fx,
      k = sat(sp / 26);
    if (t.hold) fx.sparks(o.x, o.y + 0.1, -o.s, 10 + 26 * k, v.x * 0.6, v.z * 0.6);
    if (t.bits) fx.junk(o.x, o.y + 0.5, -o.s, 6 + 16 * k, v.x * 0.5, v.z * 0.5);
    G.emit('hit', (0.16 + 0.5 * k) * Math.min(1, 0.5 + t.mass / 120) * near, 'part');
    if (b === G.car) G.shake = Math.max(G.shake, 0.1 + 0.3 * k);
  }
  launch(o, t, b, sp, lx) {
    const f = this.fly[this.n++ % MAX],
      h = a => hash(o.k * 1e3, a) - 0.5,
      d = (f.b = new Debris(t.size, t.mass, { drag: 0.03 * t.size[1], bounce: 0.3 }));
    d.surface = this.kit.surface;
    d.p.set(o.x, o.y + o.h / 2 + 0.02, -o.s);
    d.q.setFromAxisAngle(UP, (o.turn * Math.PI) / 2);
    d.sync();
    // бьют ниже середины: предмет подбрасывает, и он кувыркается через капот
    const k = b.m / (b.m + t.mass);
    d.v.copy(v).multiplyScalar(k * (0.85 + 0.4 * (h(1) + 0.5)));
    d.v.x += Math.sign(lx || 1) * (0.6 + sp * 0.12) + h(2) * 2;
    d.v.y = 1 + sp * (0.07 + 0.08 * (h(3) + 0.5));
    d.w.set((v.z / sp) * sp * 0.42 + h(4) * 4, h(5) * 7, (-v.x / sp) * sp * 0.42 + h(6) * 4);
    f.h = o.h / 2;
    f.mesh.geometry = this.form(o.kind);
    f.mesh.visible = true;
  }

  draw(G, ds) {
    const sc = G.car.s;
    for (const f of this.fly) {
      if (!f.b) continue;
      const p = f.b.p,
        m = f.mesh.matrix;
      f.mesh.visible = Math.abs(p.z + sc) < 320;
      m.compose(v.set(p.x, p.y, p.z + sc), f.b.q, one).multiply(T.makeTranslation(0, -f.h, 0));
      f.mesh.matrixWorld.copy(m);
    }
    if (ds > 0) {
      for (const j of this.jets) this.fountain(G, j, ds);
      this.steam(sc, ds);
    }
  }
  /** Вода из-под сорванного гидранта бьёт на пять метров */
  fountain(G, j, ds) {
    const d = j.s - G.car.s,
      F = this.kit.fx;
    if (d < -40 || d > 150) return;
    if (Math.hypot(d, j.x - G.car.x) < 3.4) {
      if (G.spray < 0.4) douse(G, 0.9);
      G.spray = 1;
    }
    for (let q = ds * 90 + R(); q >= 1; q--)
      F.add({
        kind: 5,
        x: j.x + (R() - 0.5) * 0.12,
        y: 0.2,
        z: -j.s + (R() - 0.5) * 0.12,
        vx: (R() - 0.5) * 1.7,
        vy: 8.4 + 2.6 * R(),
        vz: (R() - 0.5) * 1.7,
        size: 0.07 + 0.05 * R(),
        grow: 0.42,
        life: 1.7,
        a: 0.5,
        drag: 0.12,
        grav: 9.8,
      });
    for (let q = ds * 16 + R(); q >= 1; q--)
      F.add({
        kind: 4,
        x: j.x + (R() - 0.5) * 1.2,
        y: 1.5 + 3 * R(),
        z: -j.s + (R() - 0.5) * 1.2,
        vx: (R() - 0.5) * 1.4,
        vy: 0.5,
        vz: (R() - 0.5) * 1.4,
        size: 0.6,
        grow: 1.1,
        life: 1.5,
        a: 0.13,
        drag: 0.8,
        grav: 2.2,
      });
  }
  /** Пар теплотрассы: из труб — столбом, из люков — низко, ветер тянет его через дорогу */
  steam(sc, ds) {
    const F = this.kit.fx,
      puff = (x, y, s, up, a) => {
        if (R() < ds * 7)
          F.add({
            x: x + (R() - 0.5) * 0.3,
            y,
            z: -s + (R() - 0.5) * 0.3,
            vx: -0.7 + (R() - 0.5) * 0.6,
            vy: up * (0.7 + 0.6 * R()),
            vz: (R() - 0.5) * 0.7,
            size: 0.28 + 0.14 * R(),
            grow: 0.75,
            life: 2.6 + 1.4 * R(),
            a,
            vr: (R() - 0.5) * 0.7,
            drag: 0.45,
            grav: -0.25,
          });
      };
    for (let k = Math.floor((sc - 15) / 32); k <= Math.floor((sc + 150) / 32); k++) {
      for (const o of this.road.things(k)) if (o.kind === 'stack') puff(o.x, o.gone ? 0.1 : 2.6, o.s, 1.9, 0.26);
      for (const o of this.road.once('vents', k, () => vents(this.road, k * 32, k * 32 + 32)))
        puff(o.x, 0.05, o.s, 0.9, 0.2);
    }
  }
}
