// Экипаж: что делать с беглецом прямо сейчас. Догоняет через поток, висит на хвосте, прижимает бортом, бьёт в
// заднее крыло, обгоняет и тормозит перед носом. Машина под ним настоящая: промахнулся — сам улетит в отбойник.
import { clamp, sat } from '../rng.js';
import { spanS, spanX } from '../traffic/flow.js';
import { Pilot } from './pilot.js';

/** Кто приезжает. power — Вт на кг, top — доля предельной скорости, tough — какой скачок скорости переживёт, м/с */
export const CREW = {
  patrol: { type: 'sedan', paint: [2, 0.56, 0.57, 0.58], power: 165, top: 1, tough: 8 },
  jeep: { type: 'suv', paint: [2, 0.56, 0.57, 0.58], power: 150, top: 0.96, tough: 11 },
  mole: { type: 'sedan', paint: [0, 0.012, 0.02, 0.042], power: 185, top: 1.02, tough: 8, hidden: true },
  fast: { type: 'hero', paint: [0, 0.03, 0.031, 0.034], power: 270, top: 1.12, tough: 9, hidden: true },
};
/** До какой скорости можно разогнаться, если до машины впереди room метров, а едет она v. Рискуют сильнее обычных
    водителей: рассчитывают, что передний притормозит, но не встанет колом */
export const safe = (room, v) =>
  v < 0
    ? Math.max(0, Math.sqrt(14 * Math.max(0, room)) + 1.3 * v) // едет навстречу
    : v + Math.sqrt(2 * (7 - 3.6 * sat(v / 14)) * Math.max(0, room));
/** Габариты машины поперёк и вдоль дороги, как бы она ни стояла */
const across = o => (o.state === 'loose' ? spanX(o.body) : o.yaw ? size(o.W, o.L, o.yaw) : o.W),
  along = o => (o.state === 'loose' ? spanS(o.body) : o.yaw ? size(o.L, o.W, o.yaw) : o.L);
const size = (a, b, yaw) => Math.abs(Math.cos(yaw)) * a + Math.abs(Math.sin(yaw)) * b;

export class Unit {
  constructor(police, car, i) {
    this.P = police;
    this.car0 = car;
    this.i = i;
    this.pilot = new Pilot();
    this.goal = { x: 0, v: 0 };
    this.reset();
  }
  reset() {
    this.c = this.car0;
    this.c.unit = this;
    this.mode = 'off'; // wait — ждёт с радаром, cruise — едет в потоке без надписей, ready — стоит впереди с маячком, block — заслон, run — гонится, ram — едет в лоб, home — уезжает, dead — разбит
    this.role = 'join';
    this.t = 0;
    this.tired = 0;
    this.rest = 0;
    this.think = 0;
    this.lights = false;
    this.pilot.reset();
  }
  get live() {
    return this.mode !== 'off';
  }
  /** Стоит и ждёт: с радаром, на обочине впереди или в заслоне */
  get waits() {
    return this.mode === 'wait' || this.mode === 'ready' || this.mode === 'block';
  }
  /** Участвует в погоне и ещё цел */
  get hunts() {
    return this.mode === 'run' || this.mode === 'ram';
  }
  dress(kind) {
    const tr = this.P.tr,
      c = this.c;
    this.kind = CREW[kind];
    tr.setType(c, this.kind.type, 700 + this.i * 13 + (this.P.n % 40));
    c.view.livery(...this.kind.paint);
    c.view.u.uDirt.value = 0.3;
    Object.assign(c, {
      bl: 0,
      brk: 0,
      haz: 0,
      hl: 0,
      k: 1,
      off: 0,
      w: 0,
      min: 9,
      seen: true,
      dir: 1,
      v: 0,
      a: 0,
      id: 9000 + ++this.P.n,
    });
    c.fl = c.slow = c.mad = 0;
  }
  /** Появляется на ходу: s — где, x — поперёк, v — скорость, dir — в какую сторону */
  send(kind, s, x, v, dir, mode = 'run') {
    this.dress(kind);
    const c = this.c;
    Object.assign(c, { s, x, yaw: dir > 0 ? 0 : Math.PI, v: v * dir, dir, state: 'drive' });
    c.lane = c.tl = this.P.road.nearest(x, s);
    this.begin(mode, dir);
  }
  /** Стоит: на обочине или поперёк дороги */
  park(kind, s, x, yaw, mode) {
    this.dress(kind);
    Object.assign(this.c, { s, x, yaw, state: 'parked', lane: 9, tl: 9 });
    this.mode = mode;
    this.t = 0;
    this.lights = mode !== 'wait';
  }
  /** Тронулся: машину берёт физика */
  begin(mode, dir = 1) {
    const c = this.c,
      b = c.state === 'loose' ? c.body : this.P.tr.loose(c);
    b.grip = 0.93;
    b.ctl.hand = 0;
    c.mind.reset(0.5, true);
    c.mind.tough = this.kind.tough;
    c.haz = 0;
    this.mode = mode;
    this.dir = dir;
    this.role = 'join';
    this.t = this.tired = this.think = this.push = 0;
    this.rest = 3 + 3 * this.P.r.next();
    this.lights = true;
    this.pilot.reset();
  }
  hide() {
    this.P.tr.hide(this.c);
    this.mode = 'off';
    this.lights = false;
  }
  /** Метры до беглеца вдоль дороги: больше нуля — он впереди */
  gap(me) {
    return (me.s - this.c.s) * this.dir;
  }

