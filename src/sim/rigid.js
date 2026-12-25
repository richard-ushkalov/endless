// Твёрдое тело: положение, вращение, силы и импульсы.
// Оси: x вправо, y вверх, z = −s (вперёд — минус z). Дорога «распрямлена», её кривизну учитывает turn().
import { Matrix3, Matrix4, Quaternion, Vector3 } from 'three';

export const GRAVITY = 9.81;
const m4 = new Matrix4(),
  dq = new Quaternion(),
  ax = new Vector3(),
  tq = new Vector3(),
  UP = new Vector3(0, 1, 0);

export class Rigid {
  constructor() {
    this.p = new Vector3();
    this.q = new Quaternion();
    this.v = new Vector3();
    this.w = new Vector3();
    this.F = new Vector3();
    this.T = new Vector3();
    this.R = new Matrix3();
    this.m = 1;
    this.I = [1, 1, 1];
    this.cy = 0;
    this.cz = 0; // центр масс в осях модели: высота и сдвиг вдоль кузова
    this.still = 0;
    this.free = false; // free — без отбойников, для проверок
  }
  sync() {
    m4.makeRotationFromQuaternion(this.q);
    this.R.setFromMatrix4(m4);
  }
  /** Поставить на дорогу: x поперёк, s вдоль, yaw > 0 — носом вправо */
  pose(x, s, yaw = 0, y = this.cy) {
    this.q.setFromAxisAngle(UP, -yaw);
    this.sync();
    const e = this.R.elements;
    this.p.set(x + e[6] * this.cz, y, -s + e[8] * this.cz);
    return this;
  }
  yaw() {
    const e = this.R.elements;
    return Math.atan2(-e[6], e[8]);
  }
  velocityAt(r, out) {
    return out.copy(this.w).cross(r).add(this.v);
  }
  applyInverseInertia(t) {
    const e = this.R.elements,
      [ix, iy, iz] = this.I;
    const a = (e[0] * t.x + e[1] * t.y + e[2] * t.z) / ix,
      b = (e[3] * t.x + e[4] * t.y + e[5] * t.z) / iy,
      c = (e[6] * t.x + e[7] * t.y + e[8] * t.z) / iz;
    return t.set(e[0] * a + e[3] * b + e[6] * c, e[1] * a + e[4] * b + e[7] * c, e[2] * a + e[5] * b + e[8] * c);
  }
  impulse(r, J) {
    this.v.addScaledVector(J, 1 / this.m);
    this.w.add(this.applyInverseInertia(tq.copy(r).cross(J)));
    this.still = 0;
  }
  /** Сила f, приложенная в точке r от центра масс */
  force(r, f) {
    this.F.add(f);
    this.T.x += r.y * f.z - r.z * f.y;
    this.T.y += r.z * f.x - r.x * f.z;
    this.T.z += r.x * f.y - r.y * f.x;
  }
  begin(g = GRAVITY) {
    this.F.set(0, -g * this.m, 0);
    this.T.set(0, 0, 0);
  }

  integrate(dt) {
    const { v, w, I } = this,
      e = this.R.elements;
    v.addScaledVector(this.F, dt / this.m);
    // момент минус гироскопический член w × (I·w)
    const a = e[0] * w.x + e[1] * w.y + e[2] * w.z,
      b = e[3] * w.x + e[4] * w.y + e[5] * w.z,
      c = e[6] * w.x + e[7] * w.y + e[8] * w.z,
      La = a * I[0],
      Lb = b * I[1],
      Lc = c * I[2];
    const gx = b * Lc - c * Lb,
      gy = c * La - a * Lc,
      gz = a * Lb - b * La;
    this.T.x -= e[0] * gx + e[3] * gy + e[6] * gz;
    this.T.y -= e[1] * gx + e[4] * gy + e[7] * gz;
    this.T.z -= e[2] * gx + e[5] * gy + e[8] * gz;
    w.addScaledVector(this.applyInverseInertia(this.T), dt);
    const l = w.length();
    if (l > 20) w.multiplyScalar(20 / l);
    this.p.addScaledVector(v, dt);
    if (l > 1e-6) {
      dq.setFromAxisAngle(ax.copy(w).multiplyScalar(1 / l), Math.min(l, 20) * dt);
      this.q.premultiply(dq).normalize();
      this.sync();
    }
  }

  /** Дорога повернула на угол a вправо: в её осях машина повернулась влево */
  turn(a) {
    if (!a) return;
    const c = Math.cos(a),
      s = Math.sin(a),
      v = this.v,
      w = this.w,
      vx = v.x,
      wx = w.x;
    v.x = vx * c + v.z * s;
    v.z = v.z * c - vx * s;
    w.x = wx * c + w.z * s;
    w.z = w.z * c - wx * s;
    dq.setFromAxisAngle(UP, a);
    this.q.premultiply(dq).normalize();
    this.sync();
  }
}
