// Вода из-под колёс и пар из-под капота. Сколько воды стояло перед шиной, столько она и выбросит: объём струй берётся из
// глубины лужи, ширины колеса и скорости, а упавшая струя возвращается в расчёт воды (draw/flow.js).
import * as THREE from 'three';
import { KIND } from '../road/plan.js';
import { sat } from '../rng.js';
import { burst, plumes } from './plumes.js';

const a = new THREE.Vector3(),
  R = Math.random;

export function spray(G, ds, all, dry, near) {
  const k = G.kit,
    F = k.fx,
    c = G.car,
    sc = c.s,
    rate = ds * 34 * (0.4 + 0.6 * G.rain) * dry;
  if (ds <= 0) return;
  const soil = k.track.int('KIND', sc) === KIND.DIRT ? 0.9 : 0.34;
  for (const o of all) {
    const d = o.s - sc;
    if ((o.state !== 'drive' && o.state !== 'loose') || d < -26 || d > 95) continue;
    wheels(
      k,
      o,
      o.x,
      o.s,
      o.state === 'loose' ? Math.abs(o.body.vS) * 0.6 : o.v,
      o.L,
      o.big,
      d < 45 ? 1 : 0.55,
      rate,
      ds,
      dry,
      Math.abs(d),
    );
    // комья воды считаем только от тех, кто может нас достать
    if (d > -4 && d < 34 && Math.abs(o.x - c.x) < 7.5) lumps(G, o, ds, dry, soil);
  }
  if (!c.wreck) wheels(k, c, c.x, c.s, c.vS, c.L, false, near, rate, ds, dry, 0);
  plumes(G, ds);
  if (c.dmg > 55 || c.wreck) steam(G, F, ds);
}
/** Каждое колесо проверяет лужу под собой; переднее бьёт в неё сильнее заднего */
function lumps(G, o, ds, dry, soil) {
  const v = o.state === 'loose' ? Math.abs(o.body.vS) : o.v,
    h = o.big ? 1.35 : 1,
    half = o.big ? 1.05 : 0.78;
  if (v < 9 || dry < 0.2) return;
  for (const e of [0.32, -0.3])
    for (const sd of [-1, 1]) {
      const x = o.x + sd * half,
        s = o.s + (o.dir < 0 ? -e : e) * o.L,
        p = G.kit.pud(x, s) * dry;
      if (p > 0.42 && R() < ds * 22 * p * (e > 0 ? 1 : 0.6))
        burst(G, x + sd * 0.25, s, sd, v * (o.dir < 0 ? -1 : 1), p, h, soil);
    }
}
function wheels(k, o, X, S, v, L, big, near, rate, ds, dry, ad) {
  const F = k.fx,
    zf = S + L * 0.3,
    wet = x => (v > 1.5 ? k.pud(x, zf) * dry : 0),
    pL = wet(X - 0.8),
    pR = wet(X + 0.8),
    pm = Math.max(pL, pR),
    h = big ? 1.35 : 1,
    far = ad < 28 ? 1 : 1.4,
    fast = sat(v / 20) ** 0.7;
  // литров в секунду из-под одного колеса: глубина на ширину шины на скорость
  const flow = (0.0008 + 0.0085 * pm) * (big ? 0.34 : 0.2) * v * 1000,
    many = Math.min(ad < 28 ? 300 : 70, flow * 9) * sat((v - 1.5) / 9);
  if (pm > 0.1 && near > 0.5)
    for (let j = ds * many + R(); j >= 1; j--) {
      // колесо въехало в лужу: струи и облако
      const sd = R() * (pL + pR) < pL ? -1 : 1,
        u = R(),
        w = R(),
        z = -(zf - R() * v * ds * 0.5);
      F.add(
        w < 0.72
          ? {
              kind: 5,
              x: X + sd * (big ? 1.24 : 0.95),
              y: 0.05 + 0.08 * u,
              z,
              vol: Math.min(0.0035, flow / Math.max(many, 1) / 1000 / 0.022), // метров глубины, когда упадёт
              vx: sd * (0.5 + 1.1 * u + 6.2 * u * u * fast) * h,
              vy: (0.5 + 0.5 * fast + 4.2 * w * (1 - 0.45 * u) * fast) * h,
              vz: -v * (0.35 + 0.45 * R()),
              size: 0.06 + 0.1 * u,
              grow: 1.1 + 1.5 * u,
              life: 0.28 + 0.4 * R(),
              a: (0.2 + 0.25 * pm) * far * (0.4 + 0.6 * fast),
              drag: 1.3,
              grav: 8.5,
            }
          : {
              kind: 4,
              x: X + sd * (big ? 1.4 : 1.1),
              y: 0.15 + 0.2 * u,
              z,
              vx: sd * (0.4 + 3.6 * u * fast) * h,
              vy: (0.3 + 2.0 * R() * fast) * h,
              vz: -v * (0.35 + 0.35 * R()),
              size: 0.25,
              grow: 2.3,
              life: 0.5 + 0.6 * R(),
              a: 0.1 * far * fast,
              drag: 1.5,
              grav: 2.4,
            },
      );
    }
  const lit = ((o.brk || 0) > 0.1 ? 0.75 : 0.16) * (big ? 0.8 : 1);
  for (let q = sat((v - 11) / 26) * rate * (big ? 1.5 : 0.85) * near * (0.8 + 1.3 * pm) + R(); q >= 1; q--) {
    // обычная водяная пыль за машиной
    const sd = R() < 0.5 ? -1 : 1,
      low = R() < 0.42;
    F.add({
      kind: 4,
      x: X + sd * (big ? 1.05 : 0.72) + (R() - 0.5) * (low ? 0.3 : 0.8),
      y: low ? 0.14 + R() * 0.16 : 0.35 + R() * 0.4,
      z: -(S - L / 2 - 0.2 - R() * (low ? 0.9 : 1.6)),
      vx: sd * 0.5 + (R() - 0.5) * 1.3,
      vy: low ? 0.5 + R() * 1.2 : 0.6 + R() * 0.9,
      vz: -v * (0.5 + 0.25 * R()),
      size: low ? (big ? 0.34 : 0.22) : big ? 0.75 : 0.48,
      grow: low ? 1.3 : big ? 2.5 : 1.7,
      life: low ? 0.35 + 0.35 * R() : 0.8 + R() * 0.9,
      a: (low ? 0.13 : 0.07) * (big ? 1.45 : 1) * (0.6 + 0.4 * R()),
      r: lit,
      g: lit * 0.05,
      b: lit * 0.03,
      vr: (R() - 0.5) * 0.8,
      drag: 1.15,
      grav: low ? 1.2 : 0.35,
    });
  }
}
function steam(G, F, ds) {
  const c = G.car,
    sc = c.s;
  for (let q = ds * (c.wreck ? 9 + 37 * sat(c.v.length() / 14) : (c.dmg - 50) * 0.8) + R(); q >= 1; q--) {
    a.set((R() - 0.5) * 0.9, 0.92, -1.75).applyMatrix4(G.hero.mesh.matrix);
    F.add({
      x: a.x,
      y: a.y,
      z: a.z - sc,
      vx: c.v.x * 0.5 + (R() - 0.5) * 0.9 - 0.35,
      vy: 1.0 + R() * 1.3,
      vz: c.v.z * 0.45,
      size: 0.1 + R() * 0.1,
      grow: 0.62 + R() * 0.5,
      life: 1.2 + R() * 1.6,
      a: 0.085 + 0.06 * R(),
      vr: R() - 0.5,
      drag: 1.1,
      grav: -0.4,
    });
  }
}
