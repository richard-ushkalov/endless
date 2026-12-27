// Кто и где оставляет следы: скользящие колёса — резину и дым, катящиеся по воде — колею, на грунте — борозды.
import { sat } from '../rng.js';
import { KIND } from '../road/plan.js';

const STEP = 0.7, // м: длина отрезка следа от скольжения
  ROLL = 2.6, // м: отрезок мокрой колеи
  R = Math.random;

/** Состояние следа одного колеса */
const lane = () => ({ i: -1, x: 0, s: 0, kind: -1, id: 0 });

export class Tracks {
  constructor(kit) {
    this.kit = kit;
    this.m = kit.marks;
    this.own = [0, 1, 2, 3].map(lane);
    this.cars = new WeakMap();
    this.now = 0;
  }
  reset(G) {
    this.now = 0;
    this.m.reset(G.car.s);
    for (const l of this.own) l.i = -1;
    this.cars = new WeakMap();
  }
  /** Ось дороги сместилась: следы переезжают вместе с нами, у чужих машин начинаются заново */
  slide(dx) {
    this.m.slide(dx);
    for (const l of this.own) l.x += dx;
    this.cars = new WeakMap();
  }
  draw(G, ds) {
    const sc = G.car.s,
      dry = 1 - G.rain * (1 - this.kit.track.tunNear(0)) * (1 - G.und);
    this.now += ds;
    if (ds > 0) {
      this.body(G, G.car, this.own, dry, ds, 1);
      for (const o of G.tr.all) {
        if (o.state === 'off') continue;
        const d = o.s - sc;
        if (d > 95 || d < -45) {
          this.cars.delete(o);
          continue;
        }
        let l = this.cars.get(o);
        if (!l) this.cars.set(o, (l = [0, 1, 2, 3].map(lane)));
        if (o.state === 'loose' || o.body?.live) this.body(G, o.body, l, dry, ds, 0.7);
        else if (o.state !== 'parked' && dry < 0.7 && o.v > 4) this.roll(o, l, 1 - dry);
      }
    }
    this.m.draw(sc, this.now);
  }

  /** Машина с настоящими колёсами: своя, задетая, полицейская */
  body(G, b, L, dry, ds, k) {
    const c = b.c;
    for (const w of b.wheels) {
      const l = L[w.i];
      if (w.lost || w.load < 150) {
        l.i = -1;
        continue;
      }
      const x = b.p.x + w.rx,
        s = -(b.p.z + w.rz),
        land = this.kit.track.verge(x, s) > 0,
        y = land ? b.surface.height(x, s) : 0,
        soft = land || this.kit.track.int('KIND', s) === KIND.DIRT || w.ground < 0.72,
        v = Math.abs(w.vx),
        sl = sat((w.slide - (w.abs ? 1.6 : 1.1)) / 3.4) * sat(w.load / (0.55 * c.load0));
      if (soft && (v > 2 || sl > 0)) this.put(l, x, s, 0.1 * (c.big ? 1.8 : 1), 0.35 + 0.65 * sl, 2, 60, STEP, y);
      else if (sl > 0.05)
        this.put(l, x, s, 0.098 * (c.big ? 1.8 : 1), Math.sqrt(sl) * (0.78 + 0.22 * dry), 0, 30 + 60 * dry, STEP);
      else if (dry < 0.7 && v > 4) this.put(l, x, s, 0.1, (1 - dry) * 0.9, 1, 1.5, ROLL);
      else l.i = -1;
      if (sl > 0.25) this.smoke(G, b, w, x, s, sl, dry, soft, ds, k);
    }
  }
  /** Машина потока: только колея за двумя сторонами */
  roll(o, L, wet) {
    const t = o.W * 0.42,
      back = o.L * 0.33 * Math.sign(Math.cos(o.yaw) || 1);
    for (let j = 0; j < 2; j++)
      this.put(
        L[j],
        o.x + (j ? t : -t) - back * Math.sin(o.yaw),
        o.s - back,
        o.big ? 0.24 : 0.1,
        wet * 0.85,
        1,
        1.4,
        ROLL,
      );
  }
  put(l, x, s, half, k, kind, life, step, y = 0) {
    const m = this.m;
    if (l.i < 0 || l.kind !== kind || Math.abs(s - l.s) + Math.abs(x - l.x) > step * 6 + 3) {
      l.i = m.add(x, s, half, k * 0.2, kind, life, this.now, y);
      l.x = x;
      l.s = s;
      l.kind = kind;
      return;
    }
    m.pull(l.i, x, s, k, y);
    if (Math.hypot(x - l.x, s - l.s) >= step) {
      l.i = m.add(x, s, half, k, kind, life, this.now, y);
      l.x = x;
      l.s = s;
    }
  }
  /** Дым из-под скользящего колеса: на сухом густой и белый, на мокром — водяная пыль, на грунте — земля */
  smoke(G, b, w, x, s, sl, dry, soft, ds, k) {
    const F = this.kit.fx,
      d = Math.abs(s - G.car.s);
    if (d > 70) return;
    for (let q = ds * (soft ? 26 : 16 + 26 * dry) * sl * k + R(); q >= 1; q--)
      F.add({
        x: x + (R() - 0.5) * 0.2,
        y: 0.08 + 0.12 * R(),
        z: -(s + (R() - 0.5) * 0.3),
        vx: b.v.x * 0.28 + (R() - 0.5) * 1.4,
        vy: 0.5 + 0.9 * R(),
        vz: b.v.z * (0.22 + 0.2 * R()),
        size: 0.18 + 0.1 * R(),
        grow: 1.5 + 1.1 * R(),
        life: (soft ? 0.7 : 0.8 + 1.5 * dry) * (0.7 + 0.6 * R()),
        a: (soft ? 0.12 : 0.07 + 0.16 * dry) * sl,
        vr: (R() - 0.5) * 1.6,
        drag: 1.7,
        grav: soft ? 1.5 : -0.25,
      });
  }
}
