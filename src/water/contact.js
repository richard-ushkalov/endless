// Где вода встречается с машиной. Капля дождя, брызги из-под чужого колеса, струя с кромки моста — всё летит своим путём, и
// если путь за кадр пересёк кузов, вода на нём и остаётся: каплей (beads.js) или листом на стекле (panes.js).
import * as THREE from 'three';
import { PLACE } from '../sound/world.js';
import { PART } from '../draw/assets.js';
import { clamp, damp, sat } from '../rng.js';
import { KIND } from '../road/plan.js';
import { PANE } from './hull.js';
import { LITRE } from './splash.js';

const M = new THREE.Matrix4(),
  now = new THREE.Matrix4(),
  was = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  o = new THREE.Vector3(),
  R = Math.random;

/** Место и поворот кузова в мире: метры трассы, а не сдвиг от машины */
function body(c, m) {
  const e = c.R.elements,
    { x, y, z } = c.p,
    h = c.cy,
    l = c.cz;
  return m.set(
    e[0],
    e[3],
    e[6],
    x - e[3] * h - e[6] * l,
    e[1],
    e[4],
    e[7],
    y - e[4] * h - e[7] * l,
    e[2],
    e[5],
    e[8],
    z - e[5] * h - e[8] * l,
    0,
    0,
    0,
    1,
  );
}
/** Вектор дороги в осях машины */
function turn(R3, x, y, z, out) {
  const e = R3.elements;
  return out.set(e[0] * x + e[1] * y + e[2] * z, e[3] * x + e[4] * y + e[5] * z, e[6] * x + e[7] * y + e[8] * z);
}
/** Капля ударила по машине: звук узнает об этом и стукнет в тот же миг. Сила — от массы капли */
function tap(list, place, r, u) {
  if (list.length < 180) list.push(place, Math.min(0.9, 0.24 * (r / 0.001) ** 3), clamp(u, -1, 1));
}

