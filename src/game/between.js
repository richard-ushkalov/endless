// Кадр между тактами. Физика считает заезд ровно 120 раз в секунду, а экран обновляется 60, 144 или 165 раз. Если рисовать
// последний готовый такт, на экране 144 Гц каждый шестой кадр стоит на месте, и движение рвётся на любой видеокарте.
// Поэтому кадр рисуется по месту между двумя последними тактами: картинка отстаёт от расчёта меньше чем на такт, зато
// движется ровно, и замедление после аварии тоже. После кадра всё встаёт обратно: заезд об этом не знает.

const TICK = 1 / 120,
  TAU = 6.283185307;

/*
 * Что у предмета движется. read снимает числа, write ставит их обратно; turns — номера углов, которые бегут по кругу;
 * place — сколько первых чисел — место, м: сдвинулось за такт дальше LEAP, значит, предмет переставили. У часов leap свой;
 * past — где он был такт назад, если запомнить не успели
 */
const LEAP = 2;

/** Тело из расчёта: своя машина, задетая, обломок, сбитый предмет */
const BODY = {
  place: 3,
  turns: [3, 12, 13, 14, 15],
  read(b, a) {
    a[0] = b.p.x;
    a[1] = b.p.y;
    a[2] = b.p.z;
    a[3] = b.psi ?? 0;
    a[4] = b.q.x;
    a[5] = b.q.y;
    a[6] = b.q.z;
    a[7] = b.q.w;
    if (!b.wheels) return 8;
    for (let i = 0; i < 4; i++) {
      const w = b.wheels[i];
      a[8 + i] = w.comp;
      a[12 + i] = w.spin;
      a[16 + i] = w.steer;
    }
    return 20;
  },
  write(b, a) {
    b.p.set(a[0], a[1], a[2]);
    if (b.psi !== undefined) b.psi = a[3];
    b.q.set(a[4], a[5], a[6], a[7]);
    b.sync();
    if (!b.wheels) return;
    for (let i = 0; i < 4; i++) {
      const w = b.wheels[i];
      w.comp = a[8 + i];
      w.spin = a[12 + i];
      w.steer = a[16 + i];
    }
  },
  past(b, a) {
    a[0] -= b.v.x * TICK;
    a[1] -= b.v.y * TICK;
    a[2] -= b.v.z * TICK;
  },
};
/** Место машины потока; кузов на пружинах, пока её ведёт программа */
const LANE = {
  place: 3,
  turns: [3, 11],
  read(c, a) {
    const r = c.ride;
    a[0] = c.x;
    a[1] = c.s;
    a[2] = c.y;
    a[3] = c.yaw;
    a[4] = r.y;
    a[5] = r.pitch;
    a[6] = r.roll;
    for (let i = 0; i < 4; i++) a[7 + i] = r.comp[i];
    a[11] = r.spin;
    return 12;
  },
  write(c, a) {
    const r = c.ride;
    c.x = a[0];
    c.s = a[1];
    c.y = a[2];
    c.yaw = a[3];
    r.y = a[4];
    r.pitch = a[5];
    r.roll = a[6];
    for (let i = 0; i < 4; i++) r.comp[i] = a[7 + i];
    r.spin = a[11];
  },
  past(c, a) {
    a[1] -= c.v * TICK;
  },
};
/** Двери, капот, багажник, повисшие бамперы */
const FIT = {
  place: 0,
  turns: [],
  read(f, a) {
    let n = 0;
    for (const d of f.doors) a[n++] = d ? d.a : 0;
    a[n++] = f.hood.a;
    a[n++] = f.trunk.a;
    for (const b of f.bump) a[n++] = b.tilt;
    return n;
  },
  write(f, a) {
    let n = 0;
    for (const d of f.doors) {
      if (d) d.a = a[n];
      n++;
    }
    f.hood.a = a[n++];
    f.trunk.a = a[n++];
    for (const b of f.bump) b.tilt = a[n++];
  },
};
/** Объект, у которого движутся обычные поля */
const plain = (keys, turns = [], leap = 0) => ({
  place: leap ? 1 : 0,
  leap,
  turns: turns.map(k => keys.indexOf(k)),
  read(o, a) {
    for (let i = 0; i < keys.length; i++) a[i] = o[keys[i]];
    return keys.length;
  },
  write(o, a) {
    for (let i = 0; i < keys.length; i++) o[keys[i]] = a[i];
  },
});
const CLOCK = plain(['t'], [], 0.05),
  HANDS = plain(['steer']),
  START = plain(['t', 'door', 'push', 'dome', 'shade'], [], 0.05),
  NECK = plain(['0', '1', '2', '3', '4', '5']),
  HEAD = plain(['t', 'mp', 'level']),
  SEAT = plain(['x', 'y', 'z', 'r']),
  SPOT = plain(['x', 's']),
  POINT = plain(['x', 'y', 'z']),
  HELI = plain(['yaw', 'pitch', 'roll', 'q'], ['q']),
  FALL = plain(['a']);

