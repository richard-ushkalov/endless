// Площадка у трассы, с которой начинается заезд. Здесь только размеры и места: по ним физика знает, где стены
// и асфальт, шейдер — где разметка. Что стоит на площадке, строит parts/lot.js, чем светится — view/roadside.js.
import { hash, smooth } from '../rng.js';

export const LOT = {
  in: [-300, -190], // на этих метрах раскрывается въезд
  out: [-66, 44], // а на этих сужается выезд
  isle: [-182, -40], // остров с отбойником между площадкой и шоссе
  wall: 10.05, // отбойник шоссе
  back: 10.65, // его обратная сторона
  left: 13.4, // за островом начинается асфальт
  right: 42, // здесь он кончается
  own: { x: 22, s: -112 }, // тут стоит своя машина
  dark: [-24, 24], // между этими метрами справа нет фонарей шоссе: там выезд
  cafe: { x: 44.5, s0: -107, s1: -83, deep: 8 }, // стеклянная стена смотрит на площадку, перед ней крыльцо до LOT.right
  step: 0.14, // высота крыльца
};
/** Машиноместа: первое место [x, метр], курс, сколько мест. По ним же нарисована разметка */
export const ROWS = [
  { x: 18.9, s: -112, yaw: 0, n: 7 }, // свой ряд: носом к выезду
  { x: 39.3, s: -104.8, yaw: Math.PI / 2, n: 7 }, // носом к кафе
];
export const BAY_W = 3.1,
  BAY_L = 5.4;

/** Правый край площадки на метре s. Там, где её нет, — стена шоссе */
export function rim(s) {
  const { in: a, out: b, wall, right } = LOT;
  if (s <= a[0] || s >= b[1]) return wall;
  return wall + (right - wall) * smooth(a[0], a[1], s) * (1 - smooth(b[0], b[1], s));
}
/** Метр s — рядом с площадкой, не дальше r */
export const lotNear = (s, r = 0) => s > LOT.in[0] - r && s < LOT.out[1] + r;
/** Между площадкой и шоссе здесь остров */
export const isle = s => s > LOT.isle[0] && s < LOT.isle[1];
/** Точка — по ту сторону отбойника, где площадка */
export const beyond = x => x > (LOT.wall + LOT.back) / 2;
/** Точка — на асфальте площадки, а не на шоссе и не на газоне острова */
export const paved = (x, s) => x > (isle(s) ? LOT.left : 7.7) && lotNear(s) && x < rim(s);

/** Чужие машины на площадке */
export const PARKED = [
  { x: 25.1, s: -112.2, yaw: 0.012, type: 'hatch', seed: 7311 },
  { x: 31.3, s: -111.7, yaw: -0.02, type: 'old', seed: 7305 },
  { x: 34.4, s: -112.1, yaw: 0.01, type: 'suv', seed: 7342 },
  { x: 39.2, s: -104.8, yaw: Math.PI / 2 + 0.03, type: 'sedan', seed: 7324 },
  { x: 39.4, s: -98.6, yaw: Math.PI / 2 - 0.02, type: 'old', seed: 7318 },
  { x: 38.8, s: -89.3, yaw: Math.PI / 2 + 0.02, type: 'van', seed: 7333 },
  { x: 15.2, s: -92.4, yaw: 0.015, type: 'van', seed: 7350 },
  { x: 14.9, s: -79.5, yaw: -0.02, type: 'sedan', seed: 7362 },
];
/** Люди на площадке: место, куда смотрит, чем занят. y — на чём стоит; in — внутри кафе, машина ему не страшна */
export const FOLK = [
  { x: 43.35, s: -99.5, yaw: 0.15, y: 0.14, wet: 0 }, // двое под навесом разговаривают
  { x: 43.5, s: -98.35, yaw: 3.0, y: 0.14, wet: 0 },
  { x: 42.75, s: -87.4, yaw: -1.3, y: 0.14, wet: 0, phone: true },
  { x: 32.95, s: -114.9, yaw: 0.35, y: 0, wet: 1, phone: true }, // ждёт у своей машины
  { x: 35.4, s: -84, yaw: 0, y: 0, wet: 1, umbrella: true, a: -152, b: -52 }, // идёт под зонтом
  { x: 51.1, s: -93.9, yaw: -1.57, y: 0.16, wet: 0, in: true, apron: true }, // за стойкой
  { x: 48.85, s: -94.6, yaw: 1.5, y: 0.16, wet: 0, in: true },
  { x: 46, s: -103.72, yaw: 0, y: 0.16, wet: 0, in: true, sit: true }, // за столиком у окна
  { x: 46, s: -102.28, yaw: Math.PI, y: 0.16, wet: 0, in: true, sit: true },
  { x: 46, s: -86.38, yaw: Math.PI, y: 0.16, wet: 0, in: true, sit: true, phone: true },
];
/** Фонари площадки */
const LAMPS = [
  { kind: 'lotcold', x: 26.65, s: -107.6 },
  { kind: 'lotwarm', x: 26.65, s: -74 },
  { kind: 'lotside', x: 40.6, s: -125 },
  { kind: 'lotside', x: 34.4, s: -40 },
  { kind: 'lotwarm', x: 26.65, s: -150 },
];

