// Плёночное зерно: круглые комочки разного размера, а не квадраты пикселей. Плитка считается один раз при запуске,
// каждый кадр её кладут в новое место и поворачивают.
import * as THREE from 'three';
import { Rng } from '../../rng.js';

const N = 512;
/** Размыть по кругу: два прохода гауссом по замкнутой плитке. Гаусс — единственное ядро, у которого два прохода дают круг */
function blur(a, sigma) {
  const r = Math.ceil(sigma * 3),
    k = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma))),
    sum = k.reduce((p, q) => p + q, 0),
    b = new Float32Array(N * N),
    c = new Float32Array(N * N);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += a[y * N + ((x + i + N) & (N - 1))] * k[i + r];
      b[y * N + x] = s / sum;
    }
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let s = 0;
      for (let i = -r; i <= r; i++) s += b[((y + i + N) & (N - 1)) * N + x] * k[i + r];
      c[y * N + x] = s / sum;
    }
  return c;
}
/** Комочки одного размера: из мелкого размытия вычтено крупное, остаётся узкая полоса размеров */
function clumps(r, size) {
  const w = Float32Array.from({ length: N * N }, () => r.next() + r.next() + r.next() - 1.5),
    a = blur(w, size),
    b = blur(w, size * 2.4);
  let v = 0;
  for (let i = 0; i < a.length; i++) v += (a[i] -= b[i]) ** 2;
  v = 1 / Math.sqrt(v / a.length);
  return a.map(x => x * v);
}
/** R — общий слой, G, B, A — свои у красного, зелёного и синего: слои плёнки не совпадают */
export function grain() {
  const r = new Rng(1895),
    d = new Uint8Array(N * N * 4);
  for (let c = 0; c < 4; c++) {
    const fine = clumps(r, 0.95),
      big = clumps(r, 1.75);
    for (let i = 0; i < N * N; i++)
      d[i * 4 + c] = Math.max(0, Math.min(255, 127.5 + 36 * (fine[i] * 0.8 + big[i] * 0.6)));
  }
  const t = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}
