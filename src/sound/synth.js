// Все звуки из формул, без файлов: мотор, шумы, капли, удары, радио. Считаются в отдельном потоке, пока открыто меню.
import { sat } from '../rng.js';

const SR = 32000;
const rnd = (() => {
  let s = 7;
  return () => (
    (s = Math.imul(s ^ (s >>> 15), s | 1)),
    (s ^= s + Math.imul(s ^ (s >>> 7), s | 61)),
    ((s ^ (s >>> 14)) >>> 0) / 4294967296
  );
})();
// бесшовный шум: конец плавно переходит в начало
function noise(ctx, sec, fn) {
  const n = (sec * SR) | 0,
    f = (SR * 0.25) | 0,
    a = new Float32Array(n + f);
  for (let i = 0; i < n + f; i++) a[i] = fn(i, n);
  const b = ctx.createBuffer(1, n, SR),
    o = b.getChannelData(0);
  for (let i = 0; i < n; i++) o[i] = i < f ? a[i] * Math.sqrt(i / f) + a[n + i] * Math.sqrt(1 - i / f) : a[i];
  return b;
}
const brown = () => {
  let x = 0;
  return () => (x = x * 0.985 + (rnd() * 2 - 1) * 0.16);
};
const pinkN = () => {
  let a = 0,
    b = 0,
    c = 0;
  return () => {
    const w = rnd() * 2 - 1;
    a = 0.997 * a + 0.029 * w;
    b = 0.985 * b + 0.032 * w;
    c = 0.95 * c + 0.048 * w;
    return (a + b + c + w * 0.05) * 1.6;
  };
};

