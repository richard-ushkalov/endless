// Поток: держит дистанцию (модель IDM), мигает поворотником и перестраивается. Задетая машина на время
// становится настоящим телом с подвеской и шинами; если водитель её поймал — возвращается в поток.
import { CarView, TYPES } from './fleet.js';
import { LANES } from '../road/plan.js';
import { Rng, clamp, sat, lerp, hash } from '../rng.js';
import { Vehicle } from '../sim/vehicle.js';
import { Fittings } from '../sim/fittings.js';
import { Ride } from '../sim/ride.js';
import { chassis } from '../sim/specs.js';
import { Victim } from './victim.js';

const KM = 1 / 3.6,
  VL = [112, 100, 89, 80]; // км/ч слева направо
const MIX = [
  ['sedan', 26],
  ['hatch', 18],
  ['suv', 20],
  ['old', 11],
  ['van', 10],
  ['truck', 10],
  ['bus', 5],
];
const still = { v: 0, a: 0, yaw: 0, w: 0, bl: 0, brk: 0, haz: 0, body: null, min: 9, lane: 9, tl: 9 };

export class Traffic {
  constructor(kit, seed, n = 28, on = 9) {
    this.kit = kit;
    this.cars = [];
    this.onc = [];
    this.spec = {};
    for (let i = 0; i < n; i++) this.cars.push(this.make(i));
    for (let i = 0; i < on; i++) this.onc.push(this.make(100 + i));
    this.parked = this.make(200);
    this.ghost = this.make(201);
    this.police = this.make(202);
    this.work = this.make(203);
    this.others = [this.parked, this.ghost, this.police, this.work];
    this.all = [...this.cars, ...this.onc, ...this.others];
    this.block = null;
    this.reset(seed);
  }
  make(i) {
    return {
      i,
      view: new CarView(this.kit),
      ride: new Ride(),
      mind: new Victim(),
      at: { R: { elements: new Array(9) }, p: { x: 0, y: 0, z: 0 }, cy: 0, cz: 0 },
      state: 'off',
      body: null,
      fit: null,
      x: 0,
      s: 0,
      y: 0,
      yaw: 0,
      v: 0,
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
    c.view.mesh.visible = false;
    c.body = c.fit = null;
  }
  reset(seed) {
    this.seed = seed;
    this.r = new Rng(seed * 7 + 3);
    this.n = 0;
    this.t = 0;
    this.chk = 0;
    this.nextPark = 1500 + 900 * hash(seed, 5);
    this.block = null;
    for (const c of this.all) this.hide(c);
  }

  // ---------- кто и где появляется
  pickType(lane) {
    let k = this.r.next() * 100;
    for (const [t, w] of MIX) {
      if ((k -= w) < 0) {
        if (TYPES[t].big && lane < 2) return this.r.next() < 0.7 ? 'suv' : 'van';
        return t;
      }
    }
    return 'sedan';
  }
  spawn(c, s, lane) {
    const r = this.r,
      type = this.pickType(lane);
    this.setType(c, type, r.int(1e9));
    const T = TYPES[type],
      x = LANES[lane] + r.range(-0.28, 0.28),
      v = (VL[lane] + r.range(T.v[0], T.v[1]) + r.range(-5, 5)) * KM;
    Object.assign(c, {
      lane,
      tl: lane,
      k: 1,
      x,
      off: x - LANES[lane],
      s,
      v0: v,
      v,
      a: 0,
      yaw: 0,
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
      cop: 0,
      id: ++this.n,
      wob: r.next() * 100,
    });
  }
  free(s, lane, gap) {
    for (const c of this.cars)
      if (c.state !== 'off' && Math.abs(c.s - s) < gap + c.L / 2 && (c.lane === lane || c.tl === lane)) return false;
    return true;
  }
  density(d) {
    return clamp(17 + d / 800, 17, this.cars.length);
  }
  /** Держим нужное число машин впереди и немного сзади */
  fill(p, first) {
    const r = this.r,
      T = this.kit.track,
      N = Math.round(this.density(p.s));
    let live = 0;
    for (const c of this.cars) {
      if (c.state === 'off') continue;
      const d = c.s - p.s;
      if (d < (c.cop === 2 ? -480 : -110) || d > 620) this.hide(c);
      else live++;
    }
    const Z = T.nextWork(p.s),
      shut = (L, s) => Z && L === Z[2] && s > Z[0] - 260 && s < Z[1] + 25;
    if (Z && this.nextPark > Z[0] - 60 && this.nextPark < Z[1] + 30) this.nextPark = Z[1] + 140;
    for (const c of this.cars) {
      if (live >= N) break;
      if (c.state !== 'off') continue;
      const lane = r.int(4),
        s = first ? p.s + 42 + r.next() * 440 : p.vS < 24 && r.next() < 0.5 ? p.s - 95 : p.s + 430 + r.next() * 130;
      if (!shut(lane, s) && this.free(s, lane, first ? 20 : 17) && !(Math.abs(s - p.s) < 30)) {
        this.spawn(c, s, lane);
        live++;
      }
    }
    for (const c of this.onc) {
      // встречная сторона
      const d = c.s - p.s;
      if (c.state !== 'off' && d > -150 && d < 640) continue;
      const k = r.int(4),
        s = first ? p.s - 80 + r.next() * 620 : p.s + 470 + r.next() * 160;
      if (this.onc.some(o => o !== c && o.state !== 'off' && o.k === k && Math.abs(o.s - s) < 26)) continue;
      this.setType(c, this.pickType(k > 1 ? 1 : 3), r.int(1e9));
      Object.assign(c, {
        k,
        x: -12.5 - k * 3.6 + r.range(-0.3, 0.3),
        s,
        v: -(VL[3 - k] - 4 + r.range(-6, 8)) * KM,
        state: 'onc',
        yaw: Math.PI,
        a: 0,
      });
    }
    // сломавшийся на обочине или клиент у колонки
    const q = this.parked;
    if (q.state !== 'off' && (q.s < p.s - 110 || q.s > p.s + 700)) {
      this.hide(q);
      this.nextPark = p.s + 900 + r.next() * 1700;
    }
    if (q.state === 'off' && p.s + 520 > this.nextPark && !T.tunnelAt(this.nextPark) && !T.nearGas(p.s + 420, 460)) {
      this.setType(q, r.pick(['hatch', 'sedan', 'old', 'van', 'suv']), r.int(1e9));
      Object.assign(q, still, {
        s: this.nextPark < p.s + 200 ? p.s + 520 : this.nextPark,
        x: 8.72,
        yaw: 0.03,
        state: 'parked',
        seen: false,
        haz: 1,
      });
    }
    if (q.state === 'off') {
      const g = T.nearGas(p.s + 300, 260);
      if (g && g > p.s + 60) {
        this.setType(q, r.pick(['hatch', 'sedan', 'suv', 'old']), r.int(1e9));
        Object.assign(q, still, { s: g + r.pick([-6.3, 1.7, 9.6]), x: 19.35, y: -1.02, state: 'parked', seen: true });
      }
    }
  }

  // ---------- езда. p — своя машина, ctl: { flash, horn, mad }
  step(dt, p, ctl) {
    this.t += dt;
    this.fill(p, false);
    for (const c of this.cars)
      if (c.state === 'drive') c.cop === 2 ? this.kit.cop.drive(c, dt, p, this) : this.drive(c, dt, p, ctl);
    for (const c of this.onc) if (c.state === 'onc') c.s += c.v * dt;
    if (ctl.flash || ctl.horn) this.ask(p);
    if ((this.chk -= dt) < 0) {
      this.chk = 0.4;
      this.gapInWall(p);
    }
  }
  /** Ближайшая помеха впереди в своей и в целевой полосе */
  leader(c, p) {
    const half = c.L / 2,
      tx = LANES[c.tl] + c.off,
      best = { gap: 1e3, v: c.v0, who: null };
    const see = (o, ox, os, ov, oL, oW) => {
      const d = os - c.s;
      if (d <= 0) return;
      const g = d - half - oL / 2;
      if (g > 130 || g > best.gap) return;
      const w = (c.W + oW) / 2 + 0.15;
      if (Math.abs(ox - c.x) < w || ((c.k < 1 || c.bl) && Math.abs(ox - tx) < w)) {
        best.gap = g;
        best.v = ov;
        best.who = o;
      }
    };
    for (const o of this.cars)
      if (o !== c && o.state !== 'off')
        o.body && o.state === 'loose'
          ? see(o, o.x, o.s, o.body.vS, spanS(o.body), spanX(o.body))
          : see(o, o.x, o.s, o.v, o.L, o.W);
    const q = this.parked;
    if (q.state !== 'off') see(q, q.x, q.s, q.v, q.L, q.W);
    see(p, p.x, p.s, p.vS, spanS(p), spanX(p));
    return best;
  }
  drive(c, dt, p, ctl) {
    const B = this.block,
      r = this.r,
      near = this.leader(c, p);
    let { gap, v: vL, who } = near;
    const zq = B ? c.s - B.s0 : -1e4,
      inZ = zq > -190 && c.s < (B?.s1 ?? 0);
    if (B && (c.lane === B.lane || c.tl === B.lane) && zq < 6) {
      const g = -zq - c.L / 2;
      if (g < 130 && g < gap) {
        gap = Math.max(0.4, g);
        vL = 0;
        who = null;
      }
    }
    // скорость: своя, под ограничение ремонта и камеры, под дистанцию
    if (c.slow > 0) c.slow -= dt;
    if (c.mad > 0) c.mad -= dt;
    if (c.hl > 0) c.hl -= dt;
    if (c.fl > 0) c.fl -= dt;
    if (c.hurt && c.haz && (c.hazT -= dt) < 0) c.haz = 0;
    const cq = this.camS - c.s,
      calm = 97 + 9 * c.bold,
      v0 = Math.max(
        0.5,
        Math.min(
          inZ ? (76 + 12 * c.bold) * KM : 99,
          cq > -25 && cq < 150 ? calm * KM : 99,
          c.v0 * (c.slow > 0 ? 0.8 : 1) * (this.tunK || 1),
        ),
      );
    const T = c.big ? 1.5 : lerp(0.75, 1.25, 1 - c.bold),
      am = c.big ? 0.7 : 1.6,
      b = 2.6,
      ss = 2.4 + Math.max(0, c.v * T + (c.v * (c.v - vL)) / (2 * Math.sqrt(am * b)));
    const a = clamp(am * (1 - (c.v / v0) ** 4 - (gap < 1e3 ? (ss / Math.max(gap, 0.4)) ** 2 : 0)), -8.2, am);
    c.a += (a - c.a) * Math.min(1, dt * 6);
    c.v = Math.max(0, c.v + c.a * dt);
    c.s += c.v * dt;
    if (who === p && !p.wreck && c.a < -3.4 && c.mad <= 0 && c.v > 9) {
      c.mad = 5 + 4 * r.next();
      c.hl = 0.35 + 0.8 * c.bold;
      ctl.mad?.(c, sat(-c.a / 8));
    }
    c.brk = c.a < -0.9 ? 1 : c.a > -0.45 ? 0 : c.brk;
    // перестроение: сначала поворотник, потом манёвр
    const leave = B && c.lane === B.lane && zq > -460 && zq < 20;
    c.next -= dt;
    if (leave && c.k >= 1 && !c.bl && c.next > 0.5) c.next = 0.1 + 0.4 * r.next();
    if (c.k >= 1 && !c.bl && c.next <= 0) this.decide(c, p, leave, zq, gap < 45 && vL < c.v0 - 2.5);
    if (c.bl) {
      c.blT -= dt;
      if (c.blT <= 0 && c.k >= 1 && c.lane !== c.tl) {
        if (this.safe(c, c.tl, p, true)) {
          c.k = 0;
          c.x0 = c.x;
          c.dur = c.big ? 4.4 : lerp(3.4, 2.2, c.bold);
        } else {
          c.tl = c.lane;
          c.bl = 0;
        }
      }
    }
    const xp = c.x;
    if (c.k < 1) {
      c.k = Math.min(1, c.k + dt / c.dur);
      const q = c.k * c.k * c.k * (c.k * (c.k * 6 - 15) + 10);
      c.x = lerp(c.x0, LANES[c.tl] + c.off, q);
      if (c.k > 0.55) c.lane = c.tl;
      if (c.k >= 1) {
        c.bl = 0;
        c.lane = c.tl;
      }
    } else {
      if (Math.abs(c.off) > 0.3) c.off -= Math.sign(c.off) * 0.25 * dt;
      c.x = LANES[c.lane] + c.off + this.sway(c);
    }
    c.yaw = Math.atan2((c.x - xp) / dt, Math.max(c.v, 4));
    c.w = 0;
  }
  sway(c) {
    return 0.1 * Math.sin(this.t * 0.43 + c.wob) + 0.05 * Math.sin(this.t * 1.1 + c.wob * 3);
  }
  decide(c, p, leave, zq, stuck) {
    const B = this.block,
      r = this.r,
      flee = c.fl > 0;
    let dir = 0;
    if (leave) dir = B.lane === 3 ? -1 : 1;
    else if (flee) dir = c.lane < 3 && r.next() < 0.72 ? 1 : -1;
    else if (stuck) dir = c.lane > 0 && r.next() < 0.7 ? -1 : 1;
    else if (r.next() < 0.3 + this.zeal) dir = r.next() < 0.5 ? -1 : 1;
    let L = c.lane + dir;
    if (B && !leave && L === B.lane && zq > -560 && c.s < B.s1 + 12) {
      dir = 0;
      L = c.lane;
    }
    c.next = flee || leave ? 0.4 : r.range(2.6, 8) * (1 - 0.4 * this.zeal);
    if (
      dir &&
      L >= 0 &&
      L < 4 &&
      !(c.big && L < 2) &&
      (this.safe(c, L, p, flee || leave) || (leave && this.yield(c, L)))
    ) {
      c.tl = L;
      c.bl = dir;
      c.blT = flee ? 0.35 : r.range(0.75, 1.3);
      c.next = r.range(4, 11);
    }
  }
  /** Просим дорогу дальним светом или сигналом */
  ask(p) {
    let b = null,
      bd = 70;
    for (const c of this.cars) {
      const d = c.s - p.s;
      if (c.state === 'drive' && d > 3 && d < bd && Math.abs(c.x - p.x) < 1.9) {
        bd = d;
        b = c;
      }
    }
    if (b && b.fl <= 0 && b.k >= 1 && !b.bl) {
      b.fl = 2.2;
      b.next = Math.min(b.next, 0.12 + 0.5 * this.r.next());
      if (this.r.next() < 0.16) b.slow = 1.2;
    }
  }
  /** Стена из четырёх машин — проход есть всегда: одну придерживаем */
  gapInWall(p) {
    const B = this.block,
      a = this.cars.filter(c => c.state === 'drive' && c.s > p.s + 15 && c.s < p.s + 320).sort((x, y) => x.s - y.s);
    for (let i = 0; i < a.length; i++) {
      let m = B && a[i].s > B.s0 - 70 && a[i].s < B.s1 + 20 ? 1 << B.lane : 0;
      const g = [];
      for (let j = i; j < a.length && a[j].s - a[i].s < 24 + a[i].L / 2; j++) {
        const b = (1 << a[j].lane) | (1 << a[j].tl);
        if ((m | b) !== m) g.push(a[j]);
        m |= b;
      }
      if (m === 15) {
        const z = g.filter(c => !c.big).sort((x, y) => x.s - y.s)[0];
        if (z && z.slow <= 0) z.slow = 2.5;
        break;
      }
    }
  }
  /** Сосед притормаживает и пускает */
  yield(c, L) {
    let b = null,
      bd = 34;
    for (const o of this.cars) {
      const d = c.s - o.s;
      if (o.state === 'drive' && o.lane === L && d > -2 && d < bd) {
        bd = d;
        b = o;
      }
    }
    if (b && b.slow <= 0) b.slow = 1.1;
    return false;
  }
  safe(c, L, p, soft) {
    const x = LANES[L];
    for (const o of this.cars) {
      if (o === c || o.state === 'off') continue;
      if (o.lane !== L && o.tl !== L && Math.abs(o.x - x) > 2) continue;
      const d = o.s - c.s,
        g = Math.abs(d) - (o.L + c.L) / 2,
        rv = d < 0 ? o.v - c.v : c.v - o.v;
      if (g < 4.5 + Math.max(0, rv) * 1.5) return false;
    }
    if (Math.abs(p.x - x) < 1.4 + spanX(p) / 2) {
      const d = p.s - c.s,
        g = Math.abs(d) - (spanS(p) + c.L) / 2,
        rv = p.vS - c.v;
      if (d < 0 ? g < 5 + Math.max(0, rv) * (soft ? 0.95 : 1.55 - 0.5 * this.zeal * c.bold) : g < 7) return false;
    }
    return true;
  }
  get zeal() {
    return this.z || 0;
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
    const b = c.body;
    b.surface = c.y < -0.5 ? { height: () => c.y } : this.kit.surface;
    b.water = this.kit.pud;
    b.adopt(c.x, c.s, c.yaw, c.state === 'parked' ? 0 : c.v, c.ride, 0, true);
    b.r = 0;
    b.owner = c;
    c.mind.reset(hash(c.i, this.n, 3), c.cop === 2);
    if (c.state === 'parked') {
      c.mind.mode = 2;
      b.ctl.hand = 1;
    }
    c.was = c.state;
    c.state = 'loose';
    c.bl = 0;
    c.k = 1;
    if (c.lane > 3) c.lane = c.tl = 3;
    return b;
  }
  /** Водители задетых машин: до общего шага физики */
  minds(dt, kappa) {
    for (const c of this.all) {
      if (c.state !== 'loose') continue;
      const b = c.body;
      if (b.asleep) {
        c.brk = 0;
        continue;
      }
      const back = c.mind.step(dt, b, c.lane, clamp(c.off || 0, -0.3, 0.3), Math.min(c.v0 || 0, 25), kappa);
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
        c.v = b.vx;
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
      v: Math.max(1, b.vx),
      a: 0,
      yaw: b.psi,
      k: 1,
      bl: 0,
      tl: c.lane,
      hurt: true,
      haz: c.cop === 2 ? 0 : 1,
      hazT: 6 + 6 * c.bold,
      v0: Math.min(c.v0, 82 * KM),
      next: 6,
    });
    c.off = c.x - LANES[c.lane] - this.sway(c);
    R.reset();
    R.y = b.p.y - b.cy;
    R.pitch = Math.asin(clamp(-e[7], -1, 1));
    R.roll = Math.asin(clamp(e[1], -1, 1));
    R.spin = b.wheels[0].spin;
  }

