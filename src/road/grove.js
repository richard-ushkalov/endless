// Что растёт вдоль дороги: клетка по 16 м, в ней список [порода, x, y, s, размер, наклон, случайное, поворот].
// Считается из номера трассы один раз; картинка и опавшие листья берут отсюда одно и то же.
import { hash, lerp, noise1, sat, smooth } from '../rng.js';

export const CELL = 16;
const TAU = Math.PI * 2;
/** Сколько вариантов у каждой породы */
export const KINDS = {
  pine: 3,
  spruce: 2,
  sapling: 2,
  birch: 2,
  arch: 2,
  maple: 2,
  linden: 2,
  oak: 1,
  rowan: 2,
  hazel: 2,
  fern: 2,
  turf: 3,
  reed: 2,
};
/**
 * Радиус ствола на высоте бампера, м, у дерева обычного размера: физика не выращивает сетку, ей хватает числа.
 * Сверяет их с сеткой test/physics.mjs
 */
export const TRUNK = {
  pine: [0.211, 0.206, 0.203],
  spruce: [0.228, 0.205],
  sapling: [0.022, 0.024],
  birch: [0.12, 0.097],
  arch: [0.038, 0.037],
  maple: [0.2, 0.193],
  linden: [0.177, 0.185],
  oak: [0.221],
};
const SAP = 100e6; // Па: на таком напряжении ломается живая древесина. В покое — вдвое раньше, но удар длится миг
/**
 * Ствол как препятствие. Толстый держит, тонкий гнётся и ломается: сила, при которой он уступает, растёт с кубом
 * толщины. snap — эта сила на высоте бампера, Н; give — на сколько ствол отклонится, прежде чем переломится, м
 */
export function trunk(e) {
  const r0 = TRUNK[e.base]?.[+e.kind.slice(e.base.length)];
  if (!r0) return null;
  const r = r0 * e.size;
  return { x: e.x, y: e.y, s: e.s, r, h: 9, snap: (SAP * Math.PI * r ** 3) / 4 / 0.55, give: 0.2 + 3 * r, tree: e };
}
/** Чьи листья падают */
export const LEAFY = { birch: 'birch', arch: 'birch', maple: 'maple', linden: 'linden', oak: 'oak', hazel: 'linden' };

const choose = (list, r) => {
  for (const [n, w] of list) if ((r -= w) < 0) return n;
  return list[0][0];
};
const MIX = {
  grove: [
    ['pine', 0.8],
    ['birch', 0.12],
    ['spruce', 0.08],
  ],
  alley: [
    ['birch', 0.3],
    ['oak', 0.25],
    ['maple', 0.25],
    ['pine', 0.2],
  ],
  hw: [
    ['pine', 0.34],
    ['spruce', 0.27],
    ['birch', 0.27],
    ['oak', 0.12],
  ],
};

