// Микшер: звуковой контекст, шины и «микрофон камеры», через который слышно всё. Модули звука строят свои цепочки здесь.
//
//   внутри салона: события (bus), постоянный фон (bed, тише) ─┐
//   снаружи: события (out), фон (far) → стёкла (cab) ─────────┼→ микрофон камеры → громкость (mst) → колонки
//                         └→ эхо тоннеля и моста (rv) ────────┘            щелчки интерфейса ↑
//
// Фон лежит ниже порога сжатия, иначе микрофон выравнивает всё подряд и удар не громче дороги.
import { clamp } from '../rng.js';

const BED = 0.27; // насколько фон тише событий

export class Mixer {
  constructor() {
    this.loud = 0.9;
    this.ready = false; // звук включён: игрок уже нажал что-нибудь, и браузер разрешил
    this.solo = null; // в проверках: слышно только одну группу
    this.sent = new WeakMap(); // последнее значение каждого параметра
  }
  /** Открыть звуковое устройство. Это ~130 мс, поэтому делается на загрузке, молча */
  open() {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
      this.ctx.suspend?.().catch?.(() => {});
    } catch {
      return false;
    }
    this.wire();
    return true;
  }
  wire() {
    const c = this.ctx;
    this.mst = this.G(0);
    const squash = c.createDynamicsCompressor(),
      shape = c.createWaveShaper(),
      curve = new Float32Array(1024);
    squash.threshold.value = -15;
    squash.knee.value = 12;
    squash.ratio.value = 3.2;
    squash.attack.value = 0.006;
    squash.release.value = 0.22;
    for (let i = 0; i < 1024; i++) {
      const x = i / 511.5 - 1;
      curve[i] = Math.tanh(x * 1.35) / Math.tanh(1.35);
    }
    shape.curve = curve;
    // маленький микрофон экшн-камеры: снизу режет, у 2,6 кГц чуть звенит, на сильном сжимает и подгрызает
    this.lp = this.F('lowpass', 11000, 0.5);
    this.bus = this.G(1);
    this.chain(
      this.bus,
      this.F('highpass', 52),
      this.F('peaking', 2600, 0.8, 2.5),
      this.lp,
      squash,
      shape,
      this.mst,
      c.destination,
    );
    this.cab = this.F('lowpass', 2600, 0.5);
    this.cab.connect(this.bus);
    this.hall = c.createConvolver();
    this.rv = this.G(0);
    this.chain(this.rv, this.hall, this.G(0.9), this.cab); // эхо приходит снаружи, как и всё за стеклом
    this.out = this.G(1);
    this.out.connect(this.cab);
    this.out.connect(this.rv);
    this.bed = this.G(BED);
    this.bed.connect(this.bus);
    this.far = this.G(BED);
    this.far.connect(this.out);
  }
  get now() {
    return this.ctx.currentTime;
  }
  /** Браузер разрешил звук */
  wake() {
    this.ctx?.resume?.().catch?.(() => {});
    if (this.ready || !this.ctx) return;
    this.ready = true;
    this.volume();
  }
  volume(v = this.loud) {
    this.loud = v;
    if (this.ready) this.mst.gain.setTargetAtTime(v, this.now, 0.05);
  }

  // ---------- детали цепочек
  G(v) {
    const g = this.ctx.createGain();
    g.gain.value = v;
    return g;
  }
  F(type, hz, q = 0.7, db = 0) {
    const f = this.ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = hz;
    f.Q.value = q;
    f.gain.value = db;
    return f;
  }
  P(pan = 0) {
    const p = this.ctx.createStereoPanner();
    p.pan.value = clamp(pan, -1, 1);
    return p;
  }
  /** Соединить по очереди, вернуть первое звено */
  chain(...a) {
    for (let i = 0; i < a.length - 1; i++) a[i].connect(a[i + 1]);
    return a[0];
  }
  /** Фон по кругу: громкость и скорость — параметры, которыми крутят каждый кадр */
  loop(buf, dst, g = 0) {
    const s = this.ctx.createBufferSource(),
      a = this.G(g);
    s.buffer = buf;
    s.loop = true;
    s.connect(a);
    a.connect(dst);
    s.start(0, Math.random() * buf.duration);
    return { s, g: a.gain, r: s.playbackRate };
  }
  /** Постоянный тон через фильтр: гудение, вой, зуммер */
  tone(type, hz, dst, g = 0) {
    const o = this.ctx.createOscillator(),
      a = this.G(g);
    o.type = type;
    o.frequency.value = hz;
    o.connect(a);
    a.connect(dst);
    o.start();
    return { o, f: o.frequency, g: a.gain };
  }
  /** Слышна ли группа звуков. В проверках можно оставить одну: mx.solo = 'eng' */
  on(group) {
    return !DEV || !this.solo || this.solo === group;
  }
  /** Плавно подвести параметр к значению. То же значение второй раз не шлём: параметров под сотню, кадров 60 в секунду */
  set(p, v, k = 0.05) {
    const was = this.sent.get(p);
    if (was !== undefined && Math.abs(v - was) <= 1e-3 * Math.abs(was)) return;
    this.sent.set(p, v);
    p.setTargetAtTime(v, this.now, k);
  }
  /**
   * Разовый звук. to — куда (по умолчанию в салон и немного в эхо), at — через сколько секунд, from и len — кусок
   * записи, up — за сколько секунд нарастает, f — фильтр [тип, частота, добротность]
   */
  shot(buf, { g = 1, rate = 1, pan = 0, to = null, at = 0, from = 0, len = 0, up = 0, f = null } = {}) {
    if (!this.ready || !buf) return null;
    const s = this.ctx.createBufferSource(),
      a = this.G(g),
      p = this.P(pan),
      t = this.now + at;
    s.buffer = buf;
    s.playbackRate.value = rate;
    if (f) this.chain(s, this.F(...f), a, p, to || this.bus);
    else this.chain(s, a, p, to || this.bus);
    if (!to) p.connect(this.rv);
    if (up) {
      a.gain.setValueAtTime(0, t);
      a.gain.linearRampToValueAtTime(g, t + up);
    }
    if (len) s.start(t, from, len);
    else s.start(t, from);
    return { s, a: a.gain, t };
  }
  /** Кусок шума с огибающей: точки [секунда, громкость], между ними ровный спад в децибелах */
  puff(buf, env, { f = null, pan = 0, to = null, at = 0, sweep = null } = {}) {
    if (!this.ready || !buf) return;
    const s = this.ctx.createBufferSource(),
      a = this.G(0),
      p = this.P(pan),
      t = this.now + at,
      end = env[env.length - 1][0];
    s.buffer = buf;
    s.loop = true;
    let n = null;
    if (f) this.chain(s, (n = this.F(...f)), a, p, to || this.bus);
    else this.chain(s, a, p, to || this.bus);
    a.gain.setValueAtTime(Math.max(1e-4, env[0][1]), t + env[0][0]);
    for (const [x, v] of env.slice(1)) a.gain.exponentialRampToValueAtTime(Math.max(1e-4, v), t + x);
    if (n && sweep)
      for (const [x, hz] of sweep) n.frequency[x ? 'exponentialRampToValueAtTime' : 'setValueAtTime'](hz, t + x);
    s.start(t, Math.random() * Math.max(0.1, buf.duration - 0.5));
    s.stop(t + end + 0.03);
  }
}
