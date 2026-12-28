// Водитель, который едет быстрее потока: видит, какая линия дольше свободна, с какой скоростью по ней можно идти и во
// сколько вписываешься в поворот впереди. Из него сделаны экипажи полиции и соперники из таблицы рекордов.
import { clamp, sat } from '../rng.js';
import { spanS, spanX } from './flow.js';
import { Pilot } from './pilot.js';

/** До какой скорости можно разогнаться, если до машины впереди room метров, а едет она v. Рискуют сильнее обычных
    водителей: рассчитывают, что передний притормозит, но не встанет колом. brake — на какое торможение надеются, м/с² */
const safe = (room, v, brake) =>
  v < 0
    ? Math.max(0, Math.sqrt(14 * Math.max(0, room)) + 1.3 * v) // едет навстречу
    : v + Math.sqrt(2 * (7 - (7 - brake) * sat(v / 14)) * Math.max(0, room));
const SWAY = 4.5; // м/с²: с таким ускорением перестраивается
/** Габариты машины поперёк и вдоль дороги, как бы она ни стояла */
const across = o => (o.state === 'loose' ? spanX(o.body) : o.yaw ? size(o.W, o.L, o.yaw) : o.W),
  along = o => (o.state === 'loose' ? spanS(o.body) : o.yaw ? size(o.L, o.W, o.yaw) : o.L);
const size = (a, b, yaw) => Math.abs(Math.cos(yaw)) * a + Math.abs(Math.sin(yaw)) * b;

export class Racer {
  constructor(car) {
    this.c = car;
    this.pilot = new Pilot();
    this.goal = { x: 0, v: 0 }; // куда поперёк дороги и с какой скоростью
    this.line = 0; // линия, которую выбрал в прошлый раз
    this.dir = 1; // −1 — едет навстречу
    this.brake = 3.4; // на какое торможение рассчитывает, когда нагоняет поток, м/с²
    this.wall = 1.25; // ближе к отбойнику не прижимается, м от борта до середины машины
  }
  /** Поток, в котором он едет */
  get tr() {
    return null;
  }
  /** Как резко сейчас тормозит игрок, м/с² */
  get brakes() {
    return 0;
  }
  get road() {
    return this.tr.road;
  }