  // ---------- внешний вид. sc — путь камеры, kv — ускорение вбок от изгиба дороги на 1 (м/с)²
  draw(sc, dt, kv = 0) {
    const blink = Math.sin(this.t * 9.4) > 0 ? 1 : 0;
    for (const c of this.all) {
      if (c.state === 'off') continue;
      const v = c.view,
        u = v.u,
        d = c.s - sc,
        far = Math.abs(d);
      let head = 1,
        tail = 1;
      if (c.state === 'loose') {
        const b = c.body;
        v.pose(b, sc);
        v.wheels(b);
        v.damage(b, c.fit);
        u.uSpeed.value = b.vS;
        head = c.dim;
        tail = c.dim > 0.5 ? 1 : 0;
      } else {
        const R = c.ride,
          A = c.at,
          e = A.R.elements;
        if (dt > 0) {
          R.step(
            dt,
            this.kit.surface,
            c.x,
            c.s,
            c.yaw,
            c.state === 'onc' ? -c.v : c.v,
            c.state === 'drive' ? c.a : 0,
            kv * c.v * c.v,
            far < 170 && c.state === 'drive',
          );
        }
        R.matrix(c.yaw, e);
        A.p.x = c.x + e[6] * A.cz;
        A.p.y = A.cy + R.y + c.y;
        A.p.z = -c.s + e[8] * A.cz;
        v.pose(A, sc);
        const st = c.state === 'drive' ? clamp(c.yaw * 0.8, -0.3, 0.3) : 0;
        for (let i = 0; i < 4; i++) v.wheel(i, R.comp[i], i < 2 ? st : 0, 0, R.spin);
        u.uSpinV.value = Math.min(1, Math.abs(c.v) / 14);
        u.uSpeed.value = c.v;
        if (c.hurt) v.damage(c.body, c.fit);
      }
      const h = c.haz && c.dim > 0.3 ? blink : 0;
      u.uLights.value.set(tail, c.brk || 0, c.bl < 0 ? blink : h, c.bl > 0 ? blink : h);
      u.uHeadOn.value = c.hl > 0 && Math.sin(this.t * 26) > -0.2 ? 2.6 : head;
    }
  }
}
/** Сколько места машина занимает поперёк и вдоль дороги, если её развернуло */
export const spanX = b => {
  const e = b.R.elements;
  return Math.abs(e[0]) * b.c.W + Math.abs(e[6]) * b.c.L;
};
export const spanS = b => {
  const e = b.R.elements;
  return Math.abs(e[8]) * b.c.L + Math.abs(e[2]) * b.c.W;
};
