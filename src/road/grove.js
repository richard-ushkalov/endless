// Что растёт вдоль дороги: клетка по 16 м, в ней список растений — порода, место, размер, наклон, поворот. Считается из
// номера трассы один раз; картинка, опавшие листья, звук и сами стволы, о которые бьются, берут отсюда одно и то же.
import { hash, lerp, noise1, sat, smooth } from '../rng.js';

export const CELL = 16;
const TAU = Math.PI * 2;
/** Сколько вариантов у каждой породы */
export const KINDS = {
  pine: 4,
  spruce: 3,
  larch: 2,
  sapling: 2,
  birch: 3,
  arch: 2,
  aspen: 2,
  bare: 2,
  maple: 2,
  linden: 2,
  oak: 2,
  snag: 2,
  log: 2,
  rowan: 2,
  hazel: 2,
  weed: 2,
  fern: 2,
  turf: 3,
  reed: 2,
};
/**
 * Радиус ствола на высоте бампера, м, у дерева обычного размера: физика не выращивает сетку, ей хватает числа.
 * Сверяет их с сеткой test/physics.mjs
 */
export const TRUNK = {
  pine: [0.224, 0.21, 0.258, 0.267],
  spruce: [0.203, 0.239, 0.296],
  larch: [0.238, 0.268],
  sapling: [0.022, 0.024],
  birch: [0.122, 0.137, 0.112],
  arch: [0.038, 0.037],
  aspen: [0.09, 0.082],
  bare: [0.207, 0.143],
  maple: [0.194, 0.201],
  linden: [0.236, 0.2],
  oak: [0.177, 0.156],
  snag: [0.141, 0.198],
};
/** Высота каждого варианта, м, и с какой доли высоты начинается крона. Высоты тоже сверяет с сеткой test/physics.mjs */
export const HIGH = {
  pine: [21.4, 20, 27.7, 28],
  spruce: [15.5, 19.5, 26],
  larch: [19.5, 22.9],
  sapling: [1.9, 2],
  birch: [14.2, 19.7, 17.2],
  arch: [4.4, 3.8],
  aspen: [19.5, 17.7],
  bare: [18.1, 17.6],
  maple: [16.9, 16.1],
  linden: [18.4, 17.2],
  oak: [12.2, 17.8],
  snag: [7.5, 11.3],
};
const CROWN = { pine: 0.6, spruce: 0.14, larch: 0.2, sapling: 0.1, birch: 0.32, arch: 0.36, aspen: 0.5, bare: 0.33 };
/** Рост дерева e: высота и начало кроны, м */
export function stature(e) {
  const H = HIGH[e.base][+e.kind.slice(e.base.length)] * e.size;
  return [H, H * (CROWN[e.base] ?? 0.27)];
}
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
export const LEAFY = {
  birch: 'birch',
  arch: 'birch',
  aspen: 'linden',
  maple: 'maple',
  linden: 'linden',
  oak: 'oak',
  hazel: 'linden',
};

/** Вдоль каких дорог лес стоит за отбойником */
export const WIDE = { hw: 1, fork: 1, ramp: 1, knot: 1 };
const choose = (list, r) => {
  for (const [n, w] of list) if ((r -= w) < 0) return n;
  return list[0][0];
};
/**
 * Какой бывает лес: кто растёт и в какой доле, во сколько раз деревья меньше или больше обычных, как близко стоят, сколько
 * под ними подлеска
 */
