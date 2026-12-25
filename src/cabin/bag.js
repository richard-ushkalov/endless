// Подушки безопасности: одна форма для салона и для вида снаружи.
import * as THREE from 'three';
export const BAG = 14,
  BAGS = [
    // центр, радиусы (x, y, вдоль оси), наклон оси
    { c: [-0.37, 0.835, -0.15], r: [0.292, 0.28, 0.165], tilt: -0.4189 },
    { c: [0.365, 0.925, -0.475], r: [0.325, 0.215, 0.245], tilt: -0.1 },
  ];
export function bagGeo(mat, part, U = 144, W = 44) {
  // ось z — к сидящему
  const g = new THREE.SphereGeometry(1, U, W).rotateX(Math.PI / 2),
    p = g.attributes.position,
    n = p.count,
    ids = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i),
      a = Math.atan2(y, x),
      rim = Math.hypot(x, y);
    const k = 1 + 0.014 * Math.cos(a * 12) * rim ** 6 - 0.05 * Math.exp(-(((rim - 0.62) / 0.1) ** 2)) * (z > 0 ? 1 : 0);
    p.setXYZ(i, x * k, y * k, Math.sign(z) * Math.abs(z) ** 0.82 * (1 - 0.05 * Math.cos(a * 12) * rim ** 4));
    ids.set([mat, part, 255, 0], i * 4);
  }
  g.computeVertexNormals();
  g.setAttribute('ids', new THREE.BufferAttribute(ids, 4));
  return g;
}
const E = new THREE.Euler(),
  Q = new THREE.Quaternion(),
  P = new THREE.Vector3(),
  S = new THREE.Vector3(),
  ease = x => {
    x = Math.min(1, Math.max(0, x));
    return x * x * (3 - 2 * x);
  };
/** Газ выходит через клапаны: через полсекунды подушка уже висит тряпкой */
export const deflated = t => ease((t - 0.07) / 0.46);
export function bagMatrix(i, t, out, sn) {
  // t — секунды после срабатывания
  const b = BAGS[i],
    s = Math.max(0.02, ease(t / 0.035)) * (1 + 0.05 * Math.exp(-(((t - 0.045) / 0.02) ** 2))),
    k = deflated(t);
  S.set(b.r[0] * s * (1 - 0.16 * k), b.r[1] * s * (1 - 0.4 * k), b.r[2] * s * (1 - 0.74 * k));
  P.set(b.c[0], b.c[1] - 0.115 * k, b.c[2] - (1 - s) * 0.12 - 0.075 * k);
  out.compose(P, Q.setFromEuler(E.set(b.tilt, 0, 0)), S);
  sn?.set(1 / S.x ** 2, 1 / S.y ** 2, 1 / S.z ** 2).multiplyScalar(S.x * S.x);
  return out;
}
// снаружи подушки — часть модели, спрятанная до удара
export function addBags(geo, mat) {
  const M = new THREE.Matrix4(),
    add = BAGS.map((_, i) => bagGeo(mat, BAG, 48, 20).applyMatrix4(bagMatrix(i, 0.5, M))),
    n0 = geo.attributes.position.count,
    tot = n0 + add.reduce((a, g) => a + g.attributes.position.count, 0);
  const cat = (name, k, T) => {
    const a = new T(tot * k);
    a.set(geo.attributes[name].array);
    let o = n0 * k;
    for (const g of add) {
      a.set(g.attributes[name].array, o);
      o += g.attributes[name].array.length;
    }
    geo.setAttribute(name, new THREE.BufferAttribute(a, k));
  };
  cat('position', 3, Float32Array);
  cat('normal', 3, Float32Array);
  cat('uv', 2, Float32Array);
  cat('ids', 4, Uint8Array);
  const g0 = geo.groups[0],
    rest = geo.groups.slice(1),
    src = Array.from(geo.index.array),
    op = src.slice(0, g0.count),
    gl = src.slice(g0.count);
  let o = n0;
  for (const g of add) {
    for (const q of g.index.array) op.push(q + o);
    o += g.attributes.position.count;
  }
  geo.setIndex(new THREE.BufferAttribute(new (tot > 65535 ? Uint32Array : Uint16Array)(op.concat(gl)), 1));
  geo.clearGroups();
  geo.addGroup(0, op.length, 0);
  for (const g of rest) geo.addGroup(g.start - g0.count + op.length, g.count, g.materialIndex);
}