  step(dt, me) {
    const c = this.c,
      b = c.body;
    this.t += dt;
    if (this.waits) return;
    if (!b) return this.hide(); // поток сбросили отдельно от погони
    if (c.mind.out && this.mode !== 'dead') {
      this.mode = 'dead';
      this.t = 0;
      this.P.lost(this);
    }
    if (this.mode === 'dead') {
      this.lights = this.t < 14;
      return;
    }
    if ((this.think -= dt) <= 0) {
      this.think = 0.08;
      this.plan(me);
    }
    if (this.rest > 0) this.rest -= dt;
    const g = this.goal,
      L = this.P.law,
      worn = this.tired > 1 ? 0.8 : 1;
    this.pilot.step(
      dt,
      b,
      g.x,
      Math.min(g.v, L.top * this.kind.top * worn),
      this.P.road.curv(b.s),
      this.dir,
      this.kind.power * (1 + 1.1 * sat((this.gapNow - 25) / 70)) * worn, // догоняет изо всех сил, рядом едет ровно
      g.push || 1,
    );
    c.brk = b.ctl.brake > 0.12 ? 1 : 0;
    c.lane = c.tl = this.P.road.nearest(c.x, c.s);
  }

  // ---------- глаза
  /** Линия x впереди: до какой скорости по ней можно ехать. touch — беглеца не бояться */
  open(x, me, touch, pad = 0.22) {
    const c = this.c,
      s = c.s,
      dir = this.dir,
      tr = this.P.tr,
      v = Math.max(3, c.v * dir);
    let best = 99;
    const look = (ox, os, ov, W, L) => {
      const d = (os - s) * dir;
      if (d <= 0 || d > 190 || Math.abs(ox - x) > (W + c.W) / 2 + pad) return;
      best = Math.min(best, safe(d - (L + c.L) / 2 - 2, ov * dir));
    };
    for (const o of tr.movers) {
      if (o === c || o.state === 'off' || o.state === 'onc') continue;
      if (o.state === 'cross') look(o.x + (o.go * o.vn * Math.abs(o.s - s)) / v, o.s, 0, o.L, o.W);
      else look(o.x, o.s, o.v, across(o), along(o));
    }
    for (const o of [tr.parked, tr.work, tr.guard, tr.ghost])
      if (o.state !== 'off') look(o.x, o.s, o.v || 0, across(o), along(o));
    const B = tr.block;
    if (B && dir > 0 && s < B.s1) look(this.P.road.laneX(B.lane, B.s0), Math.max(B.s0, s + 1), 0, 3, 1);
    if (!touch && Math.abs(me.x - x) < (spanX(me) + c.W) / 2 + pad) {
      // беглец может встать колом: за ним держатся осторожнее, чем за потоком, и видят его стоп-сигналы
      const d = (me.s - s) * dir - (spanS(me) + c.L) / 2 - 2;
      if (d > -2)
        best = Math.min(best, Math.max(0, me.vS * dir - 0.9 * this.P.brakes) + Math.sqrt(2.6 * Math.max(0, d)));
    }
    return best;
  }
  /** Между мной и линией x сбоку никого нет */
  beside(x, me, touch) {
    const c = this.c,
      clear = (ox, os, ov, W, L) => {
        const d = Math.abs(os - c.s) - (L + c.L) / 2 - 0.6 - Math.max(0, (os < c.s ? 1 : -1) * (ov - c.v)) * 0.5;
        return d > 0 || (ox - c.x) * (x - c.x) <= 0 || Math.abs(ox - c.x) > Math.abs(x - c.x) + (W + c.W) / 2;
      };
    for (const o of this.P.tr.movers)
      if (o !== c && o.state !== 'off' && o.state !== 'onc' && !clear(o.x, o.s, o.v, across(o), along(o))) return false;
    return touch || clear(me.x, me.s, me.vS, spanX(me), spanS(me));
  }
  /** По каким линиям тут вообще можно ехать */
  lines(want) {
    const T = this.P.road,
      s = this.c.s + this.dir * Math.max(6, Math.abs(this.c.v) * 0.7),
      x = T.isle(this.c.s) ? this.c.x : want, // за развилкой дорог две, и у каждой свои стены
      l = T.wallL(s, x) + 1.25,
      r = T.wallR(s, x) - 1.25,
      o = [clamp(want, l, r)];
    if (T.on(s).type === 'field') for (const q of [-7, -3.6, 0, 3.6, 7]) o.push(clamp(T.laneX(2, s) + q, l, r));
    else {
      for (const i of T.lanes(s, x)) o.push(T.laneX(i, s));
      if (T.int('O', s)) for (let i = 0; i < 4; i++) if (T.lane(i, s) < 0) o.push(T.laneX(i, s));
      if (r - T.val('ER', s) > 1.2) o.push(r); // обочина
    }
    return o;
  }
  /** Во сколько вписываемся в повороты впереди */
  bends() {
    const T = this.P.road,
      s = this.c.s;
    let v2 = 1e4;
    for (const d of [0, 6, 14, 26, 42, 60, 84])
      v2 = Math.min(v2, 5.2 / Math.max(1e-5, Math.abs(T.curv(s + d * this.dir))) + 9 * d);
    return Math.sqrt(v2) * (T.on(s).type === 'field' ? 0.85 : 1);
  }

