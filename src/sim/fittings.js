// Навеска: двери, капот, крышка багажника, бамперы, фары, зеркала, стёкла и колёса. У каждой детали своё
// крепление. Проём повело — замок не держит, дверь распахивается и дальше живёт как маятник на петле.
import { Vector3, Vector4 } from 'three';
import { clamp, sat, hash } from '../rng.js';

export const PART = {
  HOOD: 1,
  TRUNK: 2,
  FBUMP: 3,
  RBUMP: 4,
  MIRL: 5,
  MIRR: 6,
  WHEEL: 7,
  LAMP: [12, 21, 13, 22],
  DOOR: [17, 18, 19, 20],
  ENG: 15,
  REAR: 25,
};
const SHUT = 0,
  LOOSE = 1,
  OFF = 2,
  G = 9.81;
const fl = new Vector3(),
  wl = new Vector3(),
  vl = new Vector3(),
  q = new Float32Array(3),
  p = new Float32Array(3);

const local = (R, v, out) => {
  const e = R.elements;
  return out.set(
    e[0] * v.x + e[1] * v.y + e[2] * v.z,
    e[3] * v.x + e[4] * v.y + e[5] * v.z,
    e[6] * v.x + e[7] * v.y + e[8] * v.z,
  );
};

export class Fittings {
  /** @param body Vehicle, @param meta размеры петель и стёкол из модели */
  constructor(body, meta) {
    this.body = body;
    this.meta = meta;
    const c = body.c,
      z = c.L / 2,
      x = c.W / 2;
    this.big = c.big;
    this.on = null;
    this.seed = 1;
    this.w0 = new Vector3();
    this.doors = this.big
      ? []
      : PART.DOOR.map((id, i) => {
          const d = meta.doors[id];
          return (
            d && {
              id,
              i,
              s: i & 1 ? 1 : -1,
              hx: d.hinge[0],
              hz: d.hinge[1],
              lx: d.latch[0],
              lz: d.latch[1],
              y: (d.y[0] * 2 + d.y[1]) / 3,
              l: Math.abs(d.latch[1] - d.hinge[1]),
              m: 27,
            }
          );
        });
    const hood = meta.hood || [c.H * 0.66, -z + 1.32],
      trunk = meta.trunk || [c.H * 0.72, z - 0.62];
    this.hood = { id: PART.HOOD, y: hood[0], z: hood[1], l: z - 0.22 + hood[1] };
    this.trunk = { id: PART.TRUNK, y: trunk[0], z: trunk[1], l: z - 0.06 - trunk[1] };
    this.bump = [
      { id: PART.FBUMP, z: -z + 0.3, k: -1 },
      { id: PART.RBUMP, z: z - 0.3, k: 1 },
    ];
    this.lamps = this.big
      ? []
      : [
          [-1, -1],
          [1, -1],
          [-1, 1],
          [1, 1],
        ].map(([s, k], i) => ({
          id: PART.LAMP[i],
          i,
          x: s * x * 0.74,
          y: c.H * (k < 0 ? 0.46 : 0.58),
          z: k * (z - 0.16),
        }));
    this.mirrors = this.big
      ? []
      : [-1, 1].map((s, i) => ({ id: PART.MIRL + i, x: s * x * 0.92, y: c.H * 0.7, z: c.zf + 0.86 }));
    this.panes = (this.big ? [] : meta.panes).map((g, i) => ({ ...g, i }));
    this.reset();
  }
  reset(seed = 1) {
    this.seed = seed | 0;
    this.seen = -1;
    this.hide = 0;
    this.n = 0;
    this.t = 0;
    for (const d of this.doors) if (d) Object.assign(d, { st: SHUT, a: 0, da: 0, rest: 0, sag: 0 });
    for (const h of [this.hood, this.trunk]) Object.assign(h, { st: SHUT, a: 0, da: 0, buckle: 0, hook: 1 });
    this.crk = [null, null, null];
    for (const b of this.bump) Object.assign(b, { st: SHUT, clip: [1, 1], tilt: 0, dt: 0, side: 0, t: 0 });
    for (const l of this.lamps) l.st = SHUT;
    for (const m of this.mirrors) m.st = SHUT;
    for (const g of this.panes) {
      g.st = SHUT;
      g.crack = 0;
    }
    this.lost = [0, 0, 0, 0];
    this.dark = [0, 0, 0, 0];
    this.open = false;
  }
  rnd() {
    return hash(this.seed, 77, ++this.n);
  }
  emit(kind, o) {
    if (kind === 'latch') this.open = true;
    this.on?.(kind, o);
  }
  /** Паутина трещин на лобовом: k — сила, at — место [вбок, вверх по стеклу] */
  web(o, k, at) {
    const first = !o.crack;
    o.crack = Math.max(o.crack, Math.min(1, k));
    o.st = LOOSE;
    const i = this.crk.findIndex(q => !q);
    if (i < 0) for (const q of this.crk) q.w = Math.min(0.95, q.w + 0.08);
    else
      this.crk[i] = new Vector4(
        clamp(at ? at[0] : (this.rnd() - 0.5) * 1.1, -0.62, 0.62),
        at ? clamp(at[1], 0.03, 0.75) : 0.04 + 0.42 * this.rnd(),
        this.rnd() * 90,
        clamp(0.2 + k * 0.5, 0.22, 0.72),
      );
    this.emit('crack', { o, k: o.crack, first });
  }
  /** Насколько измят металл в точке: доля сжатия */
  strain(x, y, z) {
    const c = this.body.crush;
    c.locate(x, y, z);
    const { i0, fx, fy, fz, sy, sz } = c;
    let s = 0;
    for (let n = 0; n < 8; n++)
      s +=
        c.S[i0 + (n & 1) + (n & 2 ? sy : 0) + (n & 4 ? sz : 0)] *
        (n & 1 ? fx : 1 - fx) *
        (n & 2 ? fy : 1 - fy) *
        (n & 4 ? fz : 1 - fz);
    return s;
  }
  moved(x, y, z) {
    this.body.crush.at(x, y, z, q);
    return Math.hypot(q[0], q[1], q[2]);
  }
  drop(o, id, why) {
    o.st = OFF;
    this.hide |= 1 << id;
    this.emit('off', { id, o, why });
  }

