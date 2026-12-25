// Свет машин друг на друге: чьи фары и стоп-сигналы сейчас достают до соседа. У каждой машины четыре
// самых сильных источника, шейдер кладёт от них свет и двойной блик на мокрый лак.
import { sat } from '../rng.js';

const FAR = 70,
  SOURCES = 40,
  src = Array.from({ length: SOURCES }, () => ({ o: null, x: 0, y: 0, z: 0, fx: 0, fz: 0, half: 0, w: 0, red: 0 })),
  best = [0, 0, 0, 0],
  who = [null, null, null, null];

export function mutual(G, all) {
  let n = 0;
  const put = (v, red, w) => {
    if (n >= SOURCES || w < 0.5) return;
    const q = src[n++],
      M = v.mesh.matrix.elements,
      fx = v.u.uFwdX.value,
      fz = v.u.uFwdZ.value,
      k = (red ? -0.5 : 0.5) * v.L,
      br = v.u.uBroken.value,
      dark = red ? (br.z + br.w) / 2 : (br.x + br.y) / 2;
    q.o = v;
    q.x = M[12] + fx * k;
    q.y = M[13] + (red ? v.meta.tailY : v.lampY);
    q.z = M[14] + fz * k;
    q.fx = red ? -fx : fx;
    q.fz = red ? -fz : fz;
    q.half = red ? v.meta.tailX : v.half;
    q.w = w * (1 - dark);
    q.red = red;
  };
  const views = [G.hero];
  for (const o of all) if (o.view?.mesh.visible) views.push(o.view);
  for (const v of views) {
    const l = v.u.uLights.value,
      b = v.u.uBeams.value;
    if (v !== G.hero) put(v, 0, 330 * b.x + 900 * b.y); // свои фары шейдер считает сам, честным пучком
    put(v, 1, 3 * l.x + 30 * l.y);
  }
  for (const v of views) {
    const M = v.mesh.matrix.elements,
      x = M[12],
      z = M[14];
    best.fill(0);
    who.fill(null);
    for (let i = 0; i < n; i++) {
      const s = src[i];
      if (s.o === v) continue;
      // ближайшая к лампе точка соседа, а не его середина: машины стоят борт о борт
      const dx = x - s.x,
        dz = z - s.z,
        d = Math.max(0.5, Math.hypot(dx, dz) - v.L * 0.45);
      if (d > FAR) continue;
      const along = (dx * s.fx + dz * s.fz) / (Math.hypot(dx, dz) + 0.1);
      if (along < (s.red ? -0.1 : 0.3)) continue;
      const e = (s.w * (s.red ? 1 : sat((along - 0.3) * 2))) / (d * d + 3);
      if (e < 0.015 || e <= best[3]) continue;
      let k = 3;
      while (k > 0 && best[k - 1] < e) {
        best[k] = best[k - 1];
        who[k] = who[k - 1];
        k--;
      }
      best[k] = e;
      who[k] = s;
    }
    let m = 0;
    for (; m < 4 && who[m]; m++) {
      const s = who[m];
      v.u.uNearP.value[m].set(s.x, s.y, s.z, s.w);
      v.u.uNearD.value[m].set(s.fx, s.fz, s.half, s.red);
    }
    v.u.uNearN.value = m;
  }
}
