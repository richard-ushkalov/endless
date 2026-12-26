// Голова водителя: камера висит на живом человеке, а не на кузове. Его качает в стороны и бросает вперёд,
// он сам смотрит туда, куда едет, поглядывает на приборы и косится в зеркало перед манёвром.
// Размах подобран по настоящей записи: большие медленные движения и мало мелкой дрожи (test/tools/head.cjs).
import { clamp, damp, noise1, sat } from '../rng.js';
import { setting } from '../game/settings.js';

setting({
  id: 'cam.peek',
  label: 'Взгляд в зеркало при погоне',
  hint: 'Водитель сам косится в зеркало, когда патруль рядом',
  kind: 'bool',
  def: false,
  on: (v, { G }) => {
    G.peek = v;
  },
});

setting({
  id: 'cam.sway',
  label: 'Качка камеры',
  hint: 'Камера висит на живом человеке. Укачивает — выбери слабую',
  kind: 'pick',
  options: [
    ['off', 'нет'],
    ['soft', 'слабая'],
    ['full', 'живая'],
  ],
  def: 'full',
  on: (v, { G }) => {
    G.sway = { off: 0, soft: 0.3, full: 1 }[v];
  },
});

const FREE = 9.81; // свободное падение
/** Пружина с затуханием: w — собственная частота, рад/с, z — доля критического затухания */
const pull = (o, k, goal, w, z, dt) => {
  o.v[k] += ((goal - o.p[k]) * w * w - o.v[k] * 2 * z * w) * dt;
  o.p[k] += o.v[k] * dt;
};
//        вбок  вверх  вдоль  взгляд  наклон  кивок
const LIM = [0.17, 0.09, 0.26, 0.85, 0.34, 0.42];

// Человек не замирает никогда. Частота, Гц, и размах: рыскание, кивок, наклон — в радианах
const LIFE = [
  [0.21, 0.0125, 0.0036, 0.015],
  [0.85, 0.0028, 0.0034, 0.0032],
  [2.1, 0.0026, 0.0045, 0.0026],
  [4.4, 0.0036, 0.0078, 0.0021],
  [9.0, 0.0046, 0.0058, 0.0018],
];
// Куда ещё смотрит водитель на пустой дороге: рыскание, кивок, сколько секунд
const GLANCES = [
  [0.021, 0.009, 0.6], // салонное зеркало
  [-0.004, -0.012, 0.7], // приборы
  [-0.026, -0.004, 0.65], // левое зеркало
  [0.011, 0.002, 1.1], // просто дальше по дороге
];

export class Head {
  constructor() {
    this.reset();
  }

  reset() {
    this.p = [0, 0, 0, 0, 0, 0];
    this.v = [0, 0, 0, 0, 0, 0];
    this.t = this.look = this.key = this.side = this.glance = this.wait = 0;
    this.jit = this.fy = this.load = 0;
    this.idle = 3;
    this.gx = this.gy = 0;
    this.pick = 0;
    this.road = 0;
    this.level = this.shy = this.air = this.thrill = this.hum = 0;
    this.mp = this.mv = 0;
    this.sit = { x: 0, y: 0, z: 0, r: 0, vx: 0, vy: 0, vz: 0, vr: 0, n: 0, wait: 25, tx: 0, ty: 0, tz: 0, tr: 0 };
    this.cop = 0;
    this.copWait = 0;
  }

