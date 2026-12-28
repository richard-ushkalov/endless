// Автомобиль целиком: кузов на четырёх стойках, шины, тормоза, сцепление, коробка и мотор.
// Один и тот же расчёт ведёт свою машину, задетую машину потока и кувырок после аварии.
import { Rigid, GRAVITY } from './rigid.js';
import { force, loadMu, SLIDE } from './tyre.js';
import { ENGINE, torqueAt } from './specs.js';
import { FLAT } from './surface.js';
import { Crush } from './crush.js';
import { shapeOf } from './shape.js';
import { world } from './contact.js';
import { Matrix4, Vector3 } from 'three';

let made = 0;
const RPM = 9.5493,
  HUB = 0.16, // колесо оторвало — стойка ложится на тормозной диск
  clamp = (x, a, b) => (x < a ? a : x > b ? b : x),
  sat = x => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Рожь на метр ширины машины: сила, чтобы её согнуть, Н; масса, которую бампер увлекает за собой, кг на м² поля */
const STALK = { bend: 130, push: 0.75 };
const m4 = new Matrix4(),
  at = new Vector3(),
  push = new Vector3(),
  spot = new Vector3(),
  nrm = new Vector3(),
  out = { fx: 0, fy: 0, rho: 0 };

export class Vehicle extends Rigid {
  /** @param spec паспорт из specs.js */
  constructor(spec, steps = 8) {
    super();
    this.uid = ++made;
    this.steps = steps;
    this.surface = FLAT;
    this.water = null;
    this.engine = false;
    this.wheels = [0, 1, 2, 3].map(i => ({ i, side: i & 1 ? 1 : -1, front: i < 2 }));
    this.ctl = { steer: 0, throttle: 0, brake: 0, hand: 0, clutch: 1, gear: 0, esc: [0, 0, 0, 0] }; // esc — подтормаживание одного колеса, Н·м
    this.setSpec(spec);
  }
  setSpec(c) {
    this.c = c;
    this.m = c.m;
    this.I = c.I;
    this.cy = c.h;
    this.cz = c.cz;
    this.reach = Math.hypot(c.W, c.L) / 2;
    this.crush = new Crush(shapeOf(c));
    this.jolt = new Vector3();
    this.shock = new Vector3();
    this.hitP = new Vector3();
    for (const w of this.wheels) {
      w.x = w.side * c.track;
      w.z = w.front ? c.zf : c.zr;
      w.free = c.R + c.load[w.front ? 0 : 1] / c.kt;
    }
    this.reset();
  }
  reset(x = 0, s = 0, yaw = 0, speed = 0, keep = false) {
    // keep — вмятины остаются
    this.pose(x, s, yaw);
    this.v.set(Math.sin(yaw) * speed, 0, -Math.cos(yaw) * speed);
    this.w.set(0, 0, 0);
    this.still = 0;
    if (!keep) this.crush.reset();
    this.jolt.set(0, 0, 0);
    this.shock.set(0, 0, 0);
    this.hitP.set(0, 0, 0);
    this.hitW = 0;
    this.work = 0;
    this.touchT = 9;
    this.scrape = 0;
    this.rpm = ENGINE.idle;
    this.om = ENGINE.idle / RPM;
    this.boost = 0;
    this.cut = 0;
    this.gusts = 0;
    this.tow = 0;
    this.power = 1;
    this.grip = 1;
    this.ground = 1; // сцепление покрытия под колёсами: водитель чувствует, что едет по грунту
    for (const w of this.wheels)
      Object.assign(w, {
        y: this.c.R + this.surface.height(x + w.x, s - w.z),
        v: 0,
        om: speed / this.c.R,
        spin: 0,
        zx: 0,
        zy: 0,
        fx: 0,
        fy: 0,
        load: this.c.load[w.front ? 0 : 1],
        comp: 0,
        rho: 0,
        steer: 0,
        slide: 0,
        wet: 0,
        bump: 0,
        px: 0,
        py: 0,
        vx: 0,
        torque: 0,
        abs: false,
        coat: 0,
        hush: 0,
        ...(keep
          ? null
          : { toe: 0, camber: 0, egg: 0, lost: false, dx: 0, dz: 0, hole: false, flat: 0, at: undefined }),
      });
    this.read();
    this.ax = this.ay = 0;
    this.acc = new Vector3(0, GRAVITY, 0);
    this.fz = 1;
    return this;
  }

