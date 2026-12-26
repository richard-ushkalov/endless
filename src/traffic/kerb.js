// Машины у тротуара и на стартовой площадке. Рядом с игроком это настоящие машины, которые можно помять, но рисуют их дешёвые копии одним
// вызовом на модель: полный шейдер нужен, только когда едешь медленно или уже задел. Тронутое место остаётся пустым.
import * as THREE from 'three';
import { BAY, bay } from '../road/city.js';
import { LOT, PARKED, lotNear } from '../road/lot.js';
import { hash } from '../rng.js';
import { parkedVS, parkedFS, shadeVS, shadeFS } from '../road/shade/parked.js';
import { KEEP_ALPHA } from '../draw/car/index.js';
import { Q } from '../draw/quality.js';
import { paintOf } from './fleet.js';

const NEAR = [-10, 34], // метры от игрока, где машины настоящие
  AHEAD = 300,
  SHARP = 45, // ближе — подробная модель
  DIM = 120, // дальше — самая простая
  SIMPLER = { lod: 'far', far: 'tiny', tiny: 'tiny' }, // чем заменить в зеркале и в отражении
  KINDS = ['sedan', 'hatch', 'suv', 'van', 'old'],
  N = 40; // копий на модель

const put = (r, o, ...c) => {
  if (r.n >= r.a.count) return;
  r.a.array.set([o.x, o.s, o.yaw, 0], r.n * 4);
  r.c.array.set(c, r.n++ * 4);
};