  step(dt) {
    const b = this.body,
      R = b.R;
    this.t += dt;
    local(R, b.acc, fl);
    local(R, b.w, wl);
    local(R, b.v, vl);
    const U = -vl.z,
      al = (wl.y - this.w0.y) / dt;
    this.w0.copy(wl);
    const g = fl.length() / G;
    if (b.crush.version !== this.seen || g > 9) {
      this.seen = b.crush.version;
      this.check(g);
    }
    for (const d of this.doors) if (d?.st === LOOSE) this.door(d, dt, U, al, R);
    if (this.hood.st === LOOSE) this.lid(this.hood, dt, U, -1);
    if (this.trunk.st === LOOSE) this.lid(this.trunk, dt, U, 1);
    for (const o of this.bump) if (o.st === LOOSE) this.drag(o, dt, U);
  }

  /** Что сдалось после очередного смятия или рывка */
  check(g) {
    if (this.big) return;
    const b = this.body;
    for (const d of this.doors) {
      if (!d || d.st === OFF) continue;
      const sh = this.strain(d.hx, d.y, d.hz),
        sl = this.strain(d.lx, d.y, d.lz);
      b.crush.at(d.hx, d.y, d.hz, q);
      b.crush.at(d.lx, d.y, d.lz, p);
      const l = Math.hypot(d.lx + p[0] - d.hx - q[0], p[1] - q[1], d.lz + p[2] - d.hz - q[2]) / d.l;
      if (d.st === SHUT) {
        const out = (-fl.x * d.s) / G;
        if (l < 0.955 || sl > 0.46 || out > 17 + 14 * hash(this.seed, d.id) || g > 26 + 40 * hash(this.seed, d.id, 3)) {
          d.st = LOOSE;
          const bent = Math.max(0, 1 - l) * 1.4 + sl * 0.25;
          d.rest = clamp(0.02 + bent * (0.5 + this.rnd()), 0.02, 0.55);
          d.sag = clamp(sh * 0.1 + bent * 0.06, 0, 0.07);
          d.a = Math.max(0.03, d.rest * 0.5);
          d.da = 1.4 + 14 * Math.max(0, 1 - l) + 2.6 * this.rnd();
          this.emit('latch', { id: d.id, o: d });
        }
      }
      if (d.st === LOOSE && (sh > 0.82 || Math.hypot(q[0], q[1], q[2]) > 0.52)) this.drop(d, d.id, 'hinge');
    }
    const h = this.hood,
      t = this.trunk,
      z = b.c.L / 2;
    {
      const s = Math.max(
        this.strain(0, 0.72, -z + 0.32),
        0.7 * this.strain(0.5, 0.72, -z + 0.4),
        0.7 * this.strain(-0.5, 0.72, -z + 0.4),
      );
      if (h.st === SHUT && s > 0.24) {
        h.st = LOOSE;
        h.da = 0.6 + 2.2 * s * this.rnd();
        this.emit('latch', { id: h.id, o: h });
      }
      h.buckle = Math.max(h.buckle, sat((s - 0.15) * 1.5));
      if (h.st === LOOSE && s > 0.52 + 0.34 * hash(this.seed, 1, 8)) h.hook = 0;
    }
    {
      const s = Math.max(
        this.strain(0, 0.85, z - 0.22),
        0.7 * this.strain(0.5, 0.85, z - 0.3),
        0.7 * this.strain(-0.5, 0.85, z - 0.3),
      );
      if (t.st === SHUT && s > 0.26) {
        t.st = LOOSE;
        t.da = 1.5 + 2 * this.rnd();
        this.emit('latch', { id: t.id, o: t });
      }
      t.buckle = Math.max(t.buckle, sat((s - 0.15) * 1.5));
    }
    for (const o of this.bump) {
      if (o.st === OFF) continue;
      for (const i of [0, 1])
        if (
          o.clip[i] &&
          (this.strain(((i ? 0.78 : -0.78) * b.c.W) / 2, 0.48, o.z) > 0.42 + 0.3 * hash(this.seed, o.id, i) ||
            this.moved(((i ? 0.78 : -0.78) * b.c.W) / 2, 0.48, o.z) > 0.34)
        )
          o.clip[i] = 0;
      if (!o.clip[0] && !o.clip[1]) this.drop(o, o.id, 'clips');
      else if (!o.clip[0] || !o.clip[1]) {
        if (o.st === SHUT) {
          o.st = LOOSE;
          o.side = o.clip[0] ? 1 : -1;
          o.dt = 0.4;
          this.emit('latch', { id: o.id, o });
        }
      }
    }
    for (const l of this.lamps) {
      if (l.st === OFF) continue;
      const s = this.strain(l.x, l.y, l.z),
        m = this.moved(l.x, l.y, l.z);
      if (l.st === SHUT && (s > 0.12 || m > 0.06)) {
        l.st = LOOSE;
        this.dark[l.i] = 1;
        this.emit('lamp', { id: l.id, o: l });
      }
      if ((s > 0.34 + 0.3 * hash(this.seed, l.id) && m > 0.1) || m > 0.3 || (g > 24 && s > 0.2))
        this.drop(l, l.id, 'mount');
    }
    for (const m of this.mirrors)
      if (m.st !== OFF && (this.strain(m.x, m.y, m.z) > 0.16 || this.moved(m.x, m.y, m.z) > 0.07 || g > 34))
        this.drop(m, m.id, 'mount');
    for (const o of this.panes) this.glass(o, g);
    for (let i = 0; i < 4; i++) {
      const w = b.wheels[i];
      if (w.lost) continue;
      const m = this.moved(w.x, b.c.R, w.z);
      if (m > 0.05) {
        b.crush.at(w.x, b.c.R, w.z, q);
        w.toe = clamp(q[2] * w.side * 1.1 + q[0] * 0.5, -0.5, 0.5);
        w.camber = clamp(-q[0] * w.side * 1.6, -0.4, 0.4);
        w.egg = Math.min(0.012, m * 0.05);
        w.dz = q[2];
        w.dx = q[0];
      }
      if (m > 0.3 + 0.16 * hash(this.seed, 40, i)) {
        w.lost = true;
        this.lost[i] = 1;
        this.hide |= 1 << (PART.WHEEL + i);
        this.emit('off', { id: PART.WHEEL + i, o: w, why: 'arm' });
      }
    }
  }

