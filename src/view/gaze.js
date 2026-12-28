// Взгляд водителя. Голова не приклеена к кузову: глаза держат дорогу, а шея гасит крены, кивки и рывки машины. Поэтому
// дорога в кадре стоит ровно, а салон качается и дрожит вокруг неё. Перед поворотом взгляд уходит туда раньше машины.
import * as THREE from 'three';
import { clamp, damp, noise1, sat, smooth, TAU } from '../rng.js';

const AHEAD = 1.5, // на столько секунд вперёд смотрят на ходу
  INTO = 1.25, // во сколько раз взгляд опережает дугу: водитель смотрит на дальний край поворота, а не на середину
  TURN = 0.62, // дальше голова от кузова не поворачивается, рад
  RISE = 0.034; // на столько метров кузов может подпрыгнуть, пока голова остаётся на месте

const e = new THREE.Euler(0, 0, 0, 'YXZ'),
  still = new THREE.Quaternion(),
  thrown = new THREE.Quaternion();
const wrap = x => x - TAU * Math.round(x / TAU);

/** Пружина без раскачки. Шаг любой: на 30 и на 165 кадрах она идёт одинаково. w — рад/с */
function ease(o, k, goal, w, dt) {
  const x = o[k] - goal,
    q = (o['v' + k] + w * x) * dt,
    d = Math.exp(-w * dt);
  o['v' + k] = (o['v' + k] - w * q) * d;
  o[k] = goal + (x + q) * d;
}

export class Gaze {
  constructor() {
    this.reset();
  }
  reset() {
    Object.assign(this, { yaw: 0, vyaw: 0, pitch: 0, vpitch: 0, roll: 0, vroll: 0, y: 0, vy: 0 });
    this.key = this.grip = 0;
    this.on = false;
  }
  /**
   * Куда смотрит голова. body — матрица кузова, eye — место глаз в нём (поправляется по высоте), p — поза от перегрузок
   * (view/head.js), q — ответ. look — насколько игрок сам отвернулся от дороги
   */
  aim(G, ds, body, eye, q, p, look) {
    const c = G.car,
      T = G.kit.track,
      m = body.elements,
      v = Math.abs(c.vS),
      // положение кузова относительно дороги: вправо, носом вверх, на правый бок
      yaw = Math.atan2(-m[8], m[10]),
      pitch = Math.asin(clamp(-m[9], -1, 1)),
      roll = -Math.asin(clamp(m[1], -1, 1)),
      // в поле дороги не видно, и смотреть остаётся перед собой
      go =
        sat((v - 3) / 9) *
        (1 - smooth(0.7, 1.25, Math.abs(wrap(yaw)))) *
        (G.face > 0 ? 1 : 0) *
        (1 - T.astray(c.x, c.s));
    if (!this.on || G.cut) {
      this.reset();
      Object.assign(this, { on: true, yaw, pitch: pitch * 0.15, roll: roll * 0.3, y: eye.y, grip: c.wreck ? 0 : 1 });
    }
    // дорога сменилась посреди поля: оси другие, а голова не повернулась
    if (this.of && this.of !== T.sections && Math.abs(wrap(yaw - this.was)) > 0.02) {
      this.yaw += yaw - this.was;
      this.y += eye.y - this.high;
    }
    Object.assign(this, { of: T.sections, was: yaw, high: eye.y });
    const dt = Math.min(ds, 0.1);
    this.key = damp(this.key, c.wreck ? 0 : G.inp.steer, 5, dt);
    const bend = T.bearing(c.s, clamp(v * AHEAD, 9, 75)) * INTO,
      turn = clamp(wrap(bend - yaw) * 0.85 * go + this.key * 0.045 * go, -TURN, TURN);
    this.yaw = yaw + wrap(this.yaw - yaw); // машина могла развернуться не один раз
    ease(this, 'yaw', yaw + turn, 7.5, dt);
    this.yaw = clamp(this.yaw, yaw - TURN, yaw + TURN);
    ease(this, 'pitch', pitch * 0.15, 6, dt);
    ease(this, 'roll', roll * 0.3, 6, dt);
    ease(this, 'y', eye.y, 5.5, dt);
    // в аварии и когда игрок смотрит вбок или назад, голова едет вместе с кузовом
    this.grip = damp(this.grip, c.wreck ? 0 : 1 - 0.8 * smooth(0.7, 1.5, Math.abs(look)), c.wreck ? 14 : 8, dt);
    const g = this.grip;
    eye.y += clamp((this.y - eye.y) * 0.8, -RISE, RISE) * g;
    // живой человек совсем не замирает, но делает это медленно
    const t = G.t,
      slow = (f, i) => noise1(t * f, 900 + i) * (G.sway ?? 1);
    still.setFromEuler(
      e.set(
        this.pitch + p.pitch * 0.3 + 0.003 * slow(0.5, 1),
        -(this.yaw + 0.006 * slow(0.24, 2)),
        -(this.roll + p.roll * 0.25 + 0.005 * slow(0.3, 3)),
      ),
    );
    if (g > 0.999) return q.copy(still);
    thrown.setFromRotationMatrix(body).normalize();
    thrown.multiply(q.setFromEuler(e.set(p.pitch, -p.yaw, -p.roll)));
    return q.slerpQuaternions(thrown, still, g);
  }
}

const R = new THREE.Matrix4();
/** Кузов мелко дрожит от мотора, асфальта и шумовой полосы: это видно по салону, раз голова держит дорогу */
export function tremor(G, mesh) {
  const c = G.car,
    v = sat(Math.abs(c.vS) / 60),
    run = c.rpm > 300 && !c.wreck ? 1 : 0,
    a =
      (0.00022 * run + 0.0009 * v * v + 0.0042 * G.rum + 0.0024 * G.line + 0.012 * Math.min(G.shake, 0.6)) *
      (0.4 + 0.6 * (G.sway ?? 1));
  if (a < 1e-5) return;
  const n = (f, i) => noise1(G.t * f, 930 + i);
  R.makeRotationFromEuler(e.set(a * n(11.3, 1), a * 0.5 * n(8.1, 2), a * 1.3 * n(9.7, 3)));
  R.setPosition(0, a * 0.7 * n(12.7, 4), 0);
  mesh.matrix.multiply(R);
  mesh.matrixWorld.copy(mesh.matrix);
}
