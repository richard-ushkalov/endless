// Полёт: камера отрывается от водителя и летит куда угодно, хоть сквозь стены. Заезд при этом стоит на той же секунде.
// Место камеры хранится в мире, где лежит вся трасса, а кадр собирается вокруг ближайшего к ней метра дороги.
import * as THREE from 'three';
import { clamp } from '../rng.js';

export const FLY = 4; // пятый вид камеры, см. view/camera.js
const M = new THREE.Matrix4(),
  R = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  q = new THREE.Quaternion(),
  e = new THREE.Euler(0, 0, 0, 'YXZ'),
  FOV = 62,
  FAST = [1, 400], // м/с: медленнее и быстрее не нужно
  PLAN = 50, // угол зрения на плане
  AFT = 176, // окно дороги: столько метров позади и впереди её рисует мир и столько — второе окно, см. road/side.js
  FORE = 880;

export class Flight {
  constructor() {
    this.p = new THREE.Vector3(); // место в мире
    this.u = new THREE.Vector3(); // скорость
    this.yaw = 0; // куда смотрит: 0 — на север мира, вправо больше
    this.pitch = 0;
    this.v = 24; // м/с
    this.fov = FOV;
    this.held = new Set();
    this.s = 0;
    this.x = 0;
    this.face = 1;
    this.bare = false; // дорога своя: ни заезда, ни машин на ней нет
    this.wide = false; // вид сверху: дороги нужно как можно больше
    this.lamp = 1; // фары у камеры, пока она летит над своей дорогой: 1 — ближний, 2 — дальний, 0 — погашены
    this.fill = 0; // подсветка для плана: ночью без фонарей сверху ничего не видно
    this.t = 0;
  }
  /** Продолжить с того места, где камера стоит сейчас: s — метр, вокруг которого собран кадр */
  from(T, s, eye, quat) {
    T.pose(s, M);
    this.p.copy(eye).applyMatrix4(M);
    a.set(0, 0, -1).applyQuaternion(quat).transformDirection(M);
    this.look(a);
    this.u.set(0, 0, 0);
    this.s = s;
    this.fov = FOV;
    this.face = 1;
    this.held.clear();
  }
  look(d) {
    this.yaw = Math.atan2(d.x, -d.z);
    this.pitch = Math.asin(clamp(d.y / (d.length() || 1), -1, 1));
  }
  /** Встать в x метрах вправо от оси, y над полотном на метре s и смотреть вдоль дороги */
  stand(T, s, x, y, turn = 0, pitch = 0) {
    T.pose(s, M);
    this.p.set(x, y, 0).applyMatrix4(M);
    this.yaw = T.val('H', s) + turn;
    this.pitch = pitch;
    this.s = s;
    this.fov = FOV;
    this.u.set(0, 0, 0);
  }
  /** Повиснуть над местом (x, z) на высоте h и смотреть отвесно вниз, север сверху */
  top(x, z, h) {
    this.p.set(x, h, z);
    this.yaw = 0;
    this.pitch = -Math.PI / 2;
    this.fov = PLAN;
    this.u.set(0, 0, 0);
  }
  turn(dx, dy) {
    this.yaw += dx;
    this.pitch = clamp(this.pitch - dy, -1.5, 1.5);
  }
  wheel(n) {
    this.v = clamp(this.v * 1.18 ** n, ...FAST);
  }
  /** Время идёт только у камеры */
  step(dt) {
    this.t += dt;
    const h = this.held,
      on = (...k) => k.some(c => h.has(c)),
      go = (p, m) => (on(...p) ? 1 : 0) - (on(...m) ? 1 : 0),
      v = this.v * (on('ShiftLeft', 'ShiftRight') ? 5 : 1);
    q.setFromEuler(e.set(this.pitch, -this.yaw, 0));
    a.set(go(['KeyD', 'ArrowRight'], ['KeyA', 'ArrowLeft']), 0, go(['KeyS', 'ArrowDown'], ['KeyW', 'ArrowUp']));
    a.applyQuaternion(q);
    a.y += go(['KeyE', 'Space'], ['KeyQ']);
    if (a.lengthSq() > 0) a.setLength(v);
    this.u.lerp(a, 1 - Math.exp(-9 * dt));
    this.p.addScaledVector(this.u, dt);
  }
  /** Ближайший к камере метр оси: спускаемся к нему от прежнего, поэтому на развязке не перескакиваем на чужой виток */
  find(T) {
    if (this.wide) return this.span(T);
    const lo = T.base * 512 + 1,
      far = s => (T.val('X', s) - this.p.x) ** 2 + (T.val('Z', s) - this.p.z) ** 2;
    let s = Math.max(lo, this.s),
      d = far(s);
    for (let h = 64; h > 0.1; h /= 2)
      for (let n = 0; n < 40; n++) {
        const f = far(s + h),
          b = s - h >= lo ? far(s - h) : 1e18;
        if (Math.min(f, b) >= d) break;
        s += f < b ? h : -h;
        d = Math.min(f, b);
      }
    this.s = s;
    this.x = (this.p.x - T.val('X', s)) * T.val('NX', s) + (this.p.z - T.val('Z', s)) * T.val('NZ', s);
    // дорогу видно дальше в ту сторону, куда смотрит камера
    const way = Math.cos(this.yaw - T.val('H', s)) * Math.cos(this.pitch);
    if (Math.abs(way) > 0.25 && !this.wide) this.face = Math.sign(way);
    return s;
  }
  /** План: окно стоит в начале дороги, пока она помещается в него целиком, а длинную ведёт за камерой */
  span(T) {
    const { s0, s1, fig } = T.sections[0],
      first = s0 + AFT;
    let s = first;
    if (fig && s1 - s0 > 2 * FORE) {
      let best = 0,
        d = 1e18;
      for (let i = 0; i <= fig.len; i += 32) {
        const l = (fig.X[i] - this.p.x) ** 2 + (fig.Z[i] - this.p.z) ** 2;
        if (l < d) [d, best] = [l, i];
      }
      s = clamp(s0 + best - FORE, first, Math.max(first, s1 - 2 * FORE));
    }
    this.face = 1;
    this.x = 0;
    return (this.s = s);
  }
  /** Ставит камеру игры на своё место; отвечает тем же, что aim() в view/camera.js */
  aim(G, T) {
    T.pose(this.s, M);
    R.copy(M).invert();
    G.eye.copy(this.p).applyMatrix4(R);
    q.setFromEuler(e.set(this.pitch, -this.yaw, 0));
    G.q.setFromRotationMatrix(R).multiply(q);
    if (G.view !== FLY) {
      G.view = FLY;
      G.cut = true;
    }
    // на плане линзы нет: линия мышью должна лечь туда, куда её провели
    if (this.wide) return { mode: FLY, fov: this.fov, far: 5000, bend: 0.05, cabin: false, still: true };
    const bend = 0.6 * Math.atan(Math.tan((this.fov * Math.PI) / 360) * Math.hypot(G.kit.pipe.cam.aspect, 1));
    return { mode: FLY, fov: this.fov, bend, cabin: false, still: true };
  }
  /** Точка мира на экране: доли ширины и высоты, z — метры до неё. За спиной — null */
  at(x, y, z, pipe, out) {
    T1.setFromEuler(e.set(this.pitch, -this.yaw, 0)).invert();
    b.set(x - this.p.x, y - this.p.y, z - this.p.z).applyQuaternion(T1);
    if (b.z > -0.1) return null;
    const k = 1 / Math.tan((this.fov * Math.PI) / 360) / -b.z;
    out.x = 0.5 + (b.x * k) / pipe.cam.aspect / 2;
    out.y = 0.5 - (b.y * k) / 2;
    out.z = -b.z;
    return out;
  }
  /** Одной строкой: где камера. Её копируют и присылают вместе со словами «вот здесь криво» */
  place(seed, only) {
    const r = v => +v.toFixed(2),
      { p, yaw, pitch, s } = this;
    return JSON.stringify({
      seed,
      ...(only ? { only } : null),
      s: r(s),
      cam: [r(p.x), r(p.y), r(p.z)],
      look: [r(yaw), r(pitch)],
    });
  }
}
const T1 = new THREE.Quaternion();