  /** Линия x впереди: до какой скорости по ней можно ехать. touch — беглеца не бояться */
  open(x, me, touch, pad = 0.22) {
    const c = this.c,
      s = c.s,
      { dir, tr } = this,
      v = Math.max(3, c.v * dir);
    let best = 99;
    const look = (ox, os, ov, W, L) => {
      const d = (os - s) * dir;
      if (d <= 0 || d > 190 || Math.abs(ox - x) > (W + c.W) / 2 + pad) return;
      best = Math.min(best, safe(d - (L + c.L) / 2 - 2, ov * dir, this.brake));
    };
    for (const o of tr.movers) {
      if (o === c || o.state === 'off' || o.state === 'onc') continue;
      if (o.state === 'cross') look(o.x + (o.go * o.vn * Math.abs(o.s - s)) / v, o.s, 0, o.L, o.W);
      else look(o.x, o.s, o.v, across(o), along(o));
    }
    for (const o of [tr.parked, tr.work, tr.guard, tr.ghost])
      if (o.state !== 'off') look(o.x, o.s, o.v || 0, across(o), along(o));
    const B = tr.block;
    if (B && dir > 0 && s < B.s1) look(this.road.laneX(B.lane, B.s0), Math.max(B.s0, s + 1), 0, 3, 1);
    if (!touch && Math.abs(me.x - x) < (spanX(me) + c.W) / 2 + pad) {
      // беглец может встать колом: за ним держатся осторожнее, чем за потоком, и видят его стоп-сигналы
      const d = (me.s - s) * dir - (spanS(me) + c.L) / 2 - 2;
      if (d > -2) best = Math.min(best, Math.max(0, me.vS * dir - 0.9 * this.brakes) + Math.sqrt(2.6 * Math.max(0, d)));
    }
    return best;
  }
  /** Путь поперёк до линии x свободен: никто не едет рядом, и мимо тех, кто впереди в соседних рядах, успеваем проскочить */
  beside(x, me, touch) {
    const c = this.c,
      way = Math.sign(x - c.x) || 1,
      far = Math.abs(x - c.x),
      drift = c.body ? c.body.v.x * way : 0, // уже едет вбок: туда — успеет раньше, оттуда — позже
      clear = (ox, os, ov, W, L) => {
        const y = (ox - c.x) * way,
          half = (W + c.W) / 2,
          ahead = os > c.s ? 1 : -1;
        if (y <= 0 || y > far + half) return true;
        const past = Math.min(far, y + half + 0.15), // столько проехать вбок, чтобы его миновать
          t =
            ahead * this.dir > 0 && y + half < far + 0.4
              ? (Math.sqrt(drift * drift + 2 * SWAY * past) - drift) / SWAY
              : 0.5;
        return Math.abs(os - c.s) - (L + c.L) / 2 - 0.6 - Math.max(0, ahead * (c.v - ov)) * t > 0;
      };
    for (const o of this.tr.movers)
      if (o !== c && o.state !== 'off' && o.state !== 'onc' && !clear(o.x, o.s, o.v, across(o), along(o))) return false;
    return touch || clear(me.x, me.s, me.vS, spanX(me), spanS(me));
  }
  /** По каким линиям тут вообще можно ехать */
  lines(want) {
    const T = this.road,
      s = this.c.s + this.dir * Math.max(6, Math.abs(this.c.v) * 0.7),
      l = T.sideL(s, want) + this.wall,
      r = T.sideR(s, want) - this.wall,
      o = [clamp(want, l, r)];
    if (T.on(s).type === 'field')
      for (const q of [-2, -1, 0, 1, 2]) o.push(clamp(T.laneX(2, s) + q, T.val('BL', s) + 0.6, T.val('BR', s) - 0.6));
    else {
      for (const i of T.lanes(s)) o.push(T.laneX(i, s));
      if (T.int('O', s)) for (let i = 0; i < 4; i++) if (T.lane(i, s) < 0) o.push(T.laneX(i, s));
      if (r - T.val('ER', s) > 1.2) o.push(r); // обочина
    }
    return o;
  }
  /** Во сколько вписываемся в повороты впереди */
  bends() {
    const T = this.road,
      s = this.c.s;
    let v2 = 1e4;
    for (const d of [0, 6, 14, 26, 42, 60, 84])
      v2 = Math.min(v2, 5.2 / Math.max(1e-5, Math.abs(T.curv(s + d * this.dir))) + 9 * d);
    return Math.sqrt(v2) * (T.on(s).type === 'field' ? 0.85 : 1);
  }
  /** Выбрать линию: где можно ехать быстрее и поближе к цели. taste — чем ещё она хороша или плоха */
  pick(me, touch, taste) {
    const { c, goal: g } = this,
      want = g.v,
      near = touch ? 1.6 : 0.5;
    let best = -1e9,
      x = c.x,
      vx = 0;
    for (const q of this.lines(g.x)) {
      if (!this.beside(q, me, touch)) continue;
      const v = Math.min(want, this.open(q, me, touch)),
        score =
          v -
          near * Math.abs(q - g.x) -
          0.35 * Math.abs(q - c.x) +
          (Math.abs(q - this.line) < 0.8 ? 2.5 : 0) + // начал перестраиваться — закончи
          (taste ? taste(q) : 0);
      if (score > best) {
        best = score;
        x = q;
        vx = v;
      }
    }
    if (best < -1e8) vx = want;
    g.x = this.line = x;
    g.v = Math.max(0, Math.min(want, this.bends(), Math.max(vx, 0) + 1, this.open(c.x, me, touch, -0.1)));
  }
}
