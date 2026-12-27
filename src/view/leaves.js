// Что несёт ветер: листья и хвоя в горах и лесу. Сила — от порывов.
import { sat } from '../rng.js';

const R = Math.random,
  COLOR = [
    [0.62, 0.17, 0.05],
    [0.66, 0.34, 0.06],
    [0.4, 0.27, 0.08],
    [0.16, 0.2, 0.06],
  ];

export function leaves(G, ds) {
  if (ds <= 0) return;
  const k = G.kit,
    T = k.track,
    c = G.car,
    { x: wx, z: wz, gust } = G.wind,
    force = Math.hypot(wx, wz),
    wood = T.val('HILLS', c.s) * (1 - T.tunNear(0)); // в лесу и на КАД листья теперь настоящие: litter.js
  if (wood < 0.1 || force < 3) return;
  const ahead = G.face * Math.min(30, Math.abs(c.vS) * 0.8);
  for (let q = ds * 34 * wood * sat(force / 14) * (0.3 + 1.2 * gust) + R(); q >= 1; q--) {
    const [r, g, b] = COLOR[(R() * COLOR.length) | 0],
      s = c.s + ahead + (R() - 0.4) * 46,
      road = R() < 0.35; // часть листьев метёт по самому асфальту
    k.fx.add({
      kind: 3,
      x: c.x - Math.sign(wx || 1) * (2 + 11 * R()),
      y: road ? 0.05 + 0.3 * R() : 1 + 5 * R(),
      z: -s,
      vx: wx * (0.5 + 0.4 * R()),
      vy: road ? 0.4 : (R() - 0.6) * 1.6,
      vz: wz * (0.5 + 0.4 * R()),
      size: 0.025 + 0.035 * R(),
      life: 2 + 1.5 * R(),
      r,
      g,
      b,
      vr: (R() - 0.5) * 16,
      drag: 0.25,
      grav: road ? 1.4 : 0.7,
      floor: true,
    });
  }
}