// один цикл рядной шестёрки: импульсы выхлопа, впуск, резонансы трубы
function engine(ctx, rpm, load = 1) {
  // load 0 — сброс газа: глуше, неровно, с хлопками в трубе
  const cyc = 120 / rpm,
    k = Math.max(6, Math.round(1.6 / cyc)),
    n = Math.round(k * cyc * SR),
    b = ctx.createBuffer(1, n, SR),
    o = b.getChannelData(0);
  const L = n;
  const add = (at, len, fn) => {
    for (let i = 0; i < len; i++) o[(at + i) % L] += fn(i / SR);
  };
  const g = [1, 0.86, 0.97, 0.9, 1.05, 0.88],
    th = sat((rpm - 900) / 5600);
  const res = [
    [74, 30, 0.3],
    [128, 38, 0.5],
    [215, 50, 0.85],
    [385, 78, 0.7],
    [710, 125, 0.42 + 0.2 * th],
    [1280, 230, 0.16 + 0.26 * th],
    [2350, 400, 0.05 + 0.18 * th],
  ];
  if (!load)
    res.forEach((q, i) => {
      q[2] *= [1.5, 1.35, 1, 0.62, 0.4, 0.3, 0.26][i];
      q[1] *= 1.15;
    });
  for (let c = 0; c < k; c++)
    for (let q = 0; q < 6; q++) {
      const at = Math.round((c + q / 6 + (rnd() - 0.5) * (load ? 0.006 : 0.016)) * cyc * SR),
        pop = !load && rpm > 2000 && rnd() < 0.05 + 0.05 * th,
        a = g[q] * (load ? 0.93 + 0.14 * rnd() : pop ? 1.9 + rnd() : 0.45 + 0.45 * rnd());
      const len = Math.min(L, (SR * 0.1) | 0),
        ph = rnd() * 0.3;
      add(at, len, t => {
        let s = 0;
        for (const [f, d, m] of res) s += Math.sin(6.2832 * f * t + ph) * Math.exp(-t * d) * m;
        return s * a * Math.min(1, t * 2600);
      });
      add(at, (SR * 0.012) | 0, t => (rnd() * 2 - 1) * Math.exp(-t * 420) * (0.05 + 0.2 * th));
    }
  const f1 = (rpm / 60) * 1.5,
    tw = 6.2832 / SR;
  const m = (Math.round((f1 * n) / SR) * SR) / n;
  for (let i = 0; i < n; i++)
    o[i] +=
      0.05 * Math.sin(i * m * tw) +
      (0.1 + 0.1 * th) * Math.sin(i * m * 2 * tw) +
      (0.03 + 0.05 * th) * Math.sin(i * m * 8 * tw) * (0.8 + 0.2 * Math.sin(i * m * tw));
  let p = 0;
  for (let i = 0; i < n; i++) p += o[i] * o[i];
  const s = 0.2 / Math.sqrt(p / n);
  for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] * s * 1.5) * 0.8;
  return b;
}
function crash(ctx, k) {
  // k: 0 — касание, 1 — сильный удар, 2 — стекло
  const n = ((k === 2 ? 1.5 : 1.1 + k * 0.8) * SR) | 0,
    b = ctx.createBuffer(1, n, SR),
    o = b.getChannelData(0);
  let lp = 0,
    lp2 = 0;
  if (k < 2) {
    const P = Array.from({ length: 26 }, () => [90 + rnd() ** 2 * 3200, 5 + rnd() * 22, rnd() * 6.28, rnd()]);
    const T = [0, 0.035 + rnd() * 0.03, 0.11 + rnd() * 0.05, 0.2, 0.33].slice(0, 2 + k * 3);
    for (const t0 of T) {
      const a0 = t0 ? 0.55 * rnd() + 0.15 : 1,
        s0 = (t0 * SR) | 0;
      for (let i = s0; i < n; i++) {
        const t = (i - s0) / SR;
        const c = 0.1 + 0.5 * Math.exp(-t * 26);
        lp += (rnd() * 2 - 1 - lp) * c;
        let s =
          lp * Math.exp(-t * (k ? 6.5 : 15)) * 1.5 +
          Math.sin(6.2832 * (52 - 18 * Math.min(1, t * 6)) * t) * Math.exp(-t * 9) * (k ? 1.3 : 0.5);
        if (t < 0.5)
          for (let q = 0; q < 26; q += t0 ? 3 : 1) {
            const [f, d, ph, m] = P[q];
            s += Math.sin(6.2832 * f * t + ph) * Math.exp(-t * d) * m * 0.085;
          }
        o[i] += s * a0;
      }
    }
  } else
    for (let q = 0; q < 90; q++) {
      const at = (rnd() ** 2 * 1.0 * SR) | 0,
        f = 2400 + rnd() * 7000,
        d = 30 + rnd() * 80,
        a = 0.1 + 0.2 * rnd();
      for (let i = 0; i < SR * 0.16 && at + i < n; i++) {
        const t = i / SR;
        o[at + i] += Math.sin(6.2832 * f * t) * Math.exp(-t * d) * a;
      }
    }
  if (k === 2) for (let i = 0; i < SR * 0.2; i++) o[i] += (rnd() * 2 - 1) * Math.exp((-i / SR) * 32) * 0.8;
  for (let i = 0; i < n; i++) o[i] = Math.tanh(o[i] * 1.5) * 0.85 * Math.min(1, (n - i) / (SR * 0.12));
  return b;
}
// ночное радио: медленный бит и пэды, цикл 16 тактов
function radio(ctx) {
  const R = 22050,
    bpm = 82,
    bt = 60 / bpm,
    bars = 16,
    n = (bars * 4 * bt * R) | 0,
    b = ctx.createBuffer(2, n, R),
    L = b.getChannelData(0),
    Q = b.getChannelData(1);
  const hz = m => 440 * 2 ** ((m - 69) / 12);
  const CH = [
    [45, 60, 64, 67, 71],
    [41, 57, 60, 64, 67],
    [48, 55, 60, 64, 71],
    [43, 55, 59, 62, 69],
  ];
  const dry = new Float32Array(n);
  const put = (t0, len, fn, pan = 0.5, d = null) => {
    const s = (t0 * R) | 0,
      m = (len * R) | 0;
    for (let i = 0; i < m; i++) {
      const v = fn(i / R),
        j = (s + i) % n;
      if (d) d[j] += v;
      L[j] += v * Math.cos(pan * 1.57) * 1.2;
      Q[j] += v * Math.sin(pan * 1.57) * 1.2;
    }
  };
  for (let bar = 0; bar < bars; bar++) {
    const c = CH[(bar >> 1) % 4],
      t = bar * 4 * bt;
    if (!(bar & 1))
      c.slice(1).forEach((m, i) => {
        const f = hz(m),
          D = 8 * bt;
        let l1 = 0,
          l2 = 0;
        put(
          t,
          D + 0.8,
          x => {
            const e = Math.min(1, x / 1.6) * Math.min(1, Math.max(0, (D + 0.8 - x) / 0.9));
            const s = ((x * f) % 1) - 0.5 + ((x * f * 1.006 + 0.3) % 1) - 0.5 + ((x * f * 0.994 + 0.6) % 1) - 0.5;
            const k = 0.045 + 0.035 * Math.sin(x * 0.7 + i);
            l1 += (s - l1) * k;
            l2 += (l1 - l2) * k;
            return l2 * e * 0.16;
          },
          0.22 + i * 0.18,
          dry,
        );
      });
    for (const [q, ln, m] of [
      [0, 1.5, 0],
      [1.75, 0.6, 0],
      [2.5, 1.2, bar % 4 === 3 ? 7 : 0],
    ]) {
      const f = hz(c[0] - 12 + m);
      put(
        t + q * bt,
        ln * bt,
        x =>
          (Math.sin(6.2832 * f * x) + 0.25 * Math.sin(12.566 * f * x)) *
          Math.min(1, x * 90) *
          Math.exp(-x * 1.4) *
          Math.min(1, (ln * bt - x) * 40) *
          0.34,
      );
    }
    for (const q of [0, 1.5, 2.25])
      if (!(q === 2.25 && bar % 2))
        put(
          t + q * bt,
          0.32,
          x => Math.sin(6.2832 * (46 * x + 9 * (1 - Math.exp(-x * 34)))) * Math.exp(-x * 11) * 0.62,
        );
    for (const q of [1, 3]) {
      let h = 0;
      put(t + q * bt, 0.22, x => {
        const w = rnd() * 2 - 1;
        h += (w - h) * 0.35;
        return ((w - h) * 0.5 + Math.sin(6.2832 * 186 * x) * 0.35) * Math.exp(-x * 19) * 0.34;
      });
    }
    for (let q = 0; q < 8; q++) {
      let h = 0;
      const a = (q & 1 ? 0.055 : 0.085) * (0.8 + 0.4 * rnd());
      put(
        t + (q * 0.5 + (q & 1 ? 0.06 : 0)) * bt,
        0.06,
        x => {
          const w = rnd() * 2 - 1;
          h += (w - h) * 0.6;
          return (w - h) * Math.exp(-x * 75) * a * 2;
        },
        0.62,
      );
    }
    if (bar % 4 >= 1)
      for (const [q, i] of [
        [0.5, 3],
        [1.25, 4],
        [2.75, 2],
        [3.5, 3],
      ])
        if (rnd() < 0.62) {
          const f = hz(c[i] + 12);
          put(
            t + q * bt,
            1.3,
            x =>
              Math.sin(6.2832 * f * x + 1.4 * Math.sin(6.2832 * f * 2 * x) * Math.exp(-x * 7)) *
              Math.exp(-x * 3.6) *
              0.06,
            0.3 + 0.4 * rnd(),
            dry,
          );
        }
  }
  for (let d = 1; d <= 3; d++) {
    const s = (d * 0.75 * bt * R) | 0,
      g = 0.34 ** d * 1.6;
    for (let i = 0; i < n; i++) {
      const v = dry[i] * g;
      (d & 1 ? L : Q)[(i + s) % n] += v;
    }
  }
  let l = 0;
  for (let i = 0; i < n; i++) {
    if (rnd() < 0.0004) l = (rnd() - 0.5) * 0.1;
    l *= 0.7;
    L[i] = Math.tanh((L[i] + l) * 1.25) * 0.8;
    Q[i] = Math.tanh((Q[i] + l) * 1.25) * 0.8;
  }
  return b;
}
function drops(c) {
  // каждая капля — затухающий звон: мелкие щёлкают по стеклу, крупные глухо бьют в крышу
  const sr = c.sampleRate,
    n = (5 * sr) | 0,
    b = c.createBuffer(1, n, sr),
    d = b.getChannelData(0);
  for (let i = 0; i < 3400; i++) {
    const p = (rnd() * n) | 0,
      big = rnd() < 0.07,
      A = big ? 0.45 + 0.5 * rnd() : 0.06 + 0.34 * rnd() ** 3,
      f0 = big ? 210 + 360 * rnd() : 750 + 3300 * rnd() ** 1.6,
      tau = (big ? 0.008 + 0.012 * rnd() : 0.0014 + 0.0038 * rnd()) * sr,
      w = (2 * Math.PI * f0) / sr,
      L = (tau * 5) | 0;
    for (let k = 0; k < L; k++) d[(p + k) % n] += A * Math.sin(w * k) * Math.exp(-k / tau) * Math.min(1, k / 10);
  }
  let s = 0;
  for (const x of d) s += x * x;
  s = 0.17 / Math.sqrt(s / n);
  for (let i = 0; i < n; i++) d[i] = Math.tanh(d[i] * s * 1.25) / 1.25;
  return b;
}
function hall(c) {
  const IR = c.sampleRate,
    ir = c.createBuffer(2, (IR * 2.4) | 0, IR);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let l = 0;
    for (let i = 0; i < d.length; i++) {
      l += (rnd() * 2 - 1 - l) * 0.42;
      d[i] = l * Math.exp((-i / IR) * 2.6) * (i < 500 ? i / 500 : 1);
    }
  }
  return ir;
}

const FC = sr => ({
  sampleRate: sr,
  createBuffer(k, n, r) {
    const ch = Array.from({ length: k }, () => new Float32Array(n));
    return { sr: r, ch, getChannelData: i => ch[i] };
  },
});
export const RPM = [850, 1500, 2300, 3300, 4500, 5900];
const MAKE = {
  pink: c => {
    const f = pinkN();
    return noise(c, 5, () => f() * 0.5);
  },
  brn: c => {
    const f = brown();
    return noise(c, 5, () => f() * 0.9);
  },
};
RPM.forEach((r, i) => {
  MAKE['on' + i] = c => engine(c, r, 1);
  MAKE['off' + i] = c => engine(c, r, 0);
});
Object.assign(MAKE, {
  drops,
  hit0: c => crash(c, 0),
  hit1: c => crash(c, 1),
  hit2: c => crash(c, 2),
  scr: c => noise(c, 2, () => (rnd() * 2 - 1) * (rnd() < 0.5 ? 1 : 0.3)),
  radio,
  hall,
});
export const NAMES = Object.keys(MAKE).filter(n => n !== 'hall');
export const make = (n, sr = 44100) => {
  const b = MAKE[n](FC(sr));
  return { n, sr: b.sr, ch: b.ch };
};