  /** Шаг одной машины без соседей. kappa — кривизна дороги, vk — кривизна профиля: на гребне машина легче */
  step(dt, kappa = 0, vk = 0, log = null) {
    const n = this.steps,
      h = dt / n;
    if (this.asleep) return;
    this.open();
    for (let i = 0; i < n; i++) {
      this.forces(h, vk);
      world(this, h, log);
      this.close(h, kappa);
    }
    this.done(dt, n);
  }
  /** Продолжить с того места, где машину вёл Ride: тот же наклон кузова и ход стоек */
  adopt(x, s, yaw, v, ride, drift = 0, keep = false) {
    this.reset(x, s, yaw, v, keep);
    const e = ride.matrix(yaw, this.R.elements);
    m4.set(e[0], e[3], e[6], 0, e[1], e[4], e[7], 0, e[2], e[5], e[8], 0, 0, 0, 0, 1);
    this.q.setFromRotationMatrix(m4);
    this.sync();
    this.p.y = this.c.h + ride.y;
    this.p.x = x + e[6] * this.cz;
    this.p.z = -s + e[8] * this.cz;
    this.v.x += drift;
    this.v.y = ride.vy;
    for (const w of this.wheels) {
      const lx = w.x,
        ly = this.c.R - this.c.h,
        lz = w.z - this.c.cz;
      w.y = Math.max(w.y, this.p.y + e[1] * lx + e[4] * ly + e[7] * lz + Math.max(this.c.droop, ride.comp[w.i]));
      w.spin = ride.spin;
    }
    this.read();
    return this;
  }
  get asleep() {
    if (this.still > 1.2) {
      this.v.set(0, 0, 0);
      this.w.set(0, 0, 0);
      return true;
    }
    return false;
  }
  // место на дороге: середина машины, а не центр масс
  get x() {
    return this.p.x - this.R.elements[6] * this.cz;
  }
  get s() {
    return -this.p.z + this.R.elements[8] * this.cz;
  }
  get scr() {
    return this.scrape;
  }
  get half() {
    const e = this.R.elements;
    return (Math.abs(e[0]) * this.c.W) / 2 + (Math.abs(e[6]) * this.c.L) / 2;
  }
  get vX() {
    return this.v.x;
  }
  get vS() {
    return -this.v.z;
  }
  open() {
    this.sum = this.sum?.set(0, 0, 0) || new Vector3();
    const e = this.R.elements;
    this.straw = this.surface.straw?.(this.p.x - e[6] * 1.6, -this.p.z + e[8] * 1.6) ?? 0;
    for (const w of this.wheels) w.bump = 0;
  }
  forces(h, vk) {
    const vs = -this.v.z;
    this.begin(GRAVITY + vk * vs * vs);
    this.F.z += this.m * GRAVITY * this.surface.slope(-this.p.z); // под горку тянет вперёд
    this.wheelsStep(h);
    this.air();
  }
  close(h, kappa) {
    const vs = -this.v.z,
      sdot = vs / Math.max(0.6, 1 - kappa * this.p.x);
    this.sum.add(this.F);
    this.integrate(h);
    this.p.z += (vs - sdot) * h;
    this.turn(kappa * sdot * h);
  }
  done(dt, n) {
    // что чувствует тело внутри: ускорение кузова без силы тяжести, в осях дороги
    this.acc.copy(this.sum).multiplyScalar(1 / (n * this.m));
    this.acc.y += GRAVITY;
    this.read(dt);
    this.crush.relax(5);
    this.touchT += dt;
    for (const w of this.wheels) if (w.hole && w.flat < 1) w.flat = Math.min(1, w.flat + dt / 0.8);
    this.jolt.multiplyScalar(Math.exp(-dt / 0.1));
    if (this.v.lengthSq() < 0.06 && this.w.lengthSq() < 0.03 && !this.engine) this.still += dt;
    else this.still = 0;
  }

