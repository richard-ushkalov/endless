// Внешний вид машин: модель + свои uniforms. Один CarView — одна машина на экране.
import * as THREE from 'three';
import { makeCarMaterials } from '../draw/carmat.js';
import { hash } from '../rng.js';
import { CrushTex, unbind } from '../draw/crushtex.js';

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

export const TYPES = {
  sedan: {
    belt: [0.958, 0.02, 0.3, 0],
    det: [1.03, 0.905],
    emb: [0.63, 0.91],
    mass: 1450,
    styles: [1, 2, 0],
    v: [0, 9],
  },
  hatch: {
    belt: [0.985, 0.033, 0.295, 1],
    det: [9, 0.935],
    emb: [0.66, 0.935],
    mass: 1180,
    styles: [0, 2, 1],
    v: [-1, 6],
  },
  suv: { belt: [1.127, 0.028, 0.395, 2], det: [1.02, 1.02], emb: [0.78, 1.025], mass: 1950, styles: [1, 2], v: [0, 8] },
  old: { belt: [0.935, 0, 0.275, 3], det: [0.8, 0.885], emb: [0.685, -9], mass: 1080, styles: [0], v: [-5, 0] },
  van: { belt: [1.3, 0, 0.335, 4], det: [9, 1.42], emb: [0.83, 1.3], mass: 2300, styles: [0, 3], v: [-4, 2] },
  truck: { mass: 15000, styles: [3], v: [-6, -2], axles: [-6.95, -3.42, 4.05, 5.36, 6.67], big: true, tr: 1.03 },
  bus: { mass: 11500, styles: [3], v: [-5, -1], axles: [-3.35, 2.55], big: true, tr: 1.05 },
  hero: { belt: [0.92, 0.018, 0.285, 5], det: [1.0, 0.87], emb: [0.6, 0.87], mass: 1480, styles: [1], v: [0, 0] },
};
const T1 = new THREE.Matrix4(),
  T2 = new THREE.Matrix4(),
  q3 = new Float32Array(3);
const TAU = 6.283185307;
const DETAIL = ['geo', 'lod', 'far']; // 46, 10 и 3 тысячи треугольников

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
    u.uBelt.value.set(...(T.belt || [0, 0, 0, 9]));
    u.uDet.value.set(...(T.det || [9, -9]), me.ws || 0.8);
    u.uStyle.value = T.styles[(h(1) * T.styles.length) | 0];
    u.uSeed.value = h(2);
    u.uPlate.value = (h(3) * 16) | 0;
    u.uLivery.value = (h(4) * 6) | 0;
    u.uDirt.value = 0.25 + 0.6 * h(5);
    u.uColor.value.copy(
      type === 'old'
        ? OLDP[(h(6) * OLDP.length) | 0]
        : type === 'hero'
          ? C(0.02, 0.021, 0.024)
          : PAINTS[(h(6) * PAINTS.length) | 0],
    );
    u.uColor2.value.copy(CARGO[(h(7) * CARGO.length) | 0]);
    if (type === 'van') u.uColor.value.copy(h(6) < 0.6 ? PAINTS[0] : PAINTS[(h(6) * 10) | 0]);
    if (type === 'bus')
      u.uColor.value.copy([C(0.1, 0.22, 0.42), C(0.42, 0.4, 0.36), C(0.05, 0.22, 0.16)][(h(6) * 3) | 0]);
    this.taxi = (type === 'sedan' || type === 'hatch') && h(8) < 0.23 ? (h(9) < 0.66 ? 1 : 2) : 0;
    u.uLiv.value = this.taxi ? 1 : 0;
    if (this.taxi) {
      u.uColor.value.setRGB(0.6, 0.335, 0.012);
      u.uDirt.value *= 0.8;
    }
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
    u.uLights.value.set(1, 0, 0, 0);
    u.uHeadOn.value = 1;
    this.hidden = 0;
    this.inside.visible = false;
    if (this.metal) {
      this.metal.dispose();
      this.metal = null;
      unbind(u);
    }
    this.mesh.geometry = this.kit.models[this.type][DETAIL[this.lod]];
  }
  /** Детализация под размер на экране: ppm — сколько пикселей в метре машины. Мятая машина всегда полная, а
   *  из-за руля целиком видны только капот и крылья */
  detail(ppm, cabin) {
    const M = this.kit.models[this.type],
      k = this.metal || ppm > 62 ? 0 : ppm > 10 ? 1 : 2;
    this.lod = k;
    this.mesh.geometry = cabin && this.nose && !this.metal ? M.nose : M[DETAIL[k]];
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
