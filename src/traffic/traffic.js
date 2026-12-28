// Поток: кто и где появляется и что с ним происходит. Как водители едут — в flow.js. Задетая машина на время
// становится настоящим телом с подвеской и шинами; если водитель её поймал — возвращается в поток.
import { CarView, TYPES } from './fleet.js';
import { Flow, KM } from './flow.js';
import { Cross } from './cross.js';
import { Kerb } from './kerb.js';
import { Rng, clamp, hash, lerp, smooth } from '../rng.js';
import { Vehicle } from '../sim/vehicle.js';
import { Fittings } from '../sim/fittings.js';
import { Ride } from '../sim/ride.js';
import { chassis } from '../sim/specs.js';
import { Victim } from './victim.js';
import { Apart } from './apart.js';

const VL = [112, 100, 89, 80]; // км/ч по рядам слева направо
const WAY = 28, // машин в своём потоке; остальные — встречные, поперечные и стоящие
  CREWS = 8, // машин полиции: погоня и заслон разом
  KERB = 13; // настоящих машин у тротуара рядом с игроком
/** Кто ездит по каким дорогам: доли в процентах */
const MIX = {
  hw: { sedan: 26, hatch: 18, suv: 20, old: 11, van: 10, truck: 10, bus: 5 },
  avenue: { sedan: 40, hatch: 20, suv: 20, old: 5, van: 8, bus: 7 },
  touge: { sedan: 34, hatch: 26, suv: 18, old: 14, van: 8 },
  field: { old: 60, suv: 25, van: 15 },
};
MIX.bridge = MIX.fork = MIX.ramp = MIX.hw;
MIX.grove = MIX.alley = MIX.touge;
/** Насколько гуще или реже поток на участке: рядов меньше — машин меньше */
const DENSE = { hw: 1, fork: 1, bridge: 1, avenue: 0.85, ramp: 0.5, touge: 0.2, field: 0.07, grove: 0.2, alley: 0.2 };
const still = {
  v: 0,
  a: 0,
  yaw: 0,
  w: 0,
  bl: 0,
  brk: 0,
  haz: 0,
  body: null,
  min: 9,
  lane: 9,
  tl: 9,
  dir: 1,
};

const ASIDE = { onc: 1, cross: 1 }; // своя полоса им не нужна
/** Скорость машины носом вперёд */
const nose = c => (c.state === 'parked' ? 0 : c.state === 'cross' ? c.vn : c.v * c.dir);

export class Traffic {
  constructor(kit, seed, side = 9) {
    this.kit = kit;
    this.road = kit.track;
    this.flow = new Flow(this);
    this.cars = [];
    this.spec = {};
    for (let i = 0; i < WAY + side; i++) this.cars.push(this.make(i));
    this.parked = this.make(200);
    this.ghost = this.make(201);
    this.guard = this.make(202); // экипаж у разбитой машины рекорда
    this.work = this.make(203);
    this.kerb = Array.from({ length: KERB }, (_, i) => this.make(210 + i));
    this.others = [this.parked, this.ghost, this.guard, this.work, ...this.kerb];
    this.units = Array.from({ length: CREWS }, (_, i) => this.make(230 + i));
    this.duel = this.make(240); // соперник из таблицы рекордов
    this.movers = [...this.cars, ...this.units, this.duel]; // все, кого надо видеть на дороге
    this.all = [...this.movers, ...this.others];
    this.side = side;
    this.block = null; // ремонт: закрытый ряд
    this.gate = null; // полиция держит поток: где встать и какой ряд оставить пустым
    this.cross = new Cross(this);
    this.rows = new Kerb(this, kit);
    this.apart = new Apart(this, kit.side);
    this.reset(seed);
  }
  make(i) {
    return {
      i,
      view: new CarView(this.kit),
      ride: new Ride(),
      mind: new Victim(),
      at: { R: { elements: new Array(9) }, p: { x: 0, y: 0, z: 0 }, cy: 0, cz: 0 },
      state: 'off', // drive — едет сам, onc — за отбойником навстречу, cross — поперёк проспекта, parked — стоит, loose — ведёт физика
      body: null,
      fit: null,
      dir: 1, // −1 — едет навстречу
      x: 0,
      s: 0,
      y: 0,
      yaw: 0,
      v: 0, // вдоль дороги: у встречных меньше нуля
      a: 0,
      W: 1.8,
      L: 4.6,
      H: 1.4,
      w: 0,
      bl: 0,
    };
  }
  chassis(type) {
    return (this.spec[type] ??= chassis(type, this.kit.models[type].meta));
  }
  setType(c, type, seed) {
    c.view.setType(type, seed);
    const v = c.view,
      T = TYPES[type];
    c.type = type;
    c.big = !!T.big;
    c.L = v.L;
    c.W = v.W;
    c.H = v.H;
    c.body = null;
    c.fit = null;
    c.hurt = false;
    c.dark = 0;
    c.run = c.halts = 0; // какой перекрёсток проскакивает и перед каким встаёт
    c.shun = false;
    c.y = 0;
    c.dim = 1;
    v.mesh.visible = true;
    const p = this.chassis(type);
    c.ride.reset(p);
    c.at.cy = p.h;
    c.at.cz = p.cz;
  }
  hide(c) {
    c.state = 'off';
    c.far = false;
    c.view.mesh.visible = false;
    c.body = c.fit = null;
  }
  reset(seed) {
    this.face = 1; // −1 — игрок едет против потока: машины появляются с той стороны, куда он смотрит
    this.seed = seed;
    this.r = new Rng(seed * 7 + 3);
    this.n = 0;
    this.t = 0;
    this.half = false;
    this.chk = 0;
    this.nextPark = 1500 + 900 * hash(seed, 5);
    this.block = this.gate = null;
    for (const c of this.all) this.hide(c);
    this.flow.reset();
    this.cross.reset();
    this.rows.reset();
  }
  /** Ось дороги сместилась на dx метров, номера рядов — на n */
  slide(c, dx, n) {
    c.x += dx;
    if (c.x0 !== undefined) c.x0 += dx;
    if (c.body) c.body.p.x += dx;
    if (c.lane < 9) {
      c.lane += n;
      c.tl += n;
    }
  }
  /** Дорога другая: перекрёстки, стоянки и ремонт у неё свои */
  settle() {
    this.gate = this.block = null;
    this.flow.reset();
    this.cross.reset();
    this.rows.reset();
  }
  /** Настойчивость водителей: растёт с пройденным путём */
  get zeal() {
    return this.z || 0;
  }

