// Свет, который ходит вместе с игрой: ореолы фонарей и фар, местный источник, молния, камеры ГИБДД,
// чужой свет в салоне и блики в зеркалах.
import * as THREE from 'three';
import { lerp, sat } from '../rng.js';
import { lampAt } from '../road/fork.js';
import { BLOCK, LAMP_P } from '../road/plan.js';
import { beat, main } from '../road/signal.js';
import { roadside } from './roadside.js';

const dir = new THREE.Vector3(),
  SIGNAL_C = [
    [40, 1.2, 0.6],
    [34, 15, 1],
    [2, 24, 13],
  ]; // красный, жёлтый, зелёный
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
    for (let f = 0; f < 2; f++) {
      const d = (base + j + f / 2) * LAMP_P - sc,
        on = T.lampNear(d) * 300,
        lx = lampAt(f, d, sh.uFork.value, sh.uDeck.value);
      if (on < 1 || lx === null) continue;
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
  const S1 = sh.uShot.value;
  S1.w = 0;
  k.spots.begin();
  const po = G.police.draw(G);
  roadside(G, li);
  // шар дорожников и навес заправки
  {
    const wl = k.works.draw(sc, li, bd),
      gs = T.nearGas(sc + 250, 600),
      gd = gs ? gs - sc : 1e9;
    if (gs)
      for (const z of [-8, 0, 8]) {
        const d = gd + z;
        if (d < -40) continue;
        T.place(25.5, 5.4, d, bd);
        li.push({ x: bd.x, y: bd.y, z: bd.z, k: 0, r: 250, g: 245, b: 225, d: Math.abs(d) + 14 });
      }
    if (gs) {
      const q = 1700 * sat((640 - gd) / 120);
      k.spots.add(T, 25, 5.1, gd, q, q * 0.97, q * 0.9, 7.7);
    }
    // плафон открытой машины и поворотники, которые отвечают брелоку
    if (G.start.outside) unlocked(G);
    if (wl) k.spots.add(T, wl.x, wl.y, wl.d, wl.w * 46 * wl.c[0], wl.w * 46 * wl.c[1], wl.w * 46 * wl.c[2], 3);
  }
  k.spots.end();
  li.sort((x, y) => x.d - y.d);
  storm(G, ds, rain, po);
  return po;
}
function unlocked(G) {
  const { spots, track: T } = G.kit,
    { x, s } = G.car,
    { dome, blink } = G.start;
  if (dome > 0.01) spots.add(T, x - 0.1, 1.18, 0.1, 3.4 * dome, 2.3 * dome, 1.35 * dome, 0.35);
  if (blink) for (const d of [2.1, -2.2]) spots.add(T, x - 0.95, 0.66, d, 9, 3.4, 0.12, 0.3);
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
    G.bolt = { a: Math.random() * 6.28, near: wild * Math.random() ** 1.5 };
    G.bolts.strike();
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
  const seen = wild > 0.05 && rain > 0.3 ? 0.25 + 0.6 * near : 0;
  sh.uBolt.value.set(G.bolt.a, 0, hit * seen, 0); // зарево в туче рисует небо
  G.bolts.draw(G.bolt.a, hit * seen * 90, b1 > 0 ? Math.exp(-b1 * 24) * seen * 34 : 0, k.pipe.focal);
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

/** Всё, что светит в окна салона, кроме фонарей: чужие фары и стопы, маячки, вывески, светофор */
export function near(G, all, lit) {
  const { x, s } = G.car,
    k = G.kit,
    T = k.track,
    tr = G.tr,
    I = k.cockpit.live,
    bd = G.bd,
    blink = Math.sin(tr.t * 9.4) > 0;
  const put = (px, y, ps, r, g, b, soft) => {
    T.place(px, y, ps - s, bd);
    I.put(bd.x, bd.y, bd.z, r, g, b, soft);
  };
  I.begin(k.cockpit.carInv.copy(k.cockpit.car).invert());
  for (const o of all) {
    const d = o.s - s;
    if (o.dark || o.dim < 0.5 || o.state === 'parked' || d < -60 || d > 130) continue;
    const yaw = o.state === 'loose' ? o.body.psi : o.yaw,
      fx = Math.sin(yaw),
      fs = Math.cos(yaw),
      h = o.big ? 1.15 : tall(o) ? 0.95 : 0.72;
    for (const e of [1, -1]) {
      const px = o.x + (e * fx * o.L) / 2,
        ps = o.s + (e * fs * o.L) / 2,
        along = e * ((x - px) * fx + (s - ps) * fs),
        side = Math.abs((x - px) * fs - (s - ps) * fx);
      if (along < 0.3) continue;
      if (e > 0) {
        // фары: пятно ближнего света расходится клином. В темноте камера раскрыта шире, моргание не должно выжечь салон
        const q =
          (flash(o, tr) ? 420 * (0.3 + 0.7 * lit) : o.big ? 42 : tall(o) ? 30 : 15) *
          Math.exp(-((side / (1.3 + 0.34 * along)) ** 2));
        if (q > 0.3) put(px, h, ps, q, q * 0.93, q * 0.82, 20);
      } else {
        const q = (o.brk ? 32 : 2.4) * (along / Math.hypot(along, side)),
          a = blink && (o.haz || o.bl) ? 14 : 0;
        put(px, h + 0.12, ps, q + a, q * 0.035 + a * 0.42, q * 0.02 + a * 0.03, 3);
      }
    }
  }
  const c = T.crossCell(Math.floor((s + 30) / BLOCK));
  if (c && c.s + 7 > s) put(2, 5.4, c.s + 7, ...SIGNAL_C[main(beat(c, tr.t))], 1);
  for (let i = 0; i < k.spots.n; i++) {
    const o = k.spots.list[i];
    if (o.w > 0) I.put(o.x, o.y, o.z, o.r, o.g, o.b, o.size);
  }
  I.end(0.018 * lit);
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
