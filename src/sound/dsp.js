// Кирпичики синтеза: фильтр, звенящее тело, разовый звук. Ничего не знают о браузере: живут и в AudioWorklet, и в Node.

export const TAU = Math.PI * 2;

/** Фильтр с переменной состояния: одна пара чисел — сразу низ, середина и верх */
export class Svf {
  constructor(sr, f = 1000, q = 0.7) {
    this.sr = sr;
    this.a = this.b = this.low = this.mid = 0;
    this.set(f, q);
  }
  set(f, q) {
    const g = Math.tan(Math.PI * Math.min(0.45, f / this.sr));
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }
  band(x) {
    const v3 = x - this.b,
      v1 = this.a1 * this.a + this.a2 * v3,
      v2 = this.b + this.a2 * this.a + this.a3 * v3;
    this.a = 2 * v1 - this.a;
    this.b = 2 * v2 - this.b;
    this.low = v2;
    this.mid = v1;
    return v1 * this.k;
  }
  lo(x) {
    this.band(x);
    return this.low;
  }
  hi(x) {
    this.band(x);
    return x - this.k * this.mid - this.low;
  }
}

/** Звенящее тело: набор затухающих частот. Удар в разных местах будит их по-разному, но голос у тела один */
export class Body {
  /** @param modes [частота, за сколько секунд затихает, громкость, место: −1 слева … 1 справа] */
  constructor(sr, modes) {
    const n = (this.n = modes.length),
      F = () => new Float64Array(n);
    this.y1 = F();
    this.y2 = F();
    this.c1 = F();
    this.c2 = F();
    this.gl = F();
    this.gr = F();
    modes.forEach(([f, t, g, p = 0], i) => {
      const r = Math.exp(-6.91 / (t * sr));
      this.c1[i] = 2 * r * Math.cos((TAU * f) / sr);
      this.c2[i] = -r * r;
      this.gl[i] = 0.5 * g * Math.sqrt(0.5 * (1 - p));
      this.gr[i] = 0.5 * g * Math.sqrt(0.5 * (1 + p));
    });
    this.l = this.r = this.x1 = this.x2 = 0;
  }
  run(now) {
    const x = now - this.x2; // без этой разности тело гудело бы и ниже своих частот
    this.x2 = this.x1;
    this.x1 = now;
    let l = 0,
      r = 0;
    for (let i = 0; i < this.n; i++) {
      const y = this.c1[i] * this.y1[i] + this.c2[i] * this.y2[i] + x;
      this.y2[i] = this.y1[i];
      this.y1[i] = y;
      l += y * this.gl[i];
      r += y * this.gr[i];
    }
    this.l = l;
    this.r = r;
  }
}

/** Чем звучит тон: синус, пила, рупор сигнала (мембрана раз за период бьётся о сердечник) или пищалка */
export const TONE = { SINE: 0, SAW: 1, HORN: 2, BEEP: 3 };
export function wave(kind, a) {
  if (kind === TONE.HORN) {
    const s = Math.sin(a);
    return 0.55 * s + 1.5 * Math.exp(-11 * (1 - s)) - 0.36;
  }
  if (kind === TONE.BEEP) return Math.sin(a) + 0.33 * Math.sin(3 * a) + 0.12 * Math.sin(5 * a);
  if (kind === TONE.SAW) {
    let y = 0;
    for (let k = 1; k < 7; k++) y += Math.sin(k * a) / k;
    return y;
  }
  return Math.sin(a);
}

