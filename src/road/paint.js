// Краска под колесом. Мазки те же, что печатает кисть, поэтому линию, которую видно, шина и чувствует: горячий пластик
// выступает над асфальтом на четыре с половиной миллиметра, а прорези шумовой полосы на девять в него уходят.
import { INK, Strokes } from './ink.js';
import { paintRoad } from './marking.js';

export const CELL = 8; // м дороги, которые красятся за раз
const COLUMN = 2, // м поперёк: по столбцам ищем быстрее
  TREAD = 0.1, // половина ширины пятна, которым шина стоит на дороге
  PRINT = 0.05, // и половина его длины
  BRIDGE = 0.6; // резина провисает в прорезь, но до дна не достаёт

const painted = new Set([INK.LINE, INK.BOX, INK.TIP]),
  list = new Strokes(64),
  soil = new Strokes(8),
  arts = new WeakMap();

/** Какая часть пятна шириной 2w, сдвинутого на u, стоит на полосе шириной 2r */
const share = (u, r, w) => Math.max(0, Math.min(Math.abs(u) + w, r) - Math.max(Math.abs(u) - w, -r)) / (2 * w);

/** Вся краска в клетке k дороги T: столбец поперёк → мазки в нём */
export function dry(T, k) {
  let art = arts.get(T);
  if (!art) arts.set(T, (art = paintRoad(T)));
  const a = k * CELL,
    out = new Map();
  art(list.clear(), a, a + CELL, 0, soil.clear());
  for (let i = 0; i < list.n; i++) {
    const [x, s, rx, rs, rot, kind, , amp, , , , wear] = list.a.subarray(i * 12, i * 12 + 12);
    if (!painted.has(kind)) continue;
    const c = Math.cos(rot),
      n = Math.sin(rot),
      wide = Math.abs(c) * rx + Math.abs(n) * rs + TREAD,
      q = { x, s: s + a, rx, rs, c, n, h: amp < 0 ? amp * BRIDGE : amp * (1 - 0.8 * wear), tip: kind === INK.TIP };
    for (let j = Math.floor((x - wide) / COLUMN); j <= Math.floor((x + wide) / COLUMN); j++) {
      const was = out.get(j);
      was ? was.push(q) : out.set(j, [q]);
    }
  }
  return out;
}
/** Высота краски под шиной, м */
export function under(cell, x, s) {
  const near = cell.get(Math.floor(x / COLUMN));
  if (!near) return 0;
  let up = 0,
    down = 0;
  for (const q of near) {
    const dx = x - q.x,
      ds = s - q.s,
      v = ds * q.c - dx * q.n;
    if (Math.abs(v) > q.rs + TREAD) continue;
    const h =
      q.h * share(dx * q.c + ds * q.n, q.tip ? (q.rx * (1 - v / q.rs)) / 2 : q.rx, TREAD) * share(v, q.rs, PRINT);
    if (h > up) up = h;
    else if (h < down) down = h;
  }
  return up + down;
}
