// Полотно дороги: высота асфальта под колесом, в метрах. Одна функция и для своей машины, и для потока,
// поэтому на одной и той же кочке вздрагивают все. Спектр неровностей — дорога класса B по ISO 8608.
import { hash, sat, smooth } from '../rng.js';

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
  /** @param track трасса: по ней видно, где туннель и новый асфальт */
  constructor(track) {
    this.track = track;
  }

  /** Поперечный шов номер k: место, высота валика и глубина просадки */
  crack(k) {
    const seed = this.track.seed;
    if (hash(seed, 301, k) > 0.72) return null;
    return {
      s: (k + hash(seed, 302, k)) * CRACK_STEP,
      h: 0.004 + 0.006 * hash(seed, 303, k),
      skew: (hash(seed, 304, k) - 0.5) * 0.5,
      tar: hash(seed, 305, k) < 0.55 ? 1 : 0,
      id: hash(seed, 306, k),
    };
  }

  /** Выбоина номер k: центр, глубина, полуоси. Их же рисует шейдер дороги */
  hole(k) {
    const seed = this.track.seed;
    if (hash(seed, 311, k) > 0.62) return null;
    const lane = (hash(seed, 312, k) * 4) | 0,
      side = hash(seed, 313, k) < 0.5 ? -1 : 1;
    const s = (k + hash(seed, 314, k)) * HOLE_STEP;
    if (s < 250 || this.track.tunnelAt(s)) return null;
    return {
      x: -5.4 + lane * 3.6 + side * (0.55 + 0.5 * hash(seed, 315, k)),
      s,
      depth: 0.014 + 0.02 * hash(seed, 316, k),
      rx: 0.2 + 0.22 * hash(seed, 317, k),
      rs: 0.28 + 0.4 * hash(seed, 318, k),
    };
  }

  /** Швы и выбоины на участке — для шейдера дороги: он рисует ровно те, на которых трясёт */
  between(s0, s1) {
    const cracks = [],
      holes = [];
    for (let k = Math.floor(s0 / CRACK_STEP) - 1; k * CRACK_STEP < s1; k++) {
      const c = this.crack(k);
      if (c && c.s > s0 && c.s < s1) cracks.push(c);
    }
    for (let k = Math.floor(s0 / HOLE_STEP) - 1; k * HOLE_STEP < s1; k++) {
      const o = this.hole(k);
      if (o && o.s > s0 && o.s < s1) holes.push(o);
    }
    return { cracks, holes };
  }

  /** Высота полотна в точке: x поперёк дороги, s вдоль */
  height(x, s) {
    const smoothRoad = this.track.tunnelAt(s) ? 0.45 : 1;
    let h =
      0.0095 * noise2(x / 9, s / 31, 1) +
      0.006 * noise2(x / 3.2, s / 11.5, 2) +
      0.0036 * noise2(x / 1.5, s / 4.3, 3) +
      0.0018 * noise2(x / 0.8, s / 1.7, 4);
    h *= smoothRoad;
    const k = Math.floor(s / CRACK_STEP);
    for (let i = k - 1; i <= k + 1; i++) {
      const c = this.crack(i);
      if (!c) continue;
      const d = (s - c.s - c.skew * x) / 0.16;
      if (d > 2.5 || d < -2.5) continue;
      h += c.h * smoothRoad * Math.exp(-d * d);
    }
    const j = Math.floor(s / HOLE_STEP);
    for (let i = j - 1; i <= j + 1; i++) {
      const o = this.hole(i);
      if (!o) continue;
      const dx = (x - o.x) / o.rx,
        ds = (s - o.s) / o.rs,
        q = dx * dx + ds * ds;
      if (q < 1) h -= o.depth * smooth(1, 0.45, q);
    }
    // за краевой линией обочина: щебень и волны
    const off = sat((x - 7.7) / 0.5);
    if (off > 0) h += off * (0.011 * noise2(x / 0.6, s / 1.1, 5) + 0.02 * noise2(x / 2, s / 5, 6) - 0.012);
    return h;
  }
}

/** Ровная площадка для проверок */
export const FLAT = { height: () => 0 };
