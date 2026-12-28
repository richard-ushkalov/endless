// Вода из-под колёс и пар из-под капота. У каждого колеса спрашиваем, сколько воды под ним: из лужи она вылетает каплями
// (water/splash.js), а мокрую плёнку на асфальте протектор дробит в пыль, и та висит за машиной облаком.
import * as THREE from 'three';
import { sat } from '../rng.js';

const a = new THREE.Vector3(),
  R = Math.random,
  FILM = 0.0012; // мельче этого — не лужа, а мокрый асфальт

export function spray(G, ds, all, dry, near) {
  const k = G.kit,
    c = G.car,
    sc = G.at;
  if (ds <= 0) return;
  let mist = 0;
  for (const o of all) {
    const d = o.s - sc;
    if ((o.state !== 'drive' && o.state !== 'loose') || d < -26 || d > 95) continue;
    const v = o.state === 'loose' ? Math.abs(o.body.vS) * 0.6 : o.v,
      deep = wheels(G, o, o.x, o.s, v, Math.abs(d), ds, dry);
    cloud(k, o, o.x, o.s, v, d < 45 ? 1 : 0.55, deep, G.rain * dry, ds);
    // хвост фуры впереди: чем ближе к ней и чем точнее за ней, тем гуще пыль в стекле
    const gap = d - o.L / 2 - c.L / 2;
    if (gap > -1 && gap < 60)
      mist +=
        (o.big ? 2.2 : 0.7) *
        sat((v - 11) / 22) *
        Math.exp(-Math.max(gap, 0) / 22 - ((o.x - c.x) / (1.7 + 0.03 * gap)) ** 2) *
        G.rain;
  }
  k.contact.mist = Math.min(2, mist * dry);
  if (!c.wreck) cloud(k, c, c.x, c.s, c.vS, near, wheels(G, c, c.x, c.s, c.vS, 0, ds, dry), G.rain * dry, ds);
  if (c.dmg > 55 || c.wreck) steam(G, k.fx, ds);
}
/** Четыре колеса по отдельности: у каждого своя глубина воды. Вернёт самую большую, м */
function wheels(G, o, X, S, v, far, ds, dry) {
  if (far > 60 || Math.abs(v) < 1.5 || dry < 0.05) return 0;
  const k = G.kit,
    thin = far < 24 ? 1 : 24 / far,
    way = o.dir < 0 ? -1 : 1,
    width = o.big ? 0.42 : 0.22,
    at =
      o === G.car
        ? o.wheels.map(w => [o.p.x + w.rx, -(o.p.z + w.rz), w.load > 0, w.rx > 0 ? 1 : -1, !w.front])
        : [0.3, -0.29].flatMap(e =>
            [-1, 1].map(sd => [X + sd * (o.big ? 1.02 : 0.76), S + way * e * o.L, true, sd, e < 0]),
          );
  let most = 0;
  for (const [x, s, on, sd, back] of at) {
    if (!on) continue;
    const deep = k.deep(x, s) * dry;
    most = Math.max(most, deep);
    if (deep > FILM) k.splash.wheel(x, s, sd, v * way, deep, width, back, ds, thin);
  }
  return most;
}
/** Водяная пыль за машиной: протектор поднимает её тем больше, чем быстрее едет и чем больше воды под ним */
function cloud(k, o, X, S, v, near, deep, wet, ds) {
  const big = o.big,
    lit = ((o.brk || 0) > 0.1 ? 0.75 : 0.16) * (big ? 0.8 : 1);
  for (
    let q =
      ds * 34 * (0.4 + 0.6 * wet) * sat(wet * 4) * sat((v - 11) / 26) * (big ? 1.5 : 0.85) * near * (0.8 + 160 * deep) +
      R();
    q >= 1;
    q--
  ) {
    const sd = R() < 0.5 ? -1 : 1,
      low = R() < 0.42;
    k.fx.add({
      kind: 4,
      x: X + sd * (big ? 1.05 : 0.72) + (R() - 0.5) * (low ? 0.3 : 0.8),
      y: low ? 0.14 + R() * 0.16 : 0.35 + R() * 0.4,
      z: -(S - o.L / 2 - 0.2 - R() * (low ? 0.9 : 1.6)),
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
