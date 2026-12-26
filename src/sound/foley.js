// Разовые звуки: удары, двери, стекло, рычаг, гудки, гром. Каждый метод — одно событие.
// Если записи нет, звук собирается из шума и тонов: игра звучит и без файлов.
import { clamp, sat } from '../rng.js';

const R = Math.random,
  pick = a => a[(R() * a.length) | 0];
const NAMES = [
  ...['doorOut', 'doorIn', 'doorShut', 'lock', 'relayOn', 'relayOff', 'handbrake', 'shatter', 'plastic'],
  ...['step0', 'step1', 'step2', 'step3', 'glass0', 'glass1', 'glass2', 'metal0', 'metal1', 'metal2', 'metal3'],
  ...['thunder0', 'thunder1', 'thunder2', 'whoosh', 'whooshBig', 'hornBig'],
];

export class Foley {
  constructor(mx, bank) {
    this.mx = mx;
    this.bank = bank;
    this.duck = 0; // после удара в ушах всё глуше, музыка тоже
    this.stuck = null; // заклинивший сигнал
    this.b = {};
  }
  async load() {
    const { ctx } = this.mx,
      put = async (n, loop) => (this.b[n] = await this.bank.get(ctx, n, loop));
    await Promise.all(['pink', 'brn', 'hit0', 'hit1', 'hit2'].map(n => put(n)));
    await Promise.all([...NAMES.map(n => put(n)), ...['horn0', 'horn1', 'horn2'].map(n => put(n, true))]);
  }

  // ---------- посадка и салон
  unlock() {
    this.mx.shot(this.b.lock, { g: 0.6, pan: 0.15, to: this.mx.bus });
    this.beep(2300, 0.03, 0.05);
  }
  /** Дверь водителя: распахнулась снаружи, захлопнулась изнутри */
  door(open) {
    const { b, mx } = this;
    if (open) mx.shot(b.doorOut, { g: 0.9, to: mx.bus });
    else {
      mx.shot(b.doorIn ?? b.hit0, { g: 1.1, rate: 0.98, pan: -0.25, to: mx.bus });
      mx.shot(b.doorShut, { g: 0.28, rate: 0.86, pan: -0.25, to: mx.bus });
    }
  }
  step(n) {
    this.mx.shot(this.b['step' + (n & 3)], { g: 0.5 + 0.2 * R(), rate: 0.94 + 0.12 * R(), pan: n & 1 ? 0.12 : -0.12 });
  }
  press() {
    this.mx.shot(this.b.relayOn, { g: 0.7, rate: 1.25, to: this.mx.bus });
    this.beep(1240, 0.035, 0.09, 0.12);
  }
  /** Подрулевой рычажок и реле за торпедо */
  relay(on = true) {
    this.mx.shot(on ? this.b.relayOn : this.b.relayOff, { g: 0.6, to: this.mx.bus });
  }
  handbrake(up) {
    const { mx, b } = this;
    if (b.handbrake) mx.shot(b.handbrake, { g: up ? 0.7 : 0.35, rate: up ? 1 : 1.25, pan: 0.1, to: mx.bus });
  }
  /** Рычаг вошёл в передачу: «ток-ток» */
  lever() {
    for (const [at, hz, g, len] of [
      [0, 1500, 2.6, 0.02],
      [0.003, 340, 6.4, 0.05],
      [0.07, 950, 2, 0.025],
    ])
      this.mx.puff(
        this.b.pink,
        [
          [0, g],
          [len, 1e-4],
        ],
        {
          f: ['bandpass', hz * (0.94 + R() * 0.12), 3],
          at,
          pan: 0.12,
          to: this.mx.bus,
        },
      );
  }
  beep(hz, g, len, at = 0) {
    const { mx } = this;
    if (!mx.ready) return;
    const z = mx.tone('sine', hz, mx.bus),
      t = mx.now + at;
    z.g.setValueAtTime(0, t);
    z.g.linearRampToValueAtTime(g, t + 0.005);
    z.g.setValueAtTime(g, t + len);
    z.g.linearRampToValueAtTime(0, t + len + 0.02);
    z.o.stop(t + len + 0.05);
  }