export class Kerb {
  constructor(tr, kit) {
    this.tr = tr;
    this.kit = kit;
    this.road = kit.track;
    this.real = tr.kerb;
    this.base = { value: 0 };
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...kit.shared, uBase: this.base },
      vertexShader: parkedVS,
      fragmentShader: parkedFS,
      side: THREE.DoubleSide,
    });
    this.rows = { lod: {}, far: {}, tiny: {} };
    for (const d in this.rows)
      for (const t of KINDS) this.rows[d][t] = this.copies(kit.models[t][d], mat, N, 1, 0, kit.models[t][SIMPLER[d]]);
    kit.plain.push(on => {
      for (const r of this.sets) r.m.geometry = on ? r.plain : r.g;
    });
    const quad = new THREE.BufferGeometry();
    quad.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, -1, 1, 0, -1, 1, 0, 1, -1, 0, 1], 3));
    quad.setIndex([0, 2, 1, 0, 3, 2]);
    this.shade = this.copies(
      quad,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...kit.shared, uBase: this.base },
        vertexShader: shadeVS,
        fragmentShader: shadeFS,
        ...KEEP_ALPHA,
      }),
      N * 3,
      12,
      1,
    );
  }
  /** n копий модели src одним вызовом; simple — чем её заменить в мелких видах */
  copies(src, mat, n, order, layer, simple = src) {
    const row = () => new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(THREE.DynamicDrawUsage),
      a = row(),
      c = row(),
      body = like => {
        const g = new THREE.InstancedBufferGeometry();
        for (const k of ['position', 'normal', 'ids']) if (like.attributes[k]) g.setAttribute(k, like.attributes[k]);
        g.setAttribute('iA', a);
        g.setAttribute('iC', c);
        g.setIndex(like.index);
        // без того, что видно лишь у открытой машины
        if (like.groups.length) g.setDrawRange(0, like.groups[0].count + like.groups[1].count);
        return g;
      },
      g = body(src),
      m = new THREE.Mesh(g, mat);
    m.frustumCulled = m.visible = false;
    m.renderOrder = order;
    m.layers.set(layer);
    this.kit.scene.add(m);
    return { m, g, plain: simple === src ? g : body(simple), a, c, n: 0 };
  }
  get sets() {
    return [...Object.values(this.rows).flatMap(r => Object.values(r)), this.shade];
  }
  reset() {
    this.key = NaN;
    this.fine = false; // показывать ли настоящие машины вместо копий
    for (const c of this.real) c.spot = null;
    for (const r of this.sets) r.m.visible = false;
  }
  /** Место k у стороны side; тронутое остаётся пустым */
  at(side, k) {
    return this.road.once(side < 0 ? 'bayL' : 'bayR', k, () => bay(this.road, side, k));
  }
  /** Всё, что стоит на метрах a…b */
  *spots(a, b) {
    const T = this.road;
    if (lotNear(a) || lotNear(b) || (a < LOT.in[0] && b > LOT.out[1]))
      for (let k = 0; k < PARKED.length; k++) {
        const o = T.once('lot', k, () => ({ ...PARKED[k] }));
        if (!o.gone && o.s > a && o.s < b) yield o;
      }
    if (![a, (a + b) / 2, b].some(s => T.on(s).cross?.length)) return;
    for (let k = Math.floor(a / BAY); k <= Math.ceil(b / BAY); k++)
      for (const side of [-1, 1]) {
        const o = this.at(side, k);
        if (o && !o.gone) yield o;
      }
  }
  /** Задетую машину дальше ведёт физика, её место пустеет */
  settle() {
    for (const c of this.real)
      if (c.state === 'loose' && c.spot) {
        c.spot.gone = true;
        c.spot = null;
        this.key = NaN;
      }
  }
  step(p) {
    this.settle();
    const tr = this.tr,
      F = tr.face,
      a = p.s + (F > 0 ? NEAR[0] : -NEAR[1]),
      b = p.s + (F > 0 ? NEAR[1] : -NEAR[0]);
    for (const c of this.real)
      if (c.state !== 'off' && (c.s < a - (c.state === 'loose' ? 60 : 3) || c.s > b + (c.state === 'loose' ? 60 : 3))) {
        if (c.spot && c.state === 'parked') c.spot.near = false;
        c.spot = null;
        tr.hide(c);
        this.key = NaN;
      }
    const v = Math.abs(p.vS);
    if (this.fine ? v > 12 : v < 8) {
      this.fine = !this.fine;
      this.key = NaN;
    }
    for (const o of this.spots(a, b)) {
      if (o.near || o.s < a || o.s > b) continue;
      const c = this.real.find(q => q.state === 'off');
      if (!c) return;
      tr.setType(c, o.type, o.seed);
      Object.assign(c, {
        state: 'parked',
        x: o.x,
        s: o.s,
        yaw: o.yaw,
        v: 0,
        a: 0,
        dir: 1,
        lane: 9,
        tl: 9,
        bl: 0,
        brk: 0,
        haz: 0,
        min: 9,
        seen: true,
        spot: o,
        dark: 1, // хозяин ушёл: огни погашены
        id: ++tr.n,
      });
      o.near = true;
      this.key = NaN;
    }
  }
  /** Расставить копии заново, когда сдвинулись на одно место */
  draw(sc) {
    this.settle();
    for (const c of this.real) c.view.mesh.visible = c.state === 'loose' || (c.state === 'parked' && this.fine);
    const F = this.tr.face,
      key = Math.floor(sc / BAY) * 2 + (F > 0 ? 1 : 0);
    this.base.value = sc;
    if (key === this.key) return;
    this.key = key;
    for (const r of this.sets) r.n = 0;
    const a = sc - (F > 0 ? 60 : AHEAD),
      b = sc + (F > 0 ? AHEAD : 60);
    for (const o of this.spots(a, b)) {
      const me = this.kit.models[o.type].meta;
      put(this.shade, o, me.W / 2, me.L / 2, 0, 0);
      if (o.near && this.fine) continue;
      const c = paintOf(o.type, o.seed),
        away = Math.abs(o.s - sc) * Q.lod;
      put(this.rows[away < SHARP ? 'lod' : away < DIM ? 'far' : 'tiny'][o.type], o, c.r, c.g, c.b, hash(o.seed, 2, 77));
    }
    for (const r of this.sets) {
      r.g.instanceCount = r.plain.instanceCount = r.n;
      r.a.needsUpdate = r.c.needsUpdate = true;
      r.m.visible = r.n > 0;
    }
  }
}
