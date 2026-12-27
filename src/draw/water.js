// Лужи на CPU: та же формула, что рисует их в шейдере дороги, чтобы колесо попадало ровно в видимую воду.
import { smooth } from '../rng.js';
import { KIND } from '../road/plan.js';

export function makePuddles(tex, road) {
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
    if (x > 10 && road.paved(x, s)) {
      const m = ((s % 4096) + 4096) % 4096;
      if (s > 100) return 0.8 * smooth(0.5, 0.62, g(x / 16, m / 16)); // плиты заправки
      return smooth(
        0.5,
        0.7,
        g(x / 64 + 0.37 + m / 512, m / 64 + 0.37) * 0.8 +
          (g(x / 96 + 0.13, m / 409.6) - 0.5) * 0.62 +
          (g(x / 8, m / 8) - 0.5) * 0.3 -
          0.07,
      );
    }
    const kind = road.int('KIND', s),
      ox = road.val('OX', s),
      opp = x < road.val('BL', s) && x < ox,
      L0 = road.val('L0', s),
      lw = opp ? 3.6 : road.val('LW', s),
      u = opp ? ox - 1.4 - x : x - L0,
      e0 = opp ? 0 : road.val('EL', s) - L0,
      e1 = opp ? 14.4 : road.val('ER', s) - L0,
      a0 = opp ? -1.4 : road.val('AL', s) - L0,
      a1 = opp ? 17.8 : road.val('AR', s) - L0;
    const wet = road.val('WET', s);
    if (u > a1 - 0.2 || u < a0 + 0.1 || wet < 0.02) return 0;
    s = ((s % 4096) + 4096) % 4096;
    const xl = (((u % lw) + lw) % lw) - lw / 2,
      X = x + road.xoff,
      wide = g(X / 64 + 0.37 + s / 512, s / 64 + 0.37),
      fine = g(X / 8, s / 8) - 0.5;
    if (kind === KIND.DIRT) {
      const rut = Math.exp(-(((Math.abs(xl) - 0.82) / 0.36) ** 2));
      return wet * smooth(0.5, 0.66, rut * 0.42 + wide * 0.62 + fine * 0.3);
    }
    const tr = u > e0 && u < e1 ? Math.exp(-(((Math.abs(xl) - 0.8) / 0.27) ** 2)) : 0,
      edge = Math.min(u - a0, a1 - u);
    return (
      wet *
      smooth(
        0.5,
        0.7,
        wide * 0.8 +
          (g(X / 96 + 0.13, s / 409.6) - 0.5) * 0.62 +
          tr * 0.13 +
          fine * 0.3 +
          smooth(e1 - 0.3, e1 + 2.4, u) * 0.12 +
          (kind === KIND.OLD ? 0.1 * smooth(1.4, 0.4, edge) : kind === KIND.CITY ? 0.13 * smooth(1.3, 0.2, edge) : 0) -
          0.12,
      )
    );
  };
}
