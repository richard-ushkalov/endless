// Внешний вид машин: модель + свои uniforms. Один CarView — одна машина на экране.
import * as THREE from 'three';
import { makeCarMaterials } from '../draw/car/index.js';
import { hash } from '../rng.js';
import { Q } from '../draw/quality.js';
import { CrushTex, unbind } from '../draw/crushtex.js';
import { OWN } from '../draw/textures.js';

const C = (r, g, b) => new THREE.Color(r, g, b);
// краски в линейном пространстве; тона приглушённые, как у настоящего потока
const PAINTS = [
  C(0.62, 0.62, 0.6),
  C(0.62, 0.62, 0.6),
  C(0.3, 0.31, 0.32),
  C(0.3, 0.31, 0.32),
  C(0.11, 0.115, 0.12),
  C(0.11, 0.115, 0.12),
  C(0.022, 0.023, 0.026),
  C(0.022, 0.023, 0.026),
  C(0.03, 0.055, 0.13),
  C(0.2, 0.024, 0.02),
  C(0.3, 0.25, 0.17),
  C(0.045, 0.085, 0.07),
  C(0.33, 0.1, 0.028),
  C(0.075, 0.115, 0.16),
];
const OLDP = [
  C(0.52, 0.5, 0.44),
  C(0.36, 0.055, 0.035),
  C(0.055, 0.1, 0.17),
  C(0.27, 0.24, 0.14),
  C(0.07, 0.14, 0.09),
  C(0.6, 0.58, 0.54),
];
const CARGO = [C(0.6, 0.61, 0.62), C(0.62, 0.62, 0.6), C(0.32, 0.36, 0.42), C(0.5, 0.47, 0.4)];

const HALOGEN = [1, 0.8, 0.52],
  XENON = [0.82, 0.92, 1],
  LED = [0.95, 0.98, 1];
/* tones — какой свет у фар; v — насколько модель быстрее или медленнее потока; emb — высота эмблемы спереди и
   сзади; badge — номер шильдика в атласе; fuel — лючок бака: где стоит и половина стороны */
export const TYPES = {
  sedan: { tones: [HALOGEN, XENON], emb: [-9, 0.93], badge: 1, fuel: [1.5, 0.86, 0.075], mass: 1450, v: [0, 9] },
  hatch: {
    tones: [HALOGEN, HALOGEN, XENON],
    emb: [0.66, 0.935],
    badge: 2,
    fuel: [1.62, 0.87, 0.075],
    mass: 1180,
    v: [-1, 6],
  },
  suv: { tones: [HALOGEN, XENON, LED], emb: [0.78, 1.025], badge: 3, fuel: [1.62, 1.0, 0.08], mass: 1950, v: [0, 8] },
  old: { tones: [HALOGEN], emb: [0.685, -9], badge: 4, fuel: [1.42, 0.78, 0.065], mass: 1080, v: [-5, 0] },
  van: { tones: [HALOGEN, LED], emb: [0.83, 1.3], badge: 5, mass: 2300, v: [-4, 2] },
  truck: { tones: [HALOGEN], mass: 15000, v: [-6, -2], axles: [-6.95, -3.42, 4.05, 5.36, 6.67], big: true, tr: 1.03 },
  bus: { tones: [HALOGEN, LED], mass: 11500, v: [-5, -1], axles: [-3.35, 2.55], big: true, tr: 1.05 },
  hero: { tones: [XENON], emb: [-9, 0.93], badge: 6, fuel: [1.62, 0.88, 0.075], mass: 1480, v: [0, 0] },
};
const T1 = new THREE.Matrix4(),
  T2 = new THREE.Matrix4(),
  q3 = new Float32Array(3);
const TAU = 6.283185307;
/** Такси ли машина с номером seed: 1 — с горящим фонарём, 2 — с погашенным */
const taxi = (type, seed) =>
  (type === 'sedan' || type === 'hatch') && hash(seed, 8, 77) < 0.23 ? (hash(seed, 9, 77) < 0.66 ? 1 : 2) : 0;
/** Каким цветом покрашена машина с номером seed */
export function paintOf(type, seed) {
  const h = k => hash(seed, k, 77),
    of = a => a[(h(6) * a.length) | 0];
  if (taxi(type, seed)) return C(0.6, 0.335, 0.012);
  if (type === 'hero') return C(0.02, 0.021, 0.024);
  if (type === 'old') return of(OLDP);
  if (type === 'bus') return of([C(0.1, 0.22, 0.42), C(0.42, 0.4, 0.36), C(0.05, 0.22, 0.16)]);
  if (type === 'van') return h(6) < 0.6 ? PAINTS[0] : PAINTS[(h(6) * 10) | 0];
  return of(PAINTS);
}
const DETAIL = ['geo', 'lod', 'far', 'tiny']; // около 100, 10, 3 и меньше тысячи треугольников

