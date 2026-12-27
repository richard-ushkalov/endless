// Камера за машиной. Живёт в пространстве, а не на дороге: дорога и машина повернули — камера ещё мгновение смотрит,
// куда смотрела, и догоняет. Сдаёшь назад — она обходит машину и смотрит, куда едешь.
import * as THREE from 'three';
import { clamp, damp, noise1, sat, smooth, TAU } from '../rng.js';
import { FORK } from '../road/fork.js';
import { SIDE } from '../road/plan.js';

/** Привязь: [до машины, высота, куда целится над дорогой], метры */
const LEASH = { near: [6.1, 1.42, 0.98], far: [8.4, 2.05, 1.0] };
const STIFF = 5.4; // собственная частота привязи, рад/с: меньше — ленивее
const a = new THREE.Vector3(),
  m = new THREE.Matrix4();
/** Кратчайшая разница углов: машину может развернуть не один раз */
const wrap = x => x - TAU * Math.round(x / TAU);

/** Стены туннеля и скала у серпантина камеру сквозь себя не пускают */
export function squeeze(T, eye) {
  T.locate(eye, a);
  const s = T.s - a.z,
    tn = T.tunnelAt(s) > 0.5 || T.inPipe(a.x, s),
    l = T.int('TL', s),
    r = T.int('TR', s),
    lo = tn || l === SIDE.CLIFF || (l === SIDE.MEDIAN && a.y < 1.2) ? T.wallL(s, a.x) + 0.3 : -1e3,
    hi = tn || r === SIDE.CLIFF || (T.isle(s) && a.x < FORK.gap) ? T.wallR(s, a.x) - 0.15 : 1e3,
    x = clamp(a.x, lo, hi),
    y = tn ? Math.min(a.y, 5.1) : Math.max(a.y, 0.4 + (T.verge(x, s) > 0 ? T.ground(x, s) : 0));
  if (x !== a.x || y !== a.y) T.place(x, y, -a.z, eye);
}

export class Chase {
  constructor() {
    this.reset();
  }
  reset() {
    this.yaw = this.rate = this.lift = this.roll = 0;
    this.x = this.dist = this.free = null;
  }

  /** ly, lp — куда игрок повернул камеру; rev — 0…1, сдаём назад; k — тряска: три угла */
  aim(G, ds, eye, q, { ly, lp, rev, k, v01 }) {
    const c = G.car,
      T = G.kit.track,
      [D0, H0, T0] = LEASH[G.leash] || LEASH.near,
      sp = Math.hypot(c.v.x, c.v.z);
    // за кормой, но на ходу тянет к направлению движения: в заносе машину видно боком
    let goal = c.psi;
    if (sp > 4) {
      const slip = wrap(Math.atan2(c.v.x, -c.v.z) - c.psi);
      goal += slip * 0.62 * sat((sp - 4) / 10) * (1 - smooth(1.1, 1.9, Math.abs(slip))); // задним ходом — как на месте
    }
    if (G.cut || this.x === null) {
      this.yaw = goal;
      this.rate = 0;
      this.x = c.x;
      this.dist = this.free = null;
      this.lift = 0;
    } else if (ds > 0) {
      // полотно под машиной повернулось — направление, которое камера держит в пространстве, относительно него ушло
      this.yaw -= T.curv(c.s) * (c.sdot || 0) * ds;
      const w = STIFF * (1 + 0.35 * v01);
      this.rate += (wrap(goal - this.yaw) * w * w - 2 * w * (this.rate - 0.45 * c.r)) * ds;
      this.yaw += this.rate * ds;
      this.x = damp(this.x, c.x, 9, ds);
    }
    // на разгоне машина уходит от камеры, на торможении камера её нагоняет
    const want = D0 + 0.9 * v01 + clamp(c.ax, -11, 7) * 0.055,
      yaw = this.yaw + ly + Math.PI * rev * (this.side || 1),
      sy = Math.sin(yaw),
      cs = Math.cos(yaw);
    this.dist = this.dist === null ? want : damp(this.dist, want, 3.4, ds);
    this.lift = damp(this.lift, (c.p.y - c.cy) * 0.6, 5, ds);
    if (rev < 0.02) this.side = c.driver.steer > 0 ? -1 : 1; // обходим с той стороны, куда уходит корма
    const room = this.room(G, sy, cs, this.dist),
      D = (this.free = this.free === null || room < this.free ? room : damp(this.free, room, 2.2, ds)),
      up = 0.9 * sat((this.dist - D) / 3), // прижали к корме — поднимаемся и смотрим сверху
      back = sat((Math.abs(ly) + Math.PI * rev - 1.6) / 1.2); // развернулись лицом к машине: целимся в неё саму
    eye.set(this.x - sy * D, Math.max(0.42, H0 + this.lift + up - lp * 2.2), cs * D);
    squeeze(T, eye);
    const ahead = 3.1 * (1 - back) + 1.2 * back * rev;
    a.set(c.x + sy * ahead, T0 + this.lift * 0.5 - 0.25 * back * (1 - rev), -cs * ahead);
    q.setFromRotationMatrix(m.lookAt(eye, a, T.up));
    this.roll = damp(this.roll, clamp(c.ay * 0.0032, -0.04, 0.04), 5, ds);
    const t = G.t,
      live = 0.5 + 0.8 * v01; // оператор живой: камера чуть дышит
    return {
      fov: 46 + 12 * v01 * v01 + 3 * v01,
      pitch: k[0] * 1.3 + 0.0022 * live * noise1(t * 0.9, 511),
      yaw: k[1] * 1.3 - 0.05 * clamp(c.r, -1, 1) + 0.0026 * live * noise1(t * 0.7, 512),
      roll: k[2] + this.roll + 0.0026 * live * noise1(t * 0.5, 513),
    };
  }
  /** Сколько места за машиной: камера не залезает в фуру, которая едет следом */
  room(G, sy, cs, D) {
    const c = G.car;
    let lim = D;
    for (const o of G.tr.all) {
      if (o.state === 'off' || Math.abs(o.s - c.s) > 26) continue;
      const dx = o.x - c.x,
        ds = o.s - c.s,
        w = o.W / 2 + 0.35,
        l = o.L / 2 + 0.3;
      // луч от машины назад к камере против прямоугольника соседа
      const ux = -sy,
        us = -cs;
      const t0 = ux ? [(dx - w) / ux, (dx + w) / ux] : Math.abs(dx) < w ? [-1e9, 1e9] : [1, 0],
        t1 = us ? [(ds - l) / us, (ds + l) / us] : Math.abs(ds) < l ? [-1e9, 1e9] : [1, 0],
        lo = Math.max(Math.min(...t0), Math.min(...t1)),
        hi = Math.min(Math.max(...t0), Math.max(...t1));
      if (lo < hi && hi > 0 && lo < lim) lim = Math.max(3.1, lo);
    }
    return lim;
  }
}
