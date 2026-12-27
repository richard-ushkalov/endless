// Своя машина: расчёт из sim/ плюс водитель, повреждения и то, что показывают приборы.
import { Vehicle } from '../sim/vehicle.js';
import { Driver } from '../sim/driver.js';
import { chassis } from '../sim/specs.js';
import { clamp, sat } from '../rng.js';
import { setting } from './settings.js';

setting({
  id: 'ctl.help',
  label: 'Помощь водителя',
  hint: 'Выравнивает руль, ловит занос и не даёт колёсам буксовать',
  kind: 'bool',
  def: true,
  on: (v, { G }) => {
    G.car.driver.help = v ? 1 : 0;
  },
});
setting({
  id: 'ctl.box',
  label: 'Коробка',
  hint: 'На механике Q — ниже, E — выше',
  kind: 'pick',
  options: [
    ['auto', 'сама'],
    ['hand', 'механика'],
  ],
  def: 'auto',
  on: (v, { G }) => {
    G.car.driver.manual = v === 'hand';
  },
});

/**
 * Сцепление мокрого и сухого асфальта для своих шин. Спортивная шина держит на мокром около 0,85 — столько и было, но
 * на шоссе с потоком этого мало: машина уходила из-под колёс фуры медленнее, чем глаз видел дыру в ряду
 */
const WET = 1.02,
  DRY = 1.1;

export class Car extends Vehicle {
  constructor(meta) {
    const c = chassis('hero', meta);
    super(c, 8);
    this.W = c.W;
    this.L = c.L;
    this.H = c.H;
    this.engine = true;
    this.driver = new Driver(this);
  }
  /** Поставить на дорогу едущей: поперёк, вдоль, скорость */
  start(x, s, v) {
    this.reset(x, s, 0, v);
    const d = this.driver;
    d.reset(v > 20 ? 4 : v > 1 ? 2 : 1);
    this.om = Math.max(this.om, d.speedRpm(d.gear) / 9.5493);
    this.rpm = this.om * 9.5493;
    Object.assign(this, { dmg: 0, wreck: null, gust: 0, wet: 0, slip: 0, sdot: v, engine: true, off: false });
  }
  /** Поставить запертой: мотор молчит, водителя нет, машину держит ручник */
  park(x, s) {
    this.start(x, s, 0);
    this.off = true;
    this.engine = false;
    this.om = this.rpm = 0;
  }
  get steer() {
    return this.driver.steer;
  }
  get gear() {
    return this.driver.gear;
  }
  get thr() {
    return this.driver.throttle;
  }
  get brk() {
    return this.driver.brake;
  }
  get hb() {
    return this.driver.handbrake;
  }

  /** До шага физики: что делает водитель и сколько осталось от мотора */
  control(dt, inp, kappa, tunnel) {
    const hurt = this.dmg / 100;
    this.grip = (WET + (DRY - WET) * tunnel) * (1 - 0.1 * hurt);
    this.power = 1 - 0.35 * sat((hurt - 0.4) / 0.6);
    this.sdot = this.vS / Math.max(0.6, 1 - kappa * this.x);
    this.gusts = this.wreck ? 0 : this.gust;
    if (this.off) Object.assign(this.ctl, { steer: 0, throttle: 0, brake: 0, hand: 1, clutch: 0 });
    else if (!this.wreck) this.driver.step(dt, inp, kappa);
  }
  /** После шага: насколько скользят шины — это слышно */
  after() {
    const W = this.wheels,
      r = Math.max(W[2].slide, W[3].slide),
      f = Math.max(W[0].slide, W[1].slide);
    this.slip = clamp((Math.max(r, f * 0.8) - 1.6) / 9, 0, 0.5);
  }
  /** Мотор заглох, водителя мотает: машина катится сама */
  give() {
    this.wreck = this;
    this.engine = false;
    Object.assign(this.ctl, { throttle: 0, brake: 0.16, hand: 0, clutch: 0 });
    this.ctl.esc.fill(0);
  }
  /** Один шаг без соседей — для проверок */
  drive_(dt, inp, kappa, vk, tunnel) {
    this.control(dt, inp, kappa, tunnel);
    this.step(dt, kappa, vk);
    this.after();
  }
}
