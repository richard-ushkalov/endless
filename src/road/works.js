// Ремонт дороги: закрытая полоса, конусы с бегущими огнями, фургон со стрелкой, световой шар. Конусы сбиваются.
import * as THREE from 'three';
import { Build } from './build.js';
import { SIGN } from '../draw/textures.js';
import { LANES } from './plan.js';
import { sat, clamp } from '../rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  N = 56,
  UP = V(0, 1, 0);

export class Works {
  constructor(kit) {
    this.kit = kit;
    const w = kit.world,
      OR = [0.8, 0.16, 0.02, 0],
      WH = [1, 0.95, 0.86, 5],
      BK = [0.035, 0.035, 0.037, 0],
      ST = [0.34, 0.35, 0.36, 1];
    const cone = o =>
      o
        .box(0, 0.022, 0, 0.4, 0.044, 0.4, BK)
        .tube(V(0, -0.004, 0), V(0, 0.1, 0), 0.138, 0.02, [0.42, 0.075, 0.01, 0], 12)
        .tube(V(0, 0.04, 0), V(0, 0.27, 0), 0.15, 0.106, OR, 12)
        .tube(V(0, 0.27, 0), V(0, 0.41, 0), 0.108, 0.08, WH, 12)
        .tube(V(0, 0.41, 0), V(0, 0.5, 0), 0.079, 0.062, OR, 12)
        .tube(V(0, 0.5, 0), V(0, 0.59, 0), 0.064, 0.046, WH, 12)
        .tube(V(0, 0.59, 0), V(0, 0.74, 0), 0.045, 0.02, OR, 12);
    this.cones = this.inst(cone(new Build()), N);
    this.lamps = this.inst(new Build().box(0, 0.8, 0, 0.1, 0.12, 0.1, [1, 0.42, 0.03, 15]), N);
    this.arrow = this.obj(
      new Build()
        .box(0, 0, 0, 1.75, 1.05, 0.1, [0.03, 0.03, 0.03, 0], { col: [2, 0, 0, 12] })
        .box(0.6, -0.6, -0.05, 0.06, 0.6, 0.06, ST)
        .box(-0.6, -0.6, -0.05, 0.06, 0.6, 0.06, ST),
    );
    const s = [1, 0.95, 0.84, 14];
    this.ball = this.inst(
      new Build()
        .tube(V(0, 0, 0), V(0, 4.3, 0), 0.045, 0.035, ST, 6)
        .tube(V(0, 4.25, 0), V(0, 4.5, 0), 0.12, 0.4, s, 12)
        .tube(V(0, 4.5, 0), V(0, 4.85, 0), 0.4, 0.42, s, 12)
        .tube(V(0, 4.85, 0), V(0, 5.12, 0), 0.42, 0.1, s, 12)
        .box(0, 0.35, 0, 0.7, 0.6, 0.5, [0.55, 0.36, 0.05, 0]),
      1,
    );
    const crew = new Build(),
      NV = [0.022, 0.026, 0.038, 0],
      VS = [0.78, 0.17, 0.015, 0],
      RB = [0.85, 0.88, 0.8, 5],
      SK = [0.3, 0.2, 0.15, 0],
      man = (x, z, a, hat, wand) => {
        // человек из трубок: в темноте видно жилет, каску и полосы
        const c = Math.cos(a),
          q = Math.sin(a),
          P = (u, y, w) => V(x + u * c + w * q, y, z - u * q + w * c),
          t = (a, b, r0, r1, col, n = 10) => crew.tube(P(...a), P(...b), r0, r1, col, n);
        for (const s of [-1, 1]) {
          t([s * 0.11, 0.02, 0.02], [s * 0.1, 0.46, 0.01], 0.062, 0.07, NV);
          t([s * 0.1, 0.44, 0.01], [s * 0.085, 0.9, 0], 0.075, 0.098, NV);
          t([s * 0.11, 0.28, 0.015], [s * 0.107, 0.34, 0.013], 0.074, 0.075, RB);
          t([s * 0.12, 0, 0.06], [s * 0.12, 0.09, -0.02], 0.055, 0.06, [0.02, 0.02, 0.02, 0], 8);
          t([s * 0.085, 0.86, 0], [s * 0.1, 1.4, 0], 0.125, 0.135, VS);
          t([s * 0.088, 1.0, 0], [s * 0.09, 1.05, 0], 0.134, 0.135, RB);
          t([s * 0.094, 1.18, 0], [s * 0.096, 1.23, 0], 0.138, 0.139, RB);
          t([s * 0.1, 1.4, 0], [s * 0.06, 1.47, 0], 0.135, 0.05, VS);
        }
        t([-0.2, 1.4, 0], [-0.27, 1.13, 0.03], 0.062, 0.052, VS, 8);
        t([-0.27, 1.13, 0.03], [-0.2, 0.92, 0.17], 0.05, 0.038, NV, 8);
        if (wand) {
          t([0.2, 1.4, 0], [0.4, 1.22, 0.1], 0.062, 0.052, VS, 8);
          t([0.4, 1.22, 0.1], [0.5, 1.38, 0.26], 0.05, 0.038, NV, 8);
          t([0.5, 1.36, 0.26], [0.53, 1.52, 0.3], 0.016, 0.016, [0.05, 0.05, 0.05, 0], 6);
          t([0.53, 1.52, 0.3], [0.6, 1.9, 0.38], 0.024, 0.02, [1, 0.04, 0.015, 15], 8);
        } else {
          t([0.2, 1.4, 0], [0.29, 1.14, -0.02], 0.062, 0.052, VS, 8);
          t([0.29, 1.14, -0.02], [0.16, 1.0, 0.13], 0.05, 0.038, NV, 8);
        }
        t([0, 1.44, 0], [0, 1.54, 0.01], 0.052, 0.052, SK, 8);
        t([0, 1.52, 0.01], [0, 1.59, 0.01], 0.066, 0.092, SK);
        t([0, 1.59, 0.01], [0, 1.7, 0.005], 0.092, 0.094, SK);
        t([0, 1.665, 0.012], [0, 1.685, 0.012], 0.142, 0.138, hat);
        t([0, 1.685, 0], [0, 1.76, 0], 0.118, 0.098, hat);
        t([0, 1.76, 0], [0, 1.8, 0], 0.098, 0.01, hat);
      };
    man(0, 0, 0.35, [0.75, 0.74, 0.7, 0], true);
    man(-0.2, -3.1, 1.9, [0.8, 0.2, 0.02, 0], false);
    this.crew = this.inst(crew, 1);
    const sign = n =>
      new Build()
        .tube(V(0, -0.3, -0.05), V(0, 2.9, -0.05), 0.035, 0.035, ST, 6)
        .box(0, 2.75, 0, 1.15, 1.15, 0.03, [0.2, 0.2, 0.2, 1], { col: [1, 1, 1, 3], uv: SIGN[n] });
    this.s1 = this.inst(sign('work'), 2);
    this.s2 = this.inst(sign('s70'), 1);
    this.s3 = this.inst(sign('nar'), 2);
    const fc = cone(new Build());
    this.fly = Array.from({ length: 10 }, () => {
      return { m: this.obj(fc), p: V(), v: V(), q: new THREE.Quaternion(), w: V(), t: 99 };
    });
    this.nf = 0;
    this.list = [];
    this.zone = null;
  }
  obj(b) {
    const g = (b.flat ??= (() => {
        const s = b.geo(),
          f = new THREE.BufferGeometry();
        for (const k of ['position', 'normal', 'col', 'uv']) f.setAttribute(k, s.attributes[k]);
        f.setIndex(s.index);
        return f;
      })()),
      m = new THREE.Mesh(g, this.kit.world.mObj);
    m.frustumCulled = false;
    m.visible = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = 2;
    this.kit.scene.add(m);
    return m;
  }
  inst(b, n) {
    const g = b.geo(),
      a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      c = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    c.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iA', a);
    g.setAttribute('iB', c);
    const m = new THREE.Mesh(g, this.kit.world.mInst);
    m.frustumCulled = false;
    m.renderOrder = 2;
    m.visible = false;
    this.kit.scene.add(m);
    return { m, a, c, n };
  }
  put(o, rows) {
    const b = this.kit.world._b || 0;
    o.m.visible = rows.length > 0;
    o.m.geometry.instanceCount = rows.length;
    rows.forEach((r, i) => {
      o.a.array.set([r[0], r[1], r[2] - b, 0], i * 4);
      o.c.array.set([r[4] || 1, 1, r[3] || 0, 0], i * 4);
    });
    o.a.needsUpdate = o.c.needsUpdate = true;
  }
  reset() {
    this.zone = null;
    this.key = 0;
    this.list = [];
    for (const f of this.fly) {
      f.t = 99;
      f.m.visible = false;
    }
    this.kit.scene && this.hide();
  }
  hide() {
    for (const o of [this.cones, this.lamps, this.ball, this.crew, this.s1, this.s2, this.s3]) o.m.visible = false;
    this.arrow.visible = false;
  }
  // конусы: клин на 60 м, потом ровная линия вдоль закрытой полосы
  build(z) {
    const [s0, s1, L] = z,
      sg = L === 3 ? 1 : -1,
      xi = sg * 3.78,
      xo = sg * 7.35,
      a = [];
    for (let i = 0; i <= 11; i++) a.push({ x: xo + ((xi - xo) * i) / 11, s: s0 + i * 5.4, ph: i / 12, l: 1 });
    for (let s = s0 + 70; s < s1; s += 11) a.push({ x: xi, s, ph: 0, l: 0 });
    for (let i = 1; i < 4; i++) a.push({ x: xi + ((xo - xi) * i) / 4, s: s1 + i * 3, ph: 0, l: 0 });
    this.list = a.slice(0, N);
    this.sg = sg;
  }
  step(dt, car, tr, game) {
    const z = this.kit.track.nextWork(car.s);
    const on = z && z[0] - car.s < 1000;
    tr.block = on ? { s0: z[0] + 8, s1: z[1], lane: z[2] } : null;
    if (!on) {
      if (this.zone) {
        this.zone = null;
        this.key = 0;
        this.hide();
        if (tr.work.state !== 'loose') {
          tr.work.state = 'off';
          tr.work.view.mesh.visible = false;
        }
      }
    } else if (this.key !== z[0]) {
      this.key = z[0];
      this.zone = z;
      this.build(z);
      const w = tr.work;
      tr.setType(w, 'van', 4242);
      w.view.livery(0, 0.62, 0.24, 0.02);
      w.view.u.uDirt.value = 0.75;
      w.s = z[0] + 84;
      w.x = LANES[z[2]];
      w.v = 0;
      w.yaw = 0;
      w.state = 'parked';
      w.body = null;
      w.min = 9;
      w.seen = true;
      w.haz = 1;
      w.lane = w.tl = 9;
      w.brk = 0;
      w.bl = 0;
      w.w = 0;
    }
    if (this.zone) {
      const bodies = [car];
      for (const o of tr.cars) if (o.state === 'loose') bodies.push(o);
      for (const b of bodies) {
        const S = b.s,
          X = b.x;
        if (S < this.zone[0] - 6 || S > this.zone[1] + 14) continue;
        for (const c of this.list)
          if (!c.g && Math.abs(c.s - S) < b.L / 2 + 0.15 && Math.abs(c.x - X) < b.W / 2 + 0.16)
            this.knock(c, b, X, S, game, b === car);
      }
    }
    for (const f of this.fly) {
      if (f.t > 6) continue;
      f.t += dt;
      f.v.y -= 9.8 * dt;
      f.p.addScaledVector(f.v, dt);
      const wl = f.w.length();
      if (wl > 0.01) f.q.premultiply(this.dq.setFromAxisAngle(this.ax.copy(f.w).multiplyScalar(1 / wl), wl * dt));
      if (f.p.y < 0.1) {
        f.p.y = 0.1;
        f.v.y = Math.abs(f.v.y) * 0.38;
        f.v.x *= 0.8;
        f.v.z *= 0.8;
        f.w.multiplyScalar(0.72);
      }
      if (f.p.x > 9.9) {
        f.p.x = 9.9;
        f.v.x *= -0.4;
      }
      if (f.p.x < -8.2) {
        f.p.x = -8.2;
        f.v.x *= -0.4;
      }
    }
  }
  dq = new THREE.Quaternion();
  ax = V();
  knock(c, b, X, S, game, mine) {
    c.g = 1;
    const w = b === game.car ? game.car.wreck : b.body,
      vs = b === game.car ? b.vS : w ? w.vS : b.v,
      vx = b === game.car ? b.v.x : w ? w.v.x : 0;
    const f = this.fly[this.nf++ % this.fly.length],
      d = c.x - X;
    f.t = 0;
    f.m.visible = true;
    f.p.set(c.x, 0.25, -c.s);
    f.q.identity();
    f.v.set(
      vx + d * 4 + (Math.random() - 0.5) * 4,
      2.5 + Math.random() * 5 + vs * 0.05,
      -vs * (0.75 + 0.5 * Math.random()),
    );
    f.w.set((Math.random() - 0.7) * 26, (Math.random() - 0.5) * 12, (Math.random() - 0.5) * 26);
    if (mine && !w) {
      game.car.v.multiplyScalar(1 - 0.4 / Math.max(8, game.car.v.length()));
      game.car.dmg = Math.min(99, game.car.dmg + 0.7);
      game.shake = Math.max(game.shake, 0.22);
      game.emit('cone');
    }
  }
  draw(sc, li, bd) {
    // вид и свет. Возвращает яркий источник для сцены
    for (const f of this.fly) {
      if (f.t > 6) {
        f.m.visible = false;
        continue;
      }
      f.m.matrix.compose(this.ax.set(f.p.x, f.p.y, f.p.z + sc), f.q, this.one).multiply(this.mv);
      f.m.matrixWorld.copy(f.m.matrix);
    }
    const z = this.zone;
    if (!z) return null;
    const [s0, s1, L] = z,
      sg = this.sg,
      w = this.kit.tr?.work,
      bx = sg > 0 ? 10.95 : -8.95,
      by = sg > 0 ? -0.1 : 0.85,
      bs = s0 + (s1 - s0) * 0.55;
    const live = this.list.filter(c => !c.g);
    this.put(
      this.cones,
      live.map(c => [c.x, 0, c.s]),
    );
    this.put(
      this.lamps,
      live.filter(c => c.l).map(c => [c.x, 0, c.s, c.ph]),
    );
    {
      const A = this.arrow;
      A.visible = !!w && w.state !== 'off';
      if (A.visible) {
        A.matrix.copy(w.view.mesh.matrix).multiply(this.am.makeTranslation(0, w.H + 0.62, w.L / 2 - 0.5));
        if (sg < 0) A.matrix.scale(this.fx);
        A.matrixWorld.copy(A.matrix);
      }
    }
    this.put(this.ball, [[bx, by, bs]]);
    this.put(this.crew, sg > 0 ? [[12.1, -0.26, bs - 9]] : []);
    this.put(this.s1, [
      [11.9, 0, s0 - 210],
      [-8.95, 0.9, s0 - 210],
    ]);
    this.put(this.s2, [[11.9, 0, s0 - 150]]);
    this.put(this.s3, [
      [11.9, 0, s0 - 90, 0, sg],
      [-8.95, 0.9, s0 - 90, 0, sg],
    ]);
    const T = this.kit.track,
      d = bs - sc;
    if (d > -30 && d < 900) {
      T.bend(d, bd);
      li.push({ x: bx + bd.x, y: by + 4.7 + bd.y, z: -d, k: 0, r: 760, g: 720, b: 620, d: Math.abs(d) });
    }
    const aw = w ? w.s - w.L / 2 - sc : 1e4,
      up = w?.state === 'loose' ? w.body.R.elements[4] : 1;
    if (aw > -5 && aw < 500 && up > 0.8 && w.state !== 'off' && (this.kit.shared.uTime.value * 1.25) % 1 > 0.4) {
      T.bend(aw, bd);
      li.push({ x: w.x + bd.x, y: w.H + 0.62 + bd.y, z: -aw, k: 0, r: 150, g: 68, b: 6, d: aw });
    }
    return { x: bx, y: by + 4.7, d, w: 9.5, c: [1, 0.94, 0.82] };
  }
  am = new THREE.Matrix4();
  fx = V(-1, 1, 1);
  one = V(1, 1, 1);
  mv = new THREE.Matrix4().makeTranslation(0, -0.25, 0);
}
