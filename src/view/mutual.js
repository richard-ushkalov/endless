// Свет машин друг на друге. Белый: какие пучки из общего списка (heads.js) достают до соседа. Красный: чьи задние фонари
// стоят рядом. Шейдер кузова кладёт от них свет, тени и двойной блик на мокрый лак.
const FAR = 90,
  NEAR = 26, // дальше красный отсвет на чужом кузове уже не виден
  BEAMS = 3,
  REDS = 2,
  beams = Array(BEAMS).fill(-1),
  reds = Array(REDS).fill(null);

/** Вставить в короткий список лучших: top — веса по убыванию, who — чьи они */
const insert = (top, who, w, q) => {
  let k = top.length - 1;
  if (w <= top[k]) return;
  for (; k > 0 && top[k - 1] < w; k--) {
    top[k] = top[k - 1];
    who[k] = who[k - 1];
  }
  top[k] = w;
  who[k] = q;
};

export function mutual(G, all, list) {
  const views = [G.hero];
  for (const o of all) if (o.view?.mesh.visible) views.push(o.view);
  for (const v of views) {
    const M = v.mesh.matrix.elements,
      u = v.u,
      x = M[12],
      z = M[14],
      r = v.L * 0.5;
    // пучки: место лампы и её курс — в осях дороги, как и сама машина
    beams.fill(-1);
    const best = [0, 0, 0];
    list.forEach((b, i) => {
      if (b.v === v) return;
      const dx = x - b.rx,
        dz = z - b.rz,
        f = dx * b.dx + dz * b.dz,
        side = Math.abs(dz * b.dx - dx * b.dz);
      if (f < -r || f > FAR || side > 1.6 * Math.max(f, 0) + r + 1) return;
      insert(best, beams, (b.on * (1 + 2 * b.high)) / (4 + f * f + side * side * 4), i);
    });
    u.uNearB.value.set(...beams);
    reds.fill(null);
    const top = [0, 0];
    for (const q of views) {
      if (q === v) continue;
      const l = q.u.uLights.value,
        br = q.u.uBroken.value,
        w = (3 * l.x + 30 * l.y) * (1 - (br.z + br.w) / 2);
      if (w < 0.5) continue;
      const m = q.mesh.matrix.elements,
        bx = m[8],
        bz = m[10],
        px = m[12] + (bx * q.L) / 2,
        pz = m[14] + (bz * q.L) / 2,
        dx = x - px,
        dz = z - pz,
        d = Math.max(0.5, Math.hypot(dx, dz) - v.L * 0.45);
      if (d > NEAR || dx * bx + dz * bz < -r) continue;
      insert(top, reds, w / (d * d + 3), q);
    }
    let n = 0;
    for (; n < REDS && reds[n]; n++) {
      const q = reds[n],
        m = q.mesh.matrix.elements,
        l = q.u.uLights.value,
        br = q.u.uBroken.value;
      u.uNearP.value[n].set(
        m[12] + (m[8] * q.L) / 2,
        m[13] + q.meta.tailY,
        m[14] + (m[10] * q.L) / 2,
        (3 * l.x + 30 * l.y) * (1 - (br.z + br.w) / 2),
      );
      u.uNearD.value[n].set(m[8], m[10], q.meta.tailX, 0);
    }
    u.uNearN.value = n;
  }
}