  // ---------- кто и где появляется
  pickType(lane, s) {
    const mix = MIX[this.road.on(s).type];
    let k = this.r.next() * 100;
    for (const t in mix)
      if ((k -= mix[t]) < 0) {
        if (TYPES[t].big && lane < 2) return this.r.next() < 0.7 ? 'suv' : 'van';
        return t;
      }
    return 'sedan';
  }
  spawn(c, s, lane, dir = 1) {
    const r = this.r,
      road = this.road,
      type = this.pickType(lane, s);
    this.setType(c, type, r.int(1e9));
    const T = TYPES[type],
      off = r.range(-0.28, 0.28) * Math.min(1, road.val('LW', s) / 3.6),
      v = (VL[clamp(lane, 0, 3)] + r.range(T.v[0], T.v[1]) + r.range(-5, 5)) * KM;
    Object.assign(c, {
      dir,
      lane,
      tl: lane,
      k: 1,
      off,
      x: road.laneX(lane, s) + off,
      s,
      v0: v,
      v: v * road.val('PACE', s) * dir,
      a: 0,
      yaw: dir > 0 ? 0 : Math.PI,
      w: 0,
      state: 'drive',
      bl: 0,
      blT: 0,
      next: r.range(1.5, 7),
      bold: r.next(),
      seen: false,
      min: 9,
      slow: 0,
      fl: 0,
      haz: 0,
      brk: 0,
      mad: 0,
      hl: 0,
      exit: 0, // у развилки: 1 — ему на съезд, −1 — прямо
      look: 0, // через сколько секунд снова посмотреть на повороты и на конец ряда
      scan: 0,
      vb: 99,
      pace: 1,
      end: s + 1e4 * dir,
      end2: s + 1e4 * dir,
      id: ++this.n,
      wob: r.next() * 100,
    });
    c.x += this.sway(c); // иначе первый же шаг сдвинет её рывком, и длинную фуру на миг развернёт поперёк
  }
  free(s, lane, gap) {
    for (const c of this.movers)
      if (c.state !== 'off' && Math.abs(c.s - s) < gap + c.L / 2 && (c.lane === lane || c.tl === lane)) return false;
    return true;
  }
  /** Место на обочине, где можно поставить машину у метра s, или null */
  shoulder(s) {
    const T = this.road,
      type = T.on(s).type;
    if (type === 'field' || type === 'touge' || T.tunnelAt(s) || this.block) return null;
    if (type === 'avenue' || type === 'fork' || type === 'ramp') return null;
    const w = T.nextWork(s - 60);
    if (w && s > w[0] - 260 && s < w[1] + 30) return null;
    if (T.sideR(s) - T.val('ER', s) < 2.3) return null;
    const p = this.parked;
    if (p.state !== 'off' && Math.abs(p.s - s) < 40) return null;
    return T.sideR(s) - 1.35;
  }
  density(d) {
    return clamp(17 + d / 800, 17, WAY);
  }
  /** Сколько метров дороги приходится в месте s на одну машину. Перед узким участком поток редеет заранее */
  space(s, N) {
    const q = this.road.on(s),
      next = DENSE[this.road.on(q.s1 + 1).type],
      own = DENSE[q.type];
    return 730 / (N * (next < own ? lerp(own, next, smooth(1000, 200, q.s1 - s)) : own));
  }
  /** Есть ли вокруг s место ещё для одной машины */
  scarce(s, N, dir) {
    const near = 1.5 * this.space(s, N);
    let have = 0;
    for (const c of this.cars)
      if (c.state !== 'off' && !ASIDE[c.state] && c.dir === dir && Math.abs(c.s - s) < near) have++;
    return have < 3;
  }
  /** Держим нужное число машин впереди и немного сзади */
  fill(p, first) {
    const r = this.r,
      road = this.road,
      F = this.face,
      N = this.density(p.s);
    let live = 0;
    for (const c of this.cars) {
      if (c.state === 'off') continue;
      const d = (c.s - p.s) * F;
      if (c.state === 'onc' ? d < -150 || d > 640 : d < -110 || d > 620) this.hide(c);
      else if (!ASIDE[c.state] && c.dir > 0) live++;
    }
    const W = road.nextWork(p.s),
      shut = (L, s) => (W && L === W[2] && s > W[0] - 260 && s < W[1] + 25) || road.lane(L, s + 230) !== 1;
    if (W && this.nextPark > W[0] - 60 && this.nextPark < W[1] + 30) this.nextPark = W[1] + 140;
    for (const c of this.cars) {
      if (live >= Math.round(N)) break;
      if (c.state !== 'off') continue;
      const s =
          p.s + (first ? 42 + r.next() * 440 : p.vS < 24 && F > 0 && r.next() < 0.5 ? -95 : (430 + r.next() * 130) * F),
        lanes = road.lanes(s),
        lane = lanes[r.int(lanes.length)];
      if (this.gate && s > this.gate.s - 60 && s < this.gate.s + 200) continue; // дорога перекрыта
      if (!shut(lane, s) && this.free(s, lane, first ? 20 : 17) && Math.abs(s - p.s) >= 30 && this.scarce(s, N, 1)) {
        this.spawn(c, s, lane);
        live++;
      }
    }
    this.against(p, first);
    this.stands(p);
  }
  /** Встречные: за отбойником — просто едут мимо, на серпантине — в соседнем ряду, до них можно дотронуться */
  against(p, first) {
    const r = this.r,
      road = this.road;
    let n = 0;
    for (const c of this.cars) {
      if (c.state === 'off' || c.dir > 0) continue;
      n++;
      if (c.state === 'drive' && c.v > -1) n = this.side; // уже ждут, пока освободится узкое место
    }
    for (const c of this.cars) {
      if (n >= this.side) break;
      if (c.state !== 'off') continue;
      n++;
      const off = first ? -80 + r.next() * 620 : 470 + r.next() * 160,
        s = p.s + off * this.face;
      const L = [0, 1, 2, 3].find(i => road.lane(i, s) < 0);
      if (L !== undefined) {
        // встреча должна случиться уже на серпантине, а не на въезде
        if (road.on(s).s0 + 130 < p.s + 0.6 * off && this.face > 0 && this.free(s, L, 34) && this.scarce(s, WAY, -1))
          this.spawn(c, s, L, -1);
        continue;
      }
      // на съезде встречные едут по главной дороге, пока она рядом
      const far = this.apart.side.turned && s > this.apart.nose;
      if (far ? s > this.apart.nose + 380 : !road.on(s).shape.opp || road.val('OX', s) < -30) continue;
      const k = r.int(4);
      if (this.cars.some(o => o.state === 'onc' && o.k === k && Math.abs(o.s - s) < 26)) continue;
      this.setType(c, this.pickType(k > 1 ? 1 : 3, s), r.int(1e9));
      Object.assign(c, still, {
        k,
        off: r.range(-0.3, 0.3),
        s,
        v: -(VL[3 - k] - 4 + r.range(-6, 8)) * KM,
        dir: -1,
        state: 'onc',
        yaw: Math.PI,
      });
      if (far) {
        this.apart.oncoming(c);
        this.apart.place(c);
      } else this.pass(c, 0);
    }
  }
  /** Машина за отбойником: место на встречном полотне */
  pass(c, dt) {
    const x = c.x;
    c.s += c.v * dt;
    c.x = this.road.val('OX', c.s) - 3.2 - c.k * 3.6 + c.off;
    if (dt) c.yaw = Math.atan2((c.x - x) / dt, c.v);
  }
  /** Сломавшийся на обочине */
  stands(p) {
    const r = this.r,
      road = this.road,
      q = this.parked;
    if (q.state !== 'off' && (q.s < p.s - 110 || q.s > p.s + 700)) {
      this.hide(q);
      this.nextPark = p.s + 900 + r.next() * 1700;
    }
    if (q.state === 'off' && p.s + 520 > this.nextPark) {
      const s = this.nextPark < p.s + 200 ? p.s + 520 : this.nextPark;
      if (road.tunnelAt(s) || !road.plain(s, s, 60)) this.nextPark = s + 200;
      else {
        this.setType(q, r.pick(['hatch', 'sedan', 'old', 'van', 'suv']), r.int(1e9));
        Object.assign(q, still, { s, x: road.sideR(s) - 1.33, yaw: 0.03, state: 'parked', seen: false, haz: 1 });
      }
    }
  }

