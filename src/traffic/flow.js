// Как едет водитель в потоке: дистанция по модели IDM, поворотник, перестроение, сужения, крутые повороты.
// Дорога ведёт счёт рядов сама: на серпантине один попутный и один встречный, в поле — одна колея, у развилки
// справа открываются лишние, и кому съезжать, решают заранее.
import { CYCLE, beat, main, phase } from '../road/signal.js';
import { FORK } from '../road/fork.js';
import { clamp, lerp, sat } from '../rng.js';

export const KM = 1 / 3.6;
const LOOK = [0, 6, 14, 26, 42, 60, 84]; // где впереди смотрим кривизну, м
const NONE = 1e4,
  LINE = 13.1; // стоп-линия: метры до середины перекрёстка

/** Сколько места машина занимает поперёк и вдоль дороги, если её развернуло */
export const spanX = b => {
  const e = b.R.elements;
  return Math.abs(e[0]) * b.c.W + Math.abs(e[6]) * b.c.L;
};
export const spanS = b => {
  const e = b.R.elements;
  return Math.abs(e[8]) * b.c.L + Math.abs(e[2]) * b.c.W;
};

export class Flow {
  constructor(tr) {
    this.tr = tr;
    this.road = tr.kit.track;
  }
  reset() {
    this.kept = new Map(); // по перекрёсткам: какой ряд сейчас держат пустым
  }
  /** Ближайшая помеха впереди в своей и в целевой полосе */
  leader(c, p) {
    const { movers, parked } = this.tr,
      dir = c.dir,
      half = c.L / 2,
      tx = this.road.laneX(c.tl, c.s) + c.off,
      best = { gap: 1e3, v: c.v0, who: null };
    const see = (o, ox, os, ov, oL, oW) => {
      const d = (os - c.s) * dir;
      if (d <= 0) return;
      const g = d - half - oL / 2;
      if (g > 130 || g > best.gap) return;
      const w = (c.W + oW) / 2 + 0.15;
      if (Math.abs(ox - c.x) < w || ((c.k < 1 || c.bl) && Math.abs(ox - tx) < w)) {
        best.gap = g;
        best.v = ov * dir;
        best.who = o;
      }
    };
    for (const o of movers)
      if (o !== c && o.state !== 'off' && o.state !== 'onc')
        o.body && o.state === 'loose'
          ? see(o, o.x, o.s, o.body.vS, spanS(o.body), spanX(o.body))
          : o.state === 'cross'
            ? see(o, o.x, o.s, 0, o.W, o.L)
            : see(o, o.x, o.s, o.v, o.L, o.W);
    if (parked.state !== 'off') see(parked, parked.x, parked.s, parked.v, parked.L, parked.W);
    see(p, p.x, p.s, p.vS, spanS(p), spanX(p));
    return best;
  }
  /** Развилка впереди: { d — метры до «носа», first — левый ряд съезда, turned — игрок на нём, а не на главной } */
  fork(c) {
    const T = this.road;
    if (c.dir < 0) return null;
    if (T.cut && c.s < T.cut.s) return { d: T.cut.s - c.s, first: 5 - FORK.slots, turned: true };
    const q = T.forkNear(c.s, FORK.nose);
    return q && T.cut?.s !== q.nose ? { d: q.nose - c.s, first: 5, turned: false } : null;
  }
  /** Уехал по той дороге, на которой игрока нет: дальше её скрывает холм */
  lost({ x, s }) {
    const T = this.road;
    if (T.cut && s > T.cut.s && s < T.cut.s + FORK.tube) return x < FORK.own - FORK.half - 0.4;
    const q = T.on(s);
    return q.type === 'fork' && x > FORK.gap && s > q.nose + FORK.tube - 8;
  }
  /** Сколько метров ряд L ещё открыт: дальше ремонт или сужение. Меньше нуля — уже внутри зоны ремонта */
  room(c, L) {
    const B = this.tr.block,
      road = this.road;
    let e = NONE;
    if (B && c.dir > 0 && L === B.lane && c.s < B.s1 + 12) e = B.s0 - c.s;
    const Y = this.fork(c);
    if (Y && (Y.turned ? L < Y.first - 1 : L >= Y.first)) return e; // другая дорога своих рядов не закрывает
    if (road.on(c.s).s1 - c.s > 620 && c.s - road.on(c.s).s0 > 420) return e;
    for (let d = 0; d < 250; d += 10) if (road.lane(L, c.s + d * c.dir) !== c.dir) return Math.min(e, d);
    return e;
  }
  /** Красный впереди: где остановиться, метры. Один ряд поток оставляет пустым — из него перестраиваются в хвост
   *  соседней очереди, — и игроку всегда есть куда ехать */
  light(c, p) {
    c.halts = 0;
    c.shun = false;
    const gate = this.tr.gate;
    if (gate && c.dir > 0 && c.s < gate.s) {
      const d = gate.s - c.L / 2 - c.s;
      if (d < 160) return gate.lane === c.tl ? this.merge(c, d, gate.s) : ((c.halts = gate.s), d);
    }
    const cr = c.dir > 0 && this.road.nextCrossing(c.s + c.L / 2 + LINE - 1.5);
    if (!cr) return NONE;
    const line = cr.s - LINE,
      d = line - c.L / 2 - c.s;
    if (d > 120 || c.run === cr.s) return NONE;
    const m = main(beat(cr, this.tr.t));
    if (m === 2 || (m === 1 && d < (c.v * c.v) / 6.4) || d < (c.v * c.v) / 14) return NONE;
    c.halts = cr.s;
    if (this.vacant(cr, line) !== c.tl || (p.s > line - 30 && p.s < cr.s)) return d;
    if (d < 14 && c.v < 1.5 && !this.tr.cross.busy(cr)) {
      c.run = cr.s; // втиснуться некуда, поперёк пусто — поехал на красный
      c.halts = 0;
      return NONE;
    }
    return this.merge(c, d, line);
  }
  /** Из этого ряда надо уйти в хвост соседней очереди. Возвращает, где притормозить */
  merge(c, d, line) {
    c.shun = true;
    const L = c.lane + this.aside(c);
    let q = d;
    for (const o of this.tr.cars)
      if (o !== c && o.state === 'drive' && o.lane === L && o.s > c.s - 2 && o.s < line)
        q = Math.min(q, o.s - c.s - (o.L + c.L) / 2 - 5);
    return q;
  }
  /** Какой ряд останется пустым на этом красном: тот, где до линии ближайшей машине дальше всего */
  vacant(cr, line) {
    const n = Math.floor((this.tr.t + phase(cr)) / CYCLE),
      old = this.kept.get(cr.s);
    if (old?.n === n) return old.lane;
    let lane = -1,
      far = -1;
    for (const L of this.road.lanes(line - 5)) {
      let d = 200;
      for (const o of this.tr.cars)
        if (o.state === 'drive' && o.dir > 0 && o.tl === L && o.s < line) d = Math.min(d, line - o.s);
      if (d > far) {
        far = d;
        lane = L;
      }
    }
    this.kept.set(cr.s, { n, lane });
    return lane;
  }
  /** Ряд впереди закрыт: в какую сторону из него уходить */
  aside(c) {
    const open = L => this.road.lane(L, c.s + 30 * c.dir) === c.dir,
      Y = this.fork(c);
    if (Y && c.lane === Y.first - 1) return c.exit > 0 ? 1 : -1; // этот ряд упирается в остров
    return !open(c.lane + 1) ? -1 : !open(c.lane - 1) ? 1 : c.lane < 2 ? 1 : -1;
  }
  /** С какой скоростью можно ехать сейчас, чтобы вписаться во все повороты впереди */
  bends(c) {
    const road = this.road,
      lat = c.big ? 1.9 : 2.6 + 0.9 * c.bold;
    let v2 = 1e4;
    for (const d of LOOK) v2 = Math.min(v2, lat / Math.max(1e-5, Math.abs(road.curv(c.s + d * c.dir))) + 4.4 * d);
    return Math.sqrt(v2);
  }