  /** Сто двадцать раз в секунду. road — куда уходит дорога впереди */
  step(dt, G, road = 0) {
    const c = G.car,
      key = G.inp.steer, // куда игрок просит руль
      fear = !!c.wreck; // авария: водитель уже не держится
    this.t += dt;
    this.shy = damp(this.shy, fear ? 0 : this.close(G), 7, dt);
    this.chase(dt, G);
    this.road = damp(this.road, road, 5, dt); // где дорога впереди: в шпильке голова уходит в поворот раньше машины
    const e = c.R.elements,
      A = c.acc;
    const lx = e[0] * A.x + e[1] * A.y + e[2] * A.z,
      ly = e[3] * A.x + e[4] * A.y + e[5] * A.z - FREE,
      lz = e[6] * A.x + e[7] * A.y + e[8] * A.z;
    // инерция тянет против ускорения
    const fx = clamp(-lx, -110, 110),
      fy = clamp(-ly, -60, 60),
      fz = clamp(-lz, -160, 160),
      hold = fear ? 0.3 : 1;
    pull(this, 0, (fx * 0.008) / hold - this.shy * 0.045, 9.0 * Math.sqrt(hold), 0.62, dt);
    pull(this, 1, fy * 0.0022, 21, 0.45, dt);
    pull(this, 2, (fz * (fz < 0 ? 0.0062 : 0.0036)) / hold, 9.4 * Math.sqrt(hold), 0.66, dt);
    pull(this, 3, fear ? this.p[3] * 0.8 - fx * 0.002 : this.gaze(dt, c, key), 8.5, 0.88, dt);
    pull(this, 4, clamp(fx * 0.0215 - this.shy * 0.03, -0.3, 0.3) / (fear ? 0.6 : 1), 6.6, 0.58, dt);
    pull(this, 5, clamp(fz * (fz < 0 ? 0.0088 : 0.006), -0.36, 0.2) + (fear ? 0 : this.gy), 8.0, 0.62, dt);
    for (let i = 0; i < 6; i++)
      if (Math.abs(this.p[i]) > LIM[i]) {
        this.p[i] = Math.sign(this.p[i]) * LIM[i];
        if (this.v[i] * this.p[i] > 0) this.v[i] *= -0.2;
      }
    // мелкая дрожь — это сама дорога: толчок подвески доходит до головы ослабленным
    const hf = ly - this.fy;
    this.fy = damp(this.fy, ly, 14, dt);
    this.jit = damp(this.jit, clamp(hf, -14, 14), 46, dt);
    // камера висит на ремнях: после толчка она сама ещё дважды качнётся
    this.mv += (clamp(hf, -14, 14) * 2.6 - this.mp * 1764 - this.mv * 20) * dt;
    this.mp += this.mv * dt;
    this.load = damp(this.load, sat(Math.hypot(fx, fz) / 9), 5, dt); // под перегрузкой шею держать труднее
    // первый миг голову валит вместе с кузовом, потом шея понемногу возвращает горизонт
    const tilt = this.p[4] - Math.asin(clamp(e[1], -1, 1));
    this.level = damp(this.level, fear ? 0 : clamp(-0.36 * tilt, -0.09, 0.09), 2.6, dt);
    // волнение копится за секунды, проходит за минуту: от него чаще дыхание
    const tense = Math.max(this.load, Math.abs(this.shy), G.police.level / 6);
    this.thrill += (tense - this.thrill) * dt * (tense > this.thrill ? 0.5 : 0.035);
    this.air = (this.air + dt * (0.23 + 0.2 * this.thrill)) % 1;
    this.hum = damp(this.hum, c.rpm > 300 ? 0.45 + 0.55 * sat((c.rpm - 4500) / 3000) : 0, 6, dt);
    this.settle(dt, key);
  }

  /** Сосед впритирку: водитель отклоняется от него. −1…1, знак — с какой он стороны */
  close(G) {
    const c = G.car;
    let k = 0;
    for (const o of G.tr.all) {
      if (o.state === 'off' || o === G.tr.ghost) continue;
      const d = o.s - c.s,
        dv = Math.abs(o.v * o.dir - c.vS),
        dx = o.x - c.x;
      if (Math.abs(d) > o.L / 2 + 2.6 + dv * 0.12) continue;
      const q = sat(1 - (Math.abs(dx) - (o.W + c.c.W) / 2) / 0.9) * sat(dv / 9) * (o.big ? 1.25 : 0.9);
      if (q > Math.abs(k)) k = q * Math.sign(dx);
    }
    return clamp(k, -1, 1);
  }
  /** Экипаж рядом сзади — короткий взгляд в салонное зеркало. Только если включено и рукам сейчас спокойно */
  chase(dt, G) {
    this.copWait -= dt;
    const L = G.look,
      own = L && (L.back || Math.abs(L.yaw) + Math.abs(L.pitch) > 0.03); // игрок смотрит сам
    if (this.cop > 0) this.cop = Math.max(0, this.cop - dt);
    else if (G.peek && this.copWait < 0 && G.police.level && !own && Math.abs(G.inp.steer) < 0.2 && this.load < 0.3) {
      const s = G.car.s;
      if (G.police.units.some(u => u.live && u.c && u.c.s < s - 5 && u.c.s > s - 60)) {
        this.cop = 0.75;
        this.copWait = 7;
      }
    }
    if (Math.abs(G.inp.steer) > 0.4 || own) this.cop = Math.min(this.cop, 0.12);
  }
  /** Раз в полминуты-минуту на спокойной прямой человек чуть пересаживается */
  settle(dt, key) {
    const q = this.sit;
    if (this.load < 0.2 && Math.abs(key) < 0.15) q.wait -= dt;
    if (q.wait < 0) {
      const n = i => noise1(++q.n * 3.71 + i, 517);
      q.tx = 0.03 * n(1);
      q.ty = -0.02 * Math.abs(n(2));
      q.tz = 0.035 * n(3);
      q.tr = 0.035 * n(4);
      q.wait = 40 + 30 * n(5);
    }
    for (const k of ['x', 'y', 'z', 'r']) {
      const v = 'v' + k;
      q[v] += ((q['t' + k] - q[k]) * 2.6 - q[v] * 3) * dt;
      q[k] += q[v] * dt;
    }
  }