  // ---------- езда. p — своя машина, ctl: { flash, horn, mad }
  step(dt, p, ctl) {
    this.t += dt;
    this.fill(p, false);
    this.cross.step(dt, p);
    this.rows.step(p);
    for (const c of this.cars) {
      if (c.state === 'drive' && this.apart.passed(c)) this.apart.leave(c);
      if (c.state === 'drive') this.flow.drive(c, dt, p, ctl);
      else if (c.state === 'onc') c.far ? this.apart.drive(c, dt) : this.pass(c, dt);
      else if (c.state === 'cross') this.cross.drive(c, dt, p, ctl);
    }
    if ((this.half = !this.half)) this.rock(dt * 2, p.s);
    if (ctl.flash || ctl.horn) this.flow.ask(p);
    if ((this.chk -= dt) < 0) {
      this.chk = 0.4;
      this.flow.gapInWall(p);
    }
  }
  sway(c) {
    return 0.1 * Math.sin(this.t * 0.43 + c.wob) + 0.05 * Math.sin(this.t * 1.1 + c.wob * 3);
  }

  // ---------- авария
  /** Машину задели: дальше её ведёт физика */
  loose(c) {
    if (c.state === 'loose') return c.body;
    const spec = this.chassis(c.type);
    if (!c.body) {
      c.body = new Vehicle(spec, 8);
      c.fit = new Fittings(c.body, this.kit.models[c.type].meta);
      c.fit.reset(c.id * 31 + c.i);
      c.fit.on = (kind, o) => this.kit.hurt?.(c, kind, o);
    }
    const b = c.body,
      y = c.y;
    b.surface = this.kit.surface;
    if (y < -0.5) b.surface = Object.assign(Object.create(b.surface), { height: () => y, right: () => 1e6 });
    b.water = this.kit.pud;
    b.adopt(c.x, c.s, c.yaw, nose(c), c.ride, 0, true);
    b.r = 0;
    b.owner = c;
    c.mind.reset(hash(c.i, this.n, 3));
    if (c.state === 'parked' && !c.unit) {
      c.mind.mode = 2;
      b.ctl.hand = 1;
      if (c.dark) c.haz = 1; // сигнализация
    } else if (c.state === 'cross') c.mind.mode = 1; // водитель стоит на тормозе: возвращаться ему некуда
    c.was = c.state;
    c.state = 'loose';
    c.bl = 0;
    c.k = 1;
    if (!this.road.lane(c.lane, c.s)) c.lane = c.tl = this.road.nearest(c.x, c.s);
    return b;
  }
  /** Водители задетых машин: до общего шага физики */
  minds(dt) {
    for (const c of this.all) {
      if (c.state !== 'loose') continue;
      const b = c.body;
      if (c.unit && !c.mind.out) continue; // за рулём полиция
      if (b.asleep) {
        c.brk = 0;
        if (!c.mind.rested(dt) || c.was !== 'drive') continue;
        b.still = 0;
      }
      const s = b.s,
        x = this.road.laneX(c.lane, s) + clamp(c.off || 0, -0.3, 0.3),
        back = c.mind.step(dt, b, x, Math.min((c.v0 || 0) * (c.pace || 1), 25), this.road.curv(s), c.dir);
      c.brk = b.ctl.brake > 0.3 ? 1 : 0;
      if (c.mind.mode && !c.haz && c.mind.t > 1.2) c.haz = 1;
      if (back && c.was === 'drive' && !c.fit.open) this.resume(c);
    }
  }
  /** Место задетой машины знает физика; поток и счёт смотрят на x, s и v */
  follow() {
    for (const c of this.all)
      if (c.state === 'loose') {
        const b = c.body;
        c.x = b.x;
        c.s = b.s;
        c.v = b.vS;
      }
  }
  /** Поймал машину: снова едет сам, но медленнее и с аварийкой */
  resume(c) {
    const b = c.body,
      e = b.R.elements,
      R = c.ride;
    Object.assign(c, {
      state: 'drive',
      x: b.x,
      s: b.s,
      v: Math.max(1, b.vx) * c.dir,
      a: 0,
      yaw: b.psi,
      k: 1,
      bl: 0,
      tl: c.lane,
      hurt: true,
      haz: 1,
      hazT: 6 + 6 * c.bold,
      v0: Math.min(c.v0, 82 * KM),
      next: 6,
    });
    c.off = c.x - this.road.laneX(c.lane, c.s) - this.sway(c);
    R.reset();
    R.y = b.p.y - b.cy;
    R.pitch = Math.asin(clamp(-e[7], -1, 1));
    R.roll = Math.asin(clamp(e[1], -1, 1));
    R.spin = b.wheels[0].spin;
  }