export class CarView {
  constructor(kit, layer = 0) {
    this.kit = kit;
    const m = makeCarMaterials(kit.shared, kit.decal, kit.mir);
    this.u = m.u;
    this.inside = m.inside;
    this.mats = [m.solid, m.glass, m.inside];
    this.mesh = new THREE.Mesh(kit.models.sedan.lod, this.mats);
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.visible = false;
    this.mesh.layers.set(layer);
    kit.scene.add(this.mesh);
    kit.views.push(this);
    this.type = '';
    this.lod = 1;
    this.nose = false;
    this.metal = null;
    this.hidden = 0;
    this.taxi = 0;
    this.fog = 0;
    this.wipeT = 0;
    this.wipeOn = true;
  }

  setType(type, seed) {
    const T = TYPES[type],
      me = this.kit.models[type].meta,
      u = this.u,
      h = k => hash(seed, k, 77);
    this.type = type;
    this.T = T;
    this.meta = me;
    this.L = me.L;
    this.W = me.W;
    this.H = me.H;
    this.seed = seed;
    const ax = T.axles || [-me.axle_f, -me.axle_r];
    u.uAx.value.set(ax[0], ax[1] ?? 1e3, ax[2] ?? 1e3, ax[3] ?? 1e3);
    u.uAx5.value = ax[4] ?? 1e3;
    u.uWheelR.value = me.wheel_r;
    u.uTrack.value = me.track ?? T.tr;
    u.uHalfL.value = me.L / 2;
    u.uPlateY.value = me.plateY;
    u.uTailX.value = me.tailX;
    u.uTailY.value = me.tailY;
    u.uEmb.value.set(...(T.emb || [-9, -9]));
    u.uFuel.value.set(...(T.fuel || [0, 0, 0]));
    u.uBadge.value = T.badge || 0;
    u.uBig.value = T.big ? 1 : 0;
    u.uGlassH.value = me.ws || 0.8;
    u.uTone.value.set(...T.tones[(h(1) * T.tones.length) | 0]);
    this.fog = h(10) < 0.3 ? 1 : 0;
    this.half = (me.lampX ?? 0.38 * me.W) || 0.6;
    this.lampY = me.lampY ?? 0.65;
    const w = me.wipers;
    if (w) {
      u.uWipeP.value.forEach((q, i) => q.set(...w.at[i]));
      u.uWipe.value.set(0, ...w.axis);
    }
    u.uSeed.value = h(2);
    u.uPlate.value = type === 'hero' ? OWN : (h(3) * OWN) | 0;
    u.uLivery.value = (h(4) * 6) | 0;
    u.uDirt.value = 0.25 + 0.6 * h(5);
    u.uColor.value.copy(paintOf(type, seed));
    u.uColor2.value.copy(CARGO[(h(7) * CARGO.length) | 0]);
    this.taxi = taxi(type, seed);
    u.uLiv.value = this.taxi ? 1 : 0;
    if (this.taxi) u.uDirt.value *= 0.8;
    this.repair();
  }
  livery(k, r, g, b) {
    this.taxi = 0;
    this.u.uLiv.value = k;
    this.u.uColor.value.setRGB(r, g, b);
  }

  /** Целая машина */
  repair() {
    const u = this.u;
    for (const q of u.uCrk.value) q.set(0, 0, 0, 0);
    for (const w of u.uWh.value) w.set(0, 0, 0, 0);
    for (const w of u.uWo.value) w.set(0, 0);
    u.uPane.value = u.uOpen.value = u.uBuckle.value = u.uHide.value = u.uRev.value = 0;
    u.uBroken.value.set(0, 0, 0, 0);
    this.lights(1, 0, 0, 0, 1);
    u.uHot.value = 0;
    this.hidden = 0;
    this.inside.visible = false;
    if (this.metal) {
      this.metal.dispose();
      this.metal = null;
      unbind(u);
    }
    this.mesh.geometry = this.kit.models[this.type][DETAIL[this.lod]];
  }
  /** Детализация под размер на экране: ppm — сколько пикселей в метре машины. Мятая машина всегда полная, из-за
   *  своего руля (cabin) видны только капот и крылья, а в зеркале и в мокрой дороге (glance) картинка мелкая или рваная: там хватает средней */
  detail(ppm, cabin, glance) {
    const M = this.kit.models[this.type],
      m = ppm / Q.lod,
      k = !glance && (this.metal || m > 62) ? 0 : this.metal || m > 10 ? 1 : m > 4 ? 2 : 3;
    this.lod = k;
    this.mesh.geometry = cabin && this.nose ? (this.metal ? M.torn : M.nose) : M[DETAIL[k]];
  }

  // ---------- огни
  /** Габариты, стоп, поворотники, ближний, дальний и задний ход */
  lights(run, stop, left, right, low, high = 0, rev = 0) {
    const u = this.u;
    u.uLights.value.set(run, stop, left, right);
    u.uBeams.value.set(low, high, low * this.fog, run);
    u.uRev.value = rev;
  }
  /** Дворники машут, вода стекает: w — сила дождя, v — скорость */
  weather(dt, w, v) {
    const u = this.u,
      f = u.uFlow.value;
    f.x = (f.x + dt * 0.11 * w) % 64;
    f.y = (f.y + dt * Math.min(0.9, 0.012 * Math.abs(v)) * w) % 64;
    if (!this.wipeOn) return;
    this.wipeT = (this.wipeT + dt * (0.45 + 0.75 * w)) % 1;
    const k = this.wipeT / 0.72;
    u.uWipe.value.x = w > 0.2 && k < 1 ? (0.5 - 0.5 * Math.cos(k * TAU)) * 1.62 : 0;
  }

