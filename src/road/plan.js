// Из чего сложена дорога: поперечные профили, настроение участков, стороны. Только числа: физика знает дорогу
// и ничего не знает о картинке.
export const LAMP_P = 32; // шаг фонарей на шоссе
export const SLOTS = 8; // сколько рядов помещается в маске
export const BLOCK = 96; // квартал проспекта: от перекрёстка до перекрёстка
export const HW = [-5.4, -1.8, 1.8, 5.4]; // середины рядов шоссе: ремонт и камеры бывают только на нём

/** Что стоит вдоль края дороги */
export const SIDE = { OPEN: 0, MEDIAN: 1, RAIL: 2, VALLEY: 3, CLIFF: 4, KERB: 5, DECK: 6 };
/** Из чего полотно */
export const KIND = { ROAD: 0, OLD: 1, CITY: 2, DIRT: 3 };

/**
 * Поперечный профиль. lw — ширина ряда, l0 — левый край нулевого ряда, open — какие ряды открыты (маска),
 * op — какие из них встречные. Остальное — отступы наружу от краевой линии: al, ar — край асфальта,
 * wl, wr — обочина: здесь стоит отбойник, а где его нет — дальше не ставят машин и знаков. opp — рядом идёт встречное
 * полотно за бетонным отбойником. deep — сколько метров леса за обочиной открыто: стены там нет, машину держат деревья.
 * В поле стен нет вовсе: съехал с дороги — едешь по ржи, куда хочешь, см. game/field.js.
 * Номера рядов общие для всей дороги: ряд 2 — тот, что остаётся всегда.
 */
export const SHAPE = {
  hw: {
    lw: 3.6,
    l0: -7.2,
    open: 0b1111,
    op: 0,
    al: 1.4,
    ar: 3.4,
    wl: 1.1,
    wr: 2.85,
    tl: SIDE.MEDIAN,
    tr: SIDE.RAIL,
    kind: KIND.ROAD,
    grip: 1,
    opp: 1,
    pace: 1,
  },
  bridge: {
    lw: 3.6,
    l0: -7.2,
    open: 0b1111,
    op: 0,
    al: 1.2,
    ar: 1.5,
    wl: 1.1,
    wr: 1.35,
    tl: SIDE.MEDIAN,
    tr: SIDE.DECK,
    kind: KIND.ROAD,
    grip: 1,
    opp: 1,
    pace: 1,
  },
  avenue: {
    lw: 3.3,
    l0: -6.6,
    open: 0b1111,
    op: 0,
    al: 2.7,
    ar: 2.7,
    wl: 7.4,
    wr: 7.4,
    tl: SIDE.KERB,
    tr: SIDE.KERB,
    kind: KIND.CITY,
    grip: 0.98,
    opp: 0,
    pace: 0.66,
  },
  touge: {
    lw: 3.6,
    l0: -7.2,
    open: 0b0110,
    op: 0b0010,
    al: 0.6,
    ar: 0.6,
    wl: 1.3,
    wr: 1.3,
    tl: SIDE.VALLEY,
    tr: SIDE.VALLEY,
    kind: KIND.OLD,
    grip: 0.97,
    opp: 0,
    pace: 0.6,
    lanes1: true, // попутный ряд один
  },
  // роща и аллея: старая двухрядная дорога без отбойников, лес начинается сразу за обочиной
  grove: {
    lw: 3.5,
    l0: -7,
    open: 0b0110,
    op: 0b0010,
    al: 0.45,
    ar: 0.45,
    wl: 2.1,
    wr: 2.1,
    deep: 30,
    tl: SIDE.OPEN,
    tr: SIDE.OPEN,
    kind: KIND.OLD,
    grip: 0.97,
    opp: 0,
    pace: 0.72,
    lanes1: true,
  },
  alley: {
    lw: 3.3,
    l0: -6.6,
    open: 0b0110,
    op: 0b0010,
    al: 0.35,
    ar: 0.35,
    wl: 1.7,
    wr: 1.7,
    deep: 30,
    tl: SIDE.OPEN,
    tr: SIDE.OPEN,
    kind: KIND.OLD,
    grip: 0.96,
    opp: 0,
    pace: 0.66,
    lanes1: true,
  },
  // фигура: любая линия в пространстве, без встречного полотна
  knot: {
    lw: 3.6,
    l0: -7.2,
    open: 0b1111,
    op: 0,
    al: 1.2,
    ar: 1.5,
    wl: 1.1,
    wr: 1.35,
    tl: SIDE.DECK,
    tr: SIDE.DECK,
    kind: KIND.ROAD,
    grip: 1,
    opp: 0,
    pace: 0.8,
  },
  slip: {
    lw: 3.6,
    l0: -7.2,
    open: 0b0110,
    op: 0,
    al: 0.9,
    ar: 0.9,
    wl: 1.1,
    wr: 1.1,
    tl: SIDE.DECK,
    tr: SIDE.DECK,
    kind: KIND.ROAD,
    grip: 1,
    opp: 0,
    pace: 0.6,
  },
  // съезд с развилки: два ряда между отбойниками
  ramp: {
    lw: 3.6,
    l0: -7.2,
    open: 0b1100,
    op: 0,
    al: 0.9,
    ar: 0.9,
    wl: 1.1,
    wr: 1.1,
    tl: SIDE.RAIL,
    tr: SIDE.RAIL,
    kind: KIND.ROAD,
    grip: 1,
    opp: 0,
    pace: 0.9,
  },
  field: {
    lw: 3.6,
    l0: -9,
    open: 0b0100,
    op: 0,
    al: 0.7,
    ar: 0.7,
    wl: 1.5,
    wr: 1.5,
    tl: SIDE.OPEN,
    tr: SIDE.OPEN,
    kind: KIND.DIRT,
    grip: 0.66,
    opp: 0,
    pace: 0.42,
  },
};