  read(dt = 0) {
    const e = this.R.elements,
      l = Math.hypot(e[6], e[8]) || 1,
      fx = -e[6] / l,
      fz = -e[8] / l;
    this.vx = this.v.x * fx + this.v.z * fz;
    this.vy = -this.v.x * fz + this.v.z * fx;
    this.r = -this.w.y;
    this.psi = this.yaw();
    if (dt) {
      const q = 1 - Math.exp(-14 * dt),
        A = this.acc;
      this.ax += (A.x * fx + A.z * fz - this.ax) * q;
      this.ay += (-A.x * fz + A.z * fx - this.ay) * q;
      this.fz += (A.y / GRAVITY - this.fz) * q;
      let g = 0;
      for (const w of this.wheels) g += w.lost ? 1 : (w.ground ?? 1);
      this.ground += (g / 4 - this.ground) * q;
    }
  }

  air() {
    // встречный воздух и порыв от фуры: он толкает ближе к носу
    const c = this.c,
      v = this.v,
      sp = v.length(),
      k = -(c.big ? 3.2 : 0.3 * c.W * c.H * 0.62) * sp;
    this.F.x += v.x * k;
    this.F.z += v.z * k;
    if (this.straw && sp > 0.1) {
      // перед бампером стена стеблей: каждый надо согнуть и разогнать до своей скорости
      const q = (-this.straw * c.W * (STALK.bend * Math.min(1, sp) + STALK.push * sp * sp)) / sp;
      this.F.x += v.x * q;
      this.F.z += v.z * q;
    }
    if (c.wing) {
      const e = this.R.elements,
        f = c.wing * sp * sp;
      at.set(e[6] * c.b, 0, e[8] * c.b);
      this.force(at, push.set(0, -f * 1.2, 0));
      at.set(-e[6] * c.a, 0, -e[8] * c.a);
      this.force(at, push.set(0, -f * 0.9, 0));
    } // прижим
    if (this.tow) {
      const e = this.R.elements,
        l = Math.hypot(e[6], e[8]) || 1;
      at.set(-e[6] * c.a, -c.h * 0.7, -e[8] * c.a);
      this.force(at, push.set((-e[6] / l) * this.tow, 0, (-e[8] / l) * this.tow));
    } // тяга машины потока: моторов у них нет, только сила
    if (this.gusts) {
      const e = this.R.elements;
      at.set(-e[6] * 0.35, 0.1, -e[8] * 0.35);
      this.force(at, push.set(this.gusts * this.m, 0, 0));
    }
  }