  drive(c, dt, p, ctl) {
    const tr = this.tr,
      B = c.dir > 0 ? tr.block : null,
      r = tr.r,
      near = this.leader(c, p);
    let { gap, v: vL, who } = near;
    if ((c.look -= dt) <= 0) {
      c.look = 0.3;
      c.vb = this.bends(c);
      c.pace = this.road.val('PACE', c.s + 20 * c.dir);
    }
    if ((c.scan -= dt) <= 0) {
      c.scan = 0.35;
      c.end = c.s + this.room(c, c.lane) * c.dir;
      c.end2 = c.tl === c.lane ? c.end : c.s + this.room(c, c.tl) * c.dir;
    }
    const halt = this.light(c, p),
      end = (c.end - c.s) * c.dir,
      left = c.shun ? Math.min(end, Math.max(halt, 1)) : end,
      left2 = (c.end2 - c.s) * c.dir,
      stop = Math.min(Math.min(end, left2) - c.L / 2, halt + 1.4);
    if (stop > -6 - c.L / 2 && stop < 130 && stop < gap) {
      gap = Math.max(0.4, stop);
      vL = 0;
      who = null;
    }
    // скорость: своя, под ограничение ремонта и камеры, под поворот, под дистанцию
    if (c.slow > 0) c.slow -= dt;
    if (c.mad > 0) c.mad -= dt;
    if (c.hl > 0) c.hl -= dt;
    if (c.fl > 0) c.fl -= dt;
    if (c.hurt && c.haz && (c.hazT -= dt) < 0) c.haz = 0;
    const cq = tr.camS - c.s,
      calm = 97 + 9 * c.bold,
      inZ = B && c.s > B.s0 - 190 && c.s < B.s1,
      f = c.v * c.dir, // скорость носом вперёд
      v0 = Math.max(
        0.5,
        Math.min(
          inZ ? (76 + 12 * c.bold) * KM : 99,
          cq > -25 && cq < 150 && c.dir > 0 ? calm * KM : 99,
          c.vb,
          c.v0 * c.pace * (c.slow > 0 ? 0.8 : 1) * (tr.tunK || 1),
        ),
      );
    const T = c.big ? 1.5 : lerp(0.75, 1.25, 1 - c.bold),
      am = c.big ? 0.7 : 1.6,
      b = 2.6,
      crash = who?.state === 'loose' && Math.abs(who.v) < 1 ? 9 : 0, // у аварии останавливаются поодаль: есть куда объехать
      ss = 2.4 + crash + Math.max(0, f * T + (f * (f - vL)) / (2 * Math.sqrt(am * b)));
    const a = clamp(am * (1 - (f / v0) ** 4 - (gap < 1e3 ? (ss / Math.max(gap, 0.4)) ** 2 : 0)), -8.2, am);
    c.a += (a - c.a) * Math.min(1, dt * 6);
    c.v = Math.max(0, f + c.a * dt) * c.dir;
    c.s += c.v * dt;
    if (who === p && !p.wreck && c.a < -3.4 && c.mad <= 0 && f > 9) {
      c.mad = 5 + 4 * r.next();
      c.hl = 0.35 + 0.8 * c.bold;
      ctl.mad?.(c, sat(-c.a / 8));
    }
    c.brk = c.a < -0.9 ? 1 : c.a > -0.45 ? 0 : c.brk;
    this.lanes(c, dt, p, left, gap < 45 && vL < c.v0 * c.pace - 2.5);
    c.w = 0;
  }
  /** Перестроение: сначала поворотник, потом манёвр */
  lanes(c, dt, p, left, stuck) {
    const tr = this.tr,
      r = tr.r,
      road = this.road,
      leave = left > -20 && left < (tr.block?.lane === c.lane ? 460 : 260);
    c.next -= dt;
    if (leave && c.k >= 1 && !c.bl && c.next > 0.5) c.next = 0.1 + 0.4 * r.next();
    if (c.k >= 1 && !c.bl && c.next <= 0) this.decide(c, p, leave, left, stuck);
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
      c.x = lerp(c.x0, road.laneX(c.tl, c.s) + c.off, q);
      if (c.k > 0.55) c.lane = c.tl;
      if (c.k >= 1) {
        c.bl = 0;
        c.lane = c.tl;
      }
    } else {
      if (Math.abs(c.off) > 0.3) c.off -= Math.sign(c.off) * 0.25 * dt;
      c.x = road.laneX(c.lane, c.s) + c.off + tr.sway(c);
    }
    c.yaw = Math.atan2((c.x - xp) / dt, Math.max(Math.abs(c.v), 4) * c.dir);
  }
  decide(c, p, leave, left, stuck) {
    const tr = this.tr,
      r = tr.r,
      road = this.road,
      flee = c.fl > 0,
      gate = tr.gate,
      kept = gate && c.dir > 0 && c.s < gate.s && gate.s - c.s < 260 ? gate.lane : -1, // проход в заслоне не занимают
      Y = this.fork(c),
      way = this.choose(c, Y), // куда ему у развилки
      last = Y && (way > 0 ? Y.first : Y.first - 2), // крайний ряд его дороги
      open = L =>
        L !== kept &&
        road.lane(L, c.s + 30 * c.dir) === c.dir &&
        (!way || (way > 0 ? L >= Math.min(c.lane, last) : L <= Math.max(c.lane, last))),
      cross = way && (way > 0 ? c.lane < last : c.lane > last); // пора уходить в ряды своей дороги
    let go = 0;
    if (cross) go = way;
    else if (leave) go = this.aside(c);
    else if (flee) go = open(c.lane + 1) && r.next() < 0.72 ? 1 : -1;
    else if (stuck) go = open(c.lane - 1) && r.next() < 0.7 ? -1 : 1;
    else if (r.next() < 0.3 + tr.zeal) go = r.next() < 0.5 ? -1 : 1;
    const L = c.lane + go;
    if (go && (!open(L) || (!leave && !cross && this.room(c, L) < (tr.block?.lane === L ? 560 : 300)))) go = 0;
    c.next = flee || leave || cross ? 0.4 : r.range(2.6, 8) * (1 - 0.4 * tr.zeal);
    if (
      go &&
      !(c.big && L < 2 && !leave) &&
      (this.safe(c, L, p, flee || leave || cross) || ((leave || cross) && this.yield(c, L)))
    ) {
      c.tl = L;
      c.bl = go;
      c.blT = flee ? 0.35 : r.range(0.75, 1.3);
      c.next = r.range(4, 11);
      c.scan = 0;
    }
  }
  /** Кому на съезд, решено заранее: из левых рядов туда уже не успеть */
  choose(c, Y) {
    if (!Y) return (c.exit = 0);
    if (c.exit) return c.exit;
    const k = c.lane - Y.first;
    return (c.exit = this.tr.r.next() < (k >= 0 ? 1 : k === -1 ? 0.5 : k === -2 ? 0.55 : k === -3 ? 0.12 : 0) ? 1 : -1);
  }
  /** Просим дорогу дальним светом или сигналом */
  ask(p, far = 70) {
    const tr = this.tr;
    let b = null,
      bd = far;
    for (const c of tr.cars) {
      const d = c.s - p.s;
      if (c.state === 'drive' && c.dir > 0 && d > 3 && d < bd && Math.abs(c.x - p.x) < 1.9) {
        bd = d;
        b = c;
      }
    }
    if (b && b.fl <= 0 && b.k >= 1 && !b.bl) {
      b.fl = 2.2;
      b.next = Math.min(b.next, 0.12 + 0.5 * tr.r.next());
      if (tr.r.next() < 0.16) b.slow = 1.2;
    }
  }
  /** Стена во всю дорогу — проход есть всегда: одну машину придерживаем */
  gapInWall(p) {
    const tr = this.tr,
      B = tr.block,
      a = tr.cars
        .filter(c => c.state === 'drive' && c.dir > 0 && c.s > p.s + 15 && c.s < p.s + 320)
        .sort((x, y) => x.s - y.s);
    for (let i = 0; i < a.length; i++) {
      const full = this.road.int('M', a[i].s) & ~this.road.int('O', a[i].s);
      if (!(full & (full - 1))) continue; // ряд один — его объезжают по встречной или по полю
      let m = B && a[i].s > B.s0 - 70 && a[i].s < B.s1 + 20 ? 1 << B.lane : 0;
      const g = [];
      for (let j = i; j < a.length && a[j].s - a[i].s < 24 + a[i].L / 2; j++) {
        const b = (1 << a[j].lane) | (1 << a[j].tl);
        if ((m | b) !== m) g.push(a[j]);
        m |= b;
      }
      if ((m & full) === full) {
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
    for (const o of this.tr.cars) {
      const d = (c.s - o.s) * c.dir;
      if (o.state === 'drive' && o.dir === c.dir && o.lane === L && d > -2 && d < bd) {
        bd = d;
        b = o;
      }
    }
    if (b && b.slow <= 0) b.slow = 1.1;
    return false;
  }
  safe(c, L, p, soft) {
    const x = this.road.laneX(L, c.s),
      dir = c.dir,
      cv = c.v * dir;
    for (const o of this.tr.movers) {
      if (o === c || o.state === 'off' || o.state === 'onc' || o.state === 'cross') continue;
      if (o.lane !== L && o.tl !== L && Math.abs(o.x - x) > 2) continue;
      const d = (o.s - c.s) * dir,
        g = Math.abs(d) - (o.L + c.L) / 2,
        ov = o.v * dir,
        rv = d < 0 ? ov - cv : cv - ov;
      if (g < 4.5 + Math.max(0, rv) * 1.5) return false;
    }
    if (Math.abs(p.x - x) < 1.4 + spanX(p) / 2) {
      const d = (p.s - c.s) * dir,
        g = Math.abs(d) - (spanS(p) + c.L) / 2,
        rv = p.vS * dir - cv;
      if (d < 0 ? g < 5 + Math.max(0, rv) * (soft ? 0.95 : 1.55 - 0.5 * this.tr.zeal * c.bold) : g < 7) return false;
    }
    return true;
  }
}