  // ---------- решение
  plan(me) {
    const c = this.c,
      g = this.goal,
      P = this.P,
      dir = this.dir,
      d = (this.gapNow = this.gap(me)),
      pv = me.vS * dir - 0.5 * P.brakes;
    this.tired += this.t > P.law.breath ? 0.004 : 0;
    g.push = 1;
    let touch = false;
    if (this.mode === 'home' || this.mode === 'cruise') {
      g.x = P.road.laneX(P.road.nearest(c.x, c.s), c.s);
      g.v = this.mode === 'home' ? 24 : 21;
    } else if (this.mode === 'ram') touch = this.head(me, d, pv);
    else if (P.search) {
      // потеряли: едут дальше и смотрят по сторонам
      g.x = c.x + clamp(P.road.laneX(1 + (this.i % 2), c.s) - c.x, -3, 3);
      g.v = d > 0 ? 52 : 27;
    } else if (pv < 7 && Math.abs(d) < 45) touch = this.surround(me, d, pv);
    else touch = this.chase(me, d, pv);
    const want = g.v;
    // выбрать линию: где можно ехать быстрее и поближе к цели
    let best = -1e9,
      x = c.x,
      vx = 0;
    const near = touch ? 1.6 : 0.5;
    for (const q of this.lines(g.x)) {
      if (!this.beside(q, me, touch)) continue;
      const v = Math.min(want, this.open(q, me, touch)),
        score = v - near * Math.abs(q - g.x) - 0.35 * Math.abs(q - c.x);
      if (score > best) {
        best = score;
        x = q;
        vx = v;
      }
    }
    if (best < -1e8) vx = want;
    g.x = x;
    g.v = Math.max(0, Math.min(want, this.bends(), Math.max(vx, 0) + 1, this.open(c.x, me, touch, -0.1)));
  }
  /** Обычная погоня: догнать, повиснуть на хвосте, атаковать, когда дают команду */
  chase(me, d, pv) {
    const g = this.goal,
      c = this.c,
      sum = (c.W + me.W) / 2;
    if (d > 26 || (d < -9 && this.role !== 'front')) this.role = 'join';
    else if (this.role === 'join') this.role = 'tail';
    if (this.role === 'join') {
      g.x = d > 60 ? c.x : me.x;
      g.v = pv + clamp((d - 14) * 0.32, -9, 9 + 0.07 * Math.max(0, d));
      return false;
    }
    if (this.role === 'tail') {
      // держится со сдвигом: так видно, что впереди беглеца
      g.x = me.x + (this.i % 2 ? 0.9 : -0.9);
      g.v = pv + clamp((d - 10.5) * 0.6, -7, 7);
      return false;
    }
    this.push += 0.08;
    if (this.push > 7) {
      this.stop();
      return false;
    }
    const e = this.side;
    if (this.role === 'flank') {
      // поравняться и прижать к борту
      const by = Math.abs(d) < 1.7;
      this.lean = by ? (this.lean || 0) + 0.08 : Math.max(0, (this.lean || 0) - 0.04);
      g.x = me.x + e * (this.lean > 0.4 ? sum - 0.4 : sum + 0.3);
      g.v = pv + clamp((d - 0.2) * 0.95, -5, 8);
      g.push = 1.4;
      if (this.lean > 2.2 + this.P.law.bold) this.stop();
      return true;
    }
    if (this.role === 'pit') {
      // нос против его заднего крыла, потом резкий доворот
      const set = Math.abs(d - 3.4) < 0.6 && Math.abs(Math.abs(c.x - me.x) - sum - 0.1) < 0.5;
      if (set) this.lean = 0.7;
      const hit = (this.lean = Math.max(0, (this.lean || 0) - 0.08)) > 0;
      g.x = hit ? me.x - e * 0.9 : me.x + e * (sum + 0.12);
      g.v = hit ? pv + 3 : pv + clamp((d - 3.4) * 0.95, -5, 7);
      g.push = hit ? 2.2 : 1.3;
      if (set) this.done = true;
      else if (this.done && !hit) this.stop();
      return true;
    }
    if (this.role === 'ram') {
      g.x = me.x;
      g.v = pv + 3.5 + 3 * this.P.law.bold;
      if (d < 4.75) this.stop();
      return true;
    }
    // front: обогнать, встать перед носом и тормозить
    if (d > -10 && !this.ahead) {
      g.x = me.x + e * 3.5;
      g.v = pv + 10;
      if (d < -8.5) this.ahead = true;
      return false;
    }
    this.ahead = true;
    g.x = me.x;
    g.v = Math.max(12, pv - 1.5 - 2.5 * this.P.law.bold + clamp(-(d + 9), -6, 0));
    if (d > -5) this.stop();
    return true;
  }
  /** Беглец почти стоит: обступить */
  surround(me, d, pv) {
    const k = this.P.place(this),
      [ds, dx] = [
        [7.2, 0.4],
        [-7.4, 0.3],
        [1.2, 2.9],
        [0.8, -2.9],
        [13, -1.6],
      ][k] || [16 + 6 * k, 1],
      e = d - ds,
      g = this.goal;
    g.x = me.x + dx;
    g.v = pv + clamp(e * 0.8, -4, 9);
    if (Math.abs(e) < 1.2 && pv < 1) g.v = 0;
    if (g.v < 0.4) g.v = 0;
    return false;
  }
  /** Внедорожник идёт в лоб: ловит нос беглеца, но в последний миг уже не свернёт */
  head(me, d, pv) {
    const g = this.goal;
    if (d < -14) {
      this.mode = 'home';
      return false;
    }
    if (d > 38) g.x = me.x;
    else g.x = this.c.x + clamp(g.x - this.c.x, -0.4, 0.4);
    g.v = 23;
    return d < 60;
  }
  attack(role, side) {
    this.role = role;
    this.side = side;
    this.push = this.lean = 0;
    this.done = this.ahead = false;
  }
  stop() {
    this.role = 'tail';
    this.rest = this.P.law.rest * (0.7 + 0.6 * this.P.r.next());
  }
  get busy() {
    return this.mode === 'run' && this.role !== 'join' && this.role !== 'tail';
  }
}
