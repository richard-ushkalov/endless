// Музыка, которая сочиняется на ходу: ночной джангл, 168 ударов в минуту. Один темп слышится и спокойным (барабан бьёт
// вдвое реже), и быстрым, поэтому между прогулкой и погоней нет склейки: слои входят и уходят по тактам. Скорость
// добавляет барабаны и бас, полиция меняет аккорды на тревожные, каждый обгон — нота в ритм, авария останавливает
// ленту. Готовых кусков нет: аккорды, мотив и сбивки собирает номер трассы, у каждой дороги своя пьеса.
import { Svf, TAU, Voice } from './dsp.js';

const sat = x => (x < 0 ? 0 : x > 1 ? 1 : x),
  mix = (a, b, t) => a + (b - a) * t,
  smooth = (a, b, x) => {
    const t = sat((x - a) / (b - a));
    return t * t * (3 - 2 * t);
  },
  hz = m => 440 * 2 ** ((m - 69) / 12);

/** Аккорды: бас, надстройка в полутонах от тоники и ступени лада, которые под этим аккордом звучат иначе */
const C = {
  i: [0, [3, 7, 10, 14]],
  iv: [5, [0, 3, 8, 7]],
  IV: [5, [9, 0, 3, 7], { 8: 9 }], // дорийская субдоминанта: светлеет на миг
  VI: [8, [0, 3, 7, 10]],
  III: [3, [7, 10, 2, 5]],
  VII: [10, [2, 5, 7, 0]],
  v: [7, [10, 2, 5, 0]],
  // тревожные
  t: [0, [3, 7, 2, 0]],
  bII: [0, [1, 5, 8, 0], { 2: 1 }], // чужой аккорд над прежним басом
  V: [7, [11, 2, 5, 8], { 10: 11 }],
  dim: [0, [3, 6, 9, 0], { 7: 6, 8: 9 }],
};
const CALM = [
    ['i', 'VI', 'iv', 'v'],
    ['i', 'IV', 'i', 'VI'],
    ['VI', 'v', 'i', 'i'],
    ['iv', 'v', 'VI', 'VII'],
    ['i', 'III', 'VI', 'IV'],
  ],
  DRIVE = [
    ['i', 'VII', 'VI', 'v'],
    ['i', 'i', 'VI', 'VII'],
    ['i', 'IV', 'VI', 'v'],
    ['VI', 'VII', 'i', 'III'],
  ],
  CHASE = [
    ['t', 'bII', 't', 'V'],
    ['t', 't', 'bII', 'dim'],
    ['t', 'VI', 'bII', 'V'],
  ];
const SCALE = [0, 2, 3, 5, 7, 8, 10]; // натуральный минор
/** Где в двух тактах стоят ноты мотива */
const RHYTHM = [
  [0, 3, 6, 10, 16, 19, 22],
  [0, 6, 12, 14, 20, 26],
  [4, 7, 10, 14, 22, 28],
  [0, 3, 8, 11, 16, 22, 26],
  [2, 6, 8, 14, 18, 24],
];
/** Рисунки барабанов: шаг → сила. k — бочка, s — малый, g — тихие дроби малого, h — тарелочки */
const HALF = [
    { k: { 0: 1, 7: 0.5 }, s: { 8: 0.9 }, g: { 14: 0.25 } },
    { k: { 0: 1, 10: 0.7 }, s: { 8: 0.9 }, g: { 5: 0.2, 15: 0.3 } },
    { k: { 0: 1, 3: 0.4, 11: 0.6 }, s: { 8: 0.9 }, g: { 13: 0.25 } },
  ],
  STEP = [
    { k: { 0: 1, 10: 0.95 }, s: { 4: 1, 12: 1 }, g: { 7: 0.3, 9: 0.22, 15: 0.3 } },
    { k: { 0: 1, 10: 0.95 }, s: { 4: 1, 12: 1 }, g: { 6: 0.2, 9: 0.3, 14: 0.35 } },
    { k: { 0: 1, 2: 0.6, 10: 0.95 }, s: { 4: 1, 12: 1 }, g: { 7: 0.32, 9: 0.26 } },
    { k: { 0: 1, 7: 0.5, 10: 0.9 }, s: { 4: 1, 12: 0.95 }, g: { 9: 0.3, 15: 0.34 } },
  ],
  // ломаный бит: малый уходит с сильной доли
  BREAK = [
    { k: { 0: 1, 2: 0.9, 10: 0.95, 11: 0.8 }, s: { 4: 1, 12: 1 }, g: { 7: 0.45, 9: 0.4, 15: 0.45 } },
    { k: { 0: 1, 2: 0.9, 10: 0.9 }, s: { 4: 1, 14: 1 }, g: { 7: 0.45, 9: 0.4, 12: 0.3 } },
    { k: { 2: 0.9, 3: 0.8, 10: 1 }, s: { 4: 1, 14: 0.95 }, g: { 1: 0.35, 7: 0.45, 9: 0.45, 12: 0.35 } },
    { k: { 0: 1, 6: 0.7, 10: 0.95 }, s: { 4: 1, 11: 0.7, 14: 1 }, g: { 1: 0.3, 7: 0.4, 9: 0.45 } },
  ];

