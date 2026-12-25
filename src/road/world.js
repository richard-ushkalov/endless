// Мир вокруг дороги: полотно, отбойники, фонари, туннели, дома, лес, щиты. Всё в координатах прямой дороги.
import * as THREE from 'three';
import { KEEP_ALPHA } from '../draw/carmat.js';
import { LAMP_P, WALL_L, WALL_R } from './plan.js';
import { hash, Rng, clamp, lerp } from '../rng.js';
import { SIGN } from '../draw/textures.js';
import { Build } from './build.js';
import { bridgeGeo, bannerGeo, overCars } from './bridge.js';
import { strip, flat, V, sst, HILL } from './strip.js';
import { propVS, propFS } from './shade/prop.js';
import { roadFS, CRACKS, HOLES } from './shade/road.js';
import { bldVS, bldFS } from './shade/building.js';
import { treeVS, treeFS, COVER } from './shade/tree.js';
import { skyFS } from './shade/sky.js';

export class World {
  constructor(scene, shared, tex) {
    this.scene = scene;
    this.shared = shared;
    this.pools = [];
    this.base = { value: 0 };
    const sh = { ...shared, uBase: this.base };
    const clip0 = { value: 0 },
      clip1 = { value: 1 };
    const prop = (inst, clip) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, tSign: { value: tex.sign }, uClipTun: clip ? clip1 : clip0, uHud: { value: 0 } },
        vertexShader: propVS,
        fragmentShader: propFS,
        defines: inst ? { INST: 1 } : {},
        side: THREE.DoubleSide,
      });
    this.mProp = prop(false, false);
    this.mInst = prop(true, false);
    this.mTun = prop(false, true);
    this.mObj = prop(false, false);
    this.mObj.defines = { OBJ: 1 };
    const add = (g, m, order = 0, layer = 0) => {
      const o = new THREE.Mesh(g, m);
      o.frustumCulled = false;
      o.renderOrder = order;
      o.layers.set(layer);
      scene.add(o);
      return o;
    };
    // слой 0 — везде, слой 1 — только прямой вид (полотно, лампы), слой 2 — небо
    // небо
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.invP = { value: new THREE.Matrix4() };
    this.camW = { value: new THREE.Matrix4() };
    this.sky = add(
      sg,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, uInvP: this.invP, uCamW: this.camW },
        vertexShader: 'out vec2 vQ; void main(){vQ=position.xy;gl_Position=vec4(position.xy,.99999,1.);}',
        fragmentShader: skyFS,
        depthWrite: false,
        depthTest: true,
      }),
      50,
    );
    // полотно
    const gx = [
      [-420, -1.4],
      [-70, -1.1],
      [-34, -0.9],
      [-29.5, -0.25],
      [-27.9, 0],
      [-9.3, 0],
      [-8.95, 0],
      [-8.6, 0],
      [-3.6, 0],
      [0, 0],
      [3.6, 0],
      [7.2, 0],
      [10.6, 0],
      [12.2, -0.25],
      [16.5, -0.9],
      [50, -1.1],
      [420, -1.4],
    ].map(([x, y]) => [x, y, 0, 1, 1, 1, 1, 0]);
    this.road = {
      tRefl: { value: null },
      tReflV: { value: null },
      uCarA: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      uCarB: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      uCarN: { value: 0 },
      uCheap: { value: 0 },
      uProjK: { value: new THREE.Vector2(1, 1) },
      uCrk: { value: Array.from({ length: CRACKS }, () => new THREE.Vector4(1e4, 0, 0, 0)) },
      uHol: { value: Array.from({ length: HOLES }, () => new THREE.Vector4(0, 1e4, 1, 1)) },
    };
    add(
      strip(gx),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, ...this.road, uClipTun: clip0 },
        vertexShader: propVS,
        fragmentShader: roadFS,
        side: THREE.DoubleSide,
      }),
      10,
      1,
    );
    // бетонный отбойник посередине и волна справа
    const C = [0.27, 0.262, 0.245, 0],
      M = [0.42, 0.43, 0.45, 1],
      D = [0.05, 0.05, 0.05, 0];
    const nj = s => [
      [-8.95 + 0.34 * s, 0, C],
      [-8.95 + 0.3 * s, 0.08, C],
      [-8.95 + 0.15 * s, 0.33, C],
      [-8.95 + 0.085 * s, 0.92, C],
      [-8.95 - 0.085 * s, 0.92, C],
    ];
    add(strip(flat(nj(1).reverse())), this.mProp, 1);
    add(strip(flat(nj(-1).slice(0, 4))), this.mProp, 1); // обход справа налево вниз: нормали наружу; верхняя грань одна, две копии в одной плоскости мерцают
    const wbeam = (x, s) => [
      [x, 0.44, M],
      [x - 0.055 * s, 0.49, M],
      [x - 0.055 * s, 0.53, M],
      [x - 0.012 * s, 0.58, M],
      [x - 0.055 * s, 0.63, M],
      [x - 0.055 * s, 0.67, M],
      [x, 0.745, M],
    ];
    add(strip(flat(wbeam(WALL_R + 0.12, 1))), this.mProp, 1);
    add(strip(flat(wbeam(-28.05, -1).reverse())), this.mProp, 1);
    // туннель: стены, потолок, светильники
    const T = [0.52, 0.49, 0.42, 6],
      K = [0.16, 0.15, 0.14, 0],
      S = [1, 1, 1, 7];
    this.tunnel = [
      add(
        strip(
          flat([
            [10.4, 0, [0.3, 0.29, 0.27, 0]],
            [10.4, 0.95, T],
            [10.4, 5.1, K],
            [9.7, 5.7, K],
            [-7.8, 5.7, K],
            [-8.5, 5.1, T],
            [-8.5, 0.95, [0.3, 0.29, 0.27, 0]],
            [-8.5, 0, C],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-3.45, 5.62, S],
            [-3.75, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [5.35, 5.62, S],
            [5.05, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-9.5, 0, [0.3, 0.29, 0.27, 0]],
            [-9.5, 0.95, T],
            [-9.5, 5.1, K],
            [-10.2, 5.7, K],
            [-27.5, 5.7, K],
            [-28.2, 5.1, T],
            [-28.2, 0.95, [0.3, 0.29, 0.27, 0]],
            [-28.2, 0, C],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-14.2, 5.62, S],
            [-14.5, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-23.0, 5.62, S],
            [-23.3, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
    ];
    this.buildPools(sh, tex);
  }
  pool(geo, mat, spacing, ahead, behind, fn, layer = 0, per = 1) {
    const n = (Math.ceil((ahead + behind) / spacing) + 2) * per,
      a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a);
    geo.setAttribute('iB', b);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.layers.set(layer);
    m.renderOrder = 2;
    this.scene.add(m);
    this.pools.push({ m, a, b, spacing, ahead, behind, fn, per, k0: NaN });
    return m;
  }
  buildPools(sh, tex) {
    const G = [0.33, 0.34, 0.35, 1],
      H = [1, 1, 1, 2];
    const lampA = new Build();
    lampA
      .tube(V(-8.95, 0.9, 0), V(-8.95, 9.9, 0), 0.105, 0.075, G)
      .tube(V(-8.95, 9.85, 0), V(-5.9, 10.45, 0), 0.05, 0.04, G, 6)
      .tube(V(-8.95, 9.85, 0), V(-11.9, 10.45, 0), 0.05, 0.04, G, 6)
      .box(-5.5, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
      .box(-12.3, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
    const lampB = new Build();
    lampB
      .tube(V(11.3, -0.2, 0), V(11.3, 9.9, 0), 0.11, 0.075, G)
      .tube(V(11.3, 9.85, 0), V(9.1, 10.45, 0), 0.05, 0.04, G, 6)
      .box(8.7, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
    lampB
      .tube(V(-29.2, -0.2, 0), V(-29.2, 9.9, 0), 0.11, 0.075, G)
      .box(-26.8, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
      .tube(V(-29.2, 9.85, 0), V(-27.1, 10.45, 0), 0.05, 0.04, G, 6);
    const free = (t, s) => t.at(s, 'lamp') > 0.02 && !t.tunnelAt(s) && !t.tunnelAt(s + 14) && !t.tunnelAt(s - 14);
    this.pool(
      lampA.geo(),
      this.mInst,
      LAMP_P,
      840,
      130,
      (t, k) => free(t, k * LAMP_P) && [0, 0, k * LAMP_P, 0, 1, 1, 0, 0],
    );
    this.pool(
      lampB.geo(),
      this.mInst,
      LAMP_P,
      840,
      130,
      (t, k) => free(t, (k + 0.5) * LAMP_P) && [0, 0, (k + 0.5) * LAMP_P, 1, 1, 1, 0, 0],
    );
    // стойки отбойника с катафотами
    const post = new Build();
    post
      .box(WALL_R + 0.22, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1])
      .box(-28.15, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1])
      .box(WALL_R + 0.06, 0.6, 0.0, 0.02, 0.06, 0.12, [1, 0.3, 0.05, 5])
      .box(-8.8, 0.8, 0, 0.03, 0.07, 0.1, [1, 0.85, 0.6, 5]);
    this.pool(post.geo(), this.mInst, 4, 330, 40, (t, k) => !t.tunnelAt(k * 4) && [0, 0, k * 4, 0, 1, 1, 0, 0]);
    // порталы туннеля
    const por = new Build(),
      c = [0.27, 0.262, 0.25, 11],
      G0 = [0.04, 0.04, 0.03, 10],
      xR = 11.4,
      xL = -29.2,
      ds = [-44, -37, -30, -24, -18, -13, -9, -5, -2, 0.3, 2.5, 6, 11, 17, 26, 40, 62],
      us = [0, 2, 5, 9, 14, 21, 30, 42, 60, 85, 120, 165, 215];
    const jig = (x, z) => 0.55 * Math.sin(x * 0.31 + z * 0.17) + 0.4 * Math.sin(x * 0.13 - z * 0.29 + 2);
    for (const [x0, q] of [
      [xR, 1],
      [xL, -1],
    ]) {
      // откосы и подпорные стенки
      por.grid(
        us,
        ds,
        (u, d) => [
          x0 + q * u,
          HILL(u, d) -
            (u > 0 ? 1.0 * sst(0, 9, u) * (1 - sst(-44, -20, d) * 0.75) : 0) +
            jig(u * q, d) * sst(3, 14, u) * sst(-40, -16, d),
          -d,
        ],
        G0,
      );
      const w = ds.filter(d => d <= 0.3);
      for (let i = 0; i < w.length - 1; i++) {
        const a = w[i],
          b = w[i + 1],
          ha = HILL(0, a) + 0.42 * sst(-44, -36, a),
          hb = HILL(0, b) + 0.42 * sst(-44, -36, b),
          xi = x0 - q * 0.02,
          xo = x0 + q * 0.42,
          face = (f, ...v) => por.quad(...(f > 0 ? v.reverse() : v), c);
        /* справа и слева обход разный, иначе стенка вывернута и не ловит свет */ face(
          q,
          [xi, -0.5, -a],
          [xi, -0.5, -b],
          [xi, hb, -b],
          [xi, ha, -a],
        );
        face(q, [xi, ha, -a], [xi, hb, -b], [xo, hb, -b], [xo, ha, -a]);
        face(-q, [xo, ha - 0.6, -a], [xo, hb - 0.6, -b], [xo, hb, -b], [xo, ha, -a]);
        face(
          q,
          [xi - q * 0.07, ha - 0.3, -a],
          [xi - q * 0.07, hb - 0.3, -b],
          [xi - q * 0.07, hb + 0.02, -b],
          [xi - q * 0.07, ha + 0.02, -a],
        );
        face(
          q,
          [xi - q * 0.07, ha + 0.02, -a],
          [xi - q * 0.07, hb + 0.02, -b],
          [xi, hb + 0.02, -b],
          [xi, ha + 0.02, -a],
        );
      }
    }
    por.grid(
      [0, 0.5, 1],
      ds.filter(d => d > 0),
      (u, d) => [xL + (xR - xL) * u, 7.9 + 2.4 * sst(0, 16, d) + jig(u * 40, d) * sst(2, 12, d), -d],
      G0,
    );
    por
      .box((10.43 + xR + 0.4) / 2, 4, -0.6, xR + 0.4 - 10.43, 9, 1.2, c)
      .box(-9, 3.4, -0.6, 0.94, 9, 1.2, c)
      .box((xL - 0.4 - 28.23) / 2, 4, -0.6, 28.83 - xR + xR - 28.23 + 1.37 - 0.4, 9, 1.2, c)
      .box((xL + xR) / 2, 7.12, -0.6, xR - xL + 0.8, 2.76, 1.2, c)
      .box((xL + xR) / 2, 8.42, -0.52, xR - xL + 1.1, 0.22, 1.5, c);
    for (const x of [-5.4, -1.8, 1.8, 5.4])
      por.box(x, 6.35, 0.12, 0.98, 0.98, 0.2, [0.02, 0.02, 0.02, 11], { col: [0, 0, 0, 12] });
    for (const x of [-12.5, -16.1, -19.7, -23.3])
      por.box(x, 6.35, 0.12, 0.98, 0.98, 0.2, [0.02, 0.02, 0.02, 11], { col: [1, 0, 0, 12] });
    this.pool(por.geo(), this.mInst, 1e6, 0, 0, () => null, 0, 4);
    this.portal = this.pools.pop();
    // порталы с указателями
    const gan = (names, vms) => {
      const b = new Build(),
        s = [0.3, 0.31, 0.33, 1];
      b.tube(V(-8.95, 0.8, 0), V(-8.95, 7.6, 0), 0.15, 0.13, s).tube(V(11.4, -0.2, 0), V(11.4, 7.6, 0), 0.16, 0.14, s);
      for (const y of [6.7, 7.5]) b.box(1.2, y, 0, 20.6, 0.13, 0.13, s);
      for (let q = 0; q < 14; q++) b.tube(V(-8.4 + q * 1.42, 6.7, 0), V(-7.7 + q * 1.42, 7.5, 0), 0.03, 0.03, s, 5);
      names.forEach((n, i) => {
        const w = 7.4,
          h = vms && i === 1 ? 1.45 : 2.46,
          x = -3.9 + i * 9.1;
        b.box(x, 7.05, 0.16, w, h, 0.12, [0.1, 0.1, 0.11, 0], { col: [1, 1, 1, vms && i === 1 ? 9 : 3], uv: SIGN[n] });
      });
      return b.geo();
    };
    const at = (t, k, sp, seed, j) => k * sp + (hash(t.seed, seed, k) - 0.5) * sp * j;
    [
      [['g0', 'g1'], 0],
      [['g2', 'v0'], 1],
      [['g3', 'v1'], 1],
    ].forEach(([n, vm], i) =>
      this.pool(gan(n, vm), this.mInst, 2700, 900, 100, (t, k) => {
        const s = (k + i / 3) * 2700 + (hash(t.seed, 31 + i, k) - 0.5) * 300;
        return s > 300 && !t.nearBridge(s, 45) && !t.tunnelAt(s) && !t.tunnelAt(s + 60) && [0, 0, s, 0, 1, 1, 0, 0];
      }),
    );
    // щиты
    for (let i = 0; i < 6; i++) {
      const b = new Build(),
        s = [0.16, 0.16, 0.17, 1];
      b.tube(V(0, -1, -0.4), V(0, 6.2, -0.4), 0.24, 0.2, s, 10).box(
        0,
        8.6,
        -0.15,
        9.8,
        5.1,
        0.35,
        [0.09, 0.09, 0.1, 0],
        { col: [1, 1, 1, 4], uv: SIGN['a' + i] },
      );
      this.pool(b.geo(), this.mInst, 2100, 900, 60, (t, k) => {
        const s = (k + i / 6) * 2100 + (hash(t.seed, 41 + i, k) - 0.5) * 120,
          d = t.at(s, 'town');
        return (
          s > 90 &&
          d > 0.15 &&
          !t.tunnelAt(s) &&
          !t.nearGas(s, 46) &&
          !t.nearBridge(s, 40) && [17.8 + hash(t.seed, 42, k * 6 + i) * 4, 0, s, 0, 1, 1, hash(k, i), 0]
        );
      });
    }
    // знаки и километровые столбики
    const sg = (n, w, h) => {
      const b = new Build();
      b.tube(V(0, -0.3, -0.05), V(0, 2.9, -0.05), 0.035, 0.035, [0.35, 0.36, 0.37, 1], 6).box(
        0,
        2.75,
        0,
        w,
        h,
        0.03,
        [0.2, 0.2, 0.2, 1],
        { col: [1, 1, 1, 3], uv: SIGN[n] },
      );
      return b.geo();
    };
    this.pool(sg('s110', 0.95, 0.95), this.mInst, 1400, 420, 30, (t, k) => {
      const s = at(t, k, 1400, 51, 0.4);
      return s > 60 && !t.tunnelAt(s) && [11.9, 0, s, 0, 1, 1, 0, 0];
    });
    this.pool(
      sg('cam', 1.1, 1.1),
      this.mInst,
      1900,
      420,
      30,
      (t, k) => t.camGate(k) && [11.9, 0, t.camSign(k), 0, 1, 1, 0, 0],
    );
    {
      // рамка с камерами: по корпусу и ИК-прожектору на полосу
      const b = new Build(),
        s = [0.3, 0.31, 0.33, 1],
        w = [0.6, 0.61, 0.6, 0];
      b.tube(V(-8.95, 0.8, 0), V(-8.95, 6.9, 0), 0.13, 0.11, s)
        .tube(V(11.4, -0.2, 0), V(11.4, 6.9, 0), 0.14, 0.12, s)
        .box(1.2, 6.86, 0, 20.5, 0.16, 0.16, s);
      for (const x of [-5.4, -1.8, 1.8, 5.4])
        b.box(x, 6.64, 0.02, 0.05, 0.3, 0.05, s)
          .box(x, 6.42, 0.16, 0.22, 0.24, 0.56, w, { col: [0.012, 0.012, 0.014, 0] })
          .box(x, 6.57, 0.24, 0.27, 0.02, 0.66, w)
          .box(x + 0.36, 6.42, 0.1, 0.26, 0.22, 0.15, [0.05, 0.05, 0.055, 0], { col: [1, 1, 1, 13] })
          .box(x + 0.36, 6.64, 0.02, 0.04, 0.3, 0.04, s);
      b.box(11.4, 1.5, 0.24, 0.42, 0.7, 0.26, w);
      this.pool(b.geo(), this.mInst, 1900, 900, 60, (t, k) => {
        const g = t.camGate(k);
        return g && [0, 0, g, 0, 1, 1, 0, 0];
      });
    }
    {
      // заправка справа: навес со светом, колонки, магазин, стела с ценами
      const b = new Build(),
        y = -1.02,
        W = [0.6, 0.61, 0.6, 0],
        D = [0.1, 0.1, 0.11, 0],
        R = [0.42, 0.03, 0.04, 0],
        LT = [1, 0.97, 0.9, 16],
        uv = SIGN;
      const X = 25.5,
        w = 15,
        L = 25;
      b.box(X, y + 5.55, 0, w, 0.1, L, W, { bottom: LT }); // подшивка
      const f = uv.azs,
        fr = (a, c, p, q) =>
          b.quad(
            [a[0], y + 5.35, a[1]],
            [c[0], y + 5.35, c[1]],
            [c[0], y + 6.45, c[1]],
            [a[0], y + 6.45, a[1]],
            [1, 1, 1, 17],
            [lerp(f[0], f[2], p), f[1], lerp(f[0], f[2], q), f[3]],
          );
      const x0 = X - w / 2 - 0.1,
        x1 = X + w / 2 + 0.1,
        z0 = -L / 2 - 0.1,
        z1 = L / 2 + 0.1;
      fr([x0, z1], [x1, z1], 0, 1);
      fr([x1, z0], [x0, z0], 0, 1);
      fr([x0, z0], [x0, 0], 0, 1);
      fr([x0, 0], [x0, z1], 0, 1);
      b.box(X, y + 6.42, 0, w + 0.1, 0.06, L + 0.1, D);
      for (const x of [X - 4.2, X + 4.2])
        for (const z of [-8, 0, 8]) {
          b.box(x, y + 2.8, z, 0.42, 5.6, 0.42, W);
          b.box(x, y + 0.1, z, 1.3, 0.22, 5.4, [0.34, 0.33, 0.31, 0]);
          for (const dz of [-1.7, 1.7]) {
            b.box(x, y + 1.08, z + dz, 0.62, 1.75, 0.95, W);
            b.quad(
              [x - 0.325, y + 0.25, z + dz - 0.45],
              [x - 0.325, y + 0.25, z + dz + 0.45],
              [x - 0.325, y + 1.9, z + dz + 0.45],
              [x - 0.325, y + 1.9, z + dz - 0.45],
              [1, 1, 1, 17],
              uv.pump,
            );
            b.quad(
              [x + 0.325, y + 0.25, z + dz + 0.45],
              [x + 0.325, y + 0.25, z + dz - 0.45],
              [x + 0.325, y + 1.9, z + dz - 0.45],
              [x + 0.325, y + 1.9, z + dz + 0.45],
              [1, 1, 1, 17],
              uv.pump,
            );
            b.box(x, y + 2.06, z + dz, 0.7, 0.22, 1.02, R);
          }
        }
      const sx = 38.4,
        sw = 7.6,
        sl = 17;
      b.box(sx + sw / 2, y + 2.05, 1, sw, 4.1, sl, [0.4, 0.39, 0.37, 11]).box(
        sx + sw / 2,
        y + 4.2,
        1,
        sw + 0.5,
        0.3,
        sl + 0.5,
        D,
      );
      b.quad(
        [sx - 0.04, y + 0.35, 1 - sl / 2 + 0.5],
        [sx - 0.04, y + 0.35, 1 + sl / 2 - 0.5],
        [sx - 0.04, y + 3.0, 1 + sl / 2 - 0.5],
        [sx - 0.04, y + 3.0, 1 - sl / 2 + 0.5],
        [1, 1, 1, 17],
        uv.shop,
      );
      b.quad(
        [sx - 0.06, y + 3.2, 1 - 4.2],
        [sx - 0.06, y + 3.2, 1 + 4.2],
        [sx - 0.06, y + 4.05, 1 + 4.2],
        [sx - 0.06, y + 4.05, 1 - 4.2],
        [1, 1, 1, 17],
        [f[0], f[1], lerp(f[0], f[2], 0.5), f[3]],
      );
      const px = 14.6,
        pz = 27;
      b.box(px, y + 3.6, pz, 2.5, 7.0, 0.42, [0.12, 0.12, 0.13, 0]).box(
        px,
        y + 0.2,
        pz,
        2.9,
        0.5,
        0.9,
        [0.3, 0.3, 0.29, 0],
      );
      for (const s of [1, -1]) {
        const z = pz + s * 0.23,
          a = px - s * 1.12,
          c = px + s * 1.12;
        b.quad([a, y + 1.6, z], [c, y + 1.6, z], [c, y + 4.6, z], [a, y + 4.6, z], [1, 1, 1, 9], uv.price);
        b.quad(
          [a, y + 4.95, z],
          [c, y + 4.95, z],
          [c, y + 6.75, z],
          [a, y + 6.75, z],
          [1, 1, 1, 17],
          [lerp(f[0], f[2], 0.055), f[1], lerp(f[0], f[2], 0.27), f[3]],
        );
      }
      this.pool(b.geo(), this.mInst, 4700, 900, 90, (t, k) => {
        const g = t.gas(k);
        return g && [0, 0, g, 0, 1, 1, 0, 0];
      });
    }
    // путепроводы
    this.pool(bridgeGeo(), this.mInst, 3100, 880, 90, (t, k) => {
      const s = t.bridge(k);
      return s && [0, 0, s, 0, 1, 1, 0, 0];
    });
    this.pool(bannerGeo(), this.mInst, 3100, 880, 60, (t, k) => {
      const s = t.bridge(k);
      return s && hash(t.seed, 62, k) < 0.6 && [0, 0, s, 0, 1, 1, 0, 0];
    });
    for (const d of [1, -1])
      this.pool(overCars(d), this.mInst, 3100, 880, 60, (t, k) => {
        const s = t.bridge(k);
        return s && [0, 0, s, 0, 1, 1, hash(t.seed, 63 + d, k), d > 0 ? 3 : 4];
      });
    // мачты с красными огнями
    const ma = new Build();
    for (const [x, z] of [
      [-1.2, -1],
      [1.2, -1],
      [0, 1.2],
    ])
      ma.tube(V(x, -1, z), V(0, 72, 0), 0.09, 0.06, [0.2, 0.2, 0.2, 1], 5);
    for (const y of [36, 72]) ma.box(0, y, 0, 0.55, 0.55, 0.55, [1, 0.1, 0.1, 8]);
    this.pool(ma.geo(), this.mInst, 1700, 860, 60, (t, k) => {
      const s = at(t, k, 1700, 71, 0.7),
        side = hash(t.seed, 72, k) < 0.5 ? -1 : 1;
      return [side < 0 ? -95 - hash(t.seed, 73, k) * 90 : 75 + hash(t.seed, 73, k) * 110, 0, s, 0, 1, 1, hash(k, 5), 0];
    });
    // дома
    const bg = new THREE.InstancedBufferGeometry(),
      bx = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (const n of ['position', 'normal', 'uv']) bg.setAttribute(n, bx.attributes[n]);
    bg.setIndex(bx.index);
    const mb = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: sh,
      vertexShader: bldVS,
      fragmentShader: bldFS,
    });
    const HT = [15, 26, 26, 27, 48, 48, 63, 74];
    const PER = 4;
    this.pool(
      bg,
      mb,
      46,
      860,
      100,
      (t, k, j) => {
        const h = a => hash(t.seed, 80 + j * 7 + a, k),
          s = (k + h(0) * 0.7) * 46,
          d = t.at(s, 'town');
        if (h(1) > d * (j < 2 ? 0.62 : 0.9) || t.tunnelAt(s) || t.tunnelAt(s + 40) || t.nearBridge(s, 62)) return null;
        const left = j % 2,
          near = j < 2;
        const x = near ? 40 + h(2) * 38 : 95 + h(2) * 190;
        const slab = h(3) < 0.55;
        const H = HT[(h(4) * (near ? 4 : 8)) | 0];
        return [
          left ? -x - 22 : x,
          -1.2,
          s,
          0,
          slab ? 13 : 20 + h(5) * 8,
          H,
          slab ? 44 + h(6) * 60 : 20 + h(5) * 8,
          h(7) * 0.98 + 0.01,
        ];
      },
      0,
      PER,
    );
    // деревья
    const tg = new THREE.InstancedBufferGeometry();
    tg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5],
        3,
      ),
    );
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(24), 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
    tg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const mt = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...sh, tTree: { value: tex.tree } },
      vertexShader: treeVS,
      fragmentShader: treeFS,
      side: THREE.DoubleSide,
      ...COVER,
    });
    this.pool(
      tg,
      mt,
      9,
      620,
      70,
      (t, k, j) => {
        const h = a => hash(t.seed, 180 + j * 11 + a, k),
          s = (k + h(0)) * 9,
          hd = t.inTunnel(s);
        if (hd > 58) return null;
        const d = Math.max(t.at(s, 'wood'), hd > -22 ? 0.72 : 0);
        if (h(1) > d * 1.05) return null;
        const right = j % 2 === 0,
          row = j >> 1;
        if ((right && t.nearGas(s, 33)) || t.nearBridge(s, 8.5)) return null;
        const x = 15.5 + row * (hd > -44 ? 8.5 : 5.2) + h(2) * 6;
        const gy =
          hd > -44 ? HILL(x - 11.4, hd) - 1.2 * sst(0, 9, x - 11.4) * (1 - sst(-44, -20, hd) * 0.75) - 0.35 : 0;
        const ty = h(3) < 0.62 ? (h(3) < 0.31 ? 0 : 1) : h(3) < 0.8 ? 2 : 3;
        const H = 9 + h(4) * 9 + row * 1.6;
        return [right ? x : -x - 18.2, gy > 0.2 ? gy : -1.05 * (1 - Math.min(1, gy * 5)), s, 0, H * 0.92, H, ty, h(5)];
      },
      0,
      8,
    );
    // за ближними рядами — сплошная тёмная стена леса
    const lg = new THREE.InstancedBufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    lg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    lg.setIndex([0, 1, 2, 0, 2, 3]);
    const ml = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...sh, tTree: { value: tex.line } },
      vertexShader: treeVS,
      fragmentShader: treeFS,
      defines: { BACK: 1 },
      side: THREE.DoubleSide,
      ...COVER,
    });
    this.pool(
      lg,
      ml,
      24,
      640,
      80,
      (t, k, j) => {
        const s = k * 24;
        if (Math.min(t.at(s - 12, 'wood'), t.at(s + 12, 'wood')) < 0.5 || t.inTunnel(s) > -66 || t.nearBridge(s, 22))
          return null;
        return [j ? -60.5 : 42, -1.3, s, 0, 24.05, 17.5, ((((k * 24 + j * 23) % 64) + 64) % 64) / 64, 0];
      },
      0,
      2,
    );
  }
  /** Швы и выбоины вокруг камеры: те же, что в sim/surface.js трясут машину */
  wear(surface, s) {
    const { cracks, holes } = surface.between(s - 24, s + 130),
      { uCrk, uHol } = this.road,
      near = q => Math.abs(q.s - s - 12);
    cracks.sort((a, b) => near(a) - near(b));
    holes.sort((a, b) => near(a) - near(b));
    uCrk.value.forEach((v, i) => {
      const c = cracks[i];
      if (c) v.set(c.s - s, c.skew, c.id, c.tar);
      else v.set(1e4, 0, 0, 0);
    });
    uHol.value.forEach((v, i) => {
      const o = holes[i];
      if (o) v.set(o.x, o.s - s, o.rx, o.rs);
      else v.set(0, 1e4, 1, 1);
    });
  }
  update(track, s) {
    const base = Math.floor(s / 2048) * 2048;
    const rb = base !== this._b;
    this._b = base;
    this.base.value = s - base;
    for (const p of this.pools) {
      const k0 = Math.floor((s - p.behind) / p.spacing);
      if (!rb && k0 === p.k0) continue;
      p.k0 = k0;
      const A = p.a.array,
        B = p.b.array;
      let n = 0;
      const k1 = Math.ceil((s + p.ahead) / p.spacing);
      for (let k = k0; k <= k1; k++)
        for (let j = 0; j < p.per; j++) {
          const v = p.fn(track, k, j);
          if (!v || n * 4 >= A.length) continue;
          A[n * 4] = v[0];
          A[n * 4 + 1] = v[1];
          A[n * 4 + 2] = v[2] - base;
          A[n * 4 + 3] = v[3];
          B.set(v.slice(4), n * 4);
          n++;
        }
      p.m.geometry.instanceCount = n;
      p.a.needsUpdate = p.b.needsUpdate = true;
      p.m.visible = n > 0;
    }
    const t = track.nextTunnel(s),
      on = t && t[0] - s < 870;
    for (const m of this.tunnel) m.visible = !!on;
    const P = this.portal;
    P.m.visible = !!on;
    if (on) {
      P.a.array.set([0, 0, t[0] - base, 0, 0, 0, t[1] - base, 0]);
      P.b.array.set([1, 1, 0, 0, 1, 1, 0, -1]);
      P.m.geometry.instanceCount = 2;
      P.a.needsUpdate = P.b.needsUpdate = true;
    }
  }
}