export function plants(t, k) {
  return t.once('wood', k, () => {
    const base = kind => (kind === 'turf' ? 0.3 : kind === 'arch' ? 5 : 1.6),
      o = [],
      a = k * CELL,
      seen = [];
    let n = 0;
    const h = (i, j = 0) => hash(t.seed, 9100 + i, k * 512 + j),
      put = (kind, x, s, size, { lean = 0, rot, sink = 0.05, far = 0 } = {}) => {
        const r = h(1, ++n);
        if (!clear(x, s, base(kind))) return;
        o.push({
          kind: kind + ((r * KINDS[kind]) | 0),
          base: kind,
          x,
          y: t.ground(x, s) - sink,
          s,
          size,
          lean,
          r: h(2, n),
          rot: rot ?? h(3, n) * TAU,
          far,
        });
      },
      // у перекрёстка лес расступается: сама боковая дорога и обзор на неё
      clear = (x, s, r) => !t.join || Math.abs(s - t.join.s) > (Math.abs(x) > 15 ? 15.5 : 4.4 + r),
      free = (x, s, d) => {
        if (!clear(x, s, d)) return false;
        for (const q of seen) if (Math.hypot(q[0] - x, q[1] - s) < d) return false;
        seen.push([x, s]);
        return true;
      };
    for (const side of [-1, 1]) {
      const sd = side > 0 ? 0 : 200,
        rot0 = side > 0 ? Math.PI : 0, // +x растения смотрит на дорогу
        edge = s => (side > 0 ? t.val('BR', s) : -t.val('BL', s));
      const type = t.on(a + 8).type,
        old = type === 'grove' || type === 'alley';
      if (!old && type !== 'hw') continue;
      if (!old) {
        // КАД: лес стоит за отбойником и канавой, слева — за встречным полотном
        for (let j = 0; j < 26; j++) {
          const s = a + h(10, sd + j) * CELL,
            row = j % 4,
            dens = t.at(s, 'wood') * (0.75 + 0.5 * noise1(s / 60, t.seed + 77));
          if (h(11, sd + j) > dens || t.tunnelAt(s) || t.inTunnel(s) > -40 || t.nearBridge(s, 11)) continue;
          const ox = t.val('OX', s),
            e = side > 0 ? edge(s) : ox > t.val('BL', s) - 40 ? -ox + 19.8 : edge(s),
            x = side * (e + 4.2 + row * 4.6 + h(12, sd + j) * 4);
          if (side > 0 && t.inYard(x, s) > -3) continue;
          if (t.avoid?.(x, s, 6) || !free(x, s, 2.6)) continue;
          // мимо них едут на полной скорости и за отбойником: хватает второй, лёгкой сетки
          put(choose(MIX.hw, h(13, sd + j)), x, s, lerp(0.75, 1.15, h(14, sd + j)), { far: 1 });
        }
        for (let j = 0; j < 90; j++) {
          const s = a + h(20, sd + j) * CELL,
            ox = t.val('OX', s);
          if (h(21, sd + j) > 0.35 + 0.7 * t.at(s, 'wood') || t.tunnelAt(s) || t.nearBridge(s, 8)) continue;
          const e = side > 0 ? edge(s) : ox > t.val('BL', s) - 40 ? -ox + 19.8 : edge(s),
            x = side * (e + 0.35 + 4.6 * h(22, sd + j) ** 1.4);
          if (side > 0 && t.inYard(x, s) > -0.4) continue;
          if (t.avoid?.(x, s, 4)) continue;
          const u = h(23, sd + j);
          if (u < 0.72) put('turf', x, s, lerp(0.8, 1.7, h(24, sd + j)));
          else if (u < 0.9) put('reed', x, s, lerp(0.7, 1.1, h(24, sd + j)));
          else if (Math.abs(x) > e + 2) put(u < 0.96 ? 'hazel' : 'rowan', x, s, lerp(0.7, 1.2, h(24, sd + j)));
        }
        continue;
      }
      if (type === 'alley') {
        // аллея: старые липы и клёны через семь метров, кроны сходятся над дорогой
        for (let i = Math.ceil(a / 7); i * 7 < a + CELL; i++) {
          const s = i * 7 + (side > 0 ? 0 : 2.2),
            kind = noise1(i / 9 + side * 0.2, t.seed + 5) > -0.15 ? 'maple' : 'linden';
          if (hash(t.seed, 9201, i * 2 + (side > 0)) < 0.07) continue; // одно выпало
          const x = side * (edge(s) + 1.75 + 0.25 * hash(t.seed, 9202, i));
          seen.push([x, s]);
          put(kind, x, s, lerp(0.88, 1.12, hash(t.seed, 9203, i * 2 + (side > 0))), {
            rot: rot0 + (hash(t.seed, 9204, i * 2 + (side > 0)) - 0.5) * 0.8,
            lean: 0.002,
          });
        }
      }
      // сам лес: ближние ряды подробные, дальше стволы проще
      const M = MIX[type],
        first = type === 'alley' ? 7 : 2.3;
      for (let j = 0; j < 30; j++) {
        const s = a + h(30, sd + j) * CELL,
          u = h(31, sd + j),
          d = first + 24 * u ** 1.5,
          x = side * (edge(s) + d);
        if (h(32, sd + j) > 0.86 || !free(x, s, type === 'grove' ? 1.9 : 2.6)) continue;
        const kind = choose(M, h(33, sd + j)),
          near = d < first + 2.4,
          size = lerp(0.8, 1.14, h(34, sd + j));
        // у края стволы чуть наклонены к свету, то есть к дороге
        put(kind, x, s, size, {
          far: d > 13,
          lean: near ? 0.0016 + 0.0035 * h(35, sd + j) : 0,
          rot: near ? rot0 + (h(36, sd + j) - 0.5) * 0.7 : undefined,
        });
      }
      // согнутые над дорогой: берёзка дугой, раз в несколько десятков метров
      if (h(40, sd) < 0.42) {
        const s = a + h(41, sd) * CELL,
          x = side * (edge(s) + 1.5 + 0.9 * h(42, sd));
        put('arch', x, s, lerp(0.85, 1.1, h(43, sd)), { rot: rot0 + (h(44, sd) - 0.5) * 0.9 });
      }
      for (let j = 0; j < 9; j++) {
        const s = a + h(50, sd + j) * CELL,
          x = side * (edge(s) + 1.7 + 6 * h(51, sd + j)),
          u = h(52, sd + j);
        if (u < 0.34) put('sapling', x, s, lerp(0.6, 1.1, h(53, sd + j)));
        else if (u < 0.62) put(h(54, sd + j) < 0.5 ? 'rowan' : 'hazel', x, s, lerp(0.7, 1.15, h(53, sd + j)));
      }
      for (let j = 0; j < 15; j++) {
        const s = a + h(60, sd + j) * CELL;
        if (h(61, sd + j) < 0.7)
          put('fern', side * (edge(s) + 1.5 + 7.5 * h(62, sd + j)), s, lerp(0.75, 1.25, h(63, sd + j)));
      }
      // трава на обочине: гуще у асфальта, пятнами
      for (let j = 0; j < 118; j++) {
        const s = a + h(70, sd + j) * CELL,
          d = 0.12 + 2.5 * h(71, sd + j) ** 1.5,
          patch = 0.62 + 0.55 * noise1(s / 5 + side * 7, t.seed + 31) + 0.3 * noise1(s / 1.7, t.seed + 32 + side);
        if (h(72, sd + j) > patch * (1 - 0.55 * smooth(1.2, 2.6, d))) continue;
        put(
          h(73, sd + j) < 0.9 ? 'turf' : 'reed',
          side * (edge(s) + d),
          s,
          lerp(0.75, 1.5, h(74, sd + j)) * lerp(0.75, 1.1, sat(d)),
          {},
        );
      }
    }
    const by = {};
    for (const q of o) (by[q.kind] ??= []).push([q.x, q.y, q.s, q.far, q.size, q.lean, q.r, q.rot]);
    return { all: o, by };
  });
}
