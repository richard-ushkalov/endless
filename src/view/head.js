// Тело водителя: в повороте его клонит наружу, при торможении бросает вперёд, от ямы оно вздрагивает, в аварии летит.
// Куда он при этом смотрит — в gaze.js: глаза держат дорогу, что бы ни делало тело.
import { clamp, damp, noise1, sat } from '../rng.js';
import { setting } from '../game/settings.js';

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
//        вбок  вверх  вдоль  поворот  наклон  кивок
const LIM = [0.17, 0.09, 0.26, 0.85, 0.34, 0.42];

export class Head {
  constructor() {
    this.reset();
  }

  reset() {
    this.p = [0, 0, 0, 0, 0, 0];
    this.v = [0, 0, 0, 0, 0, 0];
    this.t = this.jit = this.fy = this.load = this.shy = this.air = this.thrill = this.hum = 0;
    this.mp = this.mv = 0;
    this.sit = { x: 0, y: 0, z: 0, r: 0, vx: 0, vy: 0, vz: 0, vr: 0, n: 0, wait: 25, tx: 0, ty: 0, tz: 0, tr: 0 };
  }

  /** Сто двадцать раз в секунду */
  step(dt, G) {
    const c = G.car,
      fear = !!c.wreck; // авария: водитель уже не держится
    this.t += dt;
    this.shy = damp(this.shy, fear ? 0 : this.close(G), 7, dt);
    const e = c.R.elements,
      A = c.acc;
    const lx = e[0] * A.x + e[1] * A.y + e[2] * A.z,
      ly = e[3] * A.x + e[4] * A.y + e[5] * A.z - FREE,
      lz = e[6] * A.x + e[7] * A.y + e[8] * A.z;
    // инерция тянет против ускорения
    const fx = clamp(-lx, -110, 110),
      fy = clamp(-ly, -60, 60),
      fz = clamp(-lz, -160, 160),
      hold = fear ? 0.3 : 1,
      z = fear ? 0.64 : 0.95; // пока держится, лишнего не качается: спина и шея гасят
    pull(this, 0, fear ? fx * 0.027 : fx * 0.0046 - this.shy * 0.04, 9 * Math.sqrt(hold), z, dt);
    pull(this, 1, fy * 0.0022, 21, fear ? 0.45 : 0.8, dt);
    pull(this, 2, fear ? fz * (fz < 0 ? 0.021 : 0.012) : fz * (fz < 0 ? 0.0038 : 0.0024), 9.4 * Math.sqrt(hold), z, dt);
    pull(this, 3, fear ? this.p[3] * 0.8 - fx * 0.002 : 0, 8.5, 0.88, dt);
    pull(this, 4, clamp(fx * 0.0215 - this.shy * 0.03, -0.3, 0.3) / (fear ? 0.6 : 1), 6.6, z, dt);
    pull(this, 5, clamp(fz * (fz < 0 ? 0.0088 : 0.006), -0.36, 0.2), 8, z, dt);
    for (let i = 0; i < 6; i++)
      if (Math.abs(this.p[i]) > LIM[i]) {
        this.p[i] = Math.sign(this.p[i]) * LIM[i];
        if (this.v[i] * this.p[i] > 0) this.v[i] *= -0.2;
      }
    // мелкая дрожь — это сама дорога: толчок подвески доходит до головы ослабленным
    const hf = ly - this.fy;
    this.fy = damp(this.fy, ly, 14, dt);
    this.jit = damp(this.jit, clamp(hf, -14, 14), 46, dt);
    this.mv += (clamp(hf, -14, 14) * 2.6 - this.mp * 1764 - this.mv * 50) * dt;
    this.mp += this.mv * dt;
    this.load = damp(this.load, sat(Math.hypot(fx, fz) / 9), 5, dt);
    // волнение копится за секунды, проходит за минуту: от него чаще дыхание
    const tense = Math.max(this.load, Math.abs(this.shy), G.police.level / 6);
    this.thrill += (tense - this.thrill) * dt * (tense > this.thrill ? 0.5 : 0.035);
    this.air = (this.air + dt * (0.23 + 0.2 * this.thrill)) % 1;
    this.hum = damp(this.hum, c.rpm > 300 ? 0.45 + 0.55 * sat((c.rpm - 4500) / 3000) : 0, 6, dt);
    this.settle(dt, G.inp.steer);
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

  /** Поза от перегрузок: сдвиг в метрах, углы в радианах (yaw вправо, pitch вверх, roll — на правый бок) */
  pose(v01, sway = 1) {
    // вдох короче выдоха; на ходу его не видно за дорогой
    const b = this.air,
      ease = k => k * k * (3 - 2 * k),
      br = (b < 0.4 ? ease(b / 0.4) : 1 - ease((b - 0.4) / 0.6)) * (1 - 0.88 * sat(v01 * 5)) * (0.8 + this.thrill),
      p = this.p,
      q = this.sit;
    return {
      x: p[0] * sway + q.x,
      y: p[1] * sway + q.y + br * 0.0032,
      z: p[2] * sway + q.z - br * 0.0018,
      yaw: p[3] * sway,
      pitch: (p[5] - this.mp) * sway + br * 0.0042,
      roll: p[4] * sway + q.r,
    };
  }
}
