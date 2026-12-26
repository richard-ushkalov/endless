// Звук игры целиком: собирает модули, раз в кадр говорит им, где камера и что вокруг.
// mixer — шины, bank — откуда берутся звуки, engine — мотор, road — дорога и погода, near — чужие машины,
// foley — разовые звуки, radio — магнитола, siren — полиция. Событиями заведует cues.js.
import { sat } from '../rng.js';
import { setting } from '../game/settings.js';
import { Bank } from './bank.js';
import { hall } from './synth.js';
import { Engine } from './engine.js';
import { Foley } from './foley.js';
import { Mixer } from './mixer.js';
import { Near } from './near.js';
import { Radio } from './radio.js';
import { Road } from './road.js';
import { Sirens } from './siren.js';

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
setting({
  id: 'snd.music',
  label: 'Музыка',
  hint: 'Чем быстрее едешь, тем громче играет магнитола',
  kind: 'range',
  min: 0,
  max: 100,
  step: 5,
  unit: '%',
  def: 70,
  on: (v, { snd }) => (snd.radio.tune = v / 100),
});

const VIEW = ['cab', 'hood', 'chase', 'out', 'walk'];

export class Audio {
  constructor(store) {
    const mx = (this.mx = new Mixer()),
      bank = (this.bank = new Bank());
    this.engine = new Engine(mx);
    this.road = new Road(mx, bank);
    this.near = new Near(mx, bank);
    this.foley = new Foley(mx, bank);
    this.radio = new Radio(mx, bank, store);
    this.sirens = new Sirens(mx, bank);
    this.eye = { x: 0, s: 0 };
  }
  get ready() {
    return this.mx.ready;
  }
  get ctx() {
    return this.mx.ctx;
  }
  /** Открыть устройство и разложить звуки. Делается на загрузке, молча; слышно станет после первого нажатия */
  open() {
    return (this.op ??= this.load());
  }
  async load() {
    if (!this.mx.open()) return false;
    const { ctx } = this.mx;
    this.mx.hall.buffer = hall(ctx); // свёртка принимает только частоту самого устройства, поэтому не из банка
    // по одному, чтобы первые кадры меню не дёргались
    for (const m of [this.engine, this.foley, this.road, this.radio, this.near, this.sirens]) {
      await m.load();
      await new Promise(r => setTimeout(r));
    }
    return (this.full = true);
  }
  /** Зовётся прямо из нажатия: только тогда браузер разрешает звук. Зовут на каждое, поэтому вторые разы бесплатны */
  start() {
    this.open();
    if (this.ready && this.ctx.state === 'running') return this.radio.wake();
    this.mx.wake();
    this.radio.wake();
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

  update(dt, G) {
    const { mx } = this;
    if (!mx.ready) return;
    const car = G.car,
      wreck = car.wreck,
      v = Math.abs(wreck ? wreck.v.z : car.vS),
      view = VIEW[G.view] ?? 'cab',
      cab = view === 'cab',
      tunnel = G.lampA.w,
      under = G.und || 0,
      ts = G.ts || 1,
      { eye } = this;
    eye.x = view === 'walk' ? G.eye.x : car.x;
    eye.s = view === 'walk' ? car.s - G.eye.z : car.s;
    const q = {
      dt,
      v,
      v1: sat(v / 70),
      view,
      cab,
      wreck,
      tunnel,
      under,
      ts,
      eye,
      pause: G.state === 'pause',
      rain: G.rain * (1 - tunnel) * (1 - 0.92 * under),
      duck: this.foley.duck,
      near: 1 / (1 + (Math.hypot(eye.x - car.x, eye.s - car.s) / 4) ** 1.6),
    };
    // за стеклом глухо; дверь открыта — слышно улицу
    const ajar = cab ? sat(G.start.door * 1.6) : 0;
    mx.set(mx.cab.frequency, cab ? 2600 + 7000 * ajar : view === 'walk' ? 12000 : 8000, 0.08);
    mx.set(mx.lp.frequency, ts < 0.9 ? 1100 + 5000 * ts : 11000, 0.08); // замедление слышно, как под водой
    mx.set(mx.rv.gain, 0.05 + Math.max(tunnel * 1.3, under * 0.42), under ? 0.03 : 0.2);
    for (const m of [this.engine, this.road, this.near, this.foley, this.radio, this.sirens]) m.update(G, q);
  }
}
