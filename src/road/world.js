// Мир вокруг дороги: материалы, полосы вдоль неё и наборы предметов, которые расставляются по мере езды.
// Что именно стоит у дороги, знают файлы в parts/. Всё — в координатах дороги.
import * as THREE from 'three';
import { sheet, TO } from './strip.js';
import { BLOCK } from './plan.js';
import { dress, paint } from '../draw/street.js';
import { Q } from '../draw/quality.js';
import { propVS, propFS } from './shade/prop.js';
import { roadVS, roadFS, CRACKS, HOLES } from './shade/road.js';
import { skyFS } from './shade/sky.js';
import { tunnel } from './parts/tunnel.js';
import { highway } from './parts/highway.js';
import { land, forest } from './parts/nature.js';
import { city } from './parts/city.js';
import { pass } from './parts/pass.js';
import { field } from './parts/field.js';
import { span } from './parts/span.js';
import { fork } from './parts/fork.js';
import { lot } from './parts/lot.js';
import { Woods } from './parts/wood.js';

const F = v => ({ value: v });

export class World {
  constructor(scene, shared, tex, lite = false) {
    this.scene = scene;
    this.pools = [];
    this.casters = new THREE.Scene(); // кто загораживает свет фар
    this.doubles = [];
    this.forms = {}; // из чего собрана мелочь: сбитая летит отдельным предметом
    this.base = F(0);
    this.onc = F(1e4);
    this.cross = shared.uCross;
    this.shops = shared.tShop.value;
    paint(this.shops, tex.ad.mean);
    const sh = { ...shared, uBase: this.base, tAspN: F(tex.pic['asphalt-n']), tAspC: F(tex.pic['asphalt-c']) };
    const prop = (defines, clip = 0, live = 1, sign = tex.sign) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: {
          ...sh,
          tSign: F(sign),
          tNeon: F(sign === tex.sign ? tex.neon : sign),
          tAd: F(tex.ad.tex),
          tPlate: F(tex.plate),
          uClipTun: F(clip),
          uHud: F(0),
          uAlive: F(live),
          uOnc: this.onc,
        },
        vertexShader: propVS,
        fragmentShader: propFS,
        defines,
        side: THREE.DoubleSide,
      });
    this.mStrip = prop({ STRIP: 1 }); // полосы вдоль дороги
    this.mTun = prop({ STRIP: 1 }, 1); // то же, но только внутри туннеля
    this.mInst = prop({ INST: 1 }); // расставленные предметы
    this.mObj = prop({ OBJ: 1 }); // предмет со своей матрицей
    this.mOff = prop({ OBJ: 1 }, 0, 0); // он же с погашенными маячками
    this.mCafe = prop({ INST: 1 }, 0, 1, tex.cafe); // предметы стартовой площадки: у неё свои вывески
    this.mBoard = prop({ INST: 1 }, 0, 1, tex.board);
    this.heaven(shared);
    this.sheet(sh, lite);
    this.yard = this.apron(sh);
    if (lite) {
      highway(this);
      span(this);
      if (lite === 'wood') {
        land(this, sh);
        this.woods = new Woods(this, sh, tex.wood, tex.woods);
      }
      return;
    }
    lot(this);
    land(this, sh);
    highway(this);
    tunnel(this);
    city(this, sh);
    pass(this);
    field(this, sh, tex);
    span(this);
    fork(this);
    forest(this, sh, tex); // дальняя стена леса; домов пока нет
    this.woods = new Woods(this, sh, tex.wood);
  }
  /** Этот предмет загораживает свет фар: в карту теней идёт та же сетка с тем же материалом */
  cast(m) {
    const q = new THREE.Mesh(m.geometry, m.material);
    q.frustumCulled = false;
    this.casters.add(q);
    this.doubles.push([m, q]);
    return m;
  }
  /** Слой 0 — везде, слой 1 — только прямой вид (полотно, дождь) */
  add(geo, mat, order = 0, layer = 0) {
    const o = new THREE.Mesh(geo, mat);
    o.frustumCulled = false;
    o.renderOrder = order;
    o.layers.set(layer);
    this.scene.add(o);
    return o;
  }
  heaven(shared) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.invP = F(new THREE.Matrix4());
    this.camW = F(new THREE.Matrix4());
    this.sky = this.add(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, uInvP: this.invP, uCamW: this.camW },
        vertexShader: 'out vec2 vQ; void main(){vQ=position.xy;gl_Position=vec4(position.xy,.99999,1.);}',
        fragmentShader: skyFS,
        depthWrite: false,
      }),
      50,
    );
  }
  /** Полотно: встречное, канава между ними, своё — от края земли до края земли */
  sheet(sh, lite) {
    const { OPP, BRIM_L, BRIM_R, EDGE_L, EDGE_R, MIX } = TO,
      pts = [
        ...[-19.6, -15.8, -12.2, -8.6, -5, -1.4, 0].map(x => [x, 0, OPP, 1]),
        [0, 0, OPP],
        [0, 0, BRIM_L, 0, 1],
        [-0.02, 0, EDGE_L, 0, 1],
        ...[0, 0.17, 0.33, 0.5, 0.67, 0.83, 1].map(x => [x, 0, MIX]),
        [0.02, 0, EDGE_R, 0, 1],
        [0, 0, BRIM_R, 0, 1],
      ];
    if (lite) pts.splice(0, 8); // у ленты нет встречного полотна и канавы
    this.road = {
      tRefl: F(null),
      tReflV: F(null),
      uCarA: F(Array.from({ length: 16 }, () => new THREE.Vector4())),
      uCarB: F(Array.from({ length: 16 }, () => new THREE.Vector4())),
      uCarV: F(new Float32Array(16)),
      uCarN: F(0),
      uProjK: F(new THREE.Vector2(1, 1)),
      uCrk: F(Array.from({ length: CRACKS }, () => new THREE.Vector4(1e4, 0, 0, 0))),
      uHol: F(Array.from({ length: HOLES }, () => new THREE.Vector4(0, 1e4, 1, 1))),
    };
    this.add(
      sheet(pts),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, ...this.road },
        vertexShader: roadVS,
        fragmentShader: roadFS,
        defines: { ...Q.defs },
        side: THREE.DoubleSide,
      }),
      10,
      1,
    );
  }
  /** Асфальт площадки у дороги: заправки или стартовой. Рядом всегда не больше одной */
  apron(sh) {
    const g = new THREE.BufferGeometry(),
      at = [],
      idx = [],
      nx = 8,
      nz = 44;
    for (let j = 0; j <= nz; j++) for (let i = 0; i <= nx; i++) at.push(i / nx, 0, j / nz);
    for (let j = 0; j < nz; j++)
      for (let i = 0; i < nx; i++) {
        const a = j * (nx + 1) + i,
          b = a + nx + 1;
        idx.push(a, a + 1, b, a + 1, b + 1, b);
      }
    g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
    g.setIndex(idx);
    const m = this.add(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, ...this.road, uYard: F(new THREE.Vector4()) },
        vertexShader: roadVS,
        fragmentShader: roadFS,
        defines: { YARD: 1, ...Q.defs },
        side: THREE.DoubleSide,
      }),
      11,
      1,
    );
    m.visible = false;
    return m;
  }
  /**
   * Набор одинаковых предметов: fn(дорога, номер, который из per) отвечает, стоит ли он и где —
   * [x, y, s, фаза, ширина, высота, случайное, режим]. x — от оси главной дороги; если он взят от края полотна,
   * который и сам сдвигается вместе с осью, набор помечают near()
   */
  pool(geo, mat, spacing, ahead, behind, fn, layer = 0, per = 1) {
    const n = (Math.ceil((ahead + behind) / spacing) + 2) * per,
      a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a);
    geo.setAttribute('iB', b);
    const m = this.add(geo, mat, 2, layer);
    this.pools.push({ m, a, b, spacing, ahead, behind, fn, per, k0: NaN });
    return m;
  }
  /** Предметы стоят у края полотна: сдвиг оси за развилкой их x уже учёл */
  near(m) {
    m.userData.near = true;
  }
  /** Мелочь, которую можно сбить: b — из чего собрана, per — сколько таких помещается на 32 м */
  things(kind, b, per, ahead, behind = 24) {
    this.forms[kind] = b;
    this.pool(
      b.geo(),
      this.mInst,
      32,
      ahead,
      behind,
      (t, k, j) => {
        for (const o of t.things(k))
          if (o.kind === kind && !o.gone && !j--) return [o.x, o.y, o.s, 0, 1, 1, o.k, 10 + o.turn];
        return null;
      },
      0,
      per,
    ).userData.thing = 1;
  }
  /** Обстановка вне города: b — из чего собрана, per — сколько таких помещается на 32 м */
  decor(kind, b, per, ahead, behind = 40, mat = this.mInst) {
    return this.pool(
      b.geo(),
      mat,
      32,
      ahead,
      behind,
      (t, k, j) => {
        for (const o of t.decor(k))
          if (o.kind === kind && !j--) return [o.x, o.y, o.s, o.a, o.flip ? -1 : 1, 1, o.k, 30];
        return null;
      },
      0,
      per,
    );
  }
  /** Что-то сбили: расставить мелочь заново */
  refresh() {
    for (const p of this.pools) if (p.m.userData.thing) p.k0 = NaN;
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
  reset() {
    this._b = NaN; // другая трасса: расставить всё заново
    this.dressed = null;
    this.woods?.reset();
  }
  update(track, s, face = 1) {
    const base = Math.floor(s / 2048) * 2048;
    const rb = base !== this._b || face !== this.face;
    this._b = base;
    this.face = face;
    this.base.value = s - base;
    for (const p of this.pools) {
      const [fore, aft] = face > 0 ? [p.ahead, p.behind] : [p.behind, p.ahead],
        k0 = Math.floor((s - aft) / p.spacing);
      if (!rb && k0 === p.k0) continue;
      p.k0 = k0;
      const A = p.a.array,
        B = p.b.array;
      let n = 0;
      const k1 = Math.ceil((s + fore) / p.spacing);
      for (let k = k0; k <= k1; k++)
        for (let j = 0; j < p.per; j++) {
          const v = p.fn(track, k, j);
          if (!v || n * 4 >= A.length) continue;
          A[n * 4] = v[0] + (p.m.userData.near ? 0 : track.seam(v[2]));
          A[n * 4 + 1] = v[1];
          A[n * 4 + 2] = v[2] - base;
          A[n * 4 + 3] = v[3];
          for (let q = 0; q < 4; q++) B[n * 4 + q] = v[4 + q];
          n++;
        }
      p.m.geometry.instanceCount = n;
      p.a.needsUpdate = p.b.needsUpdate = true;
      p.m.visible = n > 0;
    }
    this.woods?.update(track, this.me?.s ?? s, this.me?.x ?? this.ownX ?? 0, base, s);
    const t = track.seenTunnel(s),
      on = t && t[0] - s < 870 && t[1] - s > -870;
    if (!this.tunnel) return;
    for (const m of this.tunnel) m.visible = !!on;
    const P = this.portal;
    P.m.visible = !!on;
    if (on) {
      P.a.array.set([0, 0, t[0] - base, 0, 0, 0, t[1] - base, 0]);
      P.b.array.set([1, 1, 0, 0, 1, 1, 0, -1]);
      P.m.geometry.instanceCount = 2;
      P.a.needsUpdate = P.b.needsUpdate = true;
    }
    const y = track.yard(s + 380, 700);
    this.yard.visible = !!y;
    if (y) this.yard.material.uniforms.uYard.value.set(y.gas ? 0 : 1, y.s0 - s, y.s1 - s, s);
    this.crossings(track, s);
  }
  /** Перекрёстки и витрины ближайшего проспекта */
  crossings(track, s) {
    const u = this.cross.value;
    u.y = 0;
    for (const at of [s - 150, s + 300, s + 850]) {
      const q = track.on(at);
      if (!q.cross?.length) continue;
      u.set(q.cross[0] - s, BLOCK, q.cross[q.cross.length - 1] - s, q.seed % 97);
      if (q !== this.dressed) dress(this.shops, (this.dressed = q));
      return;
    }
  }
}