  // ---------- место на дороге
  /** x поперёк, z = −(s − камера), yaw > 0 — вправо, y — подъём */
  place(x, z, yaw, y = 0) {
    const c = Math.cos(yaw),
      s = Math.sin(yaw),
      M = this.mesh.matrix.set(c, 0, -s, x, 0, 1, 0, y, s, 0, c, z, 0, 0, 0, 1);
    this.mesh.matrixWorld.copy(M);
    this.u.uFwdX.value = s;
    this.u.uFwdZ.value = -c;
  }
  /** Тело из расчёта: поворот R и центр масс p. dz — сдвиг под камеру */
  pose(b, dz) {
    const e = b.R.elements,
      { x, y, z } = b.p,
      h = b.cy,
      l = b.cz;
    const M = this.mesh.matrix.set(
      e[0],
      e[3],
      e[6],
      x - e[3] * h - e[6] * l,
      e[1],
      e[4],
      e[7],
      y - e[4] * h - e[7] * l,
      e[2],
      e[5],
      e[8],
      z + dz - e[5] * h - e[8] * l,
      0,
      0,
      0,
      1,
    );
    this.mesh.matrixWorld.copy(M);
    const q = Math.hypot(e[6], e[8]) || 1;
    this.u.uFwdX.value = -e[6] / q;
    this.u.uFwdZ.value = -e[8] / q;
  }
  /** Колесо k: ход вверх, поворот, развал, накопленное вращение */
  wheel(k, travel, steer, camber, spin, dx = 0, dz = 0) {
    this.u.uWh.value[k].set(travel, steer, camber, -(spin % TAU));
    this.u.uWo.value[k].set(dx, dz);
  }
  wheels(b) {
    let v = 0;
    for (const w of b.wheels) {
      this.wheel(w.i, w.comp, w.steer, w.camber, w.spin, w.dx || 0, w.dz || 0);
      v = Math.max(v, Math.abs(w.om) * b.c.R);
    }
    this.u.uSpinV.value = Math.min(1, v / 14);
  }

  // ---------- авария
  /** Состояние металла и навески: b — тело, f — Fittings */
  damage(b, f) {
    const u = this.u,
      c = b.crush;
    if (!this.metal) {
      if (!c.depth && !f.hide && !f.open) return;
      this.metal = new CrushTex(c);
      this.metal.bind(u);
    }
    this.metal.sync();
    this.inside.visible = !f.big;
    let open = 0,
      panes = 0;
    const M = u.uPan.value,
      at = (x, y, z) => {
        c.at(x, y, z, q3);
        q3[0] += x;
        q3[1] += y;
        q3[2] += z;
        return q3;
      };
    for (const d of f.doors)
      if (d && d.st === 1) {
        open |= 1 << d.i;
        hinge(M[d.i], at(d.hx, d.y, d.hz), 'Y', d.s * d.a, d.sag * -d.s);
      }
    if (f.hood.st === 1) {
      open |= 16;
      hinge(M[4], at(0, f.hood.y, f.hood.z), 'X', f.hood.a, 0);
    }
    if (f.trunk.st === 1) {
      open |= 32;
      hinge(M[5], at(0, f.trunk.y, f.trunk.z), 'X', -f.trunk.a, 0);
    }
    f.bump.forEach((o, i) => {
      if (o.st === 1) {
        open |= 64 << i;
        hinge(M[6 + i], at(-o.side * b.c.W * 0.39, 0.48, o.z), 'Z', -o.side * o.tilt, 0);
      }
    });
    for (const g of f.panes) if (g.st === 2) panes |= 1 << paneBit(g);
    u.uOpen.value = open;
    u.uPane.value = panes;
    u.uBuckle.value = f.hood.buckle;
    u.uBroken.value.fromArray(f.dark);
    this.hidden = f.hide;
    u.uHide.value = this.hidden;
    for (let i = 0; i < 3; i++) if (f.crk[i]) u.uCrk.value[i].copy(f.crk[i]);
  }
}
/** Номер стекла в маске шейдера: лобовое, заднее, две форточки, четыре двери */
const paneBit = g => (g.kind === 'front' ? 0 : g.kind === 'rear' ? 1 : g.part >= 17 ? g.part - 13 : g.c[0] < 0 ? 2 : 3);
/** Поворот вокруг оси, проходящей через точку p; sag — дверь провисла на петлях */
function hinge(m, p, axis, a, sag) {
  m.makeTranslation(p[0], p[1], p[2]).multiply(T1['makeRotation' + axis](a));
  if (sag) m.multiply(T2.makeRotationX(-Math.abs(sag)));
  m.multiply(T1.makeTranslation(-p[0], -p[1], -p[2]));
}