export class Contact {
  constructor(kit) {
    this.kit = kit;
    this.old = new THREE.Matrix4(); // кузов в прошлом кадре
    this.known = false;
    this.say = []; // удары капель для звука
    this.slapT = -9;
    this.slapQ = 0;
    this.side = [0, 0, 0]; // сколько воды легло за кадр на левое, лобовое и правое стекло
    this.wind = { g: new THREE.Vector3(), air: new THREE.Vector3(), fall: new THREE.Vector3() };
    this.mist = 0; // водяная пыль от машин впереди: во сколько раз гуще обычного дождя. Её пишет view/spray.js
    this.load = 0; // сколько брызг только что приняло лобовое
    this.wet = 0; // всё вместе: по этому числу идут щётки
    this.chips = [];
    this.bent = -1;
    this.lost = 0;
  }
  reset() {
    this.known = false;
    this.say.length = 0;
    this.slapT = -9;
    this.slapQ = 0;
    this.side.fill(0);
    this.mist = this.load = this.wet = this.chips.length = 0;
    this.bent = -1;
    const { beads, panes, wipers } = this.kit;
    beads.reset();
    panes.reset();
    wipers.reset();
  }
  /** Путь капли за кадр в осях машины: a и b. Машина за это время тоже сдвинулась */
  path(x0, y0, s0, x1, y1, s1) {
    a.set(x0, y0, -s0).applyMatrix4(was);
    b.set(x1, y1, -s1).applyMatrix4(now);
    const l = this.kit.hull.half + 0.1;
    return !(
      Math.min(a.z, b.z) > l ||
      Math.max(a.z, b.z) < -l ||
      Math.min(a.x, b.x) > 1.05 ||
      Math.max(a.x, b.x) < -1.05
    );
  }
  /** Ось дороги сместилась на dx */
  slide(dx) {
    this.old.elements[12] += dx;
  }
  /** rain — сила дождя у машины; view: all — машину видно со всех сторон, dead — питания нет, щётки стоят */
  update(G, ds, rain, view) {
    const k = this.kit,
      c = (this.car = G.car),
      { hull, beads, panes, wipers, splash } = k,
      air = k.shared.uAir.value,
      T = k.track,
      sc = G.at,
      dt = Math.min(ds, 0.05);
    body(c, M);
    if (!this.known) this.old.copy(M);
    was.copy(this.old).invert();
    now.copy(M).invert();
    this.old.copy(M);
    this.known = true;
    const still = G.cut || ds <= 0 || view.bare;
    this.metal(G);
    this.side.fill(0);
    this.dirt = T.int('KIND', sc) === KIND.DIRT ? 0.9 : 0.34; // с грунта летит грязь, с шоссе — серая вода

    T.locate(G.eye, o);
    const land = (x, s, r) => {
      k.flow.hit(x, s, 0.0048 * (r / 0.0013) ** 2);
      const dx = x - o.x,
        dz = s - sc + o.z;
      if (dx * dx + dz * dz < 200 && T.paved?.(x, s) !== false) k.rain.splash(x, s);
    };
    splash.update(ds, {
      zero: sc,
      car: { x: c.x, s: c.s },
      vel: G.vel,
      wind: air,
      land: (x, s, m) => k.flow.drop(x, s, m),
      hit: still ? null : (x0, y0, s0, x1, y1, s1, r, litres) => this.spray(x0, y0, s0, x1, y1, s1, r, litres),
    });
    for (const p of this.chips) splash.put(...p);
    this.chips.length = 0;
    const tun = k.shared.uTun.value,
      over = k.shared.uOver.value;
    // щётки, капли и дождь считаются и на паузе: кадр всё равно рисуется
    k.rain.update(ds, {
      cam: { x: o.x, s: sc - o.z },
      car: { x: c.x, s: c.s },
      face: G.face,
      wind: air,
      vel: G.vel,
      rain,
      zero: sc,
      // в туннеле и под мостом капель нет
      roof:
        tun.x < 60 || over.y > 0.5
          ? (x, s) => {
              const d = s - sc;
              return d > tun.x && d < tun.y ? 99 : over.y > 0.5 && Math.abs(d + over.x) < 5.6 ? 6.3 : -1;
            }
          : null,
      hit: (x, y, s, r, vx, vy, vs) => {
        if (still || !this.path(x - vx * ds, y - vy * ds, s - vs * ds, x, y, s)) return false;
        const got = beads.catch(a.x, a.y, a.z, b.x, b.y, b.z, r);
        if (got === 2) {
          tap(this.say, hull.kind ? PLACE.GLASS : hull.y > 1.2 ? PLACE.ROOF : PLACE.HOOD, r, hull.x);
          if (R() < 0.5) splash.put(...this.chip(c, r));
        }
        return got !== 0;
      },
      land,
    });

    if (view.bare) return; // своей машины на дороге нет, только погода
    // брызги на лобовом и пыль от чужих колёс подгоняют щётки не хуже дождя
    this.load = Math.max(damp(this.load, 0, 1.1, dt), Math.min(1.2, this.load + this.side[1] * 0.5));
    this.wet = rain + this.mist + this.load;
    // вес и разгон в осях машины; воздух — ветер минус своя скорость; дождь летит с ветром и падает
    const w = this.wind,
      A = c.acc,
      g = Math.min(1, 80 / (Math.hypot(A.x, A.y, A.z) + 0.1)); // в ударе капли срывает, но не быстрее пули
    turn(c.R, -A.x * g, -A.y * g, -A.z * g, w.g);
    turn(c.R, air.x - c.v.x, -c.v.y, air.y - c.v.z, w.air);
    turn(c.R, air.x * 0.75 - c.v.x, -6.5 - c.v.y, air.y * 0.75 - c.v.z, w.fall);
    wipers.step(dt, this.wet, view.dead);
    beads.step(dt, {
      ...w,
      speed: w.air.length(),
      fallen: w.fall.length(),
      rain,
      mist: this.mist,
      dry: G.t > 1, // заезд идёт, а дождя нет: значит, начали под крышей
      all: view.all,
      wipers,
      drip: (x, y, z, r) => this.drip(c, x, y, z, r),
    });
    panes.step(dt, wipers, rain);
    const [l, m, q] = this.side,
      best = Math.max(l, m, q);
    if (best > 0.06) this.slap(G, best === m ? 0 : best === l ? -1 : 1, sat(best));
  }
  /** Удар дробит каплю: осколок отскакивает и летит дальше сам */
  chip(c, r) {
    const { x, y, z } = this.kit.hull;
    a.set(x, y, z).applyMatrix4(M);
    return [
      a.x + (R() - 0.5) * 0.04,
      a.y + 0.03,
      -a.z,
      c.v.x * 0.9 + (R() - 0.5) * 1.6,
      c.v.y + 0.6 + 1.4 * R(),
      -c.v.z * 0.9,
      r * (0.25 + 0.3 * R()),
      0,
      0,
      0,
    ];
  }
  /** Капля сорвалась с кромки кузова: дальше её несёт воздух */
  drip(c, x, y, z, r) {
    if (R() > 0.5) return;
    a.set(x * 1.03, y + 0.02, z).applyMatrix4(M);
    this.kit.splash.put(a.x, a.y, -a.z, c.v.x, c.v.y, -c.v.z, r * 0.6, 4190 * r ** 3 * LITRE, 0, 0);
  }
  /**
   * Брызги пересекли кузов: r — радиус капли, litres — сколько в ней воды на самом деле. Струя ложится на стекло листом,
   * на лак — горстью капель. true — в воздухе её больше нет
   */
  spray(x0, y0, s0, x1, y1, s1, r, litres) {
    if (!this.path(x0, y0, s0, x1, y1, s1)) return false;
    const { hull, beads, panes } = this.kit,
      got = hull.hit(a.x, a.y, a.z, b.x, b.y, b.z);
    if (got === -1) return b.y > 0.75; // из-под своего колеса вода выходит наружу, а в салон ей нельзя
    if (got < 2) return got === 1;
    const { c: card, u, v, kind } = hull;
    if (kind && litres > 2e-5) {
      beads.glassAt(card, u, v, kind);
      const size = Math.min(0.2, 0.75 * Math.sqrt((litres * 1e-3) / 0.00025)), // литр растекается плёнкой в четверть миллиметра
        l = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z) + 1e-6,
        door = kind === PANE.LEFT || kind === PANE.RIGHT;
      panes.sheet(
        kind,
        beads.gu,
        beads.gv,
        size,
        size,
        Math.min(1, 0.35 + litres * 900),
        this.dirt,
        door ? -(b.z - a.z) / l : (b.x - a.x) / l,
        door ? (b.y - a.y) / l : 0.6,
      );
      this.side[kind === PANE.LEFT ? 0 : kind === PANE.RIGHT ? 2 : 1] += litres * 60;
    }
    const n = 1 + Math.min(3, Math.floor(litres * 2500));
    for (let i = 0; i < n; i++) {
      const f = 6.2832 * R(),
        q = i ? 0.01 + 0.03 * R() : 0;
      beads.add(card, u + Math.cos(f) * q, v + Math.sin(f) * q, Math.min(0.005, r * 1.6 * (0.7 + 0.6 * R())));
    }
    tap(this.say, kind ? PLACE.GLASS : PLACE.HOOD, Math.max(0.0008, r), hull.x);
    if (this.chips.length < 60 && R() < 0.4) this.chips.push(this.chip(this.car, r));
    return true;
  }
  /** Комья одной волны бьют чередой: слышно один удар, а не дробь */
  slap(G, side, q) {
    if (Math.abs(G.t - this.slapT) < 0.16 && q < this.slapQ * 1.6) return;
    this.slapT = G.t;
    this.slapQ = q;
    G.emit('splash', side, q);
  }
  /** Вмятины сдвигают капли вместе с металлом, с оторванных деталей они слетают */
  metal(G) {
    const { beads, hull } = this.kit,
      c = G.car,
      f = G.fit;
    let lost = f.hide & ~((1 << PART.WFL) | (1 << PART.WFR) | (1 << PART.WRL) | (1 << PART.WRR)),
      out = 0;
    for (const g of f.panes)
      if (g.st === 2)
        out |=
          1 << (g.kind === 'front' ? PANE.FRONT : g.kind === 'rear' ? PANE.REAR : g.c[0] < 0 ? PANE.LEFT : PANE.RIGHT);
    if (f.hood?.st) lost |= 1 << PART.HOOD;
    if (f.trunk?.st) lost |= 1 << PART.TRUNK;
    for (const d of f.doors) if (d?.st) lost |= 1 << (PART.DOOR + d.i);
    const key = c.crush.depth ? (c.crush.version ?? c.crush.depth) : 0,
      mask = lost + out * 2 ** 32;
    if (key === this.bent && mask === this.lost) return;
    this.bent = key;
    this.lost = mask;
    hull.lost = lost;
    hull.out = out;
    beads.bend = c.crush.depth
      ? (A, k) => {
          c.crush.at(A[k], A[k + 1], A[k + 2], OUT);
          A[k] += OUT[0];
          A[k + 1] += OUT[1];
          A[k + 2] += OUT[2];
        }
      : null;
    beads.reseat();
  }
}
const OUT = new Float32Array(3);
