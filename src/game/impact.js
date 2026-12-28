// Удары. Расчёт сообщает точки касания и силы; здесь из них получаются звук, искры, тряска и урон.
import { Vector3 } from 'three';
import { SUB } from '../sim/arena.js';
import { burn } from './score.js';
import { sat } from '../rng.js';

const CALM = 0.35; // м/с: слабее — это уже трение, а не удар
const cost = dv => (dv / 11) ** 1.45 * 44; // сколько прочности уносит скачок скорости dv
const HIT = ['ground', 'wall', 'wall', 'wall', 'tree', 'soil'];
const SHOVE = 0.55; // полиция бьёт, чтобы сбить с дороги, а не убить: её толчки стоят дешевле
const f = new Vector3();

export class Impact {
  constructor(G) {
    this.G = G;
    this.at = new Map();
    this.reset();
    /** w — обо что: 0 — асфальт, 1 и 2 — стены, 3 — столб, 4 — дерево, 5 — земля */
    this.log = (a, b, x, y, z, vn, vt, mag, n, w = 0) => {
      const k = !b ? -(a.uid * 8 + w) : a.uid < b.uid ? a.uid * 65536 + b.uid : b.uid * 65536 + a.uid;
      let e = this.at.get(k);
      if (!e) this.at.set(k, (e = { a, b, w, last: -9, top: 0, f: 0 }));
      if (!e.f) e.x = e.y = e.z = e.vn = e.vt = 0;
      e.f += mag;
      e.x += x * mag;
      e.y += y * mag;
      e.z += z * mag;
      if (vn < e.vn) e.vn = vn;
      if (vt > e.vt) e.vt = vt;
    };
  }
  reset() {
    this.at.clear();
    this.cop = -9; // когда последний раз касались полиции
    this.t = 0;
    this.peak = 0;
  }

  step(dt, loose) {
    this.t += dt;
    for (const [k, e] of this.at)
      if (e.f) {
        this.touch(e, dt);
        e.f = 0;
      } else if (this.t - e.last > 1.2) this.at.delete(k);
    this.own(dt);
    for (const o of loose) this.other(o, dt);
  }

  touch(e, dt) {
    const G = this.G,
      { a, b } = e,
      x = e.x / e.f,
      y = e.y / e.f,
      z = e.z / e.f,
      F = e.f / SUB,
      v = -e.vn,
      mine = a === G.car || b === G.car,
      near = mine ? 1 : 0.6 * Math.exp(-Math.abs(z + G.car.s) / 60);
    if (mine && b && (a.owner?.unit?.cop || b.owner?.unit?.cop)) this.cop = this.t;
    if (this.t - e.last > 0.18) e.top = 0;
    e.last = this.t;
    if (near < 0.03) return;
    const vx = b ? (a.v.x + b.v.x) / 2 : a.v.x * 0.7,
      vz = b ? (a.v.z + b.v.z) / 2 : a.v.z * 0.8;
    if (v > Math.max(0.7, e.top * 1.3)) {
      // новый или более сильный удар
      const hard = v * 0.55,
        fx = G.kit.fx,
        soft = !b && e.w > 3, // о дерево и о землю железо не искрит
        n = soft ? 0 : Math.min(60, (hard * 7 * (e.w || b ? 1 : 0.5)) | 0);
      e.top = v;
      if (n > 2) fx.sparks(x, y, z, n, vx, vz);
      if (hard > 2.4) {
        fx.junk(x, y, z, Math.min(26, (hard * 2.4) | 0), vx, vz);
        if (!soft) fx.smoke(x, y + 0.1, z, 4, vx, vz);
      }
      if (soft && !b) fx.earth(x, y, z, Math.min(40, hard * 5), vx, vz, e.w === 4);
      if (!b && e.w === 4) G.timber.shake(G, x, -z, hard);
      G.emit('hit', Math.min(1, hard / 11) * near, b ? 'car' : HIT[e.w]);
      if (hard > 0.5) {
        a.crushTouch = b && (b.crushTouch = this.t);
        this.poke(a, x, y, z, F);
        if (b) this.poke(b, x, y, z, F);
      }
    }
    if (e.vt > 3 && F > 300) {
      if ((b || e.w < 4) && Math.random() < dt * Math.min(120, (e.vt * F) / 700))
        G.kit.fx.sparks(x, y, z, 2, vx, vz, 0.7);
      if (mine) {
        G.sc = 0.12;
        G.shake = Math.max(G.shake, Math.min(0.35, 0.05 + F / 5e4));
        if (G.state === 'run') G.car.dmg += dt * Math.min(3, 0.4 + F / 9e3) * (this.cop === this.t ? SHOVE : 1);
      }
    }
  }
  /** Удар пришёлся в стекло или зеркало */
  poke(b, x, y, z, F) {
    const fit = b === this.G.car ? this.G.fit : b.owner?.fit;
    if (!fit) return;
    const e = b.R.elements,
      dx = x - b.p.x,
      dy = y - b.p.y,
      dz = z - b.p.z;
    fit.poke(
      e[0] * dx + e[1] * dy + e[2] * dz,
      e[3] * dx + e[4] * dy + e[5] * dz + b.cy,
      e[6] * dx + e[7] * dy + e[8] * dz + b.cz,
      F,
    );
  }

