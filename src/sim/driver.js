// Водитель: переводит клавиши в движения рук и ног. Руль крутится с конечной скоростью, педали нажимаются
// плавно, передачу меняет правая рука: снял с руля, довёл до рычага, воткнул, вернул.
import { clamp, damp, lerp, sat, smooth } from '../rng.js';
import { inverse } from './tyre.js';
import { ENGINE } from './specs.js';

const G = 9.81;
export const RATIO = 12.5; // оборотов руля на оборот колёс
export const GATE = {
  [-1]: [-1.5, 1],
  0: [0, 0],
  1: [-1, -1],
  2: [-1, 1],
  3: [0, -1],
  4: [0, 1],
  5: [1, -1],
  6: [1, 1],
}; // кулиса: вбок и вдоль

/** Настройки руля. help — насколько водитель сам выравнивает машину, когда клавиша отпущена */
export const FEEL = { hands: 1.05, back: 1.25, slip: 0.8, caster: 0.92, align: 0.52, help: 1 };

const HAND = 0.24; // секунд от руля до рычага
const SHIFT = { out: 0.09, move: 0.13, in: 0.11 }; // выжал, перевёл, отпустил

export class Driver {
  constructor(car) {
    this.car = car;
    this.help = 1;
    this.manual = false;
    this.reset();
  }
  reset(gear = 4) {
    this.dir = 1;
    this.gear = gear;
    this.steer = 0;
    this.rate = 0;
    this.throttle = 0;
    this.brake = 0;
    this.handbrake = 0;
    this.hand = 0;
    this.shift = null;
    this.next = null;
    this.wait = 0;
    this.hold = 0;
    this.reverseT = 0;
    this.lever = [...GATE[gear]];
    this.clutch = 1;
    this.nib = 0;
    this.pull = 0;
    this.save = 0;
    this.free = 0;
    Object.assign(this.car.ctl, { steer: 0, throttle: 0, brake: 0, hand: 0, clutch: 1, gear });
  }
  /** Положение руля в радианах, вправо — плюс */
  get wheel() {
    return this.steer * RATIO;
  }

  step(dt, inp, kappa) {
    const c = this.car,
      u = c.ctl,
      v = c.vx;
    this.direction(dt, inp, v);
    const back = this.dir < 0,
      gas = back ? inp.brk : inp.thr,
      stop = back ? inp.thr : inp.brk;
    this.hands(dt, inp.steer, kappa);
    this.gearbox(dt, gas, stop);
    // нога чувствует пробуксовку и чуть отпускает газ
    const A = c.wheels[2],
      B = c.wheels[3],
      spin = Math.max(A.om, B.om) * c.c.R * Math.sign(this.gear || 1) - Math.abs(v),
      slip = spin / Math.max(4, Math.abs(v));
    const ease = this.help ? clamp(1 - (slip - 0.13) * 5, 0.18, 1) : 1;
    this.nib = damp(this.nib, 1 - ease, ease < 1 - this.nib ? 30 : 7, dt);
    this.throttle = damp(this.throttle, gas, gas > this.throttle ? 9 : 16, dt);
    this.brake = damp(this.brake, stop, stop > this.brake ? 11 : 18, dt);
    this.handbrake = damp(this.handbrake, inp.hb, 22, dt);
    this.esc(dt, v, kappa);
    u.throttle = this.shift ? this.blip : this.throttle * (1 - this.nib) * (1 - 0.8 * this.save);
    u.brake = this.brake;
    u.hand = this.handbrake;
    u.steer = this.steer;
  }