const STAND = {
  pines: {
    mix: [
      ['pine', 0.8],
      ['birch', 0.08],
      ['spruce', 0.07],
      ['larch', 0.05],
    ],
    size: [0.88, 1.18],
    gap: 1.8,
    low: 0.4,
  },
  spruces: {
    mix: [
      ['spruce', 0.75],
      ['pine', 0.09],
      ['birch', 0.08],
      ['bare', 0.08],
    ],
    size: [0.72, 1.12],
    gap: 1.7,
    low: 0.5,
  },
  birches: {
    mix: [
      ['birch', 0.62],
      ['aspen', 0.18],
      ['spruce', 0.1],
      ['bare', 0.1],
    ],
    size: [0.72, 1.08],
    gap: 1.4,
    low: 0.85,
  },
  gold: {
    mix: [
      ['larch', 0.44],
      ['pine', 0.28],
      ['birch', 0.16],
      ['spruce', 0.12],
    ],
    size: [0.85, 1.15],
    gap: 1.8,
    low: 0.55,
  },
  // молодняк на старой вырубке: тесно, тонко, сквозь него ничего не видно
  thicket: {
    mix: [
      ['birch', 0.42],
      ['spruce', 0.32],
      ['aspen', 0.14],
      ['pine', 0.12],
    ],
    size: [0.26, 0.5],
    gap: 1,
    low: 1,
  },
  park: {
    mix: [
      ['oak', 0.22],
      ['maple', 0.2],
      ['birch', 0.2],
      ['aspen', 0.14],
      ['bare', 0.12],
      ['pine', 0.12],
    ],
    size: [0.78, 1.14],
    gap: 2.2,
    low: 0.8,
  },
};
/** Лес меняется вдоль дороги кусками по сотне метров, у каждой стороны свой; r размывает границу между кусками */
function stand(t, s, side, r) {
  const at = s + side * 1700 + (r - 0.5) * 26,
    young = noise1(at / 90, t.seed + 61),
    who = noise1(at / 150, t.seed + 62);
  if (young > 0.42) return STAND.thicket;
  if (t.on(s).type === 'alley') return STAND.park;
  return who < -0.32 ? STAND.spruces : who < 0.12 ? STAND.pines : who < 0.36 ? STAND.gold : STAND.birches;
}