  wheelsStep(h) {
    const c = this.c,
      u = this.ctl,
      W = this.wheels,
      e = this.R.elements,
      p = this.p,
      v = this.v,
      om = this.w,
      upright = e[4] > 0.35;
    const l = Math.hypot(e[6], e[8]) || 1,
      fx = -e[6] / l,
      fz = -e[8] / l;
    this.air_ = 0;
    // высоты точек крепления: по ним ход стоек и стабилизаторы
    for (const w of W) {
      const lx = w.x,
        ly = c.R - c.h,
        lz = w.z - c.cz;
      w.rx = e[0] * lx + e[3] * ly + e[6] * lz;
      w.ry = e[1] * lx + e[4] * ly + e[7] * lz;
      w.rz = e[2] * lx + e[5] * ly + e[8] * lz;
      w.yd = p.y + w.ry;
      w.vd = v.y + om.z * w.rx - om.x * w.rz;
      if (!upright) {
        w.y = w.yd;
        w.v = w.vd;
      }
      w.comp = w.y - w.yd;
    }
    for (const w of W) {
      w.fx = w.fy = w.rho = w.slide = 0;
      if (!upright) {
        w.load = 0;
        w.torque = 0;
        continue;
      }
      const f = w.front ? 0 : 1,
        rate = w.v - w.vd,
        other = W[w.i ^ 1];
      // стойка: пружина, амортизатор (сжатие мягче отбоя, на резком ударе клапан открывается), стабилизатор, упоры
      const cd = rate > 0 ? c.bump[f] : c.rebound[f],
        knee = 0.16,
        dr = Math.abs(rate) > knee ? Math.sign(rate) * (knee + (Math.abs(rate) - knee) * 0.42) : rate;
      let Fs = c.load[f] + c.spring[f] * w.comp + cd * dr + (other.lost ? 0 : c.arb[f] * (w.comp - other.comp));
      if (w.comp > c.stop) Fs += c.spring[f] * 9 * (w.comp - c.stop) + cd * Math.max(0, rate);
      else if (w.comp < c.droop) Fs += c.kt * 0.5 * (w.comp - c.droop);
      const x = p.x + w.rx,
        z = p.z + w.rz,
        hg = this.surface.height(x, -z) + (w.egg ? w.egg * Math.sin(w.spin) : 0),
        defl = (w.lost ? HUB : w.free - 0.052 * w.flat) - (w.y - hg);
      const N = (w.load = defl > 0 ? Math.max(0, c.kt * defl - c.ct * w.v) : 0);
      // часть боковой силы и тяги передают рычаги, минуя пружины: меньше крен и клевок
      const link = (-w.side * w.py * c.hrc[f]) / c.track + (w.front ? -0.09 : 0.15) * w.px || 0;
      w.v += ((N - Fs - link) / c.mw) * h;
      w.y += w.v * h;
      w.bump = Math.max(w.bump, Math.abs(rate));
      this.force(spot.set(w.rx, w.ry, w.rz), push.set(0, Fs + link, 0));
      if (N > 0 && this.surface.verge?.(x, -z) > 0) {
        // на откосе земля толкает колесо не только вверх, но и под уклон
        this.surface.tilt(x, -z, nrm);
        this.force(spot.set(w.rx, w.ry, w.rz), push.set((N * nrm.x) / nrm.y, 0, (N * nrm.z) / nrm.y));
      }
      if (w.lost) {
        this.drag(w, N, hg - p.y);
        continue;
      }
      // пятно контакта
      const st = (w.front ? u.steer * (1 + w.side * u.steer * 0.12) : 0) + w.toe,
        cs = Math.cos(st),
        sn = Math.sin(st),
        hx = fx * cs - fz * sn,
        hz = fz * cs + fx * sn;
      w.steer = st;
      const ry = hg - p.y,
        vcx = v.x + om.y * w.rz - om.z * ry,
        vcz = v.z + om.x * ry - om.y * w.rx,
        Vx = vcx * hx + vcz * hz,
        Vy = -vcx * hz + vcz * hx,
        a = Math.abs(Vx);
      const sx = w.om * c.R - Vx,
        sy = -Vy;
      w.zx = (w.zx + sx * h) / (1 + (a * h) / c.relaxX);
      w.zy = (w.zy + sy * h) / (1 + (a * h) / c.relaxY);
      let kx = w.zx / c.relaxX,
        ky = w.zy / c.relaxY;
      const over = Math.hypot(kx / c.peakX, ky / c.peakY) / (1.6 + (SLIDE - 1.6) * sat((Math.hypot(Vx, Vy) - 1) / 4));
      if (over > 1) {
        kx /= over;
        ky /= over;
        w.zx /= over;
        w.zy /= over;
      }
      let mu = loadMu(c.mu * this.grip * (w.front ? 1 : c.wide), N, c.load0);
      w.wet = 0;
      if (this.water) {
        const d = this.water(x, -z);
        if (d > 0.02) {
          w.wet = d;
          mu *= 1 - 0.5 * d * sat((a - 14) / 26);
        }
      }
      mu *= (w.ground = this.surface.grip(x, -z)) * (1 - 0.4 * w.flat);
      const slide = Math.hypot(sx, sy);
      force(out, kx, ky, N, mu, c.peakX, c.peakY, slide);
      if (a < 4 && N > 0) {
        const q = 3600 * (1 - a / 4),
          lim = mu * N;
        out.fx = clamp(out.fx + q * sx, -lim, lim);
        out.fy = clamp(out.fy + q * sy, -lim, lim);
      }
      w.rho = out.rho;
      w.slide = N > 200 ? slide : 0;
      w.fx = out.fx;
      w.fy = out.fy;
      w.px = out.fx;
      w.py = out.fy;
      w.vx = Vx;
      const drag = w.wet ? -Math.sign(Vx) * w.wet * 330 * Math.min(1.6, (a / 30) ** 2) : 0; // вода перед колесом тормозит и тянет к себе
      this.force(
        spot.set(w.rx, ry, w.rz),
        push.set((out.fx + drag) * hx - out.fy * hz, 0, (out.fx + drag) * hz + out.fy * hx),
      );
      // спущенное колесо жуёт само себя: тормозит и тянет в свою сторону
      w.torque =
        -c.R * out.fx -
        Math.sign(w.om) *
          (this.surface.soft(x, -z) + (0.05 + 0.0045 * Math.abs(w.om * c.R)) * w.flat) *
          N *
          c.R *
          sat(Math.abs(w.om) * 0.3);
    }
    if (this.engine) this.drive(h);
    for (const w of W) {
      if (w.lost) continue;
      const f = w.front ? 0 : 1;
      w.om += (w.torque / c.Iw) * h;
      // ABS отпускает колесо, когда оно вот-вот заблокируется; ручник держит задние намертво
      const a = Math.abs(w.vx || 0),
        lock = 1 - (Math.abs(w.om) * c.R) / Math.max(a, 1.5),
        abs = a > 2.5 && this.abs !== false ? clamp(1 - (lock - 0.085) / 0.06, 0.04, 1) : 1;
      const T = (u.brake * c.brake[f] + u.esc[w.i]) * abs + (w.front ? 0 : u.hand * c.load0 * c.R * 1.25),
        d = (T / c.Iw) * h;
      w.om = Math.abs(w.om) <= d ? 0 : w.om - Math.sign(w.om) * d;
      w.abs = abs < 0.9 && u.brake > 0.2;
      w.spin = (w.spin + w.om * h) % 6.283185307;
    }
  }

