// Обстановка развилки: щиты над дорогой, остров с демпфером, портал и труба съезда.
import { FORK } from '../fork.js';
import { PLATE } from '../../draw/plates.js';
import { Build } from '../build.js';
import { V } from '../strip.js';

export const PIECE = 20; // длина одного звена трубы
const H = FORK.half,
  R = FORK.roof,
  OUT = H + 1.4, // наружная стена
  TOP = 6.5,
  STEEL = [0.3, 0.31, 0.33, 1],
  CONC = [0.27, 0.262, 0.245, 0],
  PANEL = [0.27, 0.262, 0.25, 11],
  TILE = [0.52, 0.49, 0.42, 6],
  DARK = [0.16, 0.15, 0.14, 0],
  LAMP = [1, 1, 1, 7],
  LED = [0.62, 0.86, 1, 36],
  AMBER = [0.62, 0.33, 0.1, 25];

/** Грани по цепочке точек [x, y, цвет] от z0 до z1. Обход слева вверх и направо вниз: лицом внутрь */
function skin(b, pts, z0, z1) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [x0, y0, c] = pts[i],
      [x1, y1] = pts[i + 1];
    b.quad([x0, y0, z0], [x0, y0, z1], [x1, y1, z1], [x1, y1, z0], c);
  }
  return b;
}

export function fork(W) {
  // звено: стены с плиткой, потолок, два ряда ламп, снаружи — подпорная стена с огнями и крыша под дёрном
  const t = skin(
    new Build(),
    [
      [-H, 0, CONC],
      [-H, 0.95, TILE],
      [-H, 5.05, DARK],
      [0.7 - H, R, DARK],
      [H - 0.7, R, DARK],
      [H, 5.05, TILE],
      [H, 0.95, CONC],
      [H, 0],
    ],
    0,
    -PIECE,
  );
  for (const x of [-1.8, 1.8])
    t.quad([x - 0.15, 5.62, -PIECE], [x + 0.15, 5.62, -PIECE], [x + 0.15, 5.62, 0], [x - 0.15, 5.62, 0], LAMP);
  // короба с кабелями под потолком и полоса катафотов у пола
  t.box(-H + 0.35, 5.0, -PIECE / 2, 0.36, 0.1, PIECE, DARK).box(H - 0.35, 5.0, -PIECE / 2, 0.36, 0.1, PIECE, DARK);
  for (let z = -2.5; z > -PIECE; z -= 5)
    for (const q of [-1, 1]) t.box(q * (H - 0.03), 0.72, z, 0.04, 0.07, 0.12, [1, 0.62, 0.2, 5]);
  t.quad([-OUT, -0.6, -PIECE], [-OUT, -0.6, 0], [-OUT, TOP, 0], [-OUT, TOP, -PIECE], PANEL)
    .quad([-OUT, TOP, 0], [OUT, TOP, 0], [OUT, TOP, -PIECE], [-OUT, TOP, -PIECE], [0.04, 0.04, 0.03, 10])
    .box(-OUT + 0.12, TOP + 0.35, -PIECE / 2, 0.3, 0.75, PIECE, CONC)
    .box(-OUT - 0.02, 0.42, -PIECE / 2, 0.34, 0.84, PIECE, CONC)
    .box(-OUT - 0.05, 3.4, -PIECE / 2, 0.12, 0.09, 0.62, AMBER)
    .box(-OUT - 0.05, 3.5, -PIECE / 2, 0.18, 0.05, 0.72, STEEL);
  W.decor('tube', t, 3, 420, 60);

  // торец трубы: с главной дороги её конец виден в зеркалах, а изнутри он должен казаться выездом в темноту
  W.decor(
    'cap',
    new Build().box(0, TOP / 2 + 0.1, -0.2, OUT * 2, TOP + 0.9, 0.4, PANEL, { col: [0, 0, 0, 0] }),
    1,
    420,
    360,
  );

  // портал: рама с проёмом, светящийся кант, стрелки над рядами
  const p = new Build(),
    X = OUT + 4.6,
    Y = 7.7;
  p.box(-(H + OUT) / 2, Y / 2 - 0.3, -0.6, OUT - H, Y + 0.6, 1.2, PANEL)
    .box((H + X) / 2, Y / 2 - 0.3, -0.6, X - H, Y + 0.6, 1.2, PANEL)
    .box(0, (R + Y) / 2, -0.6, H * 2, Y - R, 1.2, PANEL)
    .box((X - OUT) / 2, Y + 0.09, -0.52, X + OUT + 0.3, 0.2, 1.5, CONC);
  for (const q of [-1, 1]) p.box(q * (H + 0.16), R / 2 + 0.1, 0.03, 0.09, R + 0.2, 0.06, LED);
  p.box(0, R + 0.2, 0.03, H * 2 + 0.41, 0.09, 0.06, LED);
  for (const x of [-1.8, 1.8]) p.box(x, 6.72, 0.12, 0.92, 0.92, 0.2, [0.02, 0.02, 0.02, 11], { col: [0, 0, 0, 12] });
  W.decor('portal', p, 2, 520, 340);

  // остров: полосатый демпфер, над ним знак «объезд с обеих сторон» и мигающий огонь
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
  for (const side of [0, 1])
    for (const name of ['touge', 'avenue', 'bridge', 'field']) {
      const b = new Build().box(0, 7.55, 0.16, 6.6, 3.3, 0.12, [0.1, 0.1, 0.11, 0], {
        col: [1, 1, 1, 29],
        uv: PLATE['way' + side + name],
      });
      for (const x of [-2.2, 0, 2.2]) b.box(x, 5.86, 0.62, 0.5, 0.05, 0.12, [0.9, 0.95, 1, 25]);
      W.decor('way' + side + name, b, 2, 900, 60);
    }
}
