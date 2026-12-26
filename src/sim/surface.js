// Полотно дороги: высота асфальта под колесом, в метрах. Одна функция и для своей машины, и для потока,
// поэтому на одной и той же кочке вздрагивают все. Спектр неровностей — дорога класса B по ISO 8608.
import { hash, sat, smooth } from '../rng.js';
import { KIND } from '../road/plan.js';

const CRACK_STEP = 21; // в среднем один поперечный шов на столько метров
const HOLE_STEP = 90; // в среднем одна выбоина на столько метров

/** Гладкий двумерный шум, −1…1 */
function noise2(x, y, seed) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j;
  const a = u * u * u * (u * (u * 6 - 15) + 10),
    b = v * v * v * (v * (v * 6 - 15) + 10);
  const h00 = hash(i, j, seed),
    h10 = hash(i + 1, j, seed),
    h01 = hash(i, j + 1, seed),
    h11 = hash(i + 1, j + 1, seed);
  return (h00 + (h10 - h00) * a + (h01 - h00 + (h11 - h01 - h10 + h00) * a) * b) * 2 - 1;
}

export class Surface {
  /** @param road дорога: ряды, стены, покрытие, туннели (road/road.js) */
  constructor(road) {
    this.road = road;
  }
  // ---------- поперёк дороги
  /** Стены у точки x: за развилкой дорог две, и у каждой они свои */
  left(s, x) {
    return this.road.wallL(s, x);
  }
  right(s, x) {
    return this.road.wallR(s, x);
  }
  /** Столбы у метра s не дальше r: { x, s, r, h }. Дорога хранит их клетками по 32 м. Прикрученная мелочь — тоже столб */
  posts(s, r) {
    let o = null;
    for (let k = Math.floor((s - r) / 32); k <= Math.floor((s + r) / 32); k++) {
      for (const p of this.road.posts(k)) if (Math.abs(p.s - s) < r) (o ??= []).push(p);
      for (const p of this.road.things(k)) if (!p.gone && p.hold && Math.abs(p.s - s) < r) (o ??= []).push(p);
    }
    return o;
  }
  /** Насколько тротуар выше мостовой. Для мелочи, которой кочки ни к чему */
  base(x, s) {
    const T = this.road,
      k = T.val('KERB', s);
    return k > 0 && Math.max(T.val('AL', s) - x, x - T.val('AR', s)) > 0 ? k : 0;
  }
  /** Уклон: больше нуля — в гору */
  slope(s) {
    return this.road.grade(s);
  }
  bend(s) {
    return this.road.curv(s);
  }
  /** Во сколько раз сцепление хуже, чем на обычном асфальте */
  grip(x, s) {
    const T = this.road,
      kind = T.int('KIND', s),
      g = T.val('GRIP', s),
      out = Math.max(T.val('EL', s) - x, x - T.val('ER', s)); // метры за краевой линией
    if (out > 0.5 && T.paved(x, s)) return g * 0.96;
    if (kind === KIND.DIRT) return out > 0.5 ? g * 0.8 : g;
    if (kind === KIND.CITY) return out > 2.7 ? g * 0.93 : g;
    return out > 0.55 ? g * 0.72 : g;
  }

  /** Сопротивление качению: асфальт, укатанный грунт, рыхлое поле */
  soft(x, s) {
    const T = this.road;
    if (T.int('KIND', s) === KIND.DIRT) return T.laneX(2, s) - x > 2.4 || x - T.laneX(2, s) > 2.4 ? 0.105 : 0.026;
    return Math.max(T.val('EL', s) - x, x - T.val('ER', s)) > 1 && !T.paved(x, s) ? 0.022 : 0.011;
  }

  /** Поперечный шов номер k: место, высота валика и глубина просадки */
  crack(k) {
    const seed = this.road.seed;
    if (hash(seed, 301, k) > 0.72) return null;
    const s = (k + hash(seed, 302, k)) * CRACK_STEP;
    if (this.road.int('KIND', s) === KIND.DIRT) return null;
    return {
      s,
      h: 0.004 + 0.006 * hash(seed, 303, k),
      skew: (hash(seed, 304, k) - 0.5) * 0.5,
      tar: hash(seed, 305, k) < 0.55 ? 1 : 0,
      id: hash(seed, 306, k),
    };
  }