  /** Камера на груди: один писк — запись пошла, три — кончилась */
  rec(on) {
    for (const at of on ? [0] : [0, 0.16, 0.32]) this.beep(2090, 0.035, 0.07, at);
  }

  // ---------- удары
  /** Хлопнула дверь, капот или крышка багажника, которые уже не держит замок */
  slam(k) {
    if (k < 0.05) return;
    const { mx, b } = this,
      pan = (R() - 0.5) * 0.8;
    mx.shot(b.hit0, { g: 0.2 + 0.45 * Math.min(1, k), rate: 0.58 + R() * 0.08, pan });
    mx.shot(b.doorShut, { g: 0.3 + 0.7 * k, rate: 0.8 + R() * 0.15, pan });
    mx.shot(pick([b.metal1, b.metal2]), { g: 0.08 + 0.12 * k, rate: 1.2 + R() * 0.3, pan });
  }
  /** Колесо провалилось в яму: глухой удар снизу, со стороны колеса */
  bump(k, side) {
    const { mx, b } = this;
    if (!mx.ready) return;
    const p = mx.P(side * 0.4),
      z = mx.tone('sine', 118, p),
      t = mx.now;
    p.connect(mx.bus);
    z.f.setValueAtTime(118, t);
    z.f.exponentialRampToValueAtTime(58, t + 0.13);
    z.g.setValueAtTime(1e-4, t);
    z.g.exponentialRampToValueAtTime(0.45 + 0.9 * k, t + 0.007);
    z.g.exponentialRampToValueAtTime(1e-4, t + 0.21);
    z.o.stop(t + 0.23);
    mx.shot(b.hit0, { g: 0.1 + 0.3 * k, rate: 0.6 + R() * 0.1, pan: side * 0.4 });
  }
  /** Удар: низ от массы, сверху лист, стекло и пластик. what — car, wall, ground или part (отлетевшая деталь) */
  hit(k, what) {
    if (k < 0.04) return;
    const { mx, b } = this,
      side = (R() - 0.5) * 0.7,
      metal = () => pick([b.metal0, b.metal1, b.metal2, b.metal3]);
    if (what === 'part') {
      mx.shot(b.hit0, { g: 0.14 + k * 0.7, rate: 1.25 + R() * 0.5, pan: side * 1.3 });
      mx.shot(metal(), { g: 0.1 + k * 0.6, rate: 1 + R() * 0.5, pan: side * 1.3 });
      if (k > 0.15) mx.shot(b.plastic ?? b.hit2, { g: 0.15 + k * 0.5, rate: 0.9 + R() * 0.3, pan: side });
      return;
    }
    const a = Math.min(1, k * 1.15);
    mx.shot(k > 0.38 ? b.hit1 : b.hit0, {
      g: 0.35 + a * 1.05,
      rate: what === 'wall' ? 0.82 + R() * 0.1 : 0.92 + R() * 0.22,
      pan: side,
    });
    mx.shot(metal(), { g: 0.12 + a * 0.75, rate: (what === 'wall' ? 0.62 : 0.74) + R() * 0.2, pan: side });
    if (k > 0.3) {
      mx.shot(b.plastic, { g: a * 0.8, rate: 0.72 + R() * 0.2, pan: -side, at: 0.02 });
      mx.shot(metal(), { g: a * 0.45, rate: 0.5 + R() * 0.15, pan: -side, at: 0.05 + 0.05 * R() });
    }
    if (k > 0.45) this.glass(a * 0.6);
    if (k > 0.5) this.duck = 1;
  }
  glass(k) {
    const { mx, b } = this,
      big = k > 0.55 && b.shatter;
    mx.shot(big ? b.shatter : (pick([b.glass0, b.glass1, b.glass2]) ?? b.hit2), {
      g: Math.min(1, 0.2 + k * 0.8),
      rate: 0.9 + R() * 0.2,
      pan: (R() - 0.5) * 0.8,
    });
  }
  /** Хлопок подушки и звон в ушах */
  bag() {
    const { mx, b } = this;
    if (!mx.ready) return;
    mx.puff(
      b.pink,
      [
        [0, 3.2],
        [0.05, 0.35],
        [0.55, 1e-3],
      ],
      {
        f: ['lowpass', 2600, 0.6],
        sweep: [
          [0, 2600],
          [0.4, 500],
        ],
      },
    );
    this.duck = 1;
    const z = mx.tone('sine', 4150, mx.mst),
      t = mx.now;
    z.g.setValueAtTime(0, t);
    z.g.linearRampToValueAtTime(0.022, t + 0.25);
    z.g.setTargetAtTime(0, t + 1.1, 0.9);
    z.o.stop(t + 6);
  }
  /** Прокол: хлопок и шипение, которое быстро садится */
  puncture(side) {
    this.mx.puff(
      this.b.pink,
      [
        [0, 1.6],
        [0.06, 0.35],
        [0.95, 1e-3],
      ],
      {
        f: ['bandpass', 700, 0.7],
        sweep: [
          [0, 700],
          [0.05, 3400],
          [0.9, 900],
        ],
        pan: 0.5 * side,
      },
    );
  }
  /** Пустой пластик по бамперу и дальше по асфальту */
  cone() {
    for (const [at, hz, g, q] of [
      [0, 210, 7, 5],
      [0.004, 640, 3.2, 3],
      [0.16 + R() * 0.08, 480, 1.4, 6],
      [0.37 + R() * 0.1, 560, 0.65, 6],
    ])
      this.mx.puff(
        this.b.pink,
        [
          [0, g],
          [0.11, 1e-4],
        ],
        { f: ['bandpass', hz * (0.92 + R() * 0.16), q], at },
      );
  }