export class Between {
  constructor(G) {
    this.G = G;
    this.seen = new WeakMap();
    this.mix = new Float64Array(24);
    this.shown = [];
    this.n = 0;
  }
  /** Всё, что было запомнено, больше не годится: мир начался заново */
  reset() {
    this.n++;
  }
  /** Всё, что движется тактами и видно в кадре */
  each(f) {
    const { car, fit, head, tr, start, parts, clutter, timber, police } = this.G;
    f(CLOCK, this.G);
    f(HANDS, car.driver);
    f(START, start);
    f(BODY, car);
    if (fit.open) f(FIT, fit);
    f(NECK, head.p);
    f(HEAD, head);
    f(SEAT, head.sit);
    for (const c of tr.all) {
      if (c.state === 'off') continue;
      f(LANE, c);
      if (c.state !== 'loose') continue;
      f(BODY, c.body);
      if (c.fit.open) f(FIT, c.fit);
    }
    for (const o of parts.items) f(BODY, o.b);
    for (const o of clutter.fly) if (o.b) f(BODY, o.b);
    for (const e of timber.live) if (e.fall) f(FALL, e.fall);
    const h = police.heli;
    if (h.on) {
      f(HELI, h);
      f(POINT, h.p);
      f(SPOT, h.a);
    }
  }
  /** Перед последним тактом кадра: запомнить, где всё сейчас */
  mark() {
    this.n++;
    this.each(this.keep);
  }
  keep = (kind, o) => {
    let q = this.seen.get(o);
    if (!q) this.seen.set(o, (q = { kind, o, was: new Float64Array(24), now: new Float64Array(24), n: 0 }));
    kind.read(o, q.was);
    q.n = this.n;
  };
  /** Поставить всё на время кадра. acc — сколько секунд прошло после последнего такта */
  show(acc) {
    this.k = Math.min(1, acc / TICK);
    this.shown.length = 0;
    this.each(this.put);
  }
  put = (kind, o) => {
    let q = this.seen.get(o);
    if (!q) {
      this.keep(kind, o);
      q = this.seen.get(o);
      q.n = -1;
    }
    const { was, now } = q,
      a = this.mix,
      back = 1 - this.k,
      n = kind.read(o, now);
    if (q.n !== this.n) {
      // появилось в этот же такт
      if (!kind.past) return;
      was.set(now);
      kind.past(o, was);
    }
    const leap = kind.leap || LEAP;
    for (let i = 0; i < kind.place; i++) if (Math.abs(now[i] - was[i]) > leap) return;
    for (let i = 0; i < n; i++) a[i] = now[i] - (now[i] - was[i]) * back;
    for (const i of kind.turns) {
      const d = now[i] - was[i];
      a[i] = now[i] - (d - TAU * Math.round(d / TAU)) * back;
    }
    kind.write(o, a);
    this.shown.push(q);
  };
  /** Кадр нарисован: вернуть всё на место, до последнего знака */
  back() {
    for (const q of this.shown) q.kind.write(q.o, q.now);
    this.shown.length = 0;
  }
}
