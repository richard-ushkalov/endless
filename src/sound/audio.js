// Звук игры: звуки приходят готовыми из synth.js, здесь микшер, эффекты и события.
import { clamp, lerp, sat } from '../rng.js';
import { make, NAMES, RPM } from './synth.js';

export class Audio {
  constructor(store) {
    this.s = store;
    this.ready = false;
    const w = (this.wait = {});
    for (const n of [...NAMES, 'hall']) {
      const d = (w[n] = {});
      d.p = new Promise(r => {
        d.res = r;
      });
    }
    try {
      const k = (this.wk = new Worker(URL.createObjectURL(new Blob([SYNTH], { type: 'text/javascript' }))));
      k.onmessage = e => {
        const d = w[e.data.n];
        d.ok = true;
        d.res(e.data);
      };
      k.onerror = e => {
        e.preventDefault?.();
        this.wk = null;
        this.slow();
      };
      k.postMessage({ names: NAMES });
    } catch {
      this.wk = null;
      this.slow();
    }
  }
  async slow() {
    for (const n of NAMES) {
      const d = this.wait[n];
      if (d.ok) continue;
      await new Promise(r => setTimeout(r, 60));
      d.ok = true;
      d.res(make(n));
    }
  } // отдельный поток запрещён: считаем по одному звуку между кадрами
  async buf(n) {
    const r = await this.wait[n].p,
      b = this.ctx.createBuffer(r.ch.length, r.ch[0].length, r.sr);
    r.ch.forEach((d, i) => b.copyToChannel(d, i));
    return b;
  }
  // звуковое устройство открывается ~130 мс: делаем это на загрузке, молча, а по клику только включаем
  open() {
    if (this.op) return this.op;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return (this.op = Promise.resolve(false));
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.ctx.suspend?.().catch?.(() => {});
    } catch {
      return Promise.resolve(false);
    }
    return (this.op = this.wire().then(
      () => true,
      () => false,
    ));
  }
  async start() {
    const p = this.open();
    if (this.ctx) this.ctx.resume?.().catch?.(() => {});
    if ((await p) && !this.ready) {
      this.ready = true;
      this.vol();
    }
  }
  async wire() {
    const c = this.ctx;
    const G = v => {
        const g = c.createGain();
        g.gain.value = v;
        return g;
      },
      F = (t, f, q = 0.7, g = 0) => {
        const b = c.createBiquadFilter();
        b.type = t;
        b.frequency.value = f;
        b.Q.value = q;
        b.gain.value = g;
        return b;
      };
    const chain = (...a) => {
      for (let i = 0; i < a.length - 1; i++) a[i].connect(a[i + 1]);
      return a[0];
    };
    // «микрофон камеры»: узкая полоса, сжатие, лёгкий перегруз
    this.mst = G(0);
    const sh = c.createWaveShaper(),
      cu = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) {
      const x = i / 511.5 - 1;
      cu[i] = Math.tanh(x * 1.6) / Math.tanh(1.6);
    }
    sh.curve = cu;
    const cp = c.createDynamicsCompressor();
    cp.threshold.value = -20;
    cp.ratio.value = 5;
    cp.attack.value = 0.004;
    cp.release.value = 0.16;
    this.lp = F('lowpass', 9500, 0.5);
    this.bus = G(1);
    chain(this.bus, F('highpass', 84), F('peaking', 2600, 0.8, 3.5), this.lp, cp, sh, this.mst, c.destination);
    const cv = c.createConvolver();
    if (this.wk) this.wk.postMessage({ names: ['hall'], sr: c.sampleRate });
    else this.wait.hall.res(make('hall', c.sampleRate));
    this.buf('hall').then(b => {
      cv.buffer = b;
    });
    this.rv = G(0);
    chain(this.rv, cv, G(0.9), this.bus);
    this.cab = F('lowpass', 2600, 0.5);
    this.cab.connect(this.bus);
    this.out = G(1);
    this.out.connect(this.cab);
    this.out.connect(this.rv);
    const loop = (buf, dst, g = 0) => {
      const s = c.createBufferSource(),
        a = G(g);
      s.buffer = buf;
      s.loop = true;
      s.connect(a);
      a.connect(dst);
      s.start(0, Math.random() * buf.duration);
      return { s, g: a.gain, r: s.playbackRate };
    };
    this.loop = loop;
    this.G = G;
    this.F = F;
    this.chain = chain;
    const gap = () => new Promise(r => setTimeout(r));
    this.eng = [];
    this.engF = F('lowpass', 1500, 0.6);
    this.engG = G(0.0);
    chain(this.engF, this.engG, this.bus);
    this.engG.connect(this.rv);
    for (let i = 0; i < RPM.length; i++)
      for (const on of [1, 0]) {
        this.eng.push({ rpm: RPM[i], on, ...loop(await this.buf((on ? 'on' : 'off') + i), this.engF) });
        await gap();
      }
    const pink = await this.buf('pink'),
      brn = await this.buf('brn'),
      drops = await this.buf('drops');
    await gap();
    const lp = F('bandpass', 420, 0.42);
    lp.connect(this.bus);
    this.wind = loop(pink, lp);
    this.wf = lp;
    const bp = F('bandpass', 2900, 0.45);
    bp.connect(this.out);
    this.tyre = loop(pink, bp);
    const rb = F('lowpass', 130, 0.8);
    rb.connect(this.bus);
    this.rumble = loop(brn, rb);
    const rf = F('bandpass', 1500, 0.35);
    rf.connect(this.bus);
    this.rain = loop(drops, rf);
    this.rain2 = loop(pink, chain(F('highpass', 2400), G(0.5), this.bus));
    await gap();
    {
      const o = c.createOscillator(),
        g = G(0),
        f = F('lowpass', 620, 0.9);
      o.type = 'sawtooth';
      chain(o, f, g, this.bus);
      o.start();
      this.strip = { f: o.frequency, g: g.gain };
    }
    {
      const o = c.createOscillator(),
        g = G(0);
      o.type = 'triangle';
      chain(o, F('lowpass', 1500, 0.7), g, this.bus);
      o.start();
      this.rev = { f: o.frequency, g: g.gain };
    }
    {
      const f = F('bandpass', 620, 0.5);
      chain(f, G(1.5), this.bus);
      this.wat = loop(pink, f);
      this.watF = f.frequency;
    }
    this.hiss = loop(pink, chain(F('highpass', 3800), G(0.6), this.bus));
    const sk = F('bandpass', 1150, 2.6);
    sk.connect(this.out);
    this.skid = loop(pink, sk);
    const sc = F('bandpass', 760, 1.1);
    sc.connect(this.bus);
    this.scr = loop(await this.buf('scr'), sc);
    {
      const o = c.createOscillator(),
        d = G(0),
        g = G(0);
      o.frequency.value = 12;
      o.connect(d);
      d.connect(g.gain);
      o.start();
      loop(brn, chain(F('lowpass', 260, 1.1), g, this.bus), 1);
      this.wbl = { f: o.frequency, d: d.gain, g: g.gain };
    } // битое колесо: гул в такт оборотам
    this.hits = [await this.buf('hit0'), await this.buf('hit1'), await this.buf('hit2')];
    await gap();
    this.pnk = pink;
    this.brn = brn;
    this.rg = G(0);
    chain(this.rg, F('highpass', 210), F('peaking', 2600, 0.7, 8), F('lowpass', 5200), this.bus);
    this.rad = loop(await this.buf('radio'), this.rg, 1);
  }
  vol() {
    if (!this.ready) return;
    this.mst.gain.setTargetAtTime(this.s.d.vol ? 0.9 : 0, this.ctx.currentTime, 0.05);
  }
  shot(buf, g, rate = 1, pan = 0, dst) {
    if (!this.ready) return;
    const c = this.ctx,
      s = c.createBufferSource(),
      a = this.G(g),
      p = c.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    s.buffer = buf;
    s.playbackRate.value = rate;
    s.connect(a);
    a.connect(p);
    p.connect(dst || this.bus);
    if (!dst) p.connect(this.rv);
    s.start();
    return { s, a: a.gain };
  }
  /** Хлопнула дверь, капот или крышка багажника */
  slam(k) {
    if (k < 0.05 || !this.ready) return;
    this.shot(this.hits[0], 0.22 + 0.5 * Math.min(1, k), 0.58 + Math.random() * 0.08, (Math.random() - 0.5) * 0.8);
    this.shot(this.hits[2], 0.05 + 0.08 * k, 1.5 + Math.random() * 0.3, (Math.random() - 0.5) * 0.8);
  }
  /** Колесо провалилось в яму: глухой удар снизу, со стороны колеса */
  bump(k, side) {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      o = c.createOscillator(),
      a = this.G(0),
      p = c.createStereoPanner();
    p.pan.value = side * 0.4;
    o.frequency.setValueAtTime(118, t);
    o.frequency.exponentialRampToValueAtTime(58, t + 0.13);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(0.45 + 0.9 * k, t + 0.007);
    a.gain.exponentialRampToValueAtTime(0.0001, t + 0.21);
    o.connect(a);
    a.connect(p);
    p.connect(this.bus);
    o.start(t);
    o.stop(t + 0.23);
    this.shot(this.hits[0], 0.1 + 0.3 * k, 0.6 + Math.random() * 0.1, side * 0.4);
  }
  /** Рычаг вошёл в передачу: «ток-ток» */
  lever() {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime;
    for (const [d, f0, g0, len] of [
      [0, 1500, 0.9, 0.02],
      [0.003, 340, 2.2, 0.05],
      [0.07, 950, 0.7, 0.025],
    ]) {
      const s = c.createBufferSource(),
        f = this.F('bandpass', f0 * (0.94 + Math.random() * 0.12), 3),
        a = this.G(0);
      s.buffer = this.pnk;
      a.gain.setValueAtTime(g0 * 1.8, t + d);
      a.gain.exponentialRampToValueAtTime(0.0001, t + d + len);
      s.connect(f);
      f.connect(a);
      a.connect(this.bus);
      s.start(t + d, Math.random() * 3, len + 0.02);
    }
  }
  hit(k, w) {
    if (k < 0.04 || !this.ready) return;
    if (w === 'part') {
      this.shot(this.hits[0], 0.16 + k * 0.8, 1.25 + Math.random() * 0.5, (Math.random() - 0.5) * 0.9);
      if (k > 0.15) this.shot(this.hits[2], k * 0.3, 1.2 + Math.random() * 0.4, Math.random() - 0.5);
      return;
    }
    const a = Math.min(1, k * 1.15);
    this.shot(
      this.hits[k > 0.38 ? 1 : 0],
      0.35 + a * 1.1,
      w === 'wall' ? 0.82 + Math.random() * 0.1 : 0.92 + Math.random() * 0.22,
      (Math.random() - 0.5) * 0.5,
    );
    if (k > 0.3) this.shot(this.hits[2], a * 0.55, 0.9 + Math.random() * 0.25, (Math.random() - 0.5) * 0.8);
    if (k > 0.5) {
      this.duck = 1;
    }
  }
  pass(sd, rel, big, g) {
    // свист машины, мимо которой прошли
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource(),
      f = c.createBiquadFilter(),
      a = this.G(0),
      p = c.createStereoPanner();
    s.buffer = big ? this.brn : this.pnk;
    s.loop = true;
    f.type = 'bandpass';
    f.Q.value = 0.7;
    const k = sat(1.25 - g / 3) * clamp(rel / 26, 0.25, 1.4),
      f0 = big ? 330 : 900;
    f.frequency.setValueAtTime(f0 * 1.5, t);
    f.frequency.exponentialRampToValueAtTime(f0 * 0.55, t + 0.5);
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(k * (big ? 2.1 : 1.0), t + 0.07);
    a.gain.exponentialRampToValueAtTime(0.0001, t + (big ? 0.8 : 0.5));
    p.pan.setValueAtTime(sd * 0.5, t);
    p.pan.linearRampToValueAtTime(sd * 0.95, t + 0.4);
    s.connect(f);
    f.connect(a);
    a.connect(p);
    p.connect(this.bus);
    p.connect(this.rv);
    s.start(t, Math.random() * 3);
    s.stop(t + 1);
  }
  horn(o = {}) {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      a = this.G(0),
      f = this.F('lowpass', o.own ? 1500 : 1900, 0.8),
      p = c.createStereoPanner(),
      d = o.dur || 0.45;
    p.pan.value = clamp(o.pan || 0, -1, 1);
    const big = o.big;
    for (const h of big ? [185, 233, 278] : [o.f || 415, (o.f || 415) * 1.22]) {
      const q = c.createOscillator();
      q.type = 'sawtooth';
      q.frequency.setValueAtTime(h * (o.dop || 1), t);
      q.frequency.linearRampToValueAtTime(h * (o.dop2 || o.dop || 1), t + d);
      q.connect(f);
      q.start(t);
      q.stop(t + d + 0.08);
    }
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(o.g || 0.2, t + 0.02);
    a.gain.setValueAtTime(o.g || 0.2, t + d);
    a.gain.linearRampToValueAtTime(0, t + d + 0.07);
    f.connect(a);
    a.connect(p);
    p.connect(this.bus);
    p.connect(this.rv);
  }
  tick(n = 1, up = false) {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime;
    const o = c.createOscillator(),
      a = this.G(0);
    o.type = 'triangle';
    const f = 520 * 2 ** (Math.min(n, 14) / 12);
    o.frequency.setValueAtTime(f, t);
    if (up) o.frequency.setValueAtTime(f * 1.5, t + 0.06);
    a.gain.setValueAtTime(0.11, t);
    a.gain.exponentialRampToValueAtTime(0.0008, t + 0.2);
    o.connect(a);
    a.connect(this.mst);
    o.start(t);
    o.stop(t + 0.22);
    const k = c.createBufferSource(),
      kf = this.F('bandpass', 1700, 3),
      ka = this.G(0.5);
    k.buffer = this.pnk;
    k.connect(kf);
    kf.connect(ka);
    ka.connect(this.mst);
    ka.gain.setValueAtTime(0.5, t);
    ka.gain.exponentialRampToValueAtTime(0.001, t + 0.03);
    k.start(t, Math.random() * 3, 0.05);
  }
  bag() {
    // хлопок подушки и звон в ушах
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource(),
      f = this.F('lowpass', 2600, 0.6),
      a = this.G(0);
    s.buffer = this.pnk;
    s.connect(f);
    f.connect(a);
    a.connect(this.bus);
    a.gain.setValueAtTime(3.2, t);
    a.gain.exponentialRampToValueAtTime(0.35, t + 0.05);
    a.gain.exponentialRampToValueAtTime(0.001, t + 0.55);
    f.frequency.exponentialRampToValueAtTime(500, t + 0.4);
    s.start(t, Math.random() * 3, 0.6);
    const o = c.createOscillator(),
      g = this.G(0);
    o.frequency.value = 4150;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.022, t + 0.25);
    g.gain.setTargetAtTime(0, t + 1.1, 0.9);
    o.connect(g);
    g.connect(this.mst);
    o.start(t);
    o.stop(t + 6);
  }
  wrecked() {
    // сигнал заклинило: гудит, пока не начнут заново
    if (!this.ready || this.stk || Math.random() > 0.4) return;
    const c = this.ctx,
      g = this.G(0),
      f = this.F('lowpass', 1100, 0.8),
      o = [392, 494].map(h => {
        const q = c.createOscillator();
        q.type = 'sawtooth';
        q.frequency.value = h * (0.97 + Math.random() * 0.04);
        q.connect(f);
        q.start();
        return q;
      });
    f.connect(g);
    g.connect(this.bus);
    g.connect(this.rv);
    g.gain.setTargetAtTime(0.1, c.currentTime + 0.5, 0.02);
    this.stk = { g: g.gain, o, t: c.currentTime };
  }
  det(k) {
    // радар-детектор на торпедо
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      f = this.F('lowpass', 4200, 0.7),
      a = this.G(0);
    f.connect(a);
    a.connect(this.bus);
    const g = 0.02 + 0.016 * k,
      on = (at, d) => {
        a.gain.setValueAtTime(0, t + at);
        a.gain.linearRampToValueAtTime(g, t + at + 0.004);
        a.gain.setValueAtTime(g, t + at + d);
        a.gain.linearRampToValueAtTime(0, t + at + d + 0.012);
      };
    on(0, 0.045);
    if (k < 0.8) on(0.085, 0.045);
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = 1980;
    o.connect(f);
    o.start(t);
    o.stop(t + 0.2);
  }
  photo() {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      o = c.createOscillator(),
      a = this.G(0),
      f = this.F('lowpass', 3000, 0.7);
    o.type = 'square';
    o.frequency.setValueAtTime(1480, t);
    o.frequency.setValueAtTime(990, t + 0.16);
    a.gain.setValueAtTime(0.036, t);
    a.gain.setValueAtTime(0.036, t + 0.36);
    a.gain.linearRampToValueAtTime(0, t + 0.4);
    o.connect(f);
    f.connect(a);
    a.connect(this.bus);
    o.start(t);
    o.stop(t + 0.42);
  }
  drip(k) {
    // капель с кромки моста: горсть тяжёлых капель по крыше
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime;
    for (let i = 0; i < 9; i++) {
      const at = t + Math.random() * 0.085,
        s = c.createBufferSource(),
        f = this.F('bandpass', 700 + Math.random() * 1500, 2.2),
        a = this.G(0);
      s.buffer = this.pnk;
      a.gain.setValueAtTime((0.5 + Math.random()) * 1.5 * k, at);
      a.gain.exponentialRampToValueAtTime(0.001, at + 0.035 + Math.random() * 0.03);
      s.connect(f);
      f.connect(a);
      a.connect(this.bus);
      s.start(at, Math.random() * 1.5, 0.12);
    }
  }
  splash(sd, k) {
    // чужая вода по лобовому и боку
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource(),
      f = this.F('bandpass', 1500, 0.5),
      a = this.G(0),
      p = c.createStereoPanner();
    p.pan.value = sd * 0.55;
    s.buffer = this.pnk;
    a.gain.setValueAtTime(0.0001, t);
    a.gain.exponentialRampToValueAtTime(3.0 * k, t + 0.03);
    a.gain.exponentialRampToValueAtTime(0.7 * k, t + 0.16);
    a.gain.exponentialRampToValueAtTime(0.0001, t + 0.62);
    f.frequency.setValueAtTime(2300, t);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.5);
    s.connect(f);
    f.connect(a);
    a.connect(p);
    p.connect(this.bus);
    s.start(t, Math.random() * 3, 0.7);
  }
  cone() {
    // пустой пластик по бамперу и дальше по асфальту
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime;
    for (const [d, f0, g0, q] of [
      [0, 210, 1.1, 5],
      [0.004, 640, 0.5, 3],
      [0.16 + Math.random() * 0.08, 480, 0.22, 6],
      [0.37 + Math.random() * 0.1, 560, 0.1, 6],
    ]) {
      const s = c.createBufferSource(),
        f = this.F('bandpass', f0 * (0.92 + Math.random() * 0.16), q),
        a = this.G(0);
      s.buffer = this.pnk;
      a.gain.setValueAtTime(g0 * 6.5, t + d);
      a.gain.exponentialRampToValueAtTime(0.0001, t + d + 0.11);
      s.connect(f);
      f.connect(a);
      a.connect(this.bus);
      s.start(t + d, Math.random() * 3, 0.14);
    }
  }
  quack() {
    // «крякалка» патруля: два хриплых гудка
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      f = this.F('bandpass', 880, 0.8),
      a = this.G(0);
    f.connect(a);
    a.connect(this.bus);
    a.connect(this.rv);
    for (const [h, k] of [
      [196, 1],
      [247, 0.8],
      [588, 0.25],
    ]) {
      const o = c.createOscillator(),
        g = this.G(k),
        l = c.createOscillator(),
        d = this.G(0.35 * k);
      o.type = 'sawtooth';
      o.frequency.value = h;
      l.frequency.value = 46;
      l.connect(d);
      d.connect(g.gain);
      o.connect(g);
      g.connect(f);
      o.start(t);
      o.stop(t + 0.62);
      l.start(t);
      l.stop(t + 0.62);
    }
    for (const at of [0, 0.3]) {
      a.gain.setValueAtTime(0, t + at);
      a.gain.linearRampToValueAtTime(0.3, t + at + 0.015);
      a.gain.setValueAtTime(0.3, t + at + 0.19);
      a.gain.linearRampToValueAtTime(0, t + at + 0.23);
    }
  }
  siren(dt, G, v, pz) {
    // вдалеке протяжный вой, вплотную частый; сдвиг тона от встречной скорости
    const q = G.kit.cop,
      o = q.on && q.o && q.o.state !== 'loose' ? q.o : null,
      D = o ? Math.hypot(o.s - G.car.s, o.x - G.car.x) : 999,
      on = o && !pz && D < 450 && !G.over;
    let z = this.sir;
    const c = this.ctx,
      t = c.currentTime;
    if (on && !z) {
      const a = c.createOscillator(),
        b = c.createOscillator(),
        f = this.F('bandpass', 1050, 0.65),
        l = this.F('lowpass', 3000, 0.6),
        g = this.G(0),
        p = c.createStereoPanner();
      a.type = 'sawtooth';
      b.type = 'square';
      const m = this.G(0.4);
      a.connect(f);
      b.connect(m);
      m.connect(f);
      f.connect(l);
      l.connect(g);
      g.connect(p);
      p.connect(this.bus);
      p.connect(this.rv);
      a.start();
      b.start();
      z = this.sir = { a, b, l, g: g.gain, p: p.pan, ph: 0, off: 0 };
    }
    if (!z) return;
    if (!o) {
      z.off += dt;
      z.g.setTargetAtTime(0, t, 0.12);
      if (z.off > 1) {
        z.a.stop();
        z.b.stop();
        this.sir = null;
      }
      return;
    }
    z.off = 0;
    const near = D < 60;
    z.ph += dt * (near ? 2.7 : 0.25);
    const m = 0.5 - 0.5 * Math.cos(z.ph * 6.28318),
      f = ((near ? 660 + 780 * m : 580 + 860 * m) * (343 - clamp(v, 0, 80))) / (343 - clamp(o.v, 0, 80)),
      cab = G.view === 0;
    z.a.frequency.setTargetAtTime(f, t, 0.015);
    z.b.frequency.setTargetAtTime(f * 1.004, t, 0.015);
    z.l.frequency.setTargetAtTime((cab ? 1500 : 4200) / (1 + D / 260), t, 0.1);
    z.g.setTargetAtTime(on ? (cab ? 0.6 : 0.66) / (1 + (D / 30) ** 1.4) : 0, t, 0.06);
    z.p.setTargetAtTime(clamp((o.x - G.car.x) * 0.16, -0.8, 0.8), t, 0.1);
  }
  thunder() {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime + 1.2 + Math.random() * 1.6,
      s = c.createBufferSource(),
      f = this.F('lowpass', 190, 0.5),
      a = this.G(0);
    s.buffer = this.brn;
    s.loop = true;
    a.gain.setValueAtTime(0, t);
    a.gain.linearRampToValueAtTime(1.2, t + 0.25);
    a.gain.setTargetAtTime(0.5, t + 0.3, 0.5);
    a.gain.setTargetAtTime(0, t + 1.6, 1.1);
    s.connect(f);
    f.connect(a);
    a.connect(this.bus);
    s.start(t);
    s.stop(t + 7);
  }
  update(dt, G) {
    if (!this.ready) return;
    const c = this.ctx,
      t = c.currentTime,
      set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    const car = G.car,
      w = car.wreck,
      v = Math.abs(w ? w.v.z : car.vS),
      v1 = sat(v / 70),
      pz = G.state === 'pause',
      tn = G.lampA.w,
      ud = G.und || 0,
      rain = G.rain * (1 - tn) * (1 - 0.92 * ud),
      kr = ud !== (this.ud0 || 0) ? 0.022 : 0.25,
      ts = G.ts || 1;
    const cab = G.view === 0;
    const rpm = w ? 0 : car.rpm,
      thr = car.thr;
    set(this.lp.frequency, ts < 0.9 ? 1100 + 5000 * ts : 9500, 0.08);
    const ld = (this.ld = (this.ld ?? 0) + (sat(thr * 1.15) - (this.ld ?? 0)) * Math.min(1, dt * 14));
    let W = 0;
    const g = [];
    for (const e of this.eng) {
      const d = Math.abs(Math.log2(Math.max(rpm, 400) / e.rpm));
      const k = Math.max(0, 1 - d / 0.68);
      g.push(k);
      W += k / 2;
    }
    this.eng.forEach((e, i) => {
      set(e.g, W ? Math.sqrt((g[i] / W) * (e.on ? ld : (1 - ld) * 1.3)) : 0, 0.03);
      set(e.r, clamp((rpm / e.rpm) * (0.4 + 0.6 * ts), 0.3, 2.6), 0.03);
    });
    set(
      this.engG.gain,
      w || pz || (DEV && this.solo && this.solo !== 'eng')
        ? 0
        : (cab ? 0.44 : 0.6) * (0.42 + 0.58 * thr) * (0.48 + 0.68 * sat(rpm / 6200)),
      0.06,
    );
    set(this.engF.frequency, (cab ? 900 : 1700) + 2600 * thr * sat(rpm / 6500) * (cab ? 0.7 : 1), 0.06);
    const q = pz ? 0 : 1,
      on = n => (!DEV || !this.solo || this.solo === n ? 1 : 0);
    set(this.wind.g, on('wind') * q * v1 * v1 * (cab ? 1.35 : 1.8), 0.1);
    set(this.wf.frequency, 300 + 900 * v1 * (cab ? 0.55 : 1.2), 0.1);
    set(this.tyre.g, on('tyre') * q * v1 * (0.36 + 0.92 * (1 - tn * 0.8)) * (cab ? 1 : 1.2), 0.1);
    set(this.rumble.g, on('rumble') * q * (0.02 + 0.09 * v1), 0.1);
    set(this.rain.g, on('rain') * q * rain * (cab ? 0.36 : 0.15), kr);
    set(this.rain2.g, on('rain') * q * rain * (cab ? 0.55 : 0.9), kr);
    this.ud0 = ud;
    set(this.skid.g, q * (w ? sat(w.scr / 12) * 0.8 : clamp(car.slip * 5, 0, 0.8)), 0.03);
    set(this.scr.g, q * (G.sc > 0 ? 0.55 : 0), 0.03);
    set(this.rv.gain, 0.05 + Math.max(tn * 0.55, ud * 0.42), ud ? 0.03 : 0.2);
    set(this.cab.frequency, cab ? 2600 : 8000, 0.1);
    {
      const h = pz || w ? 0 : (G.hw || 0) * (cab ? 0.55 : 0.4);
      set(this.wbl.g, h, 0.1);
      set(this.wbl.d, h * 0.95, 0.1);
      set(this.wbl.f, clamp(v / 2.12, 3, 26), 0.06);
    }
    this.duck = Math.max(0, (this.duck || 0) - dt * 0.45);
    set(
      this.rg.gain,
      this.s.d.music && !pz && (!DEV || !this.solo || this.solo === 'rad')
        ? (cab ? 0.52 : 0.15) * (1 - 0.8 * this.duck) * (w ? 0.5 : 1)
        : 0,
      0.12,
    );
    {
      const p = pz || w ? 0 : (G.pud || 0) * sat((v - 8) / 34);
      set(this.wat.g, p * p * (cab ? 0.6 : 0.55), p > (this.wp0 || 0) ? 0.012 : 0.07);
      set(this.watF, 420 + 620 * p, 0.03);
      this.wp0 = p;
    }
    // прямые зубья задней передачи воют тем выше, чем быстрее пятимся
    set(this.rev.f, clamp(v * 61, 60, 1500), 0.03);
    set(this.rev.g, !pz && !w && car.ctl.gear < 0 ? 0.075 * sat(v / 2.5) * (0.4 + 0.6 * thr) : 0, 0.05);
    set(this.strip.f, clamp(v / 0.3, 20, 260), 0.02);
    set(this.strip.g, pz || w ? 0 : 0.3 * (G.rum || 0) * sat(v / 14), 0.02);
    set(this.hiss.g, w && !pz ? 0.16 * sat(1.3 - w.v.length() / 14) : 0, 0.4);
    if (this.stk) {
      const k = this.stk;
      if (!w || t - k.t > 14) {
        k.g.setTargetAtTime(0, t, 0.03);
        for (const q of k.o) q.stop(t + 0.3);
        this.stk = null;
      } else set(k.g, pz ? 0 : 0.085 * (0.55 + 0.45 * ts) * (1 - 0.6 * sat((t - k.t - 7) / 6)), 0.05);
    }
    this.siren(dt, G, v, pz);
    // дворник: шорох по стеклу и стук в крайних точках
    if (cab && !pz) {
      const p = G.kit.cockpit.wipe,
        o = this.wp ?? p;
      if (o > p || (o < 0.5 && p >= 0.5)) this.wipeS(0.1 + 0.1 * rain);
      this.wp = p;
    }
  }
  wipeS(g) {
    const c = this.ctx,
      t = c.currentTime,
      s = c.createBufferSource(),
      f = this.F('bandpass', 420, 0.9),
      a = this.G(0);
    s.buffer = this.pnk;
    a.gain.setValueAtTime(g * 1.7, t);
    a.gain.exponentialRampToValueAtTime(g * 0.18, t + 0.05);
    a.gain.linearRampToValueAtTime(g * 0.75, t + 0.3);
    a.gain.linearRampToValueAtTime(0.0001, t + 0.55);
    f.frequency.setValueAtTime(230, t);
    f.frequency.linearRampToValueAtTime(880, t + 0.3);
    f.frequency.linearRampToValueAtTime(420, t + 0.55);
    s.connect(f);
    f.connect(a);
    a.connect(this.bus);
    s.start(t, Math.random() * 3, 0.6);
  }
}