  /** Стекло держится, пока рамка сохраняет размер. Закалённое осыпается сразу, лобовое идёт трещинами */
  glass(o, g) {
    if (o.st === OFF) return;
    const c = this.body.crush,
      P = o.pts;
    let s = 0;
    const D = (this.D ??= new Float32Array(24));
    for (let i = 0; i < 8; i++) {
      c.at(P[i][0], P[i][1], P[i][2], q);
      D[i * 3] = P[i][0] + q[0];
      D[i * 3 + 1] = P[i][1] + q[1];
      D[i * 3 + 2] = P[i][2] + q[2];
    }
    for (let i = 0; i < 8; i++)
      for (const k of [1, 3, 4]) {
        const j = (i + k) % 8,
          a = Math.hypot(P[i][0] - P[j][0], P[i][1] - P[j][1], P[i][2] - P[j][2]);
        if (a < 0.12) continue;
        const l = Math.hypot(D[i * 3] - D[j * 3], D[i * 3 + 1] - D[j * 3 + 1], D[i * 3 + 2] - D[j * 3 + 2]);
        s = Math.max(s, Math.abs(l / a - 1));
      }
    const r = hash(this.seed, 60, o.i);
    if (o.kind === 'front') {
      const k = sat((s - 0.006) * 9 + (g > 20 ? (g - 20) * 0.012 : 0));
      if (k > o.crack + 0.14) this.web(o, k);
      if (s > 0.13 + 0.08 * r && g > 12) this.shatter(o);
    } else if (s > 0.028 + 0.034 * r || g > 32 + 45 * r) this.shatter(o);
  }
  shatter(o) {
    if (o.st === OFF) return;
    o.st = OFF;
    this.emit('shatter', { o });
  }
  /** Удар прямо в стекло: точка в осях целого кузова и сила */
  poke(x, y, z, force) {
    for (const o of this.panes) {
      if (o.st === OFF) continue;
      const d = Math.hypot(o.c[0] - x, (o.c[1] - y) * 1.4, (o.c[2] - z) * 0.8);
      if (d < 0.62 && force > 5e3) {
        if (o.kind === 'front') {
          if (o.crack < 0.8 && this.t - (o.t || -9) > 0.25) {
            o.t = this.t;
            this.web(o, o.crack + 0.3, [x, (y - 0.95) * 1.1]);
          }
        } else this.shatter(o);
      }
    }
    for (const m of this.mirrors)
      if (
        m.st !== OFF &&
        force > 2500 &&
        Math.abs(m.z - z) < 0.75 &&
        Math.sign(x) === Math.sign(m.x) &&
        Math.abs(x) > 0.6 &&
        y > 0.45
      )
        this.drop(m, m.id, 'hit');
  }