const jit = (r, a) => 1 - a + 2 * a * r();
/** Установка: каждый барабан — толчки для Voice */
const KIT = {
  kick: (v, r) => [
    { s: { f: 185, to: 52, in: 0.021, t: 0.26, g: 0.85 * v, up: 0.0008 } },
    {
      w: 0.0007,
      m: [
        [1900, 0.008, 0.16 * v],
        [3400, 0.005, 0.12 * v],
      ],
    },
  ],
  snare: (v, r) => [
    {
      w: 0.0008,
      m: [
        [196 * jit(r, 0.01), 0.13, 0.62 * v],
        [331 * jit(r, 0.01), 0.09, 0.4 * v],
        [508, 0.05, 0.18 * v],
      ],
    },
    { n: { f: 2700 + 900 * v, q: 0.5, t: 0.17, g: 0.62 * v, up: 0.0006 } },
    { n: { f: 6800, q: 0.6, t: 0.11, g: 0.3 * v, up: 0.0004 } },
  ],
  ghost: (v, r) => [
    {
      w: 0.001,
      m: [
        [214 * jit(r, 0.02), 0.07, 0.3 * v],
        [360, 0.05, 0.2 * v],
      ],
    },
    { n: { f: 3100 * jit(r, 0.1), q: 0.7, t: 0.06, g: 0.5 * v, up: 0.0008 } },
  ],
  hat: (v, r) => [
    {
      w: 0.0003,
      m: [
        [5400, 0.018, 0.05 * v],
        [7300, 0.02, 0.06 * v],
        [9100, 0.016, 0.05 * v],
      ],
    },
    { n: { f: 7600, q: 0.7, t: 0.04 * jit(r, 0.2), g: 0.52 * v, hi: 1 } },
  ],
  open: v => [
    {
      w: 0.0003,
      m: [
        [4900, 0.12, 0.04 * v],
        [6700, 0.14, 0.05 * v],
        [8800, 0.12, 0.04 * v],
      ],
    },
    { n: { f: 7200, q: 0.7, t: 0.22, g: 0.46 * v, hi: 1 } },
  ],
  ride: (v, r) => [
    {
      w: 0.0003,
      m: [
        [2310, 0.3, 0.03 * v],
        [3270, 0.4, 0.05 * v],
        [4410, 0.42, 0.05 * v],
        [5830, 0.36, 0.05 * v],
        [7610, 0.3, 0.045 * v],
        [9470, 0.2, 0.03 * v],
      ],
    },
    { n: { f: 8200, q: 0.8, t: 0.12, g: 0.18 * v, hi: 1 } },
  ],
  crash: v => [
    { n: { f: 5200, to: 3600, q: 0.35, t: 2.6, g: 0.3 * v, up: 0.002 } },
    {
      w: 0.0004,
      m: [
        [2900, 1.4, 0.03 * v],
        [4310, 1.6, 0.04 * v],
        [6170, 1.3, 0.04 * v],
        [8230, 1, 0.03 * v],
      ],
    },
  ],
  back: v => [{ n: { f: 2400, to: 6400, q: 0.5, t: 0.04, g: 0.26 * v, up: 1.36 } }], // тарелка наоборот
  rim: (v, r) => [
    {
      w: 0.0005,
      m: [
        [820 * jit(r, 0.02), 0.03, 0.26 * v],
        [1710, 0.022, 0.3 * v],
        [2540, 0.012, 0.12 * v],
      ],
    },
  ],
  shake: (v, r) => [{ n: { f: 5600 * jit(r, 0.12), q: 0.9, t: 0.045, g: 0.3 * v, up: 0.012 } }],
  tom: (v, r, f) => [
    { s: { f: f * 1.7, to: f, in: 0.03, t: 0.32, g: 0.6 * v, up: 0.001 } },
    { n: { f: 900, q: 0.6, t: 0.05, g: 0.3 * v } },
  ],
};

