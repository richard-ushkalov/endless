// Водитель за рулём настоящего тела: патруль или соперник. Ему говорят, где ехать поперёк дороги и с какой
// скоростью, остальное он делает сам: ловит занос, не просит у шин больше, чем они держат.
import { inverse } from '../sim/tyre.js';
import { clamp, lerp, sat } from '../rng.js';

const G = 9.81,
  LOCK = 0.62,
  HANDS = 2.6; // рад/с: как быстро поворачиваются колёса
const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

export class Pilot {
  constructor() {
    this.reset();
  }
  reset() {
    this.steer = 0;
    this.stuck = 0;
    this.back = 0;
    this.side = 1;
  }
  /**
   * b — тело; x — куда поперёк дороги; v — с какой скоростью; kappa — кривизна; dir = −1 — навстречу счёту метров;
   * power — тяга мотора, Вт на килограмм; push — насколько резко перестраиваться, 1 — как обычный водитель
   */
  step(dt, b, x, v, kappa, dir, power, push = 1) {
    const u = b.ctl,
      c = b.c,
      f = b.vx, // носом вперёд
      sp = Math.max(Math.abs(f), 3),
      psi = wrap(b.psi - (dir < 0 ? Math.PI : 0)),
      e = (x - b.x) * dir,
      mu = c.mu * b.grip * b.ground,
      top = (0.86 * mu * G) / sp,
      turn = kappa * dir * f;
    u.hand = 0;
    // упёрся: сдать назад с рулём в другую сторону
    this.stuck = v > 4 && Math.abs(f) < 0.9 ? this.stuck + dt : 0;
    if (this.stuck > 1.3) {
      this.stuck = 0;
      this.back = 1.5;
      this.side = e > 0 ? -1 : 1;
    }
    if (this.back > 0) {
      this.back -= dt;
      this.turn(dt, this.side * 0.45);
      u.steer = this.steer;
      u.brake = 0;
      b.tow = -b.m * 2.6 * sat((f + 6) / 3);
      return;
    }
    // едет не в ту сторону — разворачивается с заносом
    if (Math.abs(psi) > 1.1) {
      const w = psi > 0 ? -1 : 1;
      this.turn(dt, w * LOCK);
      u.steer = this.steer;
      u.brake = f > 9 ? 0.8 : 0;
      u.hand = f > 6 && f < 14 ? 0.7 : 0;
      b.tow = b.m * (f < 6 ? 2.6 : 0);
      return;
    }
    const lat = Math.sign(e) * Math.min(1.5 * Math.abs(e), 1.75 * push * Math.sqrt(Math.abs(e)), 0.42 * sp),
      want = Math.asin(clamp(lat / sp, -0.45, 0.45)),
      rd = clamp(turn + (want - psi) * lerp(3.2, 2.2, sat(sp / 50)), turn - top, turn + top),
      need = (sp * rd + (rd - b.r) * lerp(2.4, 6, sat(sp / 50))) / (mu * G),
      flow = Math.atan2(b.vy + c.a * b.r, sp),
      fast = flow * 0.94 + inverse(clamp(need, -0.94, 0.94)) * c.peakY,
      slow = clamp((want - psi) * 1.6, -LOCK, LOCK);
    this.turn(dt, clamp(lerp(slow, fast, sat((sp - 4) / 6)), -LOCK, LOCK));
    u.steer = this.steer;
    // боком газ не поможет: сбросить и дать машине встать
    const beta = Math.abs(Math.atan2(b.vy, sp)),
      calm = 1 - sat((beta - 0.16) / 0.25),
      a = clamp((v - f) * 1.5, -9, Math.min(5.4, power / Math.max(f, 9))) * (v > f ? calm : 1);
    if (a > 0) {
      u.brake = 0;
      // вместе с тягой гасим воздух: иначе на двухстах мотор будто глохнет
      b.tow = b.m * a + 0.3 * c.W * c.H * 0.62 * f * f;
    } else {
      b.tow = 0;
      // в повороте шинам остаётся меньше: затормозишь в полную силу — понесёт наружу
      const left = Math.sqrt(Math.max(0.06, 1 - Math.min(1, Math.abs(need)) ** 2));
      u.brake = v < 0.3 && f < 1 ? 1 : Math.min(left, sat(-a / 8.5)) * (1 - 0.6 * (1 - calm));
    }
  }
  turn(dt, goal) {
    this.steer += clamp(goal - this.steer, -HANDS * dt, HANDS * dt);
  }
}