  /** Кузова на пружинах, 60 раз в секунду. Это физика, а не картинка: при касании машина переходит в полный расчёт с тем
   *  креном, который у неё был */
  rock(dt, s) {
    for (const c of this.all) {
      if (c.state === 'off' || c.state === 'loose') continue;
      const own = c.state === 'drive' || c.state === 'cross',
        lies = c.state === 'cross',
        f = nose(c),
        turn = lies ? 0 : c.dir * this.road.curv(c.s) * f * f,
        rough = own && Math.abs(c.s - s) < 170;
      c.ride.step(dt, this.kit.surface, c.x, c.s, c.yaw, f, own ? c.a : 0, turn, rough, lies ? 0 : c.x);
    }
  }

  // ---------- внешний вид. sc — путь камеры
  draw(sc, dt) {
    this.rows.draw(sc);
    const blink = Math.sin(this.t * 9.4) > 0 ? 1 : 0;
    for (const c of this.all) {
      if (c.state === 'off' || !c.view.mesh.visible) continue;
      const v = c.view,
        u = v.u;
      let head = c.dark ? 0 : 1,
        tail = head;
      if (c.state === 'loose') {
        const b = c.body;
        v.pose(b, sc);
        v.wheels(b);
        v.damage(b, c.fit);
        u.uSpeed.value = b.vS;
        head *= c.dim;
        tail = head > 0.5 ? 1 : 0;
      } else {
        const R = c.ride,
          A = c.at,
          e = A.R.elements,
          f = nose(c);
        R.matrix(c.yaw, e);
        A.p.x = c.x + e[6] * A.cz;
        A.p.y = A.cy + R.y + c.y;
        A.p.z = -c.s + e[8] * A.cz;
        v.pose(A, sc);
        const rel = c.dir > 0 ? c.yaw : Math.atan2(-Math.sin(c.yaw), -Math.cos(c.yaw)),
          bend = Math.atan(this.road.curv(c.s) * c.dir * c.L * 0.6),
          st = c.state === 'drive' ? clamp(rel * 0.8 + bend, -0.6, 0.6) : 0;
        for (let i = 0; i < 4; i++) v.wheel(i, R.comp[i], i < 2 ? st : 0, 0, R.spin);
        u.uSpinV.value = Math.min(1, Math.abs(f) / 14);
        u.uSpeed.value = c.v;
        if (c.hurt) v.damage(c.body, c.fit);
      }
      const h = c.haz && c.dim > 0.3 ? blink : 0;
      v.lights(
        tail,
        c.brk || 0,
        c.bl < 0 ? blink : h,
        c.bl > 0 ? blink : h,
        head,
        c.hl > 0 && Math.sin(this.t * 26) > -0.2 ? 1 : 0,
      );
      v.weather(dt, this.kit.shared.uAir.value.w);
    }
  }
}
export { spanX, spanS } from './flow.js';