  /** Ступица без колеса: скребёт железом по дороге, куда бы ни ехала машина */
  drag(w, N, ry) {
    this.velocityAt(spot.set(w.rx, ry, w.rz), at);
    at.y = 0;
    w.px = w.py = w.torque = 0;
    this.force(spot, at.multiplyScalar((-0.5 * N) / (at.length() + 0.3)));
  }

  /** Мотор → сцепление → коробка → дифференциал повышенного трения → задние колёса */
  drive(h) {
    const E = ENGINE,
      u = this.ctl,
      c = this.c,
      A = this.wheels[2],
      B = this.wheels[3],
      rpm = this.om * RPM,
      g = (E.gears[u.gear] || 0) * E.final;
    this.boost += (u.throttle * sat((rpm - 1100) / 1300) - this.boost) * Math.min(1, h / E.lag);
    if (rpm > E.limit) this.cut = 0.045;
    if (this.cut > 0) this.cut -= h;
    const gas = this.cut > 0 ? 0 : u.throttle * (0.4 + 0.6 * this.boost) * this.power;
    let Te = torqueAt(rpm) * gas - (18 + 0.0115 * rpm) * (1 - u.throttle);
    if (rpm < E.idle) Te += Math.min(260, (E.idle - rpm) * 1.3);
    let T = 0;
    const cap = E.clutch * u.clutch * u.clutch;
    if (g && cap > 1) {
      const wd = (A.om + B.om) / 2,
        I2 = 2 * c.Iw,
        slip = this.om - g * wd;
      T = clamp(
        (slip / h + Te / E.inertia - (g * (A.torque + B.torque)) / I2) / (1 / E.inertia + (g * g) / I2),
        -cap,
        cap,
      );
    }
    this.om = Math.max(30, this.om + ((Te - T) / E.inertia) * h);
    this.rpm = this.om * RPM;
    this.clutchTorque = T;
    const axle = g * T * (T * g > 0 ? E.eff : 1),
      lim = 70 + 0.38 * Math.abs(axle),
      lsd = clamp((A.om - B.om) * 180, -lim, lim);
    A.torque += axle / 2 - lsd;
    B.torque += axle / 2 + lsd;
  }
}
