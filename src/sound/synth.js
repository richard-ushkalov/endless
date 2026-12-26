// Звуки из формул: шумы, капли, удары, эхо тоннеля. Считаются в отдельном потоке, пока открыто меню.
// Остальное — записи в assets/snd, а мотор считается на ходу в motor.js.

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
/** Чем отвечает бетонная труба на щелчок */
export function hall(c) {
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
const MAKE = {
  pink: c => {
    const f = pinkN();
    return noise(c, 5, () => f() * 0.5);
  },
  brn: c => {
    const f = brown();
    return noise(c, 5, () => f() * 0.9);
  },
  drops,
  hit0: c => crash(c, 0),
  hit1: c => crash(c, 1),
  hit2: c => crash(c, 2),
  scr: c => noise(c, 2, () => (rnd() * 2 - 1) * (rnd() < 0.5 ? 1 : 0.3)),
};
export const NAMES = Object.keys(MAKE);
export const make = (n, sr = 44100) => {
  const b = MAKE[n](FC(sr));
  return { n, sr: b.sr, ch: b.ch };
};
