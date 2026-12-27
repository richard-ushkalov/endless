// Фары всех машин рядом: где стоит каждая лампа, куда светит и насколько сильно. Список один на всё — на дымку, обочину
// и дорогу, поэтому свет выходит из ламп на модели, а не из середины бампера.
import * as THREE from 'three';
import { CARS_FAR, LAMPS_FAR } from '../draw/beam.js';

const m = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  f = new THREE.Vector3(),
  FAR = 240;

export function heads(G, all) {
  const k = G.kit,
    sh = k.shared,
    H = k.pipe.halo.u,
    sc = G.car.s;
  let n = 0,
    c = 0;
  for (const o of all) {
    const v = o.view,
      d = o.s - sc;
    if (Math.abs(d) > FAR || o.dark || o.dim < 0.5 || !v?.mesh.visible) continue;
    const b = v.u.uBeams.value,
      br = v.u.uBroken.value;
    if (b.x + b.y < 0.05) continue;
    m.multiplyMatrices(v.u.uFr.value, v.mesh.matrix);
    const e = m.elements,
      z = -v.L / 2 + 0.06,
      tone = v.u.uTone.value;
    f.set(-e[8], -e[9], -e[10]);
    const flat = Math.hypot(f.x, f.z) || 1,
      tilt = f.y / flat - 0.004;
    f.multiplyScalar(1 / flat);
    for (const side of [0, 1]) {
      const on = Math.max(b.x, b.y) * (1 - (side ? br.y : br.x));
      if (on < 0.05 || n >= LAMPS_FAR) continue;
      a.set((side ? 1 : -1) * v.half, v.lampY, z).applyMatrix4(m);
      H.uFarP.value[n].set(a.x, a.y, a.z, on);
      H.uFarD.value[n].set(f.x, f.z, tilt, b.y + side * 8);
      H.uFarC.value[n].set(tone.x, tone.y, tone.z);
      n++;
    }
    // обочину освещают те, кто впереди: встречные и попутные
    if (c < CARS_FAR && d > -6) {
      const on = Math.max(b.x, b.y) * (1 - (br.x + br.y) / 2);
      a.set(0, v.lampY, z).applyMatrix4(m);
      sh.uCarL.value[c].set(a.x, a.y, a.z, on);
      sh.uCarF.value[c].set(f.x, f.z, tilt, b.y);
      c++;
    }
  }
  H.uFarN.value = n;
  for (; c < CARS_FAR; c++) sh.uCarL.value[c].set(0, 0, 0, 0);
}
