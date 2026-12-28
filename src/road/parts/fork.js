// Обстановка развилки: щиты над дорогой и «нос» с полосатым демпфером, у которого дороги расходятся.
import { PLATE } from '../../draw/plates.js';
import { Build } from '../build.js';
import { V } from '../strip.js';

const STEEL = [0.3, 0.31, 0.33, 1];

export function fork(W) {
  // полосатый демпфер, над ним знак «объезд с обеих сторон» и мигающий огонь
  const n = new Build(),
    stripe = { col: [1, 1, 1, 29], uv: PLATE.stripe };
  n.box(0, 0.5, -1.7, 1.5, 1.0, 3.2, [0.42, 0.3, 0.02, 0], stripe)
    .box(0, 0.5, -0.02, 1.1, 0.96, 0.3, [0.42, 0.3, 0.02, 0], stripe)
    .tube(V(0, 0.9, -0.5), V(0, 2.9, -0.5), 0.05, 0.05, STEEL, 8)
    .box(0, 2.45, -0.44, 1.05, 1.05, 0.04, STEEL, { col: [1, 1, 1, 29], uv: PLATE.both })
    .box(0, 1.16, -0.35, 0.2, 0.26, 0.2, [1, 0.5, 0.06, 15]);
  W.decor('nose', n, 1, 420, 30);

  // рамы над дорогой и щиты на них
  const gantry = (x0, x1) => {
    const b = new Build();
    b.tube(V(x0, -0.4, 0), V(x0, 9.4, 0), 0.17, 0.14, STEEL).tube(V(x1, -0.4, 0), V(x1, 9.4, 0), 0.17, 0.14, STEEL);
    for (const y of [8.5, 9.3]) b.box((x0 + x1) / 2, y, 0, x1 - x0, 0.13, 0.13, STEEL);
    const m = Math.round((x1 - x0) / 1.45),
      w = (x1 - x0) / m;
    for (let i = 0; i < m; i++) b.tube(V(x0 + i * w, 8.5, 0), V(x0 + (i + 0.5) * w, 9.3, 0), 0.03, 0.03, STEEL, 5);
    return b;
  };
  W.decor('gantry', gantry(-8.95, 11.4), 1, 900, 60);
  W.decor('gantry2', gantry(-8.95, 21.6), 1, 900, 60);
}