export function plants(t, k) {
  return t.once('wood', k, () => {
    const base = kind => (kind === 'turf' || kind === 'weed' ? 0.3 : kind === 'arch' ? 5 : 1.6),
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
      // у перекрёстка лес расступается: сама боковая дорога и обзор на неё. Во ржи растёт только трава у кромки
      clear = (x, s, r) =>
        (!t.join || Math.abs(s - t.join.s) > (Math.abs(x) > 15 ? 15.5 : 4.4 + r)) &&
        (r < 1 || t.rye(x > 0 ? 1 : -1, s) < 0.3),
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
      if (t.rye(side, a + 8) > 0.5) {
        // рожь: трава и бурьян у самых стеблей, а у просёлка слева заодно — грива посередине, между колёсами
        for (let j = 0; j < 70; j++) {
          const s = a + h(90, sd + j) * CELL,
            d = -0.18 + 0.75 * h(91, sd + j);
          if (h(92, sd + j) > t.rye(side, s)) continue;
          const u = h(93, sd + j);
          put(u < 0.8 ? 'turf' : u < 0.94 ? 'reed' : 'weed', side * (edge(s) + d), s, lerp(0.55, 1.15, h(94, sd + j)));
        }
        if (side < 0 && type === 'field')
          for (let j = 0; j < 130; j++) {
            const s = a + h(95, j) * CELL;
            if (h(96, j) < 0.55 + 0.8 * noise1(s / 6, t.seed + 34))
              put(
                h(99, j) < 0.93 ? 'turf' : 'weed',
                t.laneX(2, s) + (h(97, j) - 0.5) * 0.62,
                s,
                lerp(0.4, 0.95, h(98, j) ** 1.6),
              );
          }
        continue;
      }
      if (!old && !WIDE[type]) continue;
      if (!old) {
        // КАД: лес стоит за отбойником и канавой, слева — за встречным полотном
        for (let j = 0; j < 40; j++) {
          const s = a + h(10, sd + j) * CELL,
            row = j % 5,
            dens = t.at(s, 'wood') * (0.8 + 0.5 * noise1(s / 60, t.seed + 77));
          if (h(11, sd + j) > dens || t.tunnelAt(s) || t.inTunnel(s) > -40 || t.nearBridge(s, 11)) continue;
          const ox = t.val('OX', s),
            e = side > 0 ? edge(s) : ox > t.val('BL', s) - 40 ? -ox + 19.8 : edge(s),
            x = side * (e + 4.2 + row * 4.4 + h(12, sd + j) * 4),
            S = stand(t, s, side, h(15, sd + j));
          if (side > 0 && t.inYard(x, s) > -3) continue;
          if (t.avoid?.(x, s, 6) || !free(x, s, Math.max(S.gap, 1.7))) continue;
          // мимо них едут на полной скорости и за отбойником: хватает второй, лёгкой сетки, а в глубине — третьей
          put(choose(S.mix, h(13, sd + j)), x, s, lerp(...S.size, h(14, sd + j)), { far: side < 0 || row > 2 ? 2 : 1 });
        }
        for (let j = 0; j < 90; j++) {
          const s = a + h(20, sd + j) * CELL,
            ox = t.val('OX', s);
          if (h(21, sd + j) > 0.35 + 0.7 * t.at(s, 'wood') || t.tunnelAt(s) || t.nearBridge(s, 8)) continue;
          const e = side > 0 ? edge(s) : ox > t.val('BL', s) - 40 ? -ox + 19.8 : edge(s),
            x = side * (e + 0.35 + 4.6 * h(22, sd + j) ** 1.4);
          if (side > 0 && t.inYard(x, s) > -0.4) continue;
          if (t.avoid?.(x, s, 0.8)) continue; // между расходящимися дорогами трава растёт с самого «носа»
          const u = h(23, sd + j);
          if (u < 0.66) put('turf', x, s, lerp(0.8, 1.7, h(24, sd + j)));
          else if (u < 0.8) put('reed', x, s, lerp(0.7, 1.1, h(24, sd + j)));
          else if (u < 0.9) put('weed', x, s, lerp(0.7, 1.25, h(24, sd + j)));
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
      const first = type === 'alley' ? 7 : 2.3,
        here = stand(t, a + 8, side, 0.5);
      for (let j = 0; j < 66; j++) {
        const s = a + h(30, sd + j) * CELL,
          d = first + 31 * h(31, sd + j) ** 1.75,
          x = side * (edge(s) + d),
          S = stand(t, s, side, h(37, sd + j));
        if (h(32, sd + j) > 0.9 || !free(x, s, S.gap)) continue;
        const near = d < first + 2.4;
        // у края стволы чуть наклонены к свету, то есть к дороге
        put(choose(S.mix, h(33, sd + j)), x, s, lerp(...S.size, h(34, sd + j)), {
          far: d > 19 ? 2 : d > 11 ? 1 : 0,
          lean: near ? 0.0016 + 0.0035 * h(35, sd + j) : 0,
          rot: near ? rot0 + (h(36, sd + j) - 0.5) * 0.7 : undefined,
        });
      }
      // старый лес убирать некому: сухостой стоит, поваленные стволы лежат
      if (h(38, sd) < 0.24) {
        const s = a + h(39, sd) * CELL,
          x = side * (edge(s) + first + 1.5 + 12 * h(45, sd));
        if (free(x, s, 1.4)) put('snag', x, s, lerp(0.8, 1.2, h(46, sd)));
      }
      if (h(47, sd) < 0.26) {
        const s = a + h(48, sd) * CELL,
          x = side * (edge(s) + first + 4 + 9 * h(49, sd));
        put('log', x, s, lerp(0.8, 1.15, h(55, sd)), { sink: 0.03 });
      }
      // согнутые над дорогой: берёзка дугой, раз в несколько десятков метров
      if (h(40, sd) < 0.42) {
        const s = a + h(41, sd) * CELL,
          x = side * (edge(s) + 1.5 + 0.9 * h(42, sd));
        put('arch', x, s, lerp(0.85, 1.1, h(43, sd)), { rot: rot0 + (h(44, sd) - 0.5) * 0.9 });
      }
      for (let j = 0; j < 14; j++) {
        const s = a + h(50, sd + j) * CELL,
          x = side * (edge(s) + 1.7 + 8 * h(51, sd + j)),
          u = h(52, sd + j) / (0.35 + 0.75 * here.low);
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
        );
      }
      // бурьян: пятнами, там, где светлее
      for (let j = 0; j < 9; j++) {
        const s = a + h(80, sd + j) * CELL,
          d = 0.9 + 2.6 * h(81, sd + j);
        if (h(82, sd + j) > 0.42 + 0.9 * noise1(s / 14 + side * 3, t.seed + 33)) continue;
        put('weed', side * (edge(s) + d), s, lerp(0.6, 1.15, h(83, sd + j)));
      }
    }
    return { all: o };
  });
}