/** Обстановка: put получает предметы вида { kind, x, y, s, a, k, flip, solid, thing }, как в road/decor.js */
export function furnish(put) {
  const { isle: I, cafe: C, right, step } = LOT,
    mid = (C.s0 + C.s1) / 2,
    at = (kind, x, s, more) => put({ kind, x, y: 0, s, a: 0, k: 0, ...more });
  for (const l of LAMPS) at(l.kind, l.x, l.s, { solid: [0.17, 7] });
  for (let s = I[0] + 6.5; s < I[1] - 3; s += 8) at('isle', LOT.left, s);
  at('nose', 11.3, I[0], { solid: [0.95, 1.05] });
  at('tip', 11.7, I[1], { solid: [0.8, 0.7] });
  // столбы шоссе, которые оказались на въезде: рисует их само шоссе, здесь о них узнаёт физика
  for (const s of [-272, -240, -208]) at('hidden', 11.3, s, { solid: [0.14, 9] });
  at('cafe', C.x, mid);
  at('totem', 12.1, -61, { solid: [0.8, 5] });
  // столбики перед крыльцом, скамья, урны, автомат, штендер
  for (let i = 0; i < 12; i++) {
    const s = C.s0 + 1.2 + i * 2;
    if (i !== 5 && i !== 6) at('bollard', right + 0.12, s, { solid: [0.07, 0.95] });
  }
  at('bench', 43.9, mid + 5.2, { y: step, a: -Math.PI / 2 });
  at('bin', 43.9, mid - 2.4, { y: step, thing: true });
  at('bin', 43.9, mid + 7.2, { y: step, thing: true });
  at('vending', 43.75, C.s1 - 1.7, { y: step, a: -Math.PI / 2 });
  at('chalk', 42.7, mid - 3.3, { y: step, a: -1.2 });
  at('press', 43.9, mid - 4.1, { y: step, a: -Math.PI / 2, turn: 3, thing: true });
  // забор из бетонных плит по дальнему краю
  const W = 2.5;
  for (let s = LOT.in[0] + 26, n = 0; s < LOT.out[1] - 14; n++) {
    const a = Math.atan2(rim(s + 1) - rim(s - 1), 2),
      ds = Math.cos(a) * W,
      m = s + ds / 2,
      x = rim(m) + 0.16;
    // напротив кафе вместо забора само кафе; одну плиту давно унесли
    if ((m < C.s0 - 1 || m > C.s1 + 1) && n !== 66)
      at('panel', x, m, { a: -a, y: -0.05 + 0.05 * hash(n, 3), k: hash(n, 4) });
    s += ds;
  }
}
