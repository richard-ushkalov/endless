// Лужи на CPU: та же формула, что рисует их в шейдере дороги, чтобы колесо попадало ровно в видимую воду.
import { sat, smooth } from '../rng.js';

export function makePuddles(tex) {
  const D = tex.image.data,
    N = 256;
  const g = (u, v) => {
    u = (u - Math.floor(u)) * N - 0.5;
    v = (v - Math.floor(v)) * N - 0.5;
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j,
      x0 = i & 255,
      x1 = (i + 1) & 255,
      y0 = (j & 255) * N,
      y1 = ((j + 1) & 255) * N;
    return (
      ((D[(y0 + x0) * 4 + 1] * (1 - a) + D[(y0 + x1) * 4 + 1] * a) * (1 - b) +
        (D[(y1 + x0) * 4 + 1] * (1 - a) + D[(y1 + x1) * 4 + 1] * a) * b) /
      255
    );
  };
  return (x, s) => {
    const X = x < -8.95 ? -17.9 - x : x;
    if (X > 10.4) return 0;
    s = ((s % 4096) + 4096) % 4096;
    const xl = ((((X + 7.2) % 3.6) + 3.6) % 3.6) - 1.8,
      tr = X > -7.2 && X < 7.2 ? Math.exp(-(((Math.abs(xl) - 0.8) / 0.27) ** 2)) : 0;
    return smooth(
      0.5,
      0.7,
      g(x / 64 + 0.37 + s / 512, s / 64 + 0.37) * 0.8 +
        (g(x / 96 + 0.13, s / 409.6) - 0.5) * 0.62 +
        tr * 0.13 +
        (g(x / 8, s / 8) - 0.5) * 0.3 +
        smooth(6.9, 9.6, X) * 0.12 -
        0.12,
    );
  };
}
