// Водитель задетой машины. Лёгкий толчок он ловит рулём и едет дальше, после удара посильнее давит на
// тормоз, после тяжёлого — уже ничего не делает: машина катится сама.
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
    this.tough = 7; // после какого скачка скорости машина уже не едет, м/с
    this.mode = HOLD;
    this.t = 0;
    this.calm = 0;
    this.nerve = nerve;
    this.steer = 0;
    this.worst = 0;
    this.rest = 0;
    this.slow = false; // постоял после удара и потихоньку поехал
  }
  /** Скорость машины скакнула на dv, м/с */
  hit(dv) {
    this.worst = Math.max(this.worst, dv);
    this.calm = 0;
    if (dv > this.tough) this.mode = OUT;
    else if (dv > 2.6 - 1.2 * this.nerve && this.mode === HOLD && !this.brave) this.mode = PANIC;
  }

  /** Остановился, отдышался и едет дальше: на узкой дороге разбитая машина иначе заперла бы всех */
  rested(dt) {
    this.rest += dt;
    if (this.mode !== PANIC || this.rest < 2.5 + 3 * this.nerve || this.worst > 5) return false;
    this.mode = HOLD;
    return (this.slow = true);
  }

  /**
   * x — где середина своего ряда, v0 — с какой скоростью хочет ехать, kappa — изгиб дороги, dir = −1 — встречный.
   * Возвращает true, когда машина снова едет ровно и её можно вернуть в поток
   */
  step(dt, b, x, v0, kappa, dir = 1) {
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
      psi = dir > 0 ? b.psi : Math.atan2(-Math.sin(b.psi), -Math.cos(b.psi)),
      turn = kappa * v * dir,
      goal = clamp((x - b.x) * dir * 0.035, -0.09, 0.09),
      flow = Math.atan2(b.vy + b.c.a * b.r, v),
      road = Math.atan(kappa * dir * (b.c.a + b.c.b)) * 0.9;
    const want = clamp(flow * 0.9 + road + clamp((goal - psi) * 0.8 - (b.r - turn) * 0.1, -0.09, 0.09), -0.55, 0.55);
    this.steer += clamp(want - this.steer, -0.75 * dt, 0.75 * dt);
    u.steer = this.steer;
    if (this.mode === PANIC) {
      u.brake = 0.85;
      this.rested(Math.abs(b.vx) < 0.5 ? dt : -this.rest);
      return false;
    }
    u.brake = b.vx > v0 + 4 ? 0.2 : 0;
    b.tow = b.m * clamp((v0 - b.vx) * 0.9, -1.5, b.c.big ? 0.7 : 1.8);
    const ok =
      Math.abs(psi) < 0.035 &&
      Math.abs(b.r - turn) < 0.05 &&
      Math.abs(b.vy) < 0.35 &&
      Math.abs(b.x - x) < 0.45 &&
      b.touchT > 0.5;
    this.calm = ok ? this.calm + dt : 0;
    return this.calm > 0.45 && b.vx > (this.slow ? 2 : 4) && (this.slow || sat(b.crush.depth * 4) < 1);
  }
}
