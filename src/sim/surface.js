// Полотно дороги: высота асфальта под колесом, в метрах. Одна функция и для своей машины, и для потока,
// поэтому на одной и той же кочке вздрагивают все. Спектр неровностей — дорога класса B по ISO 8608.
import { hash, sat, smooth } from '../rng.js';
import { KIND } from '../road/plan.js';
import { Wear } from './wear.js';

/** Неровности подстилки: высота, м; длина волны поперёк и вдоль дороги, м; зерно. Те же числа у кисти полотна */
export const WAVES = [
  [0.0095, 9, 31, 1],
  [0.006, 3.2, 11.5, 2],
  [0.0036, 1.5, 4.3, 3],
  [0.0018, 0.8, 1.7, 4],
];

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
    this.wear = new Wear(road); // колеи, ямы, заплатки, трещины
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

  /** Высота полотна в точке: x поперёк дороги, s вдоль */
  height(x, s) {
    const T = this.road,
      kind = T.int('KIND', s),
      rough = kind === KIND.DIRT ? 2.6 : kind === KIND.OLD ? 1.5 : T.tunnelAt(s) ? 0.45 : 1;
    const X = x + T.xoff; // неровности у обеих ветвей развилки общие
    let h = 0;
    for (const [a, wx, ws, k] of WAVES) h += a * noise2(X / wx, s / ws, k);
    h *= rough;
    if (kind !== KIND.DIRT) h += this.wear.height(x, s) + (T.swell?.(x, s) ?? 0);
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
