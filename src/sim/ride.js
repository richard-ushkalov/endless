// Подвеска машин потока, пока их ведёт программа: кузов на четырёх пружинах качается от дороги, торможения
// и руления. Дешевле полного расчёта в двадцать раз, а пружины и массы те же, поэтому при ударе машина
// переходит в Vehicle без рывка.
const G = 9.81;

export class Ride {
  constructor() {
    this.c = null;
    this.comp = [0, 0, 0, 0];
    this.reset();
  }
  reset(c = this.c) {
    this.c = c;
    this.y = this.vy = 0;
    this.pitch = this.vp = 0;
    this.roll = this.vr = 0;
    this.comp.fill(0);
    this.spin = 0;
    this.px = null;
    this.vx = 0;
    this.ay = 0;
    this.warm = false; // под колёсами ещё не мерили: первый раз скорости кочки нет
  }

  /** x, s, yaw — место; v — скорость; ax — разгон вдоль; turn — ускорение от изгиба дороги; rough = 0 — без кочек (далеко);
   *  lat — где машина поперёк своего пути: по нему видно, как она виляет */
  step(dt, surface, x, s, yaw, v, ax, turn, rough, lat = x) {
    const c = this.c,
      q = this.comp;
    this.spin = (this.spin + (v / c.R) * dt) % 6.283185307;
    // боковое ускорение — из того, как машина смещается поперёк дороги
    const vx = this.px === null ? 0 : (lat - this.px) / dt,
      k = 1 - Math.exp(-dt * 9);
    this.px = lat;
    const a = (vx - this.vx) / dt;
    this.vx = vx;
    this.ay += ((Math.abs(a) < 12 ? a : 0) + turn - this.ay) * k;
    const cs = Math.cos(yaw),
      sn = Math.sin(yaw),
      fl = c.zf - c.cz,
      rl = c.zr - c.cz,
      lz = [fl, fl, rl, rl],
      g = (this.g ??= [0, 0, 0, 0]),
      vg = (this.vg ??= [0, 0, 0, 0]);
    for (let i = 0; i < 4; i++) {
      const wx = i & 1 ? c.track : -c.track,
        h = rough ? surface.height(x + wx * cs - lz[i] * sn, s - lz[i] * cs - wx * sn) : 0;
      vg[i] = this.warm ? (h - g[i]) / dt : 0;
      g[i] = h;
    }
    this.warm = rough;
    const n = 2,
      h = dt / n,
      armX = c.h * 0.78,
      armY = c.h - (c.hrc[0] + c.hrc[1]) / 2;
    for (let j = 0; j < n; j++) {
      let F = 0,
        Tx = c.m * ax * armX,
        Tz = c.m * this.ay * armY;
      for (let i = 0; i < 4; i++) {
        const f = i < 2 ? 0 : 1,
          wx = i & 1 ? c.track : -c.track;
        const e = g[i] - (this.y - lz[i] * this.pitch + wx * this.roll),
          de = vg[i] - (this.vy - lz[i] * this.vp + wx * this.vr);
        q[i] = e;
        const o = i ^ 1,
          eo = g[o] - (this.y - lz[o] * this.pitch - wx * this.roll);
        let P =
          c.spring[f] * e +
          c.arb[f] * (e - eo) +
          (de > 0 ? c.bump[f] : c.rebound[f]) * Math.max(-1.2, Math.min(1.2, de));
        if (e > c.stop) P += c.spring[f] * 6 * (e - c.stop);
        F += P;
        Tx -= lz[i] * P;
        Tz += wx * P;
      }
      this.vy += (F / c.m) * h;
      this.vp += (Tx / c.I[0]) * h;
      this.vr += (Tz / c.I[2]) * h;
      this.y += this.vy * h;
      this.pitch += this.vp * h;
      this.roll += this.vr * h;
    }
    this.y = Math.max(-0.12, Math.min(0.12, this.y));
    this.pitch = Math.max(-0.08, Math.min(0.08, this.pitch));
    this.roll = Math.max(-0.14, Math.min(0.14, this.roll));
  }

  /** Куда смотрит кузов: столбцы матрицы Ry(−yaw)·Rx(pitch)·Rz(roll) */
  matrix(yaw, e) {
    const a = Math.cos(yaw),
      b = -Math.sin(yaw),
      c = Math.cos(this.pitch),
      d = Math.sin(this.pitch),
      f = Math.cos(this.roll),
      g = Math.sin(this.roll);
    e[0] = a * f + b * d * g;
    e[1] = c * g;
    e[2] = -b * f + a * d * g;
    e[3] = -a * g + b * d * f;
    e[4] = c * f;
    e[5] = b * g + a * d * f;
    e[6] = b * c;
    e[7] = -d;
    e[8] = a * c;
    return e;
  }
}
