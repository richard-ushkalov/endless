// Кто сидит в машинах: водители и пассажиры. Крутят руль, поглядывают в зеркала и на того, кто проносится рядом,
// при ударе их бросает на ремни. На ход заезда они не влияют.
import * as THREE from 'three';
import { clamp, damp, hash, sat } from '../rng.js';
import { CHASE, WITNESS } from '../view/camera.js';
import { drive } from './pose.js';
import { KIT, look } from './crowd.js';

const m = new THREE.Matrix4(),
  SEE = 42, // дальше за мокрыми стёклами никого не видно
  RATIO = 13; // на сколько оборотов колёс приходится оборот руля
/** Игрок: капюшон и тёмная куртка */
const HERO = {
  ...look(7, 'drive'),
  woman: false,
  face: 1,
  k: 1.03,
  kit: (1 << KIT.JACKET) | (1 << KIT.HOOD),
  top: [0.2, 0.2, 0.22],
  low: [0.3, 0.3, 0.32],
  dim: 0.45,
};
const COP = { ...look(3, 'cop'), kit: (1 << KIT.JACKET) | (1 << KIT.HAIR_B), dim: 0.4 };

/** Экипаж машины с номером seed: один и тот же, сколько её ни встречай */
function crew(view, unit) {
  const s = view.seed,
    all = [{ who: unit ? { ...COP, face: (hash(s, 71) * 3) | 0 } : { ...look(s, 'drive'), dim: 0.4 }, yaw: 0, nod: 0 }];
  if (hash(s, 72) < (unit ? 0.7 : view.taxi ? 0.5 : 0.3))
    all.push({
      who: unit ? { ...COP, face: (hash(s, 73) * 3) | 0 } : { ...look(s + 991, 'drive'), dim: 0.4 },
      yaw: 0,
      nod: 0,
    });
  return { seed: s, unit: !!unit, type: view.type, all, sx: 0, sz: 0, vx: 0, vz: 0 };
}

const opt = { wheel: 0, look: 0, nod: 0, x: 0, z: 0, hands: true };

function seated(G, view, C, d, dist, ds, { wheel, ax, ay, yaw = null, hit = 0, k = 1 }) {
  const { crowd } = G.kit,
    me = view.meta,
    n = Math.min(ds, 0.05);
  // тело качается на сиденье: пружина с трением
  for (const [p, v, a] of [
    ['sx', 'vx', clamp(-ay / 9.8, -1.6, 1.6)],
    ['sz', 'vz', clamp(-ax / 9.8, -1.2, 1.6) + hit * 2.4],
  ]) {
    C[v] += ((a * 0.55 - C[p]) * 70 - C[v] * 9) * n;
    C[p] = clamp(C[p] + C[v] * n, -0.9, 1.3);
  }
  m.copy(view.mesh.matrix);
  m.elements[14] += d;
  C.all.forEach((q, i) => {
    const pose = crowd.pose(q.who),
      t = G.t * 0.21 + hash(C.seed, 74, i) * 60,
      idle = Math.sin(t) > 0.93 ? -0.75 : Math.sin(t * 1.31 + 2) > 0.95 ? 0.5 : 0.06 * Math.sin(t * 5); // взгляд в зеркала
    q.yaw = damp(q.yaw, yaw === null ? idle : yaw, 7, ds);
    const s = me.seat;
    Object.assign(opt, {
      wheel: wheel * RATIO,
      look: clamp(q.yaw, -1.5, 1.5),
      nod: hit * 0.8,
      x: C.sx,
      z: C.sz,
      hands: hit < 0.3,
    });
    q.who.v = view.u.uSpeed.value;
    drive(pose, i ? [-s[0], s[1], s[2]] : s, i ? null : me.rim, opt);
    crowd.put(q.who, pose, m, d, dist * k);
  });
}

/** Все, кого видно за стёклами */
export function drivers(G, all, ds, cam) {
  const sc = G.car.s,
    out = cam.mode === CHASE || cam.mode === WITNESS,
    H = G.hero;
  if (out && H.mesh.visible) {
    const c = G.car;
    H.crew ??= { seed: 7, all: [{ who: HERO, yaw: 0, nod: 0 }], sx: 0, sz: 0, vx: 0, vz: 0 };
    H.crew.hit = c.wreck ? Math.min(1, (H.crew.hit || 0) + ds * 9) : 0;
    const key = clamp(c.driver.steer * 1.6 + (G.inp.back ? 2.4 : 0), -1.4, 1.4);
    seated(G, H, H.crew, -H.mesh.matrix.elements[14], 5, ds, {
      wheel: c.driver.steer,
      ax: c.ax,
      ay: c.ay,
      yaw: key,
      hit: H.crew.hit * (1 - 0.6 * sat((G.deadT || 0) - 0.6)),
    });
  }
  for (const o of all) {
    const v = o.view,
      d = o.s - sc,
      dist = Math.hypot(d, o.x - G.car.x);
    if (dist > SEE) break; // список идёт от ближних
    if (!v.mesh.visible || !v.meta.seat || (o.state === 'parked' && !o.unit) || (o.unit && o.out)) continue;
    if (!v.crew || v.crew.seed !== v.seed || v.crew.type !== v.type || v.crew.unit !== !!o.unit)
      v.crew = crew(v, o.unit);
    const b = o.state === 'loose' ? o.body : null,
      C = v.crew;
    C.hit = b ? Math.max((C.hit || 0) - ds * 1.4, sat((b.hitDv || 0) / 9)) : 0;
    // игрок летит рядом: головы поворачиваются за ним
    let yaw = null;
    if (dist < 13 && Math.abs(G.car.vS - (b ? b.vS : o.v)) > 6) {
      const psi = b ? b.psi : o.yaw;
      yaw = clamp(-Math.atan2(G.car.x - o.x, -d) - psi, -1.25, 1.25);
      if (d > 0) yaw = -Math.sign(o.x - G.car.x || 1) * 0.7; // нагоняет сзади — смотрят в боковое зеркало
    }
    seated(G, v, C, -v.mesh.matrix.elements[14], dist, ds, {
      wheel: b ? b.ctl.steer : v.u.uWh.value[0].y,
      ax: b ? b.ax : o.a,
      ay: b ? b.ay : 0,
      yaw,
      hit: C.hit,
    });
  }
}
