// Чёрные таблички: белым написано, куда ведёт дорога. Над развилкой они висят на раме, по одной над каждой ветвью,
// а перед новым местом стоят у обочины на двух столбиках. Других надписей вдоль дороги нет.
import { PLACE, PLATE } from '../../draw/plates.js';
import { Build } from '../build.js';
import { V } from '../strip.js';

const STEEL = [0.2, 0.205, 0.21, 1],
  BACK = [0.012, 0.012, 0.013, 0],
  FACE = [3.4, 1, 1, 29]; // плёнка дороже обычной: название должно читаться раньше, чем до него доедешь

/** Табличка высотой h с центром в (x, y): название и, если просили, стрелка — слева от него или справа */
export function board(b, x, y, z, h, name, arrow = null, right = false) {
  const text = h * 0.8,
    wide = text * 4 * PLATE['to' + name].wide, // поле ровно по слову
    side = arrow === null ? 0 : h * 0.95,
    gap = h * 0.16,
    w = wide + side + gap * 2,
    x0 = x - w / 2,
    quad = (a, c, y0, y1, uv) =>
      b.quad([a, y0, z + 0.055], [c, y0, z + 0.055], [c, y1, z + 0.055], [a, y1, z + 0.055], FACE, uv);
  b.box(x, y, z, w, h, 0.09, BACK);
  const at = x0 + gap + (right ? 0 : side),
    [u0, v0, u1, v1] = PLATE['to' + name];
  quad(at, at + wide, y - text / 2, y + text / 2, [u0, v0, u0 + (u1 - u0) * PLATE['to' + name].wide, v1]);
  if (arrow !== null) {
    const a = right ? x0 + w - side : x0;
    quad(a, a + side, y - side / 2, y + side / 2, PLATE['arrow' + arrow]);
  }
  return w;
}

export function boards(W) {
  for (const name of Object.keys(PLACE)) {
    // над развилкой: 0 — главная дорога, 1 — та, что уходит вправо
    for (const side of [0, 1]) {
      const b = new Build(),
        w = board(b, 0, 7.7, 0.16, 1.5, name, side, side > 0);
      for (const x of [-w * 0.32, w * 0.32]) b.box(x, 8.2, 0.05, 0.07, 1.5, 0.1, STEEL);
      W.decor('way' + side + name, b, 2, 900, 60);
    }
    // у обочины, x — от левого края таблички
    const p = new Build(),
      w = board(new Build(), 0, 0, 0, 0.78, name);
    board(p, w / 2, 2.35, 0, 0.78, name);
    for (const x of [w * 0.18, w * 0.82]) p.tube(V(x, -0.6, -0.06), V(x, 2.6, -0.06), 0.035, 0.035, STEEL, 6);
    W.decor('soon' + name, p, 1, 420);
  }
}