  /** Своя машина: урон, тряска, конец заезда, подушка */
  own(dt) {
    const G = this.G,
      c = G.car;
    if (c.jolt.length() / c.m < CALM) {
      c.shock.set(0, 0, 0);
      this.peak = 0;
    }
    c.shock.multiplyScalar(Math.exp(-dt / 1.2));
    const dv = c.shock.length() / c.m,
      run = G.state === 'run';
    if (dv > this.peak) {
      const k = run ? (this.t - this.cop < 0.05 ? SHOVE : 1) : 0.2;
      if (G.state !== 'menu') c.dmg = Math.min(100, c.dmg + (cost(dv) - cost(this.peak)) * k);
      G.shake = Math.max(G.shake, Math.min(1.6, dv * 0.13));
      G.imp = Math.max(G.imp, Math.min(1, dv / 9));
      this.peak = dv;
      if (dv > 0.5) burn(G);
      const e = c.R.elements,
        front = (e[6] * c.shock.x + e[7] * c.shock.y + e[8] * c.shock.z) / c.m,
        right = (e[0] * c.shock.x + e[1] * c.shock.y + e[2] * c.shock.z) / c.m;
      // помехи на записи начинаются у борта, в который пришёлся удар: спереди — снизу, где капот, сзади — сверху
      G.from.set(-right, -front).normalize();
      if (G.state === 'crash' && front > 6 && G.bag < 0) G.airbag(); // подушки — только в последней аварии
    }
    if (run && (this.peak > 11.5 || c.dmg >= 100 || c.R.elements[4] < 0.45 || c.wheels.some(w => w.lost))) G.crash();
  }
  /** Чужая машина: водитель решает, что делать; после тяжёлого удара гаснет свет */
  other(o, dt) {
    const b = o.body;
    if (b.jolt.length() / b.m < 0.3) b.shock.set(0, 0, 0);
    else {
      b.shock.multiplyScalar(Math.exp(-dt / 1.2));
      o.mind.hit(b.shock.length() / b.m);
    }
    if (o.mind.worst > 8 && o.dim > 0) {
      o.dimT = (o.dimT ?? 0.25 + 1.6 * Math.random()) - dt;
      if (o.i % 5 < 3 && o.dimT < 0) o.dim = 0;
      else if (o.dimT < 0.5) o.dim = Math.random() < 0.3 ? 0.15 : 1;
    }
  }
}
/** Точка кузова (в осях модели) — где она сейчас в мире */
export function place(b, x, y, z) {
  const e = b.R.elements,
    u = y - b.cy,
    w = z - b.cz;
  return f.set(
    b.p.x + e[0] * x + e[3] * u + e[6] * w,
    b.p.y + e[1] * x + e[4] * u + e[7] * w,
    b.p.z + e[2] * x + e[5] * u + e[8] * w,
  );
}
