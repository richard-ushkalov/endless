// Полосы вдоль дороги: поперечный профиль вытягивается на всю видимую длину. Точка профиля привязана к стене,
// краю асфальта или оси, поэтому одна полоса годится и для шоссе, и для серпантина. Здесь же холм над туннелем.
import * as THREE from 'three';

/** К чему привязана точка профиля по ширине */
export const TO = { AXIS: 0, WALL_L: 1, WALL_R: 2, EDGE_L: 3, EDGE_R: 4, MIX: 5, OPP: 6, BRIM_L: 7, BRIM_R: 8 };
export const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Линии поперёк дороги: [метры вперёд, шаг]. Шаг — степень двойки: линия стоит на метрах, кратных шагу, и не ползёт */
const LINES = (() => {
  const o = [];
  for (let d = -176; d < -64; d += 16) o.push([d, 16]);
  for (let d = -64; d < -32; d += 8) o.push([d, 8]);
  for (let d = -32; d < -12; d += 4) o.push([d, 4]);
  for (let d = -12; d < -4; d += 2) o.push([d, 2]);
  for (let d = -4; d < 40; d += 1) o.push([d, 1]);
  for (let d = 40; d < 110; d += 2) o.push([d, 2]);
  for (let d = 112; d < 260; d += 4) o.push([d, 4]);
  for (let d = 264; d < 480; d += 8) o.push([d, 8]);
  for (let d = 480; d <= 880; d += 16) o.push([d, 16]);
  return o;
})();

function mesh(n, put, dir, skip) {
  const at = { position: [], normal: [], col: [], uv: [], aS: [] },
    idx = [];
  for (const [d, st] of LINES) for (let k = 0; k < n; k++) put(at, k, d, st);
  for (let a = 0; a < LINES.length - 1; a++)
    for (let k = 0; k < n - 1; k++) {
      if (skip?.(k)) continue;
      const i = a * n + k;
      dir > 0 ? idx.push(i, i + 1, i + n, i + 1, i + n + 1, i + n) : idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
    }
  const g = new THREE.BufferGeometry(),
    size = { position: 3, normal: 3, col: 4, uv: 2, aS: 4 };
  for (const k in at) if (at[k].length) g.setAttribute(k, new THREE.Float32BufferAttribute(at[k], size[k]));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}

/**
 * Профиль — точки [x, y, [r, g, b, вид поверхности], к чему привязан x]. Между соседними точками — грань со своей
 * нормалью. sides — при каких сторонах дороги полоса есть (маска SIDE); где её нет, она уходит под землю.
 */
export function strip(points, { to = TO.AXIS, sides = 0, dir = 1, kerb = 0 } = {}) {
  const v = [];
  for (let k = 0; k < points.length - 1; k++) {
    const [x0, y0, c, w0 = to] = points[k],
      [x1, y1, , w1 = to] = points[k + 1],
      dx = x1 - x0,
      dy = y1 - y0,
      l = Math.hypot(dx, dy) || 1,
      n = [-dy / l, dx / l];
    v.push({ x: x0, y: y0, c, w: w0, n }, { x: x1, y: y1, c, w: w1, n, end: true });
  }
  return mesh(
    v.length,
    (at, k, d, st) => {
      const { x, y, c, w, n } = v[k];
      at.position.push(x, y, -d);
      at.normal.push(n[0], n[1], 0);
      at.col.push(...c);
      at.uv.push(0, 0);
      at.aS.push(w, sides, st, kerb);
    },
    dir,
    k => v[k].end,
  );
}
/** Полотно: точки без разрывов, вид поверхности решает шейдер */
export function sheet(points) {
  return mesh(
    points.length,
    (at, k, d, st) => {
      const [x, y, to, opp = 0, kerb = 0] = points[k];
      at.position.push(x, y, -d);
      at.normal.push(0, 1, 0);
      at.col.push(1, 1, 1, opp);
      at.uv.push(0, 0);
      at.aS.push(to, 0, st, kerb);
    },
    1,
  );
}
/** Земля по сторонам: высоты берутся из текстуры, здесь только номера столбцов */
export function relief(bands) {
  const n = bands;
  return [0, 1].map(side =>
    mesh(
      n,
      (at, k, d, st) => {
        at.position.push(side * n + (side ? k : n - 1 - k), 0, -d);
        at.normal.push(0, 1, 0);
        at.aS.push(side ? 1 : -1, k === 0 ? 1 : 0, st, 0);
      },
      1,
    ),
  );
}

export const sst = (a, b, x) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
// холм над туннелем: d — метры внутрь от портала, u — метры в сторону от наружной стены
export const HILL = (u, d) =>
  (7.9 + 2.4 * sst(0, 16, d) + 5.2 * sst(2, 34, u)) * sst(-44, 1, d) * (1 - sst(70, 210, u));
