// Начало заезда: игрок стоит у запертой машины на площадке, подходит, садится и заводит мотор.
// Пока он снаружи, мир живёт сам по себе. В миг, когда голова уходит под крышу, часы трассы начинаются с нуля:
// сколько бы ни простояла заставка, один номер даёт один и тот же заезд.
import { damp, sat, smooth } from '../rng.js';

const H = 1 / 120,
  NOTHING = { steer: 0, thr: 0, brk: 0, hb: 0 };
/** Снаружи, секунды от «сесть в машину»: дошёл, потянул ручку, распахнул дверь, пригнулся */
export const OUT = { walk: 2.55, pull: 2.9, open: 3.28, under: 3.7 };
/** Внутри, секунды от начала заезда: хлопнула дверь, палец на кнопке, стартер, мотор, фары, поехали */
export const IN = { shut: 0.55, reach: 1.15, press: 1.6, crank: 1.75, fire: 2.45, lights: 2.75, go: 3.2 };
const WIDE = 1.12; // на сколько радиан открывается дверь

export class Start {
  constructor() {
    this.clear('off');
  }
  clear(phase) {
    this.phase = phase; // off — уже едем, idle — стоит у машины, walk — идёт и садится, in — внутри
    this.t = this.n = 0;
    this.door = 0; // дверь водителя: угол
    this.dome = 0; // плафон
    this.blink = 0; // поворотники отвечают брелоку
    this.push = 0; // рука тянется к кнопке запуска
    this.power = phase === 'off' ? 1 : 0; // приборы под током
    this.sweep = 0; // стрелки пробегают шкалу
    this.shade = 1; // край крыши на миг закрывает камеру
    this.heard = 0;
    this.fast = false;
  }
  reset(G, seed, lot) {
    this.clear(lot ? 'idle' : 'off');
  }
  get outside() {
    return this.phase === 'idle' || this.phase === 'walk';
  }
  get inside() {
    return this.phase === 'in';
  }
  /** Сесть в машину */
  go(G) {
    if (this.phase !== 'idle') return;
    this.phase = 'walk';
    this.t = 0;
    G.state = 'start';
  }
  /** Не ждать: сразу за руль с заведённым мотором. Такты считаются те же самые, поэтому и заезд тот же */
  skip(G) {
    if (this.phase === 'off') return;
    this.fast = true;
    if (this.outside) this.enter(G);
    this.fast = true;
    while (this.phase === 'in') G.tick(H, NOTHING);
    this.fast = false;
    G.cut = true;
  }
  /** Голова под крышей: трасса начинается заново */
  enter(G) {
    const { fast, dome } = this;
    G.reset(G.seed, true);
    this.clear('in');
    this.fast = fast;
    this.dome = dome;
    this.shade = fast ? 1 : 0;
    G.state = 'start';
  }
  /** Событие в свой миг, один раз. Когда всё пропускают, звуки молчат */
  at(G, when, name, ...a) {
    if (this.t < when || this.heard >= when) return false;
    this.heard = when;
    if (!this.fast && name) G.emit(name, ...a);
    return true;
  }

  step(G, dt) {
    if (this.phase === 'off') return;
    this.t += dt;
    const t = this.t,
      c = G.car;
    if (this.phase === 'walk') {
      this.at(G, 0.16, 'unlock');
      this.blink = (t > 0.16 && t < 0.4) || (t > 0.62 && t < 0.86) ? 1 : 0;
      this.at(G, OUT.walk + 0.12, 'handle');
      this.at(G, OUT.pull, 'door', 1);
      this.door = WIDE * smooth(OUT.pull, OUT.open, t);
      this.dome = damp(this.dome, t > OUT.pull ? 1 : 0, 7, dt);
      this.shade = 1 - 0.97 * smooth(OUT.under - 0.24, OUT.under - 0.04, t); // под крышей темно
      if (t >= OUT.under) this.due = true; // сама подмена — между кадрами, а не посреди такта
      return;
    }
    if (this.phase !== 'in') return;
    // внутри счёт в целых тактах: от него зависит, где окажется поток, когда игрок получит руль
    const k = ++this.n * H;
    this.t = k;
    c.still = 0; // пустая машина «спит», чтобы не считать её зря; с водителем — нет
    this.shade = sat(k / 0.16);
    if (k <= H) c.v.y -= 0.16; // машина приняла вес
    if (this.at(G, IN.shut, 'door', 0)) {
      c.v.x += 0.05;
      if (!this.fast) G.shake = Math.max(G.shake, 0.16);
    }
    this.dome = damp(this.dome, k < IN.shut + 0.7 ? 1 : 0, k < IN.shut + 0.7 ? 9 : 2.2, dt);
    this.push = smooth(IN.reach, IN.press, k) * (1 - smooth(IN.fire + 0.12, IN.go + 0.1, k));
    if (this.at(G, IN.press, 'press')) this.power = 1;
    if (k > IN.press) this.sweep = Math.sin(Math.PI * sat((k - IN.press - 0.05) / 0.85)) ** 0.8;
    this.at(G, IN.crank, 'crank');
    if (k > IN.crank && k < IN.fire) {
      c.rpm = 240 + 40 * Math.sin(k * 61);
      if (!this.fast) G.shake = Math.max(G.shake, 0.05);
    }
    if (this.at(G, IN.fire, 'fire')) {
      c.engine = true;
      c.om = 178; // подхватил и сам сбросил до холостых
      if (!this.fast) G.shake = Math.max(G.shake, 0.14);
    }
    if (this.at(G, IN.lights, 'lights')) G.lamps = 1;
  }
  after(G, dt) {
    if (this.door > 0.001) {
      // дверь ведёт сцена, а не навеска: та следит только за аварией
      const d = G.fit.doors[0];
      Object.assign(d, { st: 1, a: this.door, da: 0, sag: 0 });
      G.fit.open = true;
    }
    if (this.phase === 'in' && this.n >= Math.round(IN.go / H)) {
      this.clear('off');
      G.car.off = false;
      G.state = 'run';
      G.emit('start');
    }
  }
}