  // ---------- вода и погода
  /** Капель с кромки моста: горсть тяжёлых капель по крыше */
  drip(k) {
    for (let i = 0; i < 9; i++)
      this.mx.puff(
        this.b.pink,
        [
          [0, (0.5 + R()) * 1.5 * k],
          [0.035 + R() * 0.03, 1e-3],
        ],
        {
          f: ['bandpass', 700 + R() * 1500, 2.2],
          at: R() * 0.085,
          to: this.mx.bus,
        },
      );
  }
  /** Чужая вода по лобовому и боку */
  splash(side, k) {
    this.mx.puff(
      this.b.pink,
      [
        [0, 1e-4],
        [0.03, 5 * k],
        [0.16, 1.3 * k],
        [0.62, 1e-4],
      ],
      {
        f: ['bandpass', 2300, 0.5],
        sweep: [
          [0, 2300],
          [0.5, 700],
        ],
        pan: side * 0.55,
        to: this.mx.bus,
      },
    );
  }
  /** near: 1 — ударило рядом, 0 — далеко за горами */
  thunder(near = 0.3) {
    const { mx, b } = this,
      far = 1 - sat(near),
      at = 0.15 + 3.4 * far * (0.7 + 0.6 * R()),
      f = ['lowpass', 500 + 7000 * near * near, 0.4];
    if (!b.thunder0)
      return mx.puff(
        b.brn,
        [
          [0, 1e-3],
          [0.25, 1.2],
          [0.9, 0.5],
          [4, 1e-3],
        ],
        { f: ['lowpass', 190, 0.5], at, to: mx.bus },
      );
    if (near > 0.55) mx.shot(b.thunder1, { g: 1.3 * near, rate: 0.95 + R() * 0.1, at, f, to: mx.bus });
    mx.shot(near > 0.35 ? b.thunder0 : b.thunder2, {
      g: 0.2 + 1.3 * near,
      rate: 0.85 + R() * 0.2,
      at: at + (near > 0.55 ? 0.5 : 0),
      f,
      to: mx.bus,
    });
  }