  door(d, dt, U, al, R) {
    const c = Math.cos(d.a),
      s = Math.sin(d.a),
      tx = d.s * c,
      tz = -s,
      rx = d.hx + (d.s * s * d.l) / 2,
      rz = d.hz + (c * d.l) / 2,
      w2 = wl.y * wl.y;
    const px = -fl.x + w2 * rx - al * rz,
      pz = -fl.z + w2 * rz + al * rx,
      wind = U * s;
    let acc = (1.5 / d.l) * (px * tx + pz * tz) - 0.036 * wind * Math.abs(wind) - 0.8 * d.da;
    const rub = 1.7;
    if (Math.abs(d.da) < 0.06 && Math.abs(acc) < rub) {
      d.da = 0;
      return;
    }
    acc -= Math.sign(d.da || acc) * rub; // ограничитель и петли держат дверь там, где её оставили
    if (d.a <= d.rest && acc < 0 && Math.abs(d.da) < 0.3) {
      d.a = d.rest;
      d.da = 0;
      return;
    }
    d.da += clamp(acc, -900, 900) * dt;
    d.a += d.da * dt;
    if (d.a < d.rest) {
      d.a = d.rest;
      if (d.da < -3) {
        this.emit('slam', { id: d.id, k: sat(-d.da / 14) });
        const g = this.panes.find(q => q.part === d.id);
        if (g && d.da < -7 - 6 * this.rnd()) this.shatter(g);
      }
      d.da *= -0.3;
    }
    if (d.a > 1.18) {
      const v = d.da;
      d.a = 1.18;
      if (v * d.l > 8.5 + 5 * hash(this.seed, d.id, 9)) {
        this.drop(d, d.id, 'stop');
        return;
      }
      if (v > 3) this.emit('slam', { id: d.id, k: sat(v / 14) });
      d.da *= -0.34;
    }
    // распахнутая дверь цепляет отбойник
    const e = R.elements,
      tipX = d.hx + d.s * s * d.l,
      tipZ = d.hz + c * d.l - this.body.cz,
      X = this.body.p.x + e[0] * tipX + e[6] * tipZ;
    const S = this.body.surface;
    if (X > S.right(this.body.s, this.body.x) || X < S.left(this.body.s, this.body.x)) {
      if (Math.abs(U) > 9 && d.a > 0.35) this.drop(d, d.id, 'wall');
      else {
        d.a = Math.max(0, d.a - 3 * dt);
        d.da = Math.min(d.da, 0);
      }
    }
  }
  /** Капот (k = −1) и крышка багажника (k = 1): петля у стекла, замок у края */
  lid(h, dt, U, k) {
    const c = Math.cos(h.a),
      s = Math.sin(h.a),
      flow = -k * U;
    let acc = (1.5 / h.l) * (-fl.y * c - k * -fl.z * s * -1) - 1.6 * h.da;
    acc +=
      flow > 0
        ? 0.06 * flow * flow * (0.1 + 0.55 * Math.sin(Math.min(2 * h.a, Math.PI)) + 0.5 * h.buckle * 0.2)
        : -0.03 * flow * flow * s;
    if (k > 0) acc += 17 * (1 - sat(h.a / 1.1)); // встречный поток задирает капот, газовые упоры — крышку
    h.da += clamp(acc, -400, 400) * dt;
    h.a += h.da * dt;
    const rest = 0.1 * h.buckle;
    if (h.a < rest) {
      h.a = rest;
      if (h.da < -4) this.emit('slam', { id: h.id, k: 0.5 });
      h.da = Math.abs(h.da) < 0.3 ? 0 : -0.25 * h.da;
    }
    const top = k < 0 ? (h.hook ? 0.055 + 0.05 * h.buckle : 1.42) : 1.25;
    if (h.hook && k < 0 && h.a > top) {
      h.a = top;
      h.da *= -0.25;
      if (U > 42 && this.rnd() < dt * 0.05 * h.buckle) h.hook = 0;
      return;
    }
    if (h.a > top) {
      const v = h.da;
      h.a = top;
      if (k < 0 && v > 5)
        for (const o of this.panes)
          if (o.kind === 'front') this.web(o, o.crack + 0.35, [(this.rnd() - 0.5) * 0.5, 0.62]);
      if (v > 9 + 5 * hash(this.seed, h.id)) {
        this.drop(h, h.id, 'wind');
        return;
      }
      this.emit('slam', { id: h.id, k: sat(v / 14) });
      h.da *= -0.22;
    }
  }
  /** Бампер на одном креплении: свисает, скребёт асфальт, потом отрывается */
  drag(o, dt, U) {
    const lim = 0.17;
    o.dt +=
      (30 * (lim - o.tilt) - 5 * o.dt + (Math.abs(U) > 3 ? (hash(this.seed, 90, (this.t * 60) | 0) - 0.5) * 26 : 0)) *
      dt;
    o.tilt = clamp(o.tilt + o.dt * dt, 0, lim * 1.15);
    if (o.tilt > lim * 0.9 && Math.abs(U) > 2) {
      o.t += dt;
      this.emit('drag', { o, side: o.side, z: o.z, v: U });
      if (o.t > 0.8 + 3 * hash(this.seed, o.id, 5)) this.drop(o, o.id, 'drag');
    }
  }
}