  /** Стабилизация: машина крутится быстрее, чем велит руль, — притормаживает наружное переднее колесо. Ручник её выключает */
  esc(dt, v, kappa) {
    const c = this.car,
      E = c.ctl.esc;
    this.free = this.handbrake > 0.1 ? 0.9 : Math.max(0, this.free - dt);
    let k = 0;
    if (this.help && v > 9 && !this.free) {
      const top = (c.c.mu * c.grip * G) / v,
        ref = clamp((v * (this.steer - Math.atan2(c.vy, v) * 0.5)) / (c.c.base * (1 + (v / 27) ** 2)), -top, top),
        over = c.r - ref - kappa * v * 0.3,
        beta = Math.atan2(c.vy, v);
      const wild = Math.sign(c.r) * over - 0.07 - 1.1 / v,
        slide = -Math.sign(c.r) * beta - 0.085;
      k = clamp(Math.max(wild * 3.2, 0) + Math.max(slide * 6, 0), 0, 1) * Math.sign(c.r);
    }
    this.save = damp(this.save, Math.abs(k), 24, dt);
    const T = c.c.load0 * c.c.R * 1.25;
    E[0] = k > 0 ? k * T : 0;
    E[1] = k < 0 ? -k * T : 0;
    E[2] = E[0] * 0.25;
    E[3] = E[1] * 0.25;
  }

  /** Стоим и держим «назад» — водитель включает заднюю; держим «вперёд» — первую */
  direction(dt, inp, v) {
    if (this.manual) {
      this.dir = this.gear < 0 ? -1 : 1;
      return;
    } // на задней газ — это «назад», как и на автомате
    const want = this.dir > 0 ? inp.brk > 0.3 && inp.thr < 0.3 && v < 0.8 : inp.thr > 0.3 && inp.brk < 0.3 && v > -0.8;
    this.reverseT = want ? this.reverseT + dt : 0;
    if (this.reverseT > (this.dir > 0 ? 0.28 : 0.1)) {
      this.reverseT = 0;
      this.dir = -this.dir;
      this.order(this.dir > 0 ? 1 : -1);
    }
  }

  hands(dt, key, kappa) {
    const c = this.car,
      v = c.vx,
      a = c.c.a,
      sp = Math.abs(v),
      mu = c.c.mu * c.grip,
      F = FEEL;
    let goal;
    if (v < 0)
      goal = key * lerp(0.58, 0.2, sat(-v / 14)); // назад: просто угол колёс
    else {
      const flow = Math.atan2(c.vy + a * c.r, Math.max(v, 3)); // куда на самом деле едет передняя ось
      const calm = 1 - smooth(0.1, 0.26, Math.abs(Math.atan2(c.vy, Math.max(v, 3)))),
        help = this.help * F.help * calm * sat((sp - 6) / 10);
      // отпустил клавишу — водитель плавно ставит машину вдоль дороги
      const turn = kappa * c.sdot,
        rd = clamp(
          turn - (c.psi + 0.25 * Math.atan2(c.vy, Math.max(v, 5))) / F.align,
          turn - (0.42 * G) / Math.max(v, 8),
          turn + (0.42 * G) / Math.max(v, 8),
        );
      const need = (v * rd + (rd - c.r) * lerp(2.2, 5.5, sat(sp / 50))) / (mu * G),
        own = inverse(clamp(need, -0.9, 0.9)) * c.c.peakY;
      const grip = F.slip * lerp(1, 0.84, sat((sp - 30) / 35)),
        fast = flow * F.caster + key * grip * c.c.peakY + (1 - Math.abs(key)) * help * own,
        slow = key * 0.6;
      goal = lerp(slow, fast, sat((sp - 3.5) / 8.5));
    }
    goal = clamp(goal + this.pull * 0.012, -0.62, 0.62);
    // руки: сначала разгоняют руль, потом ведут; на возврате руль крутится сам
    const lim =
      (Math.abs(goal) < Math.abs(this.steer) ? F.back : F.hands) *
      lerp(1.15, 0.85, sat(sp / 60)) *
      (this.hand > 0.5 ? 0.72 : 1);
    const want = clamp((goal - this.steer) * 26, -lim, lim);
    this.rate += clamp(want - this.rate, -28 * dt, 28 * dt);
    this.steer += this.rate * dt;
  }

  // ---------- коробка
  order(gear) {
    if (gear !== this.gear && !(this.shift && this.shift.to === gear)) {
      this.next = gear;
    }
  }
  up() {
    if (this.gear < 6) this.order(Math.min(6, (this.next ?? this.gear) + 1));
  }
  /** Передача ниже. Возвращает, почему нельзя: 'rev' — мотор перекрутит, 'roll' — заднюю на ходу не включить */
  down() {
    const g = (this.next ?? this.gear) - 1;
    if (g < -1) return '';
    if (g > 0 && this.speedRpm(g) > ENGINE.limit) return 'rev';
    if (g < 0 && this.car.vx > 2) return 'roll';
    this.order(g);
    return '';
  }
  speedRpm(g) {
    const c = this.car;
    return (Math.abs(c.wheels[2].om + c.wheels[3].om) / 2) * Math.abs(ENGINE.gears[g] || 0) * ENGINE.final * 9.5493;
  }