/** Пила без ступеньки: излом сглажен на один отсчёт, иначе верх звенит */
const blep = (p, d) => (p < d ? ((p /= d), p + p - p * p - 1) : p > 1 - d ? ((p = (p - 1) / d), p * p + p + p + 1) : 0);
const saw = (p, d) => 2 * p - 1 - blep(p, d);

/** Комната: пластина Датторро, два бака, через которые звук ходит по кругу */
class Plate {
  constructor(sr) {
    const k = sr / 29761,
      line = n => ({ b: new Float32Array(Math.ceil(n * k) + 40), n: Math.round(n * k), i: 0 });
    this.k = k;
    this.pre = line(700);
    this.d = [142, 107, 379, 277].map(line);
    this.a = [line(672), line(1800), line(908), line(2656)];
    this.t = [line(4453), line(3720), line(4217), line(3163)];
    this.lp = [0, 0];
    this.in = 0;
    this.lfo = 0;
    this.fb = [0, 0];
    this.sr = sr;
    this.decay = 0.7;
    this.damp = 0.32;
  }
  static tap(l, n) {
    let j = l.i - n;
    if (j < 0) j += l.b.length;
    return l.b[j];
  }
  static put(l, v) {
    l.b[l.i] = v;
    if (++l.i >= l.b.length) l.i = 0;
  }
  static pass(l, x, g, n = l.n) {
    const d = Plate.tap(l, n),
      v = x - g * d;
    Plate.put(l, v);
    return d + g * v;
  }
  run(x) {
    const { pre, d, a, t, k } = this,
      { tap, put, pass } = Plate,
      D = this.decay;
    put(pre, x);
    this.in += (tap(pre, pre.n) - this.in) * 0.75;
    let v = pass(d[0], this.in, 0.75);
    v = pass(d[1], v, 0.75);
    v = pass(d[2], v, 0.625);
    v = pass(d[3], v, 0.625);
    this.lfo += 0.9 / this.sr;
    if (this.lfo > 1) this.lfo -= 1;
    const w = Math.round(9 * k * Math.sin(this.lfo * TAU));
    let p = pass(a[0], v + D * this.fb[1], -0.7, a[0].n + w);
    const e0 = tap(t[0], t[0].n);
    put(t[0], p);
    this.lp[0] += (e0 - this.lp[0]) * (1 - this.damp);
    p = pass(a[1], this.lp[0] * D, 0.5);
    this.fb[0] = tap(t[1], t[1].n);
    put(t[1], p);
    p = pass(a[2], v + D * this.fb[0], -0.7, a[2].n - w);
    const e1 = tap(t[2], t[2].n);
    put(t[2], p);
    this.lp[1] += (e1 - this.lp[1]) * (1 - this.damp);
    p = pass(a[3], this.lp[1] * D, 0.5);
    this.fb[1] = tap(t[3], t[3].n);
    put(t[3], p);
    const q = (l, n) => tap(l, Math.round(n * k));
    this.l =
      0.6 *
      (q(t[2], 266) + q(t[2], 2974) - q(a[3], 1913) + q(t[3], 1996) - q(t[0], 1990) - q(a[1], 187) - q(t[1], 1066));
    this.r =
      0.6 *
      (q(t[0], 353) + q(t[0], 3627) - q(a[1], 1228) + q(t[1], 2673) - q(t[2], 2111) - q(a[3], 335) - q(t[3], 121));
  }
}

const PADS = 10,
  KEYS = 10;