  // ---------- другие машины
  /** Прошли мимо чужой машины: g — зазор в метрах, rel — разница скоростей */
  pass(side, rel, big, g) {
    const { mx, b } = this,
      k = sat(1.25 - g / 3) * clamp(rel / 26, 0.25, 1.4),
      rec = big ? b.whooshBig : b.whoosh;
    if (rec)
      return mx.shot(rec, {
        g: k * (big ? 1.5 : 0.95),
        rate: clamp(0.8 + rel / 45, 0.85, 1.9),
        pan: side * 0.75,
        from: big ? 0.35 : 0.2,
        up: big ? 0.12 : 0.07,
        to: mx.out,
      });
    const hz = big ? 330 : 900;
    mx.puff(
      big ? b.brn : b.pink,
      [
        [0, 1e-4],
        [0.07, k * (big ? 2.1 : 1)],
        [big ? 0.8 : 0.5, 1e-4],
      ],
      {
        f: ['bandpass', hz * 1.5, 0.7],
        sweep: [
          [0, hz * 1.5],
          [0.5, hz * 0.55],
        ],
        pan: side * 0.75,
      },
    );
  }
  /** Сигнал: own — свой, big — фура, n — чей именно (у каждой машины свой голос), dop — сдвиг тона в начале и в конце */
  horn({ own = false, big = false, n = 0, pan = 0, g = 0.2, dur = 0.45, dop = 1, dop2 = dop } = {}) {
    const { mx, b } = this;
    if (!mx.ready) return;
    const t = mx.now;
    if (big && b.hornBig) {
      const z = mx.shot(b.hornBig, { g: g * 3.2, pan, rate: dop });
      z.s.playbackRate.linearRampToValueAtTime(dop2, t + dur);
      z.a.setTargetAtTime(0, t + dur + 0.25, 0.08);
      return;
    }
    const buf = own ? b.horn1 : [b.horn0, b.horn2, b.horn1][n % 3];
    if (buf) {
      const a = mx.G(0),
        p = mx.P(pan),
        z = mx.loop(buf, mx.chain(mx.F('lowpass', own ? 2600 : 3400, 0.7), a, p, mx.bus), 1),
        rate = (own ? 1 : 0.9 + ((n * 37) % 23) / 100) * dop;
      p.connect(mx.rv);
      z.r.setValueAtTime(rate, t);
      z.r.linearRampToValueAtTime((rate / dop) * dop2, t + dur);
      this.hold(a.gain, g * 3.2, t, dur);
      z.s.stop(t + dur + 0.15);
      return;
    }
    const f = mx.F('lowpass', 1700, 0.8),
      a = mx.G(0),
      p = mx.P(pan);
    mx.chain(f, a, p, mx.bus);
    p.connect(mx.rv);
    for (const hz of big ? [185, 233, 278] : [392 + (n % 5) * 14, 478 + (n % 5) * 17]) {
      const z = mx.tone('sawtooth', hz * dop, f, 1);
      z.f.linearRampToValueAtTime(hz * dop2, t + dur);
      z.o.stop(t + dur + 0.1);
    }
    this.hold(a.gain, g, t, dur);
  }
  /** Огибающая гудка */
  hold(p, g, t, dur) {
    p.setValueAtTime(0, t);
    p.linearRampToValueAtTime(g, t + 0.02);
    p.setValueAtTime(g, t + dur);
    p.linearRampToValueAtTime(0, t + dur + 0.07);
  }
  /** Сигнал заклинило: гудит, пока не начнут заново */
  wrecked() {
    const { mx, b } = this;
    if (!mx.ready || this.stuck || R() > 0.4) return;
    const a = mx.G(0),
      f = mx.F('lowpass', 1300, 0.8);
    mx.chain(f, a, mx.bus);
    a.connect(mx.rv);
    const stop = b.horn1
      ? [mx.loop(b.horn1, f, 1)].map(z => (z.r.setValueAtTime(0.93 + R() * 0.05, mx.now), z.s))
      : [392, 494].map(hz => mx.tone('sawtooth', hz, f, 1).o);
    a.gain.setTargetAtTime(0.1, mx.now + 0.5, 0.02);
    this.stuck = { g: a.gain, stop, t: mx.now };
  }

