// Фары всех машин рядом: где стоят лампы, куда светят и насколько сильно. Список один на всё — на дорогу, обочину, лес,
// кузова, капли и дымку, поэтому свет выходит из ламп на модели, а не из середины бампера. Тени этих фар снимает
// draw/shade.js.
import * as THREE from 'three';
import { BEAMS } from '../draw/beam.js';

const m = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  FAR = 240,
  AHEAD = 12; // главное пятно света — в двенадцати метрах перед лампами

export function heads(G, all) {
  const { shared: sh, shade } = G.kit,
    sc = G.at,
    x0 = G.fly ? 0 : G.car.x,
    list = [];
  for (const o of all) {
    const v = o.view;
    if (Math.abs(o.s - sc) > FAR || o.dark || o.dim < 0.5 || !v?.mesh.visible) continue;
    const b = v.u.uBeams.value,
      br = v.u.uBroken.value,
      on = Math.max(b.x, b.y);
    if (on < 0.05 || (br.x > 0.95 && br.y > 0.95)) continue;
    const M = v.mesh.matrix.elements;
    a.set(0, v.lampY, 0.06 - v.L / 2);
    const dx = -M[8], // те же лампы в осях дороги: по ним ищем, кто стоит в свете
      dz = -M[10],
      flat = Math.hypot(dx, dz) || 1,
      rx = M[12] + M[8] * a.z + M[4] * a.y,
      rz = M[14] + M[10] * a.z + M[6] * a.y;
    m.multiplyMatrices(v.u.uFr.value, v.mesh.matrix);
    const e = m.elements,
      lie = Math.hypot(e[8], e[10]) || 1,
      px = rx + (dx / flat) * AHEAD - x0,
      pz = rz + (dz / flat) * AHEAD + AHEAD;
    a.applyMatrix4(m);
    list.push({
      v,
      x: a.x,
      y: a.y,
      z: a.z,
      fx: -e[8] / lie,
      fz: -e[10] / lie,
      tilt: -e[9] / lie,
      rx,
      rz,
      dx: dx / flat,
      dz: dz / flat,
      on,
      high: b.y,
      left: 1 - br.x,
      right: 1 - br.y,
      away: Math.hypot(rx - x0, rz),
      need: (on * (1 + b.y)) / (90 + px * px * 2 + pz * pz),
      cell: -1,
    });
  }
  list.sort((p, q) => q.need - p.need);
  list.length = Math.min(list.length, BEAMS);
  list.forEach((b, i) => {
    sh.uBmP.value[i].set(b.x, b.y, b.z, b.on);
    sh.uBmD.value[i].set(b.fx, b.fz, b.tilt, b.high);
    sh.uBmK.value[i].set(b.v.half, b.left, b.right, -1);
    sh.uBmC.value[i].copy(b.v.u.uTone.value);
  });
  sh.uBmN.value = list.length;
  shade.beams = list;
  shade.wood = G.kit.track.val('wood', sc) > 0.75;
  return list;
}
