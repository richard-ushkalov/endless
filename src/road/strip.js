// Полосы вдоль дороги: поперечный профиль вытягивается на всю видимую длину. Здесь же холм над туннелем.
import * as THREE from 'three';

const zLines = (() => {
  const z = [150, 90, 60, 40, 28, 20, 14, 9, 5, 2];
  let q = 0,
    st = 1;
  while (q > -864) {
    z.push(q);
    st = Math.max(1, Math.min(14, -q * 0.045));
    q -= st;
  }
  z.push(-864);
  return z;
})();

export function strip(profile, dir = 1) {
  // profile: [x,y,nx,ny,r,g,b,kind]; грани между соседними точками
  const pos = [],
    nrm = [],
    col = [],
    idx = [];
  const n = profile.length;
  for (const z of zLines)
    for (const p of profile) {
      pos.push(p[0], p[1], z);
      nrm.push(p[2], p[3], 0);
      col.push(p[4], p[5], p[6], p[7]);
    }
  for (let a = 0; a < zLines.length - 1; a++)
    for (let k = 0; k < n - 1; k++) {
      if (profile[k][8]) continue;
      const i = a * n + k;
      dir > 0 ? idx.push(i, i + 1, i + n, i + 1, i + n + 1, i + n) : idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('col', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}
export const flat = pts => {
  const o = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k],
      b = pts[k + 1],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy) || 1,
      n = [-dy / l, dx / l],
      c = a[2];
    o.push([a[0], a[1], n[0], n[1], ...c], [b[0], b[1], n[0], n[1], ...c, 1]);
  }
  o[o.length - 1][8] = 1;
  return o;
};

export const V = (x, y, z) => new THREE.Vector3(x, y, z);
export const sst = (a, b, x) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
// холм над туннелем: d — метры внутрь от портала, u — метры в сторону от наружной стены
export const HILL = (u, d) =>
  (7.9 + 2.4 * sst(0, 16, d) + 5.2 * sst(2, 34, u)) * sst(-44, 1, d) * (1 - sst(70, 210, u));