  /** Выбоина номер k: центр, глубина, полуоси. Их же рисует шейдер дороги */
  hole(k) {
    const T = this.road,
      seed = T.seed;
    if (hash(seed, 311, k) > 0.62) return null;
    const s = (k + hash(seed, 314, k)) * HOLE_STEP;
    if (s < 250 || T.tunnelAt(s) || T.forkNear(s, 330)) return null;
    const lanes = T.lanes(s),
      lane = lanes[(hash(seed, 312, k) * lanes.length) | 0] ?? 2,
      side = hash(seed, 313, k) < 0.5 ? -1 : 1;
    return {
      x: T.laneX(lane, s) + side * (0.55 + 0.5 * hash(seed, 315, k)),
      s,
      depth: 0.014 + 0.02 * hash(seed, 316, k),
      rx: 0.2 + 0.22 * hash(seed, 317, k),
      rs: 0.28 + 0.4 * hash(seed, 318, k),
    };
  }
  /** Швы и выбоины спрашивают тысячи раз в секунду, а меняются они раз в полминуты */
  keep(name, k) {
    const m = (this.memo ??= { crack: new Map(), hole: new Map() });
    if (this.of !== this.road.sections) {
      this.of = this.road.sections; // другая трасса или другая ветвь
      m.crack.clear();
      m.hole.clear();
    }
    let v = m[name].get(k);
    if (v === undefined) {
      if (m[name].size > 400) m[name].clear();
      m[name].set(k, (v = this[name](k)));
    }
    return v;
  }

  /** Швы и выбоины на участке — для шейдера дороги: он рисует ровно те, на которых трясёт */
  between(s0, s1) {
    const cracks = [],
      holes = [];
    for (let k = Math.floor(s0 / CRACK_STEP) - 1; k * CRACK_STEP < s1; k++) {
      const c = this.keep('crack', k);
      if (c && c.s > s0 && c.s < s1) cracks.push(c);
    }
    for (let k = Math.floor(s0 / HOLE_STEP) - 1; k * HOLE_STEP < s1; k++) {
      const o = this.keep('hole', k);
      if (o && o.s > s0 && o.s < s1) holes.push(o);
    }
    return { cracks, holes };
  }

  /** Высота полотна в точке: x поперёк дороги, s вдоль */
  height(x, s) {
    const T = this.road,
      kind = T.int('KIND', s),
      rough = kind === KIND.DIRT ? 2.6 : kind === KIND.OLD ? 1.5 : T.tunnelAt(s) ? 0.45 : 1;
    const X = x + T.xoff; // неровности у обеих ветвей развилки общие
    let h =
      0.0095 * noise2(X / 9, s / 31, 1) +
      0.006 * noise2(X / 3.2, s / 11.5, 2) +
      0.0036 * noise2(X / 1.5, s / 4.3, 3) +
      0.0018 * noise2(X / 0.8, s / 1.7, 4);
    h *= rough;
    const k = Math.floor(s / CRACK_STEP);
    for (let i = k - 1; i <= k + 1; i++) {
      const c = this.keep('crack', i);
      if (!c) continue;
      const d = (s - c.s - c.skew * X) / 0.16;
      if (d > 2.5 || d < -2.5) continue;
      h += c.h * Math.min(rough, 1) * Math.exp(-d * d);
    }
    const j = Math.floor(s / HOLE_STEP);
    for (let i = j - 1; i <= j + 1; i++) {
      const o = this.keep('hole', i);
      if (!o) continue;
      const dx = (x - o.x) / o.rx,
        ds = (s - o.s) / o.rs,
        q = dx * dx + ds * ds;
      if (q < 1) h -= o.depth * smooth(1, 0.45, q);
    }
    const kerb = T.val('KERB', s);
    if (kerb > 0) {
      const out = Math.max(T.val('AL', s) - x, x - T.val('AR', s));
      if (out > -0.1) h += kerb * smooth(-0.08, 0.16, out);
      return h;
    }
    if (kind === KIND.DIRT) {
      // колеи, грива посередине и борозды поля
      const u = x - T.laneX(2, s),
        a = Math.abs(u);
      h += 0.03 * noise2(x / 1.1, s / 1.9, 7) + 0.014 * noise2(x / 0.5, s / 0.8, 8);
      h -= 0.05 * Math.exp(-(((a - 0.82) / 0.34) ** 2));
      return h + sat((a - 2.3) / 0.8) * (0.05 * noise2(x / 0.9, s / 3.4, 9) + 0.045 * noise2(x / 3, s / 7, 10) + 0.02);
    }
    // за краевой линией обочина: щебень и волны; у горной дороги — водосточный лоток
    const out = Math.max(T.val('EL', s) - x, x - T.val('ER', s)),
      off = sat((out - 0.5) / 0.5);
    if (off > 0 && T.paved(x, s)) return h;
    if (kind === KIND.OLD) return h - 0.05 * smooth(0.55, 0.75, out) * smooth(1.05, 0.9, out);
    if (off > 0) h += off * (0.011 * noise2(x / 0.6, s / 1.1, 5) + 0.02 * noise2(x / 2, s / 5, 6) - 0.012);
    return h;
  }
}

/** Ровная площадка без стен — для проверок */
export const FLAT = {
  height: () => 0,
  left: () => -1e6,
  right: () => 1e6,
  slope: () => 0,
  base: () => 0,
  bend: () => 0,
  grip: () => 1,
  soft: () => 0.011,
};
