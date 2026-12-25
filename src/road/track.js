// Дорога: кривизна, уклон, участки (свет, туннели, туман) и текстура изгиба для шейдеров.
import * as THREE from 'three';
import { noise1, hash, smooth, sat, lerp } from '../rng.js';
import { LAMP_P } from './plan.js';

const N = 256,
  D0 = -160,
  STEP = 4;

// Участки: город под натрием, светодиоды, лес без фонарей, туннель, туман.
const KINDS = {
  city: { lamp: 1, led: 0, fog: 1 / 420, town: 1, wood: 0.15 },
  led: { lamp: 1, led: 1, fog: 1 / 520, town: 0.8, wood: 0.2 },
  forest: { lamp: 0, led: 0, fog: 1 / 300, town: 0, wood: 1 },
  mist: { lamp: 1, led: 0, fog: 1 / 105, town: 0.2, wood: 0.8 },
  half: { lamp: 0.55, led: 0, fog: 1 / 340, town: 0.35, wood: 0.7 },
};
const ORDER = ['city', 'led', 'half', 'forest', 'mist'];
const HZ0 = [0.003, 0.0034, 0.0042],
  HZ1 = [0.0135, 0.0096, 0.0066],
  SOD = [1, 0.55, 0.205],
  LED = [0.74 * 0.92, 0.9 * 0.92, 0.92]; // те же цвета, что fogCol и lampCol в glsl.js