export class Score {
  constructor(sr, seed = 1) {
    this.sr = sr;
    this.voices = Array.from({ length: 26 }, () => new Voice(sr));
    this.pads = Array.from({ length: PADS }, () => ({ f: 0, g: 0, to: 0, a: 0, b: 0, c: 0, m: 0 }));
    this.keys = Array.from({ length: KEYS }, () => ({ t: 9, p: 0, q: 0, f: 0, g: 0, l: 0.7, r: 0.7, kind: 0 }));
    this.plate = new Plate(sr);
    const F = (f, q) => new Svf(sr, f, q);
    this.f = {
      padL: F(900, 0.8),
      padR: F(900, 0.8),
      reese: F(500, 1.6),
      reese2: F(110, 0.7),
      arp: F(1800, 2.4),
      crush: F(9500, 0.6),
      dipL: F(16000, 0.7),
      dipR: F(16000, 0.7),
      low: F(30, 0.7),
    };
    this.echo = {
      l: new Float32Array(Math.ceil(sr * 0.7)),
      r: new Float32Array(Math.ceil(sr * 0.7)),
      i: 0,
      a: 0,
      b: 0,
    };
    this.to = { on: 0, e: 0, heat: 0, ts: 1, room: 0 };
    this.start(seed);
  }
  rnd() {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s;
    return (s >>> 0) / 4294967296;
  }
  pick(a) {
    return a[(this.rnd() * a.length) | 0];
  }
  set(o) {
    Object.assign(this.to, o);
  }
  /** Новая пьеса: тональность, аккорды и мотив берутся из номера трассы */
  start(seed) {
    this.seed = (Math.imul(seed | 0, 2654435761) ^ 0x5f3759df) | 1;
    for (let i = 0; i < 8; i++) this.rnd();
    this.key = 31 + ((this.rnd() * 6) | 0); // от соль до до контроктавы: ниже колонки телефона и ноутбука молчат
    this.bar = -1;
    this.six = 15;
    this.wait = 0; // отсчётов до следующего шага
    this.odd = 0;
    this.e = this.heat = this.on = 0;
    this.rate = 1;
    this.halt = 0; // лента останавливается
    this.lay = { pad: 0, ep: 0, sub: 0, drum: 0, hat: 0, reese: 0, arp: 0 }; // громкость слоёв
    this.aim = { ...this.lay };
    this.beat = 0; // 0 — без барабанов, 1 — вдвое реже, 2 — обычный, 3 — ломаный
    this.dip = 0; // фильтр прикрылся: серия сгорела
    this.duck = 0; // бочка на миг прижимает остальное
    this.bass = { f: hz(this.key), to: hz(this.key), g: 0, aim: 0, p: 0 };
    this.saws = [0, 0.33, 0.66];
    this.lfo = 0;
    this.todo = []; // ноты обгонов, которые ждут своего шага
    this.arp = { f: 0, p: 0, g: 0 };
    this.chord = C.i;
    this.mood = 'calm';
    this.prog = this.pick(CALM);
    this.motif = this.compose();
    for (const p of this.pads) Object.assign(p, { to: 0, a: this.rnd(), b: this.rnd(), c: this.rnd() });
  }
  /** Мотив: ритм и ходы по ступеням; под каждым аккордом он ложится на свои ноты */
  compose() {
    const at = this.pick(RHYTHM);
    let d = this.pick([0, 2, 4]);
    return at.map((s, i) => {
      const n = { s, d, v: 0.6 + 0.4 * this.rnd(), len: 1 };
      d += this.pick(i % 3 === 2 ? [-3, -2, 2] : [-1, -1, 1, 1, 2, -2]);
      d = Math.max(-3, Math.min(7, d));
      return n;
    });
  }
  /** Обгон: нота прозвучит на ближайшей шестнадцатой. n — который в серии */
  take(n = 1, zig = false) {
    if (this.todo.length < 3) this.todo.push({ n, zig });
  }
  burn() {
    this.dip = 1;
  }
  /** Авария: питание пропало, лента тянет и встаёт */
  stop() {
    this.halt = 1;
  }