  gearbox(dt, gas, stop) {
    const c = this.car,
      u = c.ctl,
      rpm = this.speedRpm(this.gear);
    this.wait -= dt;
    if (!this.manual && !this.shift && this.next === null && this.gear > 0 && this.wait <= 0) {
      const spin = Math.max(c.wheels[2].rho, c.wheels[3].rho) > 1.6,
        top = lerp(3000, 6650, sat(gas * 1.1));
      if (rpm > top && this.gear < 6 && !spin && c.vx > 3) this.order(this.gear + 1);
      else if (this.gear > 1) {
        const lower = this.speedRpm(this.gear - 1);
        if (
          (gas > 0.7 && stop < 0.2 && rpm < 3600 && lower < 6000) ||
          (rpm < (stop > 0.2 ? 2500 : 1550) && lower < 5600)
        )
          this.order(this.gear - 1);
      }
    }
    // рука заранее уходит к рычагу: обороты вот-вот дойдут до отсечки
    const soon = !this.manual && this.gear > 0 && this.gear < 6 && gas > 0.7 && rpm > 5700 && c.ax > 0.5;
    const busy = this.shift || this.next !== null;
    this.hold = busy ? 0.35 : Math.max(0, this.hold - dt);
    const reach = busy || soon || (this.hold > 0 && stop > 0.3) ? 1 : 0;
    this.hand = clamp(this.hand + (reach ? dt : -dt) / HAND, 0, 1);
    if (this.next !== null && !this.shift && this.hand > 0.92) {
      this.shift = { t: 0, from: this.gear, to: this.next, a: [...this.lever] };
      this.next = null;
    }
    this.blip = 0;
    if (this.shift) {
      const S = this.shift,
        t = (S.t += dt),
        T1 = SHIFT.out,
        T2 = T1 + SHIFT.move * (S.to < 0 || S.from < 0 ? 1.7 : 1),
        T3 = T2 + SHIFT.in;
      this.clutch = t < T1 ? 1 - sat(t / T1) : t < T2 ? 0 : sat((t - T2) / SHIFT.in);
      const k = sat((t - T1) / (T2 - T1));
      this.move(S.a, GATE[S.to], k);
      this.blip = t < T2 && S.to < S.from && S.to > 0 ? 0.55 : t > T2 ? this.throttle * this.clutch : 0; // перегазовка вниз
      if (t >= (T1 + T2) / 2 && u.gear !== S.to) u.gear = this.gear = S.to;
      if (t >= T3) {
        this.shift = null;
        this.wait = 0.28;
      }
    } else this.clutch = 1;
    // трогаемся: сцепление буксует, пока машина не наберёт ход; остановились — выжато
    const w = this.speedRpm(this.gear),
      bite = w > 1250 ? 1 : gas > 0.05 ? clamp((c.rpm - 1150) / 1500, 0.12, 0.8) : sat((w - 700) / 500);
    u.clutch = Math.min(this.clutch, bite);
  }
  /** Рычаг идёт по кулисе: из передачи в нейтраль, вбок, в новую передачу */
  move(a, b, k) {
    const L = this.lever,
      e = q => q * q * (3 - 2 * q);
    if (a[0] === b[0]) {
      L[0] = a[0];
      L[1] = lerp(a[1], b[1], e(k));
      return;
    }
    if (k < 0.36) {
      L[0] = a[0];
      L[1] = lerp(a[1], 0, e(k / 0.36));
    } else if (k < 0.64) {
      L[0] = lerp(a[0], b[0], e((k - 0.36) / 0.28));
      L[1] = 0;
    } else {
      L[0] = b[0];
      L[1] = lerp(0, b[1], e((k - 0.64) / 0.36));
    }
  }
}
