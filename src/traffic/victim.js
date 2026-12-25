// Водитель задетой машины. Лёгкий толчок он ловит рулём и едет дальше, после удара посильнее давит на
// тормоз, после тяжёлого — уже ничего не делает: машина катится сама.
import { LANES } from '../road/plan.js';
import { clamp, sat } from '../rng.js';

const HOLD = 0,
  PANIC = 1,
  OUT = 2;

export class Victim {
  /** Машина больше не едет: водитель без чувств, перевернулась или осталась без колеса */
  get out() {
    return this.mode === OUT;
  }
  constructor() {
    this.reset();
  }
  /** brave — в погоне: от среднего удара не останавливается */
  reset(nerve = 0.5, brave = false) {
    this.brave = brave;
    this.mode = HOLD;
    this.t = 0;
    this.calm = 0;
    this.nerve = nerve;
    this.steer = 0;
    this.worst = 0;
  }
  /** Скорость машины скакнула на dv, м/с */
  hit(dv) {
    this.worst = Math.max(this.worst, dv);
    this.calm = 0;
    if (dv > 7) this.mode = OUT;
    else if (dv > 2.6 - 1.2 * this.nerve && this.mode === HOLD && !this.brave) this.mode = PANIC;
  }

  /** Возвращает true, когда машина снова едет ровно и её можно вернуть в поток */
  step(dt, b, lane, off, v0, kappa) {
    const u = b.ctl,
      up = b.R.elements[4];
    this.t += dt;
    if (up < 0.6 || b.wheels.some(w => w.lost)) this.mode = OUT;
    u.throttle = 0;
    b.tow = 0;
    if (this.mode === OUT) {
      u.brake = 0.22;
      u.steer = clamp(this.steer, -0.5, 0.5);
      return false;
    }
    if (this.t < 0.16 + 0.22 * this.nerve) {
      u.brake = 0;
      u.steer = this.steer;
      return false;
    } // ещё не понял, что случилось
    const v = Math.max(b.vx, 3),
      X = LANES[clamp(lane, 0, 3)] + off,
      goal = clamp((X - b.x) * 0.035, -0.09, 0.09),
      flow = Math.atan2(b.vy + b.c.a * b.r, v);
    const want = clamp(flow * 0.9 + clamp((goal - b.psi) * 0.8 - (b.r - kappa * v) * 0.1, -0.09, 0.09), -0.5, 0.5);
    this.steer += clamp(want - this.steer, -0.75 * dt, 0.75 * dt);
    u.steer = this.steer;
    if (this.mode === PANIC) {
      u.brake = 0.85;
      return false;
    }
    u.brake = b.vx > v0 + 4 ? 0.2 : 0;
    b.tow = b.m * clamp((v0 - b.vx) * 0.9, -1.5, b.c.big ? 0.7 : 1.8);
    const ok =
      Math.abs(b.psi) < 0.035 &&
      Math.abs(b.r - kappa * v) < 0.05 &&
      Math.abs(b.vy) < 0.35 &&
      Math.abs(b.x - X) < 0.45 &&
      b.touchT > 0.5;
    this.calm = ok ? this.calm + dt : 0;
    return this.calm > 0.45 && b.vx > 4 && sat(b.crush.depth * 4) < 1;
  }
}
