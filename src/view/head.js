// Голова водителя: камера висит на живом человеке, а не на кузове. Его качает в стороны и бросает вперёд,
// он сам смотрит туда, куда едет, поглядывает на приборы и косится в зеркало перед манёвром.
// Размах подобран по настоящей записи: большие медленные движения и мало мелкой дрожи (test/head.cjs).
import { clamp, damp, noise1, sat } from '../rng.js';

const G = 9.81;
/** Пружина с затуханием: w — собственная частота, рад/с, z — доля критического затухания */
const pull = (o, k, goal, w, z, dt) => {
  o.v[k] += ((goal - o.p[k]) * w * w - o.v[k] * 2 * z * w) * dt;
  o.p[k] += o.v[k] * dt;
};
//        вбок  вверх  вдоль  взгляд  наклон  кивок
const LIM = [0.17, 0.09, 0.26, 0.85, 0.34, 0.42];

// Человек не замирает никогда. Частота, Гц, и размах: рыскание, кивок, наклон — в радианах
const LIFE = [
  [0.21, 0.014, 0.0074, 0.0125],
  [0.85, 0.0052, 0.007, 0.0043],
  [2.1, 0.005, 0.013, 0.003],
  [4.4, 0.0038, 0.0034, 0.0021],
  [9.0, 0.0046, 0.0058, 0.0018],
];
// Куда ещё смотрит водитель на пустой дороге: рыскание, кивок, сколько секунд
const GLANCES = [
  [0.03, 0.015, 0.6], // салонное зеркало
  [-0.006, -0.02, 0.7], // приборы
  [-0.036, -0.006, 0.65], // левое зеркало
  [0.014, 0.002, 1.1], // просто дальше по дороге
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
  }

  /** Сто двадцать раз в секунду. key — куда игрок просит руль, fear — авария: водитель уже не держится */
  step(dt, c, key, fear, road = 0) {
    this.t += dt;
    this.road = damp(this.road, road, 5, dt); // где дорога впереди: в шпильке голова уходит в поворот раньше машины
    const e = c.R.elements,
      A = c.acc;
    const lx = e[0] * A.x + e[1] * A.y + e[2] * A.z,
      ly = e[3] * A.x + e[4] * A.y + e[5] * A.z - G,
      lz = e[6] * A.x + e[7] * A.y + e[8] * A.z;
    // инерция тянет против ускорения
    const fx = clamp(-lx, -110, 110),
      fy = clamp(-ly, -60, 60),
      fz = clamp(-lz, -160, 160),
      hold = fear ? 0.3 : 1;
    pull(this, 0, (fx * 0.008) / hold, 9.0 * Math.sqrt(hold), 0.62, dt);
    pull(this, 1, fy * 0.0022, 21, 0.45, dt);
    pull(this, 2, (fz * (fz < 0 ? 0.0062 : 0.0036)) / hold, 9.4 * Math.sqrt(hold), 0.66, dt);
    pull(this, 3, fear ? this.p[3] * 0.8 - fx * 0.002 : this.gaze(dt, c, key), 8.5, 0.88, dt);
    pull(this, 4, clamp(fx * 0.0215, -0.3, 0.3) / (fear ? 0.6 : 1), 6.6, 0.58, dt);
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
    this.load = damp(this.load, sat(Math.hypot(fx, fz) / 9), 5, dt); // под перегрузкой шею держать труднее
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
    return (this.look = damp(this.look, clamp(way + into, -0.75, 0.75) * back + mir * 0.165 + this.gx, 7, dt));
  }

  /** Поза головы: сдвиг в метрах, углы в радианах (yaw вправо, pitch вверх, roll — голова клонится вправо) */
  pose(v01, sway = 1) {
    const t = this.t,
      n = (f, i) => noise1(t * f, 400 + i),
      a = (0.55 + 0.75 * v01) * sway,
      l = this.load;
    const p = this.p.map(q => q * sway); // sway — настройка «качка»: насколько всё это вообще заметно
    let yaw = p[3],
      pitch = p[5] - this.jit * 0.0016 * sway,
      roll = p[4] + this.jit * 0.0009 * sway;
    LIFE.forEach(([f, y, q, r], i) => {
      const s = a * (1 + (i > 1 ? 1.6 * l : 0));
      yaw += y * s * n(f, 4 + i);
      pitch += q * s * n(f * 1.07, 12 + i);
      roll += r * s * (1 + (i > 1 ? 3 * l : 0)) * n(f * 0.93, 20 + i);
    });
    return {
      x: p[0] + 0.004 * a * n(0.31, 1),
      y: p[1] + 0.003 * n(0.27, 2),
      z: p[2] + 0.004 * a * n(0.23, 3),
      yaw,
      pitch,
      roll,
    };
  }
}