export class Track {
  constructor(seed) {
    this.data = new Float32Array(N * 3 * 4); // строки: изгиб, свойства участка, дымка на пути от камеры
    this.tex = new THREE.DataTexture(this.data, N, 3, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.reset(seed);
  }
  reset(seed) {
    this.seed = seed;
    this.sections = [];
    this.tunnels = [];
    let s = -400,
      i = 0,
      prev = 'city';
    this.sections.push({ s0: -1e9, kind: 'city' });
    // первые километры всегда одинаковые по настроению: фонари, чтобы разъездиться
    s = 2100 + hash(seed, 1) * 500;
    while (s < 400000) {
      let k;
      do {
        k = ORDER[(hash(seed, 7, i++) * ORDER.length) | 0];
      } while (k === prev);
      this.sections.push({ s0: s, kind: k });
      prev = k;
      s += 1300 + hash(seed, 8, i) * 1700;
    }
    let t = 3300 + hash(seed, 21) * 900;
    i = 0;
    while (t < 400000) {
      const L = 420 + hash(seed, 22, i) * 520;
      this.tunnels.push([t, t + L]);
      t += L + 4200 + hash(seed, 23, i++) * 4200;
    }
    this.tun = [1e9, 1e9];
    this.near = {};
  }
  // кривизна 1/м, ~R 900 м в самых крутых местах
  curv(s) {
    const a = smooth(150, 700, s);
    return a * (0.0008 * noise1(s / 420, this.seed + 1) + 0.00045 * noise1(s / 170, this.seed + 2));
  }
  vcurv(s) {
    return smooth(100, 600, s) * (0.00016 * noise1(s / 330, this.seed + 3) + 0.00008 * noise1(s / 140, this.seed + 4));
  }
  section(s) {
    // бинарный поиск
    let a = 0,
      b = this.sections.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (this.sections[m].s0 <= s) a = m;
      else b = m - 1;
    }
    return a;
  }
  at(s, k) {
    // плавный переход между участками
    const i = this.section(s),
      c = KINDS[this.sections[i].kind][k];
    if (i === 0) return c;
    const p = KINDS[this.sections[i - 1].kind][k],
      t = smooth(0, k === 'lamp' ? 50 : 160, s - this.sections[i].s0);
    return lerp(p, c, t);
  }
  tunnelAt(s) {
    for (const t of this.tunnels) {
      if (s < t[0] - 1) return 0;
      if (s < t[1]) return 1;
    }
    return 0;
  }
  inTunnel(s) {
    let b = -1e9;
    for (const t of this.tunnels) {
      if (t[0] - s > 200) break;
      b = Math.max(b, Math.min(s - t[0], t[1] - s));
    }
    return b;
  } // метры внутрь от ближайшего портала, снаружи меньше нуля
  camSign(k) {
    return k * 1900 + (hash(this.seed, 52, k) - 0.5) * 760;
  } // знак «фотовидеофиксация»
  camGate(k) {
    const s = this.camSign(k),
      g = Math.floor((s + 240) / LAMP_P) * LAMP_P + 8;
    return s > 200 && !this.nearBridge(g, 24) && !this.tunnelAt(s) && !this.tunnelAt(g - 30) && !this.tunnelAt(g + 30)
      ? g
      : 0;
  } // рамка с камерами через 240 м после знака
  nextCam(s) {
    for (let k = Math.floor((s - 700) / 1900); ; k++) {
      const g = this.camGate(k);
      if (g > s) return g;
    }
  }
  clear(a, b) {
    for (const t of this.tunnels) if (t[0] < b && t[1] > a) return false;
    return true;
  } // нет туннеля на отрезке
  work(k) {
    const h = i => hash(this.seed, 91 + i, k),
      L = 190 + h(1) * 110;
    let s = 2900 + k * 5400 + h(0) * 900;
    for (let i = 0; i < 4; i++, s += 520) if (this.clear(s - 420, s + L + 120)) return [s, s + L, h(2) < 0.7 ? 3 : 0];
    return null;
  } // ремонт: начало, конец, закрытая полоса
  nextWork(s) {
    for (let k = Math.max(0, Math.floor((s - 5200) / 5400)); ; k++) {
      const w = this.work(k);
      if (w && w[1] > s - 60) return w;
    }
  }
  over(j) {
    return Math.round((j * 3100 + (hash(this.seed, 61, j) - 0.5) * 1550 - 8) / 16) * 16 + 8;
  } // путепровод — посередине между мачтами
  bridge(j) {
    const s = this.over(j);
    return s > 700 && this.clear(s - 80, s + 80) ? s : 0;
  }
  nearBridge(s, r) {
    const j = Math.round(s / 3100);
    for (let i = j - 1; i <= j + 1; i++) {
      const b = this.bridge(i);
      if (b && Math.abs(b - s) < r) return b;
    }
    return 0;
  }
  gas(k) {
    const s = 1250 + k * 4700 + hash(this.seed, 95, k) * 1500,
      j = Math.round(s / 3100);
    if (Math.min(Math.abs(this.over(j) - s), Math.abs(this.over(j - 1) - s), Math.abs(this.over(j + 1) - s)) < 70)
      return 0;
    if (this.at(s, 'town') < 0.12 || !this.clear(s - 90, s + 90)) return 0;
    for (let j = Math.max(0, k - 1); j < k + 2; j++) {
      const w = this.work(j);
      if (w && w[0] - 240 < s && w[1] + 80 > s) return 0;
    }
    return s;
  } // заправка справа
  nearGas(s, r) {
    const k = Math.floor((s - 1250) / 4700);
    for (let j = Math.max(0, k - 1); j <= k + 1; j++) {
      const g = this.gas(j);
      if (g && Math.abs(g - s) < r) return g;
    }
    return 0;
  }
  nextTunnel(s) {
    for (const t of this.tunnels) if (t[1] > s - 200) return t;
    return null;
  }
  // Изгиб относительно камеры: двойной интеграл кривизны вперёд и назад.
  update(s) {
    const d = this.data,
      o = N * 4;
    let x = 0,
      hx = 0,
      y = 0,
      hy = 0;
    const i0 = -D0 / STEP;
    const put = (i, dd) => {
      const q = s + dd,
        j = i * 4,
        tn = this.tunnelAt(q);
      d[j] = x;
      d[j + 1] = y;
      d[j + 2] = this.at(q, 'lamp') * (1 - tn);
      d[j + 3] = tn;
      d[o + j] = this.at(q, 'led');
      d[o + j + 1] = this.at(q, 'fog');
      d[o + j + 2] = this.at(q, 'town');
      d[o + j + 3] = this.at(q, 'wood');
    };
    put(i0, 0);
    for (let i = i0 + 1; i < N; i++) {
      const m = s + D0 + (i - 0.5) * STEP;
      hx += this.curv(m) * STEP;
      hy += this.vcurv(m) * STEP;
      x += hx * STEP;
      y += hy * STEP;
      put(i, D0 + i * STEP);
    }
    x = y = hx = hy = 0;
    for (let i = i0 - 1; i >= 0; i--) {
      const m = s + D0 + (i + 0.5) * STEP;
      hx -= this.curv(m) * STEP;
      hy -= this.vcurv(m) * STEP;
      x -= hx * STEP;
      y -= hy * STEP;
      put(i, D0 + i * STEP);
    }
    this.haze(i0);
    this.tex.needsUpdate = true;
    const t = this.nextTunnel(s);
    this.tun = t ? [t[0] - s, t[1] - s] : [1e6, 1e6];
  }
  // Дымка копится вдоль луча: сначала та, что вокруг камеры, потом дальняя. Иначе дома города светятся посреди тёмного леса.
  haze(i0) {
    const d = this.data,
      o = N * 4,
      h = N * 8,
      col = (i, c) => {
        const lamp = d[i * 4 + 2],
          led = d[o + i * 4],
          fg = d[o + i * 4 + 1],
          town = d[o + i * 4 + 2],
          L = lamp * 0.007 * (1 + fg * 60);
        for (let k = 0; k < 3; k++) c[k] = lerp(HZ0[k], HZ1[k], town) + lerp(SOD[k], LED[k], led) * L;
        return fg;
      };
    const c = [0, 0, 0];
    for (const dir of [1, -1]) {
      let tau = 0,
        T = 1;
      const a = [0, 0, 0];
      {
        const b = col(i0, c),
          j = h + i0 * 4;
        d[j] = c[0];
        d[j + 1] = c[1];
        d[j + 2] = c[2];
        d[j + 3] = b;
      }
      for (let i = i0 + dir, n = 1; i >= 0 && i < N; i += dir, n++) {
        tau += col(i, c) * STEP;
        const T1 = Math.exp(-tau),
          w = T - T1,
          j = h + i * 4,
          q = 1 / (1 - T1);
        for (let k = 0; k < 3; k++) {
          a[k] += c[k] * w;
          d[j + k] = a[k] * q;
        }
        d[j + 3] = tau / (n * STEP);
        T = T1;
      }
    }
  }
  bend(dist, out) {
    // то же, что в шейдере, для источников света на CPU
    const t = Math.min(Math.max((dist - D0) / STEP, 0), N - 1.001),
      i = t | 0,
      f = t - i,
      d = this.data;
    out.x = lerp(d[i * 4], d[i * 4 + 4], f);
    out.y = lerp(d[i * 4 + 1], d[i * 4 + 5], f);
    return out;
  }
  sample(dist, row, ch) {
    const t = Math.min(Math.max((dist - D0) / STEP, 0), N - 1.001),
      i = t | 0,
      f = t - i,
      d = this.data,
      o = row * N * 4 + ch;
    return lerp(d[o + i * 4], d[o + i * 4 + 4], f);
  }
}
