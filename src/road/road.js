// Дорога целиком: к оси и рядам добавлены туннели, ремонт, путепроводы, заправки и камеры. Всё это бывает только на шоссе.
import { hash, lerp, noise1, sat } from '../rng.js';
import { LAMP_P } from './plan.js';
import { Path } from './path.js';

const WORK_P = 3800; // раз в столько метров попадается ремонт, если есть место

export class Road extends Path {
  start(seed, only) {
    super.start(seed, only);
    this.memo = {}; // место под номером k спрашивают каждый такт, а считать его долго
    this.tunnels = [];
    this.dug = { s: 1900 + hash(seed, 21) * 900, i: 0 };
  }

  once(name, k, make) {
    const m = (this.memo[name] ??= new Map());
    let v = m.get(k);
    if (v === undefined) m.set(k, (v = make()));
    return v;
  }

  // ---------- туннели
  /** Достраивает список туннелей до метра s: они ложатся только на прямые куски шоссе */
  dig(s) {
    const d = this.dug;
    while (d.s < s + 1500) {
      const L = 420 + hash(this.seed, 22, d.i) * 520;
      let a = d.s,
        ok = false;
      for (let j = 0; j < 12 && !ok; j++, a += 170) ok = this.plain(a, a + L, 380);
      if (ok) {
        a -= 170;
        this.tunnels.push([a, a + L]);
        d.s = a + L + 2600 + hash(this.seed, 23, d.i) * 2600;
      } else d.s = a;
      d.i++;
    }
    return this.tunnels;
  }
  tunnelAt(s) {
    for (const t of this.dig(s)) {
      if (s < t[0] - 1) return 0;
      if (s < t[1]) return 1;
    }
    return 0;
  }
  /** Метры внутрь от ближайшего портала, снаружи меньше нуля */
  inTunnel(s) {
    let b = -1e9;
    for (const t of this.dig(s)) {
      if (t[0] - s > 200) break;
      b = Math.max(b, Math.min(s - t[0], t[1] - s));
    }
    return b;
  }
  nextTunnel(s) {
    for (const t of this.dig(s)) if (t[1] > s - 200) return t;
    return null;
  }
  /** Нет туннеля на отрезке */
  clear(a, b) {
    for (const t of this.dig(b)) if (t[0] < b && t[1] > a) return false;
    return true;
  }

  // ---------- камеры
  /** Знак «фотовидеофиксация» */
  camSign(k) {
    return k * 1900 + (hash(this.seed, 52, k) - 0.5) * 760;
  }
  /** Рамка с камерами через 240 м после знака */
  camGate(k) {
    return this.once('cam', k, () => this.gate(k));
  }
  gate(k) {
    const s = this.camSign(k),
      g = Math.floor((s + 240) / LAMP_P) * LAMP_P + 8;
    return s > 200 &&
      this.plain(s, g, 60) &&
      !this.nearBridge(g, 24) &&
      !this.tunnelAt(s) &&
      !this.tunnelAt(g - 30) &&
      !this.tunnelAt(g + 30)
      ? g
      : 0;
  }
  nextCam(s) {
    const k0 = Math.floor((s - 700) / 1900);
    for (let k = k0; k < k0 + 6; k++) {
      const g = this.camGate(k);
      if (g > s) return g;
    }
    return s + 9000;
  }

  // ---------- ремонт: начало, конец, закрытый ряд
  work(k) {
    return this.once('work', k, () => {
      const h = i => hash(this.seed, 91 + i, k),
        L = 190 + h(1) * 110;
      let s = 2900 + k * WORK_P + h(0) * 600;
      for (let i = 0; i < 8; i++, s += 300)
        if (this.plain(s - 300, s + L + 60, 120) && this.clear(s - 420, s + L + 120))
          return [s, s + L, h(2) < 0.7 ? 3 : 0];
      return null;
    });
  }
  nextWork(s) {
    const k0 = Math.max(0, Math.floor((s - 2900) / WORK_P) - 1);
    for (let k = k0; k < k0 + 4; k++) {
      const w = this.work(k);
      if (w && w[1] > s - 60) return w;
    }
    return null;
  }

  // ---------- путепроводы: посередине между мачтами
  over(j) {
    return Math.round((j * 3100 + (hash(this.seed, 61, j) - 0.5) * 1550 - 8) / 16) * 16 + 8;
  }
  bridge(j) {
    return this.once('over', j, () => {
      const s = this.over(j);
      return s > 700 && this.plain(s, s, 150) && this.clear(s - 80, s + 80) ? s : 0;
    });
  }
  nearBridge(s, r) {
    const j = Math.round(s / 3100);
    for (let i = j - 1; i <= j + 1; i++) {
      const b = this.bridge(i);
      if (b && Math.abs(b - s) < r) return b;
    }
    return 0;
  }

  // ---------- заправки справа
  gas(k) {
    return this.once('gas', k, () => this.station(k));
  }
  station(k) {
    const s = 1250 + k * 4700 + hash(this.seed, 95, k) * 1500,
      j = Math.round(s / 3100);
    if (!this.plain(s - 60, s + 60, 200)) return 0;
    if (Math.min(Math.abs(this.over(j) - s), Math.abs(this.over(j - 1) - s), Math.abs(this.over(j + 1) - s)) < 70)
      return 0;
    if (this.at(s, 'town') < 0.12 || !this.clear(s - 90, s + 90)) return 0;
    for (let i = Math.max(0, k - 1); i < k + 2; i++) {
      const w = this.work(i);
      if (w && w[0] - 240 < s && w[1] + 80 > s) return 0;
    }
    return s;
  }
  nearGas(s, r) {
    const k = Math.floor((s - 1250) / 4700);
    for (let j = Math.max(0, k - 1); j <= k + 1; j++) {
      const g = this.gas(j);
      if (g && Math.abs(g - s) < r) return g;
    }
    return 0;
  }

  // ---------- перекрёстки проспекта
  /** Перекрёсток номер k участка q: через 96 м, последний — не у самого края */
  crossing(q, k) {
    const s = q.s0 + 118 + k * 96;
    return k >= 0 && s < q.s1 - 90 ? s : 0;
  }
  /** Ближайший впереди перекрёсток или ноль */
  nextCrossing(s) {
    const q = this.on(s);
    if (q.type !== 'avenue') return 0;
    return this.crossing(q, Math.max(0, Math.ceil((s - q.s0 - 118) / 96)));
  }

  /** Дождь: от мороси до ливня */
  rainAt(s) {
    const base = 0.72 + 0.42 * noise1(s / 1500, this.seed + 9);
    return lerp(sat(base), 1, this.val('HILLS', s) * 0.6);
  }
}