  // ---------- полиция и приборы
  /** Радар-детектор на торпедо */
  det(k) {
    const g = 0.02 + 0.016 * k;
    for (const at of k < 0.8 ? [0, 0.085] : [0]) this.square(1980, g, 0.045, at);
  }
  square(hz, g, len, at = 0) {
    const { mx } = this;
    if (!mx.ready) return;
    const z = mx.tone('square', hz, mx.chain(mx.F('lowpass', 4200, 0.7), mx.bus)),
      t = mx.now + at;
    this.hold(z.g, g, t, len);
    z.o.stop(t + len + 0.1);
  }
  /** Камера сняла номер */
  photo() {
    this.square(1480, 0.036, 0.15);
    this.square(990, 0.036, 0.2, 0.16);
  }
  /** «Крякалка» патруля: два хриплых гудка */
  quack() {
    const { mx } = this;
    if (!mx.ready) return;
    const f = mx.F('bandpass', 880, 0.8),
      a = mx.G(0),
      t = mx.now;
    mx.chain(f, a, mx.bus);
    a.connect(mx.rv);
    for (const [hz, k] of [
      [196, 1],
      [247, 0.8],
      [588, 0.25],
    ]) {
      const z = mx.tone('sawtooth', hz, f, k),
        rasp = mx.tone('sine', 46, z.g, 0.35 * k);
      z.o.stop(t + 0.62);
      rasp.o.stop(t + 0.62);
    }
    for (const at of [0, 0.3]) this.hold(a.gain, 0.3, t + at, 0.16);
  }
  /** Рация: щелчок, неразборчивый голос диспетчера, щелчок. Сами слова идут надписью */
  chatter(sec = 1.6) {
    const { mx, b } = this;
    if (!mx.ready) return;
    const t = mx.now,
      end = t + 0.12 + sec,
      band = mx.F('bandpass', 1350, 0.55),
      bite = mx.G(0),
      f1 = mx.F('bandpass', 520, 5),
      f2 = mx.F('bandpass', 1500, 6),
      voice = mx.tone('sawtooth', 118, f1, 1.4),
      air = mx.loop(b.pink, band, 0.1);
    voice.o.connect(f2);
    f1.connect(band);
    f2.connect(band);
    mx.chain(band, bite, mx.bus);
    this.hold(bite.gain, 0.16, t, sec + 0.2);
    for (let at = t + 0.08; at < end;) {
      const len = 0.07 + 0.12 * R(),
        talk = R() > 0.16;
      voice.g.setTargetAtTime(talk ? 0.8 + R() : 0, at, 0.012);
      voice.f.setTargetAtTime(104 + 34 * R(), at, 0.05);
      f1.frequency.setTargetAtTime(300 + 520 * R(), at, 0.025);
      f2.frequency.setTargetAtTime(950 + 1300 * R(), at, 0.025);
      at += len;
    }
    voice.o.stop(end + 0.1);
    air.s.stop(end + 0.2);
    for (const at of [0, 0.14 + sec])
      mx.puff(
        b.pink,
        [
          [0, 0.9],
          [0.05, 1e-3],
        ],
        { f: ['bandpass', 2100, 0.8], at, to: mx.bus },
      );
  }

  // ---------- счёт
  /** Щелчок шашки: каждый следующий обгон серии на полтона выше */
  tick(n = 1, up = false) {
    const { mx, b } = this;
    if (!mx.ready) return;
    const t = mx.now,
      hz = 520 * 2 ** (Math.min(n, 14) / 12),
      z = mx.tone('triangle', hz, mx.mst);
    if (up) z.f.setValueAtTime(hz * 1.5, t + 0.06);
    z.g.setValueAtTime(0.11, t);
    z.g.exponentialRampToValueAtTime(8e-4, t + 0.2);
    z.o.stop(t + 0.22);
    mx.puff(
      b.pink,
      [
        [0, 0.5],
        [0.03, 1e-3],
      ],
      { f: ['bandpass', 1700, 3], to: mx.mst },
    );
  }
  /** Серия сгорела */
  burnt() {
    const { mx } = this;
    if (!mx.ready) return;
    const z = mx.tone('triangle', 330, mx.mst),
      t = mx.now;
    z.f.setValueAtTime(330, t);
    z.f.exponentialRampToValueAtTime(196, t + 0.16);
    z.g.setValueAtTime(0.1, t);
    z.g.exponentialRampToValueAtTime(8e-4, t + 0.26);
    z.o.stop(t + 0.28);
  }

  update(G, q) {
    const { mx } = this;
    this.duck = Math.max(0, this.duck - q.dt * 0.45);
    const k = this.stuck;
    if (!k) return;
    const age = mx.now - k.t;
    if (!q.wreck || age > 14) {
      mx.set(k.g, 0, 0.03);
      for (const s of k.stop) s.stop(mx.now + 0.3);
      this.stuck = null;
    } else mx.set(k.g, q.pause ? 0 : 0.16 * (0.55 + 0.45 * q.ts) * (1 - 0.6 * sat((age - 7) / 6)), 0.05);
  }
}
