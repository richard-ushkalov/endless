// Поперечные улицы проспекта: машины, которые ждут своего зелёного и едут через перекрёсток под прямым углом.
// Едут по той же модели дистанции, что и поток, только вдоль x.
import { beat, side } from '../road/signal.js';
import { clamp } from '../rng.js';

const LANE = 1.7, // от оси улицы до середины ряда: правостороннее движение
  HALT = 14.6, // где стоп-линия: метры от оси проспекта
  EDGE = 9.6, // где кончается мостовая проспекта
  WALL = 14.15, // стены домов
  FAR = 62; // дальше улица тонет в темноте: там машины появляются и пропадают

export class Cross {
  constructor(tr) {
    this.tr = tr;
    this.road = tr.kit.track;
  }
  reset() {
    this.cr = null;
    this.next = { 1: 0, '-1': 0 };
  }
  /** Поставить машину: go — куда едет (1 — вправо), x — сколько метров ей до оси проспекта, v — с какой скоростью */
  put(cr, go, x, v) {
    const tr = this.tr,
      r = tr.r,
      c = tr.cars.findLast(o => o.state === 'off');
    if (!c) return null;
    tr.setType(c, r.pick(['sedan', 'sedan', 'hatch', 'suv', 'van', 'old']), r.int(1e9));
    return Object.assign(c, {
      state: 'cross',
      cr,
      go,
      x: -go * x,
      s: cr.s - go * LANE,
      yaw: (go * Math.PI) / 2,
      v: 0,
      vn: v, // скорость носом вперёд
      a: 0,
      dir: 1,
      lane: 9,
      tl: 9,
      k: 1,
      bl: 0,
      w: 0,
      bold: r.next(),
      wait: 0.4 + 0.8 * r.next(),
      min: 9,
      seen: false,
      haz: 0,
      brk: 0,
      hl: 0,
      fl: 0,
      mad: 0,
      cop: 0,
      horn: 0,
      id: ++tr.n,
    });
  }
  /** Видно ли игроку дальний конец улицы: до самого перекрёстка его прячет угловой дом */
  sees(p, cr, side) {
    const a = Math.abs(cr.s - p.s) - 10.5; // метров до угла вдоль проспекта
    return a < 1 || ((WALL - side * p.x) * (a + 12.2)) / a + side * p.x > FAR - 6;
  }
  step(dt, p) {
    const F = this.tr.face,
      cr = this.road.nextCrossing(p.s + 14 * F, F),
      d = cr ? (cr.s - p.s) * F : 1e3,
      r = this.tr.r;
    if (d > 300) return;
    const fresh = cr.s !== this.cr;
    if (fresh) {
      // очередь, которая уже ждёт своего зелёного
      this.cr = cr.s;
      for (const go of [1, -1]) {
        let x = HALT + 3.4;
        for (let n = r.int(3); n > 0; n--, x += 6 + 5 * r.next()) this.put(cr, go, x, 0);
        this.next[go] = 1 + 3 * r.next();
      }
    }
    for (const go of [1, -1])
      if ((this.next[go] -= dt) < 0) {
        if (this.sees(p, cr, -go)) continue;
        this.next[go] = 1.7 + 3.2 * r.next() ** 2;
        let queue = 0;
        for (const o of this.tr.cars) if (o.state === 'cross' && o.go === go && o.x * go < -HALT) queue++;
        if (queue < 3) this.put(cr, go, FAR - 3, 10);
      }
  }
  /** Кто едет по проспекту и вот-вот окажется на пути c: через сколько секунд он тут и сколько пробудет */
  threat(c, p) {
    let t = 9;
    const at = (o, os, ov, oL) => {
      const d = (c.s - os) * Math.sign(ov || 1) - oL / 2 - c.W / 2;
      if (d < -oL - c.W || Math.abs(ov) < 2) return;
      t = Math.min(t, Math.max(0, d) / Math.abs(ov));
    };
    at(p, p.s, p.vS, p.L);
    // кто уже тормозит перед своим красным, не помеха
    for (const o of this.tr.cars)
      if (o.state === 'drive' && o.halts !== c.cr.s && Math.abs(o.s - c.s) < 90) at(o, o.s, o.v, o.L);
    return t;
  }
  /** Едет ли кто-нибудь через перекрёсток cr */
  busy(cr) {
    return this.tr.cars.some(o => o.state === 'cross' && o.cr.s === cr.s && o.vn > 1 && Math.abs(o.x) < 20);
  }
  drive(c, dt, p, ctl) {
    const tr = this.tr,
      nose = c.x * c.go + c.L / 2, // где передний бампер: меньше нуля — ещё не доехал до оси проспекта
      u = beat(c.cr, tr.t),
      open = side(u) === 2,
      vmax = 9.5 + 3.5 * c.bold;
    let gap = 1e3,
      vL = 0;
    if (nose < -HALT + 0.3 && !(open && c.wait <= 0)) gap = -HALT - nose;
    if (open && c.vn < 0.5) c.wait -= dt;
    // впереди идущий в том же ряду и всё, что стоит поперёк пути
    for (const o of [...tr.movers, tr.guard]) {
      if (o === c || o.state === 'off' || o.state === 'onc') continue;
      const same = o.state === 'cross',
        w = same ? o.W : o.L,
        l = same ? o.L : o.W;
      if (Math.abs(o.s - c.s) > (w + c.W) / 2 + 0.3) continue;
      if (same && o.go !== c.go) continue;
      const d = (o.x - c.x) * c.go - (c.L + l) / 2;
      if (d < -1 || d > gap) continue;
      if (!same && Math.abs(o.v) > 3) continue; // едущих по проспекту считает threat()
      gap = d;
      vL = same ? o.vn : 0;
    }
    if (Math.abs(p.s - c.s) < (p.L + c.W) / 2 + 0.3 && Math.abs(p.vS) < 3) {
      const d = (p.x - c.x) * c.go - (c.L + p.W) / 2;
      if (d > -1 && d < gap) {
        gap = d;
        vL = 0;
      }
    }
    // на красный по проспекту летит кто-то ещё: перед выездом пережидаем, на середине бьём по тормозам и сигналим
    const t = this.threat(c, p),
      out = nose < -EDGE;
    let hit = false;
    if (t < 9 && nose < EDGE + c.L) {
      const need = out ? (-EDGE - nose) / Math.max(c.vn, 3) + 1.2 : 0;
      if (out && nose > -HALT - 3 && t < need + 2.4) gap = Math.min(gap, Math.max(0.3, -EDGE - 1 - nose));
      else if (!out && t < 1.5 && t > 0.15 && c.vn > 2) hit = true;
    }
    const am = 2.1,
      ss = 1.9 + Math.max(0, c.vn * 1.1 + (c.vn * (c.vn - vL)) / (2 * Math.sqrt(am * 2.8)));
    let a = clamp(am * (1 - (c.vn / vmax) ** 4 - (gap < 900 ? (ss / Math.max(gap, 0.3)) ** 2 : 0)), -7.5, am);
    if (hit) {
      a = -7.5;
      if (c.horn <= 0) {
        c.horn = 4;
        c.hl = 0.6;
        ctl.mad?.(c, 0.9);
      }
    }
    if (c.horn > 0) c.horn -= dt;
    if (c.hl > 0) c.hl -= dt;
    c.a += (a - c.a) * Math.min(1, dt * 7);
    c.vn = Math.max(0, c.vn + c.a * dt);
    c.x += c.vn * c.go * dt;
    c.brk = c.a < -0.9 || c.vn < 0.1 ? 1 : c.a > -0.4 ? 0 : c.brk;
    if (c.x * c.go > FAR || (p.s - c.s) * tr.face > 70) tr.hide(c);
  }
}