/** Настроение: доля горящих фонарей, холодный ли у них свет, туман на метр, зарево города, густота леса */
export const MOOD = {
  city: { lamp: 1, led: 0, fog: 1 / 640, town: 1, wood: 0.15 },
  led: { lamp: 1, led: 1, fog: 1 / 760, town: 0.8, wood: 0.2 },
  forest: { lamp: 0, led: 0, fog: 1 / 300, town: 0, wood: 1 },
  mist: { lamp: 1, led: 0, fog: 1 / 105, town: 0.2, wood: 0.8 },
  half: { lamp: 0.55, led: 0, fog: 1 / 340, town: 0.35, wood: 0.7 },
  avenue: { lamp: 1, led: 0.25, fog: 1 / 520, town: 1, wood: 0 },
  touge: { lamp: 0, led: 0, fog: 1 / 260, town: 0.03, wood: 1 },
  field: { lamp: 0, led: 0, fog: 1 / 480, town: 0, wood: 0 },
  // leaf — сколько опавших листьев, pine — хвоя вместо них, dry — дождя здесь не было
  grove: { lamp: 0, led: 0, fog: 1 / 620, town: 0, wood: 1, leaf: 0.16, pine: 1, dry: 1 },
  alley: { lamp: 0, led: 0, fog: 1 / 560, town: 0, wood: 1, leaf: 0.62, pine: 0, dry: 1 },
  bridge: { lamp: 1, led: 1, fog: 1 / 700, town: 1, wood: 0 },
  fork: { lamp: 1, led: 1, fog: 1 / 620, town: 0.3, wood: 0.45 },
  ramp: { lamp: 1, led: 1, fog: 1 / 620, town: 0.2, wood: 0.8 },
  knot: { lamp: 1, led: 1, fog: 1 / 700, town: 0.35, wood: 0.55 },
  warm: { lamp: 1, led: 0, fog: 1 / 640, town: 0.35, wood: 0.7 }, // та же развязка под старыми жёлтыми лампами
  line: { lamp: 1, led: 1, fog: 1 / 700, town: 0.35, wood: 0 },
};

/** Как светится сам воздух: вдали от города, над городом и под фонарями. Считают двое: дымку вдоль дороги — track.js,
    дымку рядом — glsl.js. Темнее асфальта под фонарём раз в сто: на снимках ночного шоссе за кромкой дороги чёрное */
export const AIR = { dark: [0.00005, 0.00006, 0.00008], town: [0.0004, 0.0003, 0.00023], lamp: 0.0004 };