  // ---------- по шагам
  hit(name, v, at = 0, pan = 0, x) {
    for (const o of KIT[name](v, () => this.rnd(), x)) {
      const q =
        this.voices.find(q => !q.on) ??
        this.voices.reduce((a, b) => (a.age / (a.end + 1) > b.age / (b.end + 1) ? a : b));
      q.play(at ? { ...o, at: (o.at ?? 0) + at } : o, 1, pan, 0);
    }
  }
  /** Нота клавиш: kind — электропиано, колокольчик обгона или тревога */
  play(m, v, pan = 0, kind = 0) {
    const q = this.keys.reduce((a, b) => (a.t > b.t ? a : b)),
      fall = k => Math.exp(-k / this.sr),
      [amp, bend, ratio, index, floor] = [
        [2.1, 3.6, 1, 1.25, 0.18],
        [2.8, 7, 3.003, 2.3, 0],
        [11, 0.1, 1.41, 2.6, 0],
      ][kind];
    Object.assign(q, { t: 0, p: 0, q: 0, f: hz(m), g: v, kind, ratio, floor, a: 1, i: index, n: kind ? 0 : 0.5 });
    Object.assign(q, { ka: fall(amp), ki: fall(bend), kn: fall(26) });
    Object.assign(q, { l: Math.cos(((pan + 1) * Math.PI) / 4), r: Math.sin(((pan + 1) * Math.PI) / 4) });
  }
  /** Ступень лада → нота не ниже lo */
  note(d, lo) {
    const o = Math.floor(d / 7),
      n = SCALE[((d % 7) + 7) % 7],
      base = this.key + (this.chord[2]?.[n] ?? n) + 12 * o;
    return base + 12 * Math.ceil((lo - this.key) / 12);
  }
  /** Ближайшая к m нота аккорда */
  snap(m) {
    let best = m,
      far = 99;
    for (const c of [this.chord[0], ...this.chord[1]])
      for (let o = -1; o < 6; o++) {
        const q = this.key + c + 12 * o,
          d = Math.abs(q - m);
        if (d < far) ((far = d), (best = q));
      }
    return best;
  }
  /** Новый аккорд: голоса идут к ближайшим нотам, поэтому слышно движение, а не скачок */
  change(name) {
    this.chord = C[name];
    const want = this.chord[1].map(c => {
        let m = this.key + c;
        while (m < 57) m += 12;
        return m;
      }),
      live = this.pads.filter(p => p.to > 0);
    for (const p of live) {
      const i = want.indexOf(p.m);
      if (i >= 0)
        want.splice(i, 1); // общая нота тянется дальше
      else p.to = 0;
    }
    for (const m of want) {
      const p = this.pads.filter(p => !p.to).reduce((a, b) => (a.g < b.g ? a : b));
      p.m = m;
      p.f = hz(m);
      p.to = 1;
    }
  }
  bars() {
    const { to } = this,
      h = to.heat,
      e = to.e;
    this.bar++;
    const part = this.bar % 32,
      chase = h > 0.25,
      mood = chase ? 'chase' : e > 0.5 ? 'drive' : 'calm';
    // лад меняется на границе четырёх тактов, а полиция ждать не заставляет: два такта
    if (mood !== this.mood && this.bar % (chase || this.mood === 'chase' ? 2 : 4) === 0) {
      this.mood = mood;
      this.prog = this.pick({ calm: CALM, drive: DRIVE, chase: CHASE }[mood]);
      if (chase) this.hit('crash', 0.9);
    } else if (part === 0 && this.bar) {
      this.prog = this.pick({ calm: CALM, drive: DRIVE, chase: CHASE }[this.mood]);
      if (this.rnd() < 0.6) this.motif = this.compose();
    }
    if (this.bar % 2 === 0) this.change(this.prog[(this.bar / 2) % 4]);
    // передышка посреди куска: барабаны уходят, чтобы вернуться
    const rest = part >= 16 && part < 20 && h < 0.3 && this.beat > 1 && e < 0.92;
    this.rest = rest;
    this.beat = this.bar < 2 ? 0 : e < 0.14 && !chase ? 0 : e < 0.42 && !chase ? 1 : e < 0.72 && h < 0.55 ? 2 : 3;
    const b = this.beat;
    Object.assign(this.aim, {
      pad: rest ? 1 : mix(0.95, chase ? 0.5 : 0.62, sat(e * 1.2)),
      ep: rest ? 1 : mix(0.95, 0.55, e) * (chase ? 0.6 : 1),
      sub: this.bar < 4 && !chase ? 0 : rest ? 0.35 : b ? 1 : 0.55,
      drum: rest ? 0 : b ? 1 : 0,
      hat: rest ? 0.7 : b ? 1 : 0.6,
      reese: rest ? 0 : chase ? 0.55 + 0.4 * h : smooth(0.55, 0.95, e) * 0.75,
      arp: rest ? 0.25 : smooth(0.66, 0.95, e) * 0.8 + (chase ? 0.3 : 0),
    });
    if (part === 20 || (part === 0 && this.bar && b > 1)) this.hit('crash', 0.8);
    if (part === 19 || part === 31) this.hit('back', b > 1 || rest ? 1 : 0.5);
    this.look = this.pick(b === 1 ? HALF : b === 2 ? STEP : BREAK);
    if (this.bar % 4 !== 3 && b > 1) this.look = (b === 2 ? STEP : BREAK)[this.bar % 2]; // узнаваемая пара, четвёртый такт свободен
    this.fill = b > 1 && !rest && (this.bar % 8 === 7 || (chase && this.bar % 4 === 3 && this.rnd() < 0.5));
    this.riff = this.pick([0, 1, 2]);
  }
  step() {
    this.six = (this.six + 1) % 16;
    if (!this.six) this.bars();
    const { six: i, bar, beat, look, to } = this,
      r = () => this.rnd(),
      late = i & 1 ? 0.009 : 0, // нечётные шестнадцатые чуть позже: машина, но не метроном
      e = to.e,
      h = to.heat,
      D = this.lay.drum > 0.02 || this.aim.drum > 0;
    // ---------- барабаны
    if (beat && D && this.aim.drum) {
      const fill = this.fill && i >= 8;
      if (look.k[i] && !(fill && i > 11)) {
        this.hit('kick', look.k[i], late);
        this.duck = 1;
      }
      if (fill) {
        // сбивка: дробь малого, которая набирает силу, или томы вниз
        if (this.riff === 0) this.hit(i % 2 ? 'ghost' : 'snare', 0.4 + 0.06 * (i - 8), late, 0.1);
        else if (this.riff === 1 && i % 3 !== 1) this.hit('tom', 0.8, late, 0.5 - 0.12 * (i - 8), 170 - 13 * (i - 8));
        else if (this.riff === 2)
          this.hit(
            i === 8 || i === 11 || i === 14 ? 'snare' : 'ghost',
            i === 8 || i === 11 || i === 14 ? 0.9 : 0.4,
            late,
          );
      } else {
        if (look.s[i]) this.hit('snare', look.s[i] * (beat === 1 ? 0.8 : 1), late);
        if (look.g[i] && r() < 0.85) this.hit('ghost', look.g[i] * (0.7 + 0.6 * r()), late, 0.12);
      }
    }
    const hat =
      beat === 0
        ? i % 4 === 2
          ? 0.25
          : 0
        : beat === 1
          ? i % 2
            ? 0.12
            : i % 4
              ? 0.5
              : 0.3
          : i % 2
            ? 0.16 + 0.2 * e
            : i % 4
              ? 0.72
              : 0.42;
    if (hat && this.aim.hat) {
      if (beat < 2) this.hit('shake', hat * (0.7 + 0.5 * r()), late, 0.35);
      else if (i === 14 && bar % 2) this.hit('open', 0.5, late, 0.2);
      else this.hit('hat', hat * (0.75 + 0.4 * r()), late, 0.22);
    }
    if (beat === 3 && i % 4 === 0 && !this.rest) this.hit('ride', 0.6 + 0.3 * h, 0, -0.35);
    if (beat === 0 && bar > 1 && i === 8) this.hit('rim', 0.4, 0, -0.2);
    // ---------- бас
    const B = this.bass,
      low = this.key + this.chord[0],
      deep = low > this.key + 7 ? low - 12 : low;
    if (beat > 1 ? i === 0 || i === 10 || (i === 7 && bar % 2) : i === 0 || (i === 11 && bar % 2)) {
      B.to = hz(deep);
      B.aim = 1;
      B.hold = beat > 1 ? (i === 0 ? 5.5 : 4.5) : 9;
    }
    if (beat > 1 && i === 14 && bar % 4 === 3) ((B.to = hz(deep + 7)), (B.hold = 2)); // подход к следующему аккорду
    if (B.hold !== undefined && (B.hold -= 1) <= 0) B.aim = 0;
    // ---------- мотив
    const two = (bar % 2) * 16 + i,
      turn = bar % 8,
      play = turn < 4 || turn > 5 || this.rest; // два такта из восьми молчит: дышит
    if (play)
      for (const n of this.motif)
        if (n.s === two && r() < mix(0.75, 0.95, e)) {
          const strong = n.s % 8 === 0,
            up = turn > 5 ? 2 : 0; // ответ выше вопроса
          let m = this.note(n.d + up, 66);
          if (strong || this.mood === 'chase') m = this.snap(m);
          this.play(m, n.v * 0.5 * (0.8 + 0.3 * r()), 0.5 * Math.sin(n.s * 1.7), 0);
        }
    // опорный аккорд клавишами на спокойном ходу
    if (beat < 2 && bar % 2 === 0 && (i === 0 || i === 3))
      this.play(this.snap(this.key + 24 + (i ? 7 : 0)), 0.34, i ? 0.3 : -0.3, 0);
    // ---------- бегущие шестнадцатые
    if (this.lay.arp > 0.02 || this.aim.arp > 0.02) {
      const tones = this.chord[1],
        k = (i * 3 + (bar % 2) * 5) % 8,
        m = this.key + tones[k % 4] + 36 + (k > 3 ? 12 : 0);
      this.arp.f = hz(m);
      this.arp.g = i % 4 ? 0.62 : 1;
    }
    // ---------- обгоны: каждый следующий в серии выше по аккорду
    const t = this.todo.shift();
    if (t) {
      const all = [];
      for (let o = 3; o < 7; o++) for (const c of this.chord[1]) all.push(this.key + c + 12 * o);
      all.sort((a, b) => a - b);
      const m = all[Math.min(all.length - 1, 2 + Math.min(t.n, 11))];
      this.play(m, 0.9, 0, 1);
      if (t.zig) this.play(m + 12, 0.45, 0.3, 1);
    }
    // ---------- погоня: малая секунда по восьмым, как сирена вдалеке
    if (this.mood === 'chase' && !(i % 2) && (bar % 4 > 1 || h > 0.6))
      this.play(this.key + 36 + (i % 4 ? 1 : 0) + (h > 0.7 ? 12 : 0), 0.2 + 0.2 * h, i % 4 ? 0.6 : -0.6, 2);
  }