const MODES = 18;
/** Один разовый звук: короткий толчок будит несколько частот, поверх — шум и тон, если они нужны */
export class Voice {
  constructor(sr) {
    this.sr = sr;
    this.on = false;
    for (const k of ['c1', 'c2', 'g', 'y1', 'y2']) this[k] = new Float64Array(MODES);
    this.f = new Svf(sr);
  }
  /**
   * o: at — через сколько секунд; m — [[частота, затухание, громкость], …]; w — сколько длится касание: чем короче, тем
   * звонче; n — шум { f, to, q, t, g, up, lo, hi }: частота, куда уходит, добротность, спад, громкость, нарастание, срез
   * только сверху или только снизу; s — тон { f, to, in, t, g, up, hold, kind, form }: form — полоса, которую усиливает раструб
   */
  play(o, k, pan, bus) {
    const { sr } = this,
      m = o.m ?? [];
    this.on = true;
    this.wait = Math.round((o.at ?? 0) * sr);
    this.age = 0;
    this.nm = Math.min(MODES, m.length);
    let end = 0.02;
    for (let i = 0; i < this.nm; i++) {
      const [f, t, g] = m[i],
        r = Math.exp(-6.91 / (t * sr));
      this.c1[i] = 2 * r * Math.cos((TAU * Math.min(f, sr * 0.45)) / sr);
      this.c2[i] = -r * r;
      this.g[i] = 0.5 * g * k;
      this.y1[i] = this.y2[i] = 0;
      end = Math.max(end, t * 1.1);
    }
    this.w = Math.max(2, Math.round((o.w ?? 0.001) * sr));
    this.x1 = this.x2 = 0;
    this.f.a = this.f.b = 0;
    this.n = o.n ?? null;
    if (o.n) {
      this.ng = o.n.g * k;
      this.nd = Math.exp(-6.91 / (o.n.t * sr));
      this.nu = Math.max(1, (o.n.up ?? 0.001) * sr);
      this.ne = 1;
      this.f.set(o.n.f, o.n.q ?? 0.7);
      end = Math.max(end, (o.n.up ?? 0) + o.n.t * 1.1);
    }
    this.s = o.s ?? null;
    if (o.s) {
      this.sg = o.s.g * k;
      this.ph = 0;
      this.sd = Math.exp(-6.91 / (o.s.t * sr));
      this.su = Math.max(1, (o.s.up ?? 0.002) * sr);
      this.sh = this.su + (o.s.hold ?? 0) * sr;
      this.se = 1;
      if (o.s.form) this.f.set(o.s.form, o.s.q ?? 1.3);
      end = Math.max(end, this.sh / sr + o.s.t * 1.1);
    }
    this.end = Math.round(end * sr);
    this.l = Math.cos(((pan + 1) * Math.PI) / 4);
    this.r = Math.sin(((pan + 1) * Math.PI) / 4);
    this.bus = bus;
  }
  /** Следующий отсчёт; white — свежий шум */
  next(white) {
    if (this.wait > 0) {
      this.wait--;
      return 0;
    }
    const i = this.age++;
    let y = 0;
    if (this.nm) {
      const hit = i <= this.w ? (1 - Math.cos((TAU * i) / this.w)) / this.w : 0,
        x = hit - this.x2;
      this.x2 = this.x1;
      this.x1 = hit;
      for (let q = 0; q < this.nm; q++) {
        const v = this.c1[q] * this.y1[q] + this.c2[q] * this.y2[q] + x;
        this.y2[q] = this.y1[q];
        this.y1[q] = v;
        y += v * this.g[q];
      }
    }
    const n = this.n,
      s = this.s;
    if (n) {
      if (!(i & 31) && n.to) this.f.set(n.f * (n.to / n.f) ** Math.min(1, i / (n.t * this.sr)), n.q ?? 0.7);
      const e = i < this.nu ? i / this.nu : (this.ne *= this.nd);
      y += (n.hi ? this.f.hi(white) : n.lo ? this.f.lo(white) : this.f.band(white)) * e * this.ng;
    }
    if (s) {
      const f = s.to ? s.to + (s.f - s.to) * Math.exp(-i / this.sr / (s.in ?? 0.05)) : s.f,
        e = i < this.su ? i / this.su : i < this.sh ? 1 : (this.se *= this.sd);
      this.ph = (this.ph + f / this.sr) % 1;
      let z = wave(s.kind, this.ph * TAU);
      if (s.form) z = 0.3 * z + 1.5 * this.f.band(z);
      y += z * e * this.sg;
    }
    if (i > this.end) this.on = false;
    return y;
  }
}
