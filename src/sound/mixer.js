// Микшер: звуковой контекст, шины и «микрофон камеры», через который слышно всё.
//
//   внутри салона: события (bus), постоянный фон (bed, тише) ─┐
//   снаружи: события (out), фон (far) → стёкла (cab) ─────────┼→ салон (room.js) → микрофон камеры → громкость (mst) → колонки
//               │   └→ эхо тоннеля и моста (rv) ──────────────┤
//               └→ отражение от стены слева и справа (wall) ──┘
//
// Мотор и выпуск входят в салон из своих мест: через щит и через пол. С капота и на улице салона нет, звук идёт напрямую.
// Фон лежит ниже порога сжатия, иначе микрофон выравнивает всё подряд и удар не громче дороги.
import { clamp } from '../rng.js';
import { room, SPOT } from './room.js';

export const BED = 0.27; // насколько фон тише событий
const SOUND = 343; // м/с

/** Чем отвечает бетонная труба на щелчок */
function hall(ctx) {
  const sr = ctx.sampleRate,
    ir = ctx.createBuffer(2, (sr * 2.4) | 0, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = ir.getChannelData(ch);
    let l = 0;
    for (let i = 0; i < d.length; i++) {
      l += (Math.random() * 2 - 1 - l) * 0.42;
      d[i] = l * Math.exp((-i / sr) * 2.6) * (i < 500 ? i / 500 : 1);
    }
  }
  return ir;
}

export class Mixer {
  constructor() {
    this.loud = 0.9;
    this.ready = false; // звук включён: игрок уже нажал что-нибудь, и браузер разрешил
    this.solo = null; // в проверках: слышно только одну группу
    this.sent = new WeakMap(); // последнее значение каждого параметра
  }
  /** Открыть звуковое устройство. Это ~130 мс, поэтому делается на загрузке, молча. ctx — готовый контекст для записи */
  open(ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try {
      this.ctx = ctx ?? new AC({ latencyHint: 'interactive' });
      if (!ctx) this.ctx.suspend?.().catch?.(() => {});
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
    this.rooms = [];
    this.hall = this.into(1.7, SPOT.left, SPOT.right); // стёкла и стойки
    this.nose = this.into(1.45, SPOT.nose);
    this.tail = this.into(1.45, SPOT.tail);
    this.ins = this.G(1.3); // щелчки внутри салона: сам звук и тихий ответ стен
    this.ins.connect(this.bus);
    this.chain(this.ins, this.G(0.45), this.hall);
    this.cab = this.F('lowpass', 2600, 0.5);
    this.cab.connect(this.hall);
    const echo = c.createConvolver();
    echo.buffer = hall(c);
    this.rv = this.G(0);
    this.chain(this.rv, echo, this.G(0.9), this.cab); // эхо приходит снаружи, как и всё за стеклом
    this.out = this.G(1);
    this.out.connect(this.cab);
    this.out.connect(this.rv);
    this.bed = this.G(BED);
    this.bed.connect(this.hall);
    this.far = this.G(BED);
    this.far.connect(this.out);
    // свой шум уходит к бетону у обочины и приходит назад: рядом с отбойником он ближе и громче
    this.own = this.G(1);
    this.walls = [-1, 1].map(side => {
      const d = c.createDelay(0.08),
        g = this.G(0);
      this.chain(this.own, d, g, this.P(side * 0.85), this.cab);
      return { d: d.delayTime, g: g.gain };
    });
  }
  /** Вход для звука, который попадает в салон из этих мест; k — насколько там громче, чем снаружи */
  into(k, ...spots) {
    const a = this.G(1),
      wet = this.G(k),
      dry = this.G(0);
    this.chain(a, wet, room(this.ctx, ...spots), this.bus);
    this.chain(a, dry, this.bus);
    this.rooms.push([wet.gain, dry.gain, k]);
    return a;
  }
  /** Насколько мы внутри: 1 — в закрытом салоне, 0 — на улице или на капоте */
  inside(k) {
    for (const [wet, dry, full] of this.rooms) {
      this.set(wet, k * full, 0.05);
      this.set(dry, 1 - k, 0.05);
    }
  }
  /** Стена в dist метрах сбоку: чем ближе, тем раньше и громче возвращается звук. side: 0 — слева, 1 — справа */
  wall(side, dist, k = 1) {
    const w = this.walls[side];
    this.set(w.d, clamp((2 * dist) / SOUND, 0.002, 0.075), 0.06);
    this.set(w.g, (0.85 * k) / (1 + (dist / 1.6) ** 1.5), 0.04);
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
  /** Постоянный тон через фильтр: вой сирены */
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
  /** Плавно подвести параметр к значению. То же значение второй раз не шлём: параметров десятки, кадров 60 в секунду */
  set(p, v, k = 0.05) {
    const was = this.sent.get(p);
    if (was !== undefined && Math.abs(v - was) <= 1e-3 * Math.abs(was)) return;
    this.sent.set(p, v);
    p.setTargetAtTime(v, this.now, k);
  }
}