  /** n отсчётов в L и R */
  run(L, R, n) {
    const { sr, to, f, lay, aim, plate, echo, arp, bass: B, saws } = this,
      sec = n / sr,
      ease = t => 1 - Math.exp(-sec / t);
    if (!to.on && this.on < 1e-3 && !this.halt) {
      this.on = 0;
      L.fill(0, 0, n);
      R.fill(0, 0, n);
      return;
    }
    this.on += (to.on - this.on) * ease(0.35);
    this.e += (to.e - this.e) * ease(to.e > this.e ? 0.9 : 2.2);
    this.heat += (to.heat - this.heat) * ease(1.2);
    if (this.halt) this.halt = Math.max(1e-6, this.halt - sec / 1.15);
    this.rate += ((this.halt ? this.halt ** 0.7 : 0.42 + 0.58 * to.ts) - this.rate) * ease(0.05);
    const { e, heat, rate } = this,
      stop = this.halt && this.halt < 0.02;
    for (const k in lay) lay[k] += (aim[k] - lay[k]) * ease(aim[k] > lay[k] ? 0.5 : 0.9);
    this.dip *= Math.exp(-sec / 0.55);
    this.lfo = (this.lfo + sec * (0.11 + 0.2 * e)) % 1;
    this.wob = ((this.wob ?? 0) + sec * rate * (this.mood === 'chase' ? 168 / 60 / 2 : 168 / 60 / 8)) % 1;
    const w = Math.sin(this.lfo * TAU),
      open = 1 - 0.93 * Math.min(1, this.dip * 1.3),
      spb = (sr * 60) / 168 / 4,
      swing = 0.5 - 0.5 * Math.cos(this.wob * TAU);
    f.padL.set((520 + 1500 * e + 900 * lay.pad * (this.rest ? 1 : 0)) * (1 + 0.25 * w) * rate, 0.75);
    f.padR.set((560 + 1500 * e + 900 * lay.pad * (this.rest ? 1 : 0)) * (1 - 0.25 * w) * rate, 0.75);
    f.reese.set((190 + (500 + 1500 * heat + 500 * e) * swing) * rate, 1.5 + 1.6 * heat);
    f.reese2.set(105, 0.7);
    f.arp.set((900 + 2600 * e * (0.6 + 0.4 * w)) * rate, 2.2);
    f.dipL.set(300 + 17000 * open * open, 0.75);
    f.dipR.set(300 + 17000 * open * open, 0.75);
    plate.decay = 0.62 + 0.14 * (1 - e) + 0.1 * to.room;
    const level = stop ? 0 : this.on * (this.halt ? Math.min(1, this.halt * 4) : 1) * 0.62,
      back = Math.round(spb * 3),
      drive = 1.15 + 0.9 * heat,
      active = this.voices,
      d = 1 / sr;

    for (let i = 0; i < n; i++) {
      if (this.wait <= 0 && !stop) {
        this.wait += spb;
        this.step();
      }
      this.wait -= rate;
      const white = this.rnd() * 2 - 1;
      this.duck *= 1 - d / 0.085;
      const press = 1 - 0.55 * this.duck * lay.drum;

      // ---------- барабаны: старый сэмплер — 24 кГц и лёгкий перегруз
      let dl = 0,
        dr = 0;
      this.odd += rate;
      if (this.odd >= 1) {
        // голоса считаются со скоростью ленты: замедление тянет и барабаны
        this.odd -= 1;
        for (const v of active)
          if (v.on) {
            const s = v.next(white);
            dl += s * v.l;
            dr += s * v.r;
          }
        this.dl = dl;
        this.dr = dr;
      }
      dl = this.dl ?? 0;
      dr = this.dr ?? 0;
      if (i & 1) ((this.hl = dl), (this.hr = dr));
      const ml = Math.tanh((this.hl ?? 0) * 0.5 * drive + dl * 0.55 * drive),
        mr = Math.tanh((this.hr ?? 0) * 0.5 * drive + dr * 0.55 * drive);

      // ---------- подклад
      let pl = 0,
        pr = 0;
      if (lay.pad > 1e-3) {
        for (const p of this.pads) {
          if (p.g < 1e-4 && !p.to) continue;
          p.g += (p.to - p.g) * d * (p.to ? 1.9 : 1.3) * rate;
          const a = p.f * 1.0035 * d * rate,
            b = p.f * 0.9968 * d * rate,
            c = p.f * 0.5003 * d * rate;
          if ((p.a += a) >= 1) p.a -= 1;
          if ((p.b += b) >= 1) p.b -= 1;
          if ((p.c += c) >= 1) p.c -= 1;
          const mid = (4 * Math.abs(p.c - 0.5) - 1) * 0.55;
          pl += (saw(p.a, a) * 0.6 + mid) * p.g;
          pr += (saw(p.b, b) * 0.6 + mid) * p.g;
        }
        pl = f.padL.lo(pl) * 0.17 * lay.pad * press;
        pr = f.padR.lo(pr) * 0.17 * lay.pad * press;
      }

      // ---------- клавиши: два синуса, один качает другой
      let kl = 0,
        kr = 0;
      for (const k of this.keys) {
        if (k.t > 3) continue;
        k.t += d * rate;
        const a = k.f * d * rate;
        if ((k.p += a) >= 1) k.p -= 1;
        k.q = (k.q + a * k.ratio) % 1;
        k.a *= k.ka;
        k.i *= k.ki;
        let s = (k.i + k.floor) * Math.sin(TAU * k.q);
        if (k.n > 1e-3) {
          k.n *= k.kn;
          s += k.n * Math.sin(TAU * k.q * 14); // молоточек по стальному язычку
        }
        s = Math.sin(TAU * k.p + s) * k.a;
        s *= Math.min(1, k.t * 700) * k.g * (k.kind ? 1 : lay.ep);
        kl += s * k.l;
        kr += s * k.r;
      }
      kl *= 0.5;
      kr *= 0.5;

      // ---------- бас: ровный низ и рычащая середина из трёх пил
      B.f += (B.to - B.f) * d * 42;
      B.g += (B.aim - B.g) * d * (B.aim ? 160 : 22);
      B.p += B.f * d * rate;
      if (B.p >= 1) B.p -= 1;
      const sub =
        Math.tanh(1.5 * Math.sin(TAU * B.p) + 0.12 * Math.sin(2 * TAU * B.p)) *
        0.29 *
        B.g *
        lay.sub *
        (1 - 0.45 * this.duck * lay.drum);
      let grl = 0;
      if (lay.reese > 1e-3) {
        const q = B.f * 2 * d * rate,
          det = [1, 1.0072, 0.9921];
        let s = 0;
        for (let k = 0; k < 3; k++) {
          const a = q * det[k];
          if ((saws[k] += a) >= 1) saws[k] -= 1;
          s += saw(saws[k], a);
        }
        const x = f.reese.lo(s * 0.5 * (0.35 + 0.65 * B.g)),
          y = Math.tanh(x * (1.6 + 2.6 * heat));
        grl = f.reese2.hi(y) * 0.33 * lay.reese * press;
      }
      // ---------- шестнадцатые
      let ar = 0;
      if (lay.arp > 1e-3 && arp.f) {
        const a = arp.f * d * rate;
        if ((arp.p += a) >= 1) arp.p -= 1;
        arp.g *= 1 - d * 15;
        ar = f.arp.lo(saw(arp.p, a)) * arp.g * 0.2 * lay.arp * press;
      }

      // ---------- эхо на три шестнадцатых, слева направо, и комната
      const N = echo.l.length;
      let j = echo.i - back;
      if (j < 0) j += N;
      echo.a += (echo.l[j] - echo.a) * 0.4;
      echo.b += (echo.r[j] - echo.b) * 0.4;
      echo.l[echo.i] = kl * 0.55 + ar * 0.4 + echo.b * 0.46;
      echo.r[echo.i] = kr * 0.55 + ar * 0.4 + echo.a * 0.46;
      if (++echo.i >= N) echo.i = 0;
      plate.run(
        (pl + pr) * 0.55 +
          (kl + kr) * 0.42 +
          (echo.a + echo.b) * 0.22 +
          ar * 0.3 +
          (ml + mr) * (0.035 + 0.1 * to.room) +
          grl * 0.08,
      );

      let l =
          ml * 0.62 * lay.drum +
          (1 - lay.drum) * ml * 0.62 * lay.hat +
          pl +
          kl +
          echo.a * 0.6 +
          sub +
          grl * (1 + 0.15 * w) +
          ar * 0.8 +
          plate.l * 0.8,
        r =
          mr * 0.62 * lay.drum +
          (1 - lay.drum) * mr * 0.62 * lay.hat +
          pr +
          kr +
          echo.b * 0.6 +
          sub +
          grl * (1 - 0.15 * w) +
          ar * 1.1 +
          plate.r * 0.8;
      if (this.dip > 0.01) {
        l = f.dipL.lo(l);
        r = f.dipR.lo(r);
      }
      L[i] = Math.tanh(l * 1.25) * level;
      R[i] = Math.tanh(r * 1.25) * level;
    }
  }
}
