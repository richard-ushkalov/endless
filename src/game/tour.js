// Меню: камера летит над пустой дорогой, а игра строит её впереди, как в заезде. Ни машин, ни водителя — дорога, свет,
// дождь. Заезд в это время стоит нетронутым: своя машина ждёт на площадке.
import { Vector3 } from 'three';
import { clamp, damp, hash, lerp, sat } from '../rng.js';
import { Flight } from '../editor/flight.js';
import { Bare } from '../view/bare.js';

const PACE = 17, // м/с
  AHEAD = 24, // м: на столько вперёд смотрит камера
  at = new Vector3(),
  to = new Vector3();

export class Tour extends Flight {
  constructor(G) {
    super();
    this.G = G;
    this.T = G.kit.track;
    this.all = new Bare(G.kit);
    this.bare = true;
    this.on = false;
    this.seed = -1;
    this.fov = 58;
  }
  /** Взлететь над трассой номер seed */
  open(seed) {
    const { G } = this;
    if (seed !== this.seed) {
      // каждый раз начинаем с другого места: дорога та же, а вид новый
      this.seed = seed;
      this.s = 500 + 5200 * hash(seed, 91);
      this.y = 2.6;
      this.x = this.lane();
    }
    this.on = true;
    G.fly = this;
    G.state = 'tour';
    G.cut = true;
    this.all.hide();
  }
  close() {
    if (!this.on) return;
    this.on = false;
    this.G.fly = null;
    this.G.cut = true;
    this.all.show();
  }
  /** Где лететь поперёк дороги: над своим рядом, на широкой — ближе к середине */
  lane() {
    const L = this.T.lanes(this.s);
    return this.T.laneX(L[(L.length / 2) | 0], this.s);
  }
  step(dt) {
    if (!this.on) return;
    const { T, G } = this;
    this.t += dt;
    this.s += PACE * dt;
    const s = this.s,
      wild = sat(T.val('wood', s) * 1.4 - T.val('lamp', s)), // в лесу ниже: фары достают до стволов
      up = lerp(3.1, 1.75, wild) + 0.9 * Math.sin(this.t * 0.11);
    this.y = damp(this.y, Math.max(1.4, up), 0.5, dt);
    this.x = damp(this.x, this.lane() + 0.7 * Math.sin(this.t * 0.17), 0.5, dt);
    this.lamp = 1;
    this.face = 1;
    G.rain = clamp(T.rainAt(s), 0, 2);
  }
  /** Метр известен заранее: искать его не надо. Камера смотрит туда, где дорога будет через полторы секунды */
  find(T) {
    const { s, x } = this,
      far = s + AHEAD;
    T.spot(x, s, at);
    T.spot(lerp(x, T.laneX(T.lanes(far)[0], far) + 2, 0.15), far, to);
    this.p.set(at.x, T.val('Y', s) + this.y, at.z);
    const dx = to.x - at.x,
      dz = to.z - at.z;
    this.yaw = Math.atan2(dx, -dz);
    this.pitch = clamp(Math.atan2(T.val('Y', far) + this.y * 0.62 - this.p.y, Math.hypot(dx, dz)), -0.4, 0.4);
    return s;
  }
}
