// Свет, который ходит вместе с игрой: ореолы фонарей и фар, местный источник, молния, камеры ГИБДД,
// свет сзади в салоне и блики в зеркалах.
import * as THREE from 'three';
import { damp, lerp, sat } from '../rng.js';
import { LAMP_P } from '../road/plan.js';
import { roadside } from './roadside.js';

const dir = new THREE.Vector3();
const tall = o => o.type === 'suv' || o.type === 'van',
  flash = (o, tr) => o.hl > 0 && Math.sin(tr.t * 26) > -0.2;

/** Ореолы и местный свет. Возвращает маячок патруля, если он рядом */
export function lamps(G, ds, rain, all) {
  const k = G.kit,
    T = k.track,
    tr = G.tr,
    sc = G.car.s,
    sh = k.shared,
    li = k.pipe.lights,
    bd = G.bd,
    base = Math.floor(sc / LAMP_P);
  li.length = 0;
  for (let j = -1; j < 11; j++)
    for (const [lx, off] of [
      [-5.5, 0],
      [8.7, 0.5],
    ]) {
      const d = (base + j + off) * LAMP_P - sc,
        on = T.lampNear(d) * 300;
      if (on < 1) continue;
      T.place(lx, 10.4, d, bd);
      const l = T.ledNear(d);
      li.push({
        x: bd.x,
        y: bd.y,
        z: bd.z,
        k: 1,
        r: on * lerp(1, 0.68, l),
        g: on * lerp(0.55, 0.83, l),
        b: on * lerp(0.205, 0.92, l),
        d: Math.abs(d),
      });
    }
  for (const o of tr.cars) {
    const d = o.s - sc;
    if (o.state === 'off' || o.dir > 0 || d < -5 || d > 330) continue;
    T.place(o.x, 0.7, d - o.L / 2, bd);
    li.push({ x: bd.x, y: bd.y, z: bd.z, k: 2, r: 210, g: 190, b: 150, d: d + 26 });
  }
  const po = k.cop.draw(sc, li, bd, G.t, tr),
    S1 = sh.uShot.value;
  S1.w = 0;
  k.spots.begin();
  roadside(G, li);
  // шар дорожников и навес заправки
  {
    const wl = k.works.draw(sc, li, bd),
      gs = T.nearGas(sc + 250, 600),
      gd = gs ? gs - sc : 1e9;
    sh.uGas.value.set(25.5, -gd, 26, gs ? 1 : 0);
    if (gs)
      for (const z of [-8, 0, 8]) {
        const d = gd + z;
        if (d < -40) continue;
        T.place(25.5, 4.4, d, bd);
        li.push({ x: bd.x, y: bd.y, z: bd.z, k: 0, r: 250, g: 245, b: 225, d: Math.abs(d) + 14 });
      }
    if (gs) {
      const q = 1700 * sat((640 - gd) / 120);
      k.spots.add(T, 25, 4.1, gd, q, q * 0.97, q * 0.9, 7.7);
    }
    if (wl) k.spots.add(T, wl.x, wl.y, wl.d, wl.w * 46 * wl.c[0], wl.w * 46 * wl.c[1], wl.w * 46 * wl.c[2], 3);
  }
  if (po && po.r + po.b > 0 && Math.abs(po.d) < 90) {
    const q = 193 * sat((90 - Math.abs(po.d)) / 25);
    k.spots.add(
      T,
      po.x,
      po.y,
      po.d,
      q * (po.r + 0.05 * po.b),
      q * (0.02 * po.r + 0.17 * po.b),
      q * (0.012 * po.r + 1.15 * po.b),
      2.6,
    );
  }
  k.spots.end();
  li.sort((x, y) => x.d - y.d);
  storm(G, ds, rain, po);
  return po;
}
/** Молния, вспышка камеры и фары свидетеля */
function storm(G, ds, rain, po) {
  const k = G.kit,
    T = k.track,
    sh = k.shared,
    li = k.pipe.lights,
    bd = G.bd,
    S1 = sh.uShot.value,
    S2 = sh.uShotC.value,
    eye = G.eye;
  G.ltT -= ds;
  const wild = sat((G.rain - 1.05) / 0.45); // в ливень и бурю бьёт чаще и ближе
  if (G.ltT < 0 || G.ltT > 60 - 46 * wild) {
    G.ltT = lerp(24 + Math.random() * 36, 4 + Math.random() * 10, wild);
    G.bolt = { a: Math.random() * 6.28, r: Math.random() * 9, near: wild * Math.random() ** 1.5 };
  }
  const near = G.bolt.near,
    // два удара подряд, без частого мигания: оно вредно для глаз
    b1 = 0.6 - G.ltT,
    b2 = b1 - 0.17,
    hit = b1 > 0 ? Math.exp(-b1 * 17) + (b2 > 0 ? 0.7 * Math.exp(-b2 * 11) : 0) : 0,
    lt = rain > 0.3 ? hit * (0.05 + 0.13 * near) : 0;
  // разряд виден там, куда смотрит камера: молния за спиной — просто вспышка
  if (lt > 0 && !G.thn) {
    dir.set(0, 0, -1).applyQuaternion(G.q);
    G.bolt.a = Math.atan2(dir.x, -dir.z) + (Math.random() - 0.5) * 1.9;
  }
  sh.uBolt.value.set(G.bolt.a, G.bolt.r, wild > 0.05 && rain > 0.3 ? hit * (0.25 + 0.6 * near) : 0, 0);
  G.shotT = Math.max(0, (G.shotT || 0) - ds);
  const sq = 0.36 - G.shotT,
    sI = G.shotT > 0 ? Math.exp(-sq * 40) + (sq > 0.13 ? 0.85 * Math.exp(-(sq - 0.13) * 34) : 0) : 0,
    sD = G.camS - G.car.s,
    pn = po && Math.abs(po.d) < 45,
    blue = pn && po.r + po.b > 0;
  if (sI > 0.01) {
    S1.set(G.shotX + 0.36, 6.42, -sD, sI * 60);
    S2.set(0.84, 0.92, 1, 9);
    T.place(G.shotX + 0.36, 6.42, sD, bd);
    li.unshift({
      x: bd.x,
      y: bd.y,
      z: bd.z,
      k: 0,
      r: 5200 * sI,
      g: 5700 * sI,
      b: 6200 * sI,
      d: 0,
    });
  }
  if (G.wit > 0 && !G.dbg && !blue) {
    T.locate(eye, bd);
    S1.set(bd.x + 0.7, Math.max(0.6, bd.y - 0.5), bd.z, G.wit * (pn ? 3.2 : 9) * (G.witK ?? 1));
    S2.set(0.84, 0.92, 1, 9);
  }
  if (pn && G.wit > 0) sh.uFill.value *= 0.5;
  sh.uFlash.value = lt + 0.05 * sI;
  if (lt > 0.03 && !G.thn) {
    G.thn = true;
    G.emit('thunder', near);
  }
  if (G.ltT > 1) G.thn = false;
}

