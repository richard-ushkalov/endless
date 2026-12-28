// Звук игры целиком: собирает модули, раз в кадр говорит им, где камера и что вокруг. Записей нет, всё считается на ходу.
// mixer — шины, engine — мотор, ear — что вокруг машины (звучит в world.js), siren — полиция, music — музыка.
// Событиями заведует cues.js.
import { sat } from '../rng.js';
import { setting } from '../game/settings.js';
import { Ear } from './ear.js';
import { Engine } from './engine.js';
import { Mixer } from './mixer.js';
import { Music } from './music.js';
import { synth } from './node.js';
import { Sirens } from './siren.js';
import { BUS } from './world.js';

setting({
  id: 'snd.vol',
  label: 'Громкость',
  kind: 'range',
  min: 0,
  max: 100,
  step: 5,
  unit: '%',
  def: 90,
  on: (v, { snd }) => snd.mx.volume(v / 100),
});

const VIEW = ['cab', 'hood', 'out', 'walk']; // по номеру камеры

export class Audio {
  constructor() {
    const mx = (this.mx = new Mixer());
    this.engine = new Engine(mx);
    this.music = new Music(mx);
    this.sirens = new Sirens(mx);
    this.ear = new Ear(mx, m => this.world?.send(m));
    this.eye = { x: 0, s: 0 };
    this.duck = 0; // после удара в ушах всё глуше
  }
  get ready() {
    return this.mx.ready;
  }
  get ctx() {
    return this.mx.ctx;
  }
  /** Открыть устройство и завести синтезаторы. Делается на загрузке, молча; слышно станет после первого нажатия */
  open(ctx) {
    return (this.op ??= this.load(ctx));
  }
  async load(ctx) {
    const { mx } = this;
    if (!mx.open(ctx)) return false;
    this.world = await synth(mx.ctx, 'world', 4);
    const [bed, far, ev, out] = this.world.outs;
    bed.connect(mx.bed);
    far.connect(mx.far);
    far.connect(mx.own);
    ev.connect(mx.ins);
    ev.connect(mx.rv);
    out.connect(mx.out);
    await this.engine.load();
    await this.music.load();
    return (this.full = true);
  }
  /** Зовётся прямо из нажатия: только тогда браузер разрешает звук. Зовут на каждое, поэтому вторые разы бесплатны */
  start() {
    this.open();
    if (!this.ready || this.ctx.state !== 'running') this.mx.wake();
  }
  sleep(on) {
    if (on) this.ctx?.suspend?.().catch?.(() => {});
    else if (this.ready) this.ctx.resume?.().catch?.(() => {});
  }
  /** Клавиша M: выключить звук и вернуть прежнюю громкость. true — стало тихо */
  mute(set) {
    const v = set.get('snd.vol');
    if (v) this.was = v;
    set.set('snd.vol', v ? 0 : this.was || 90);
    return !!v;
  }
  /** Разовый звук: name — из strikes.js, k — сила, pan — сторона, out — снаружи, o — прочее */
  strike(name, k = 1, pan = 0, o = {}, out = false) {
    if (this.ready) this.ear.strike(name, k, pan, out ? BUS.OUT : BUS.IN, o);
  }

  update(dt, G) {
    const { mx } = this;
    if (!mx.ready || !this.full) return;
    const car = G.car,
      wreck = car.wreck,
      v = Math.abs(wreck ? wreck.v.z : car.vS),
      tour = G.state === 'tour' ? G.fly : null, // в меню слушаем с места камеры, она летит над пустой дорогой
      view = tour ? 'walk' : (VIEW[G.view] ?? 'cab'),
      cab = view === 'cab',
      tunnel = G.lampA.w,
      under = G.und || 0,
      ts = G.ts || 1,
      { eye } = this;
    this.duck = Math.max(0, this.duck - dt / 2.6);
    eye.x = tour ? tour.x : view === 'walk' ? G.eye.x : car.x;
    eye.s = tour ? tour.s : view === 'walk' ? car.s - G.eye.z : car.s;
    const q = {
      dt,
      v,
      view,
      cab,
      wreck,
      tunnel,
      under,
      ts,
      eye,
      tour: !!tour,
      pause: G.state === 'pause',
      rain: G.rain * (1 - tunnel) * (1 - 0.92 * under),
      duck: this.duck,
      near: 1 / (1 + (Math.hypot(eye.x - car.x, eye.s - car.s) / 4) ** 1.6),
    };
    // за стеклом глухо; дверь открыта — слышно улицу
    const ajar = cab ? sat(G.start.door * 1.6) : 0;
    mx.inside(cab ? 1 - 0.6 * ajar : 0);
    mx.set(mx.cab.frequency, cab ? 2600 + 7000 * ajar : view === 'walk' ? 12000 : 8000, 0.08);
    mx.set(mx.lp.frequency, (ts < 0.9 ? 1100 + 5000 * ts : 11000) * (1 - 0.7 * this.duck), 0.08); // замедление слышно, как под водой
    mx.set(mx.rv.gain, 0.05 + Math.max(tunnel * 1.3, under * 0.42), under ? 0.03 : 0.2);
    for (const m of [this.engine, this.ear, this.music, this.sirens]) m.update(G, q);
  }
}