  /** Взгляд: в сторону поворота, раньше машины; перед перестроением — короткий взгляд в зеркало */
  gaze(dt, c, key) {
    const brisk = sat((c.vx - 10) / 25);
    this.key = damp(this.key, key, 9, dt);
    if (Math.abs(key) > 0.5 && !this.side && this.wait > 2.2 && brisk > 0.3) {
      this.side = Math.sign(key);
      this.glance = 0;
    }
    this.wait = this.side ? 0 : this.wait + dt;
    let mir = 0;
    if (this.side) {
      const t = (this.glance += dt);
      mir = this.side * (t < 0.2 ? t / 0.2 : t < 0.58 ? 1 : 1 - (t - 0.58) / 0.5);
      if (t > 1.08) {
        this.side = 0;
        mir = 0;
      }
    }
    // на спокойной дороге взгляд гуляет сам
    if ((this.idle -= dt) < 0) {
      if (this.gx || this.gy) {
        this.gx = this.gy = 0;
        this.idle = 2.5 + 5 * (0.5 + 0.5 * noise1(this.t * 3.7, 431));
      } else {
        const g = GLANCES[(this.pick = (this.pick + 1 + (Math.floor(this.t * 7) & 1)) % GLANCES.length)];
        this.gx = g[0];
        this.gy = g[1];
        this.idle = g[2];
      }
    }
    if (Math.abs(key) > 0.3 || this.load > 0.35) {
      this.gx = this.gy = 0;
      this.idle = Math.max(this.idle, 1.5);
    }
    const back = c.driver.gear < 0 && c.vx < -0.3 ? 0 : 1;
    const way = clamp(
      c.psi * 0.55 + c.r * 0.42 + this.key * 0.07 * brisk + clamp(c.driver.wheel * 0.05, -0.1, 0.1),
      -0.36,
      0.36,
    );
    const into = clamp((this.road - c.psi * 0.3) * 0.8 * sat(Math.abs(this.road) * 6 - 0.3), -0.5, 0.5);
    const peek = this.cop > 0 ? 0.24 : 0;
    return (this.look = damp(this.look, clamp(way + into, -0.75, 0.75) * back + mir * 0.165 + this.gx + peek, 7, dt));
  }

  /** Поза головы: сдвиг в метрах, углы в радианах (yaw вправо, pitch вверх, roll — голова клонится вправо) */
  pose(v01, sway = 1) {
    const t = this.t,
      n = (f, i) => noise1(t * f, 400 + i),
      a = (0.55 + 0.75 * v01) * sway,
      l = this.load;
    const p = this.p.map(q => q * sway); // sway — настройка «качка»: насколько всё это вообще заметно
    // вдох короче выдоха; на ходу его не видно за дорогой
    const b = this.air,
      ease = k => k * k * (3 - 2 * k),
      br = (b < 0.4 ? ease(b / 0.4) : 1 - ease((b - 0.4) / 0.6)) * (1 - 0.88 * sat(v01 * 5)) * (0.8 + this.thrill),
      hum = this.hum * (1 - 0.6 * v01),
      q = this.sit;
    let yaw = p[3] + hum * 0.00035 * n(23, 31),
      pitch = p[5] - this.mp * sway + br * 0.0042 + hum * 0.0005 * n(29, 32),
      roll = p[4] + (this.level + q.r + this.mp * 0.55) * sway + hum * 0.0003 * n(26, 33);
    LIFE.forEach(([f, y, q, r], i) => {
      const s = a * (1 + (i > 1 ? 1.6 * l : 0));
      yaw += y * s * n(f, 4 + i);
      pitch += q * s * n(f * 1.07, 12 + i);
      roll += r * s * (1 + (i > 1 ? 3 * l : 0)) * n(f * 0.93, 20 + i);
    });
    return {
      x: p[0] + q.x + 0.004 * a * n(0.31, 1),
      y: p[1] + q.y + br * 0.0032 + 0.003 * n(0.27, 2),
      z: p[2] + q.z - br * 0.0018 + 0.004 * a * n(0.23, 3),
      yaw,
      pitch,
      roll,
    };
  }
}
