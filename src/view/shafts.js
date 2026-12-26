// У каких машин видны лучи фар: у встречных, у своей снаружи и у тех, кто рядом. Дальше сорока метров пара сливается в один.
import { sat } from '../rng.js';

/** @param out камера снаружи своей машины */
export function shafts(G, all, out, rain, fog) {
  const S = G.kit.shafts,
    sc = G.car.s,
    tn = G.kit.track.tunNear(0);
  S.begin((0.1 + 0.34 * rain + 28 * fog) * (1 - 0.6 * tn), 0.9 * rain * (1 - tn));
  const own = G.car.wreck ? 0 : G.lamps, // с погашенными фарами и лучей нет
    high = Math.max(G.flashT > 0 ? 1 : 0, G.far || 0);
  if (out && own + high > 0.05) beam(S, G.hero, G.hero.mesh.matrix.elements, own, high, 17, false);
  for (const o of all) {
    const d = o.s - sc;
    if (d > 130 || d < -60 || (o.state === 'parked' && o !== G.tr.guard && !o.unit) || o.dim < 0.5) continue;
    const u = o.view.u,
      low = u.uBeams.value.x;
    if (low < 0.05 || !o.view.mesh.visible) continue;
    const toward = Math.cos(o.yaw) * Math.sign(d || 1) < 0; // светит в нашу сторону
    if (!toward && Math.abs(d) > 60) continue;
    beam(
      S,
      o.view,
      o.view.mesh.matrix.elements,
      low * sat((130 - Math.abs(d)) / 30),
      u.uBeams.value.y,
      13,
      Math.abs(d) > 40,
    );
  }
  S.end();
}

function beam(S, view, M, low, high, len, far) {
  const u = view.u,
    br = u.uBroken.value,
    fx = -M[8],
    fy = -M[9],
    fz = -M[10],
    L = view.L / 2 - 0.12,
    tone = u.uTone.value,
    y = view.lampY,
    dy = fy - 0.022 + 0.02 * high,
    k = 0.16 * low + 0.24 * high;
  for (const e of far ? [0] : [-1, 1]) {
    const dark = far ? Math.min(br.x, br.y) : e < 0 ? br.x : br.y;
    if (dark > 0.5) continue;
    const x = e * view.half;
    S.add(
      M[0] * x + M[4] * y + M[8] * -L + M[12],
      M[1] * x + M[5] * y + M[9] * -L + M[13],
      M[2] * x + M[6] * y + M[10] * -L + M[14],
      fx,
      dy,
      fz,
      len * (1 + 0.8 * high),
      far ? 2.6 : 1.9,
      tone.x,
      tone.y,
      tone.z,
      k * (far ? 1.7 : 1),
    );
  }
}