/** Свет сзади: фары идущей следом машины и маячок патруля заливают салон через заднее стекло */
export function behind(G, ds, all, po, lit) {
  const c = G.car,
    tr = G.tr,
    sc = c.s,
    R = (G.rl ??= { x: 0, y: 1, z: 9, w: 0, r: 1, g: 1, b: 1, o: null, k: 0 }),
    dk = 0.3 + 0.7 * lit;
  let bo = null,
    bw = 0; // в темноте камера раскрыта шире: тот же свет не должен выжигать салон
  for (const o of all) {
    if (o.state !== 'drive') continue;
    const d = sc - o.s - o.L / 2 - 2.3;
    if (d < 0.3 || d > 60) continue;
    const q =
      ((flash(o, tr) ? 420 * dk : o.big ? 42 : tall(o) ? 30 : 15) *
        Math.exp(-((Math.abs(o.x - c.x) / (1.3 + 0.34 * d)) ** 2))) /
      (d * d + 26);
    if (q > bw) {
      bw = q;
      bo = o;
    }
  }
  if (bo !== R.o && R.w > 0.01) bw = 0;
  else R.o = bo;
  R.w = damp(R.w, bw, 26, ds);
  if (bo && bo === R.o) {
    R.x = bo.x;
    R.y = bo.big ? 1.15 : tall(bo) ? 0.95 : 0.72;
    R.z = sc - bo.s - bo.L / 2;
  }
  R.r = 1;
  R.g = 0.93;
  R.b = 0.82;
  R.k = 0;
  const pd = po ? Math.hypot(po.d, po.x - c.x) : 99;
  if (pd < 70) {
    const e = (360 * dk) / (pd * pd + 26),
      h = R.o === po.o ? R.w : 0;
    if (po.r + po.b > 0 || h > 0) {
      R.x = po.x;
      R.y = 1.45;
      R.z = -po.d;
      R.r = h + e * (po.r * 1.25 + 0.06 * po.b);
      R.g = h * 0.93 + e * (0.02 * po.r + 0.26 * po.b);
      R.b = h * 0.82 + e * (0.015 * po.r + 1.7 * po.b);
      R.k = 1;
    }
  }
  return R;
}

/** Блики в зеркалах: пара фар у каждой машины сзади, вспышки маячка */
export function glints(G, all, po, cabin) {
  const f = G.kit.flare,
    tr = G.tr,
    sc = G.car.s;
  f.begin();
  if (cabin) {
    for (const o of all) {
      const d = sc - o.s - o.L / 2;
      if (o.state !== 'drive' || d < 1.5 || d > 150 || f.n > 20) continue;
      const hi = flash(o, tr),
        I = (hi ? 26 : 7.5) / (1 + d / 60),
        h = o.big ? 1.02 : tall(o) ? 0.84 : 0.66,
        cy = Math.cos(o.yaw),
        sy = Math.sin(o.yaw),
        z = -(o.s + (o.L / 2) * cy - sc) - 0.05,
        S = (hi ? 1.5 : 1) * (0.45 + 9 / (d + 12));
      for (const e of [-1, 1]) f.add(o.x + (o.L / 2) * sy + e * o.W * 0.36, h, z, S, I, I * 0.93, I * 0.8);
    }
    if (po && po.d < -0.5 && po.r + po.b > 0) {
      const S = 1.1 + 12 / (12 - po.d),
        I = 30;
      f.add(
        po.x - 0.28,
        po.y - 0.22,
        -po.d - 1.0,
        S * 1.25,
        I * (po.r + 0.03 * po.b),
        I * (0.03 * po.r + 0.16 * po.b),
        I * (0.02 * po.r + 1.3 * po.b),
      );
    }
  }
  f.end();
}
