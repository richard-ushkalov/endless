// Что случилось с дорогой за годы: колеи, просадки, ямы, заплатки, трещины и их заливка. Список один на всех: по нему
// качает машину (surface.js), рисуется полотно (road/canvas.js), стоит вода (flood.js) и стучат колёса.
import { hash, noise1, sat, smooth } from '../rng.js';
import { KIND } from '../road/plan.js';
import { recall } from './memo.js';

/** Клетка дороги: в ней и ищем, что под колесом */
export const CELL = 16;
/** Виды изъянов с высотой. Номера знает и шейдер кисти */
export const FORM = { DIP: 0, PIT: 1, PATCH: 2 };

/** Край ямы неровен: во сколько раз радиус больше среднего под углом a */
export const ragged = (a, id) =>
  1 + 0.15 * Math.sin(3 * a + id * 17) + 0.1 * Math.sin(5 * a + id * 41) + 0.06 * Math.sin(9 * a + id * 73);

/** Во сколько раз неровности больше, чем на шоссе */
export const roughness = (T, s, kind = T.int('KIND', s)) =>
  kind === KIND.DIRT ? 1.7 : kind === KIND.OLD ? 1.5 : T.tunnelAt(s) ? 0.45 : 1;

export class Wear {
  /** @param road дорога: ряды, края, покрытие, туннели */
  constructor(road) {
    this.road = road;
    this.store = new WeakMap(); // у каждой дороги свой список: свернул и вернулся — считать заново не нужно
    this.fill = k => this.make(k);
    this.join = k => this.reach(k);
  }
  /** Насколько стара дорога на метре s, 0…1. Её перекладывали кусками, поэтому возраст меняется скачком на шве */
  age(s) {
    const T = this.road,
      kind = T.int('KIND', s),
      h = hash(T.seed, 331, Math.floor(s / 430)),
      a = kind === KIND.OLD ? 0.45 + 0.55 * h : kind === KIND.CITY ? 0.3 + 0.45 * h : 0.12 + 0.68 * h;
    return T.tunnelAt(s) ? a * 0.25 : a;
  }
  /** Глубина колеи на метре s */
  rut(s) {
    if (this.road.int('KIND', s) === KIND.DIRT) return 0.036 * (0.8 + 0.45 * noise1(s / 21, this.road.seed ^ 77));
    const k = 430 * Math.round(s / 430),
      near = sat(Math.abs(s - k) / 6), // у шва новой и старой дороги колея сходит на нет
      a = this.age(s) * near;
    return 0.002 + (0.005 + 0.014 * a) * a * (0.65 + 0.5 * noise1(s / 37, this.road.seed ^ 77));
  }
  /** Поперечный уклон: шоссе наклонено к обочине, двухрядная дорога горбом. Вода уходит туда */
  camber(x, s) {
    const T = this.road,
      kind = T.int('KIND', s);
    if (kind === KIND.OLD) return -0.0055 * Math.abs(x - (T.val('EL', s) + T.val('ER', s)) / 2);
    return kind === KIND.DIRT ? 0 : -0.005 * x;
  }

  /** Поперечник для полотна и воды: края, ряды, колея, уклон. mid — середина горба, null — наклон в одну сторону */
  frame(s) {
    const T = this.road,
      kind = T.int('KIND', s),
      el = T.val('EL', s),
      er = T.val('ER', s),
      hump = kind === KIND.OLD,
      dirt = kind === KIND.DIRT;
    return {
      el,
      er,
      l0: T.val('L0', s),
      lw: T.val('LW', s) || 3.5,
      al: T.val('AL', s),
      ar: T.val('AR', s),
      rut: this.rut(s),
      rough: roughness(T, s, kind),
      tilt: hump ? -0.0055 : dirt ? 0 : -0.005,
      mid: hump ? (el + er) / 2 : null,
      xoff: T.xoff,
      wet: !T.tunnelAt(s),
    };
  }
  /** Всё, что есть в клетке k. Считается один раз */
  cell(k) {
    const T = this.road;
    if (this.of !== T.sections) {
      this.of = T.sections; // другая трасса или другая ветвь
      let q = this.store.get(T.sections);
      if (!q) this.store.set(T.sections, (q = { own: new Map(), near: new Map() }));
      this.own = q.own;
      this.near = q.near;
    }
    return recall(this.own, k, this.fill, 500, 200);
  }
  make(k) {
    const T = this.road,
      seed = T.seed,
      s0 = k * CELL,
      sm = s0 + CELL / 2,
      kind = T.int('KIND', sm),
      out = { forms: [], cracks: [], nets: [] };
    if (s0 < -400) return out;
    const h = (a, b = 0) => hash(seed, 340 + a, k * 64 + b);
    if (kind === KIND.DIRT) {
      // колея грунтовки: колёса выбили в ней длинные ямы, в них и стоит вода
      for (let i = 0; i < 5; i++)
        if (h(1, i * 8) < 0.8)
          out.forms.push({
            form: FORM.DIP,
            x: T.laneX(2, sm) + (h(1, i * 8 + 1) < 0.5 ? -0.8 : 0.8) + (h(1, i * 8 + 2) - 0.5) * 0.16,
            s: s0 + CELL * h(1, i * 8 + 3),
            rx: 0.26 + 0.16 * h(1, i * 8 + 4),
            rs: 0.7 + 2.3 * h(1, i * 8 + 5) ** 1.5,
            amp: -(0.012 + 0.03 * h(1, i * 8 + 6) ** 1.3),
            rot: (h(1, i * 8 + 7) - 0.5) * 0.12,
            id: h(2, i),
          });
      return out;
    }
    const age = this.age(sm),
      old = kind === KIND.OLD,
      el = T.val('EL', sm),
      er = T.val('ER', sm),
      al = T.val('AL', sm),
      ar = T.val('AR', sm),
      lanes = T.span(sm),
      lw = T.val('LW', sm) || 3.5,
      calm = s0 < 230 || T.forkNear?.(sm, 330), // у старта и на развилке глубоких ям нет: там и так есть что ловить
      // место в колее одного из рядов
      track = (a, b, r) =>
        T.laneX(lanes[(h(a, b) * lanes.length) | 0] ?? 2, sm) +
        (h(a, b + 1) < 0.5 ? -0.8 : 0.8) +
        (h(a, b + 2) - 0.5) * r;
    // просадки: широкие и мелкие, в них и стоят лужи
    const dips = Math.floor(3.4 + 6 * age + h(1));
    for (let i = 0; i < dips; i++) {
      const b = i * 8,
        side = h(2, b + 5) < (old ? 0.35 : 0.2), // у края подстилка размыта
        off = side || i & 1; // между колеями впадины глубже: колёса их не укатывают
      out.forms.push({
        form: FORM.DIP,
        x: side
          ? (h(2, b + 6) < 0.5 ? el + 0.3 : er - 0.3) + (h(2, b + 7) - 0.5) * 0.5
          : off
            ? T.laneX(lanes[(h(2, b) * lanes.length) | 0] ?? 2, sm) +
              (h(2, b + 1) < 0.5 ? 0 : lw / 2) +
              (h(2, b + 2) - 0.5) * 0.5
            : track(2, b, 0.7),
        s: s0 + CELL * h(3, b),
        rx: 0.36 + 0.8 * h(3, b + 1) ** 1.3,
        rs: 0.8 + 2.6 * h(3, b + 2) ** 1.6,
        amp: -(0.006 + 0.015 * h(3, b + 3) ** 1.4) * (0.55 + 0.7 * age) * (off ? 1.5 : 1),
        rot: (h(3, b + 4) - 0.5) * 0.5,
        id: h(3, b + 5),
      });
    }
    // ямы: верхний слой выкрошился до щебня
    const pits = calm ? 0 : Math.floor((old ? 1.1 : 0.5) * age ** 1.3 + h(4) * 0.95);
    for (let i = 0; i < pits; i++) {
      const b = i * 8,
        big = 0.35 + 0.65 * h(5, b + 3);
      out.forms.push({
        form: FORM.PIT,
        x: h(5, b + 4) < 0.5 ? track(5, b, 0.6) : el + 0.2 + (er - el - 0.4) * h(5, b + 5), // половину можно пропустить между колёс
        s: s0 + CELL * h(6, b),
        rx: 0.13 + 0.3 * big,
        rs: 0.17 + 0.46 * big * (0.6 + 0.8 * h(6, b + 1)),
        amp: -(0.01 + (old ? 0.022 : 0.018) * big * h(6, b + 2)),
        rot: (h(6, b + 4) - 0.5) * 1.6,
        id: h(6, b + 5),
      });
    }
    // заплатки: прямоугольник на ряду, канава поперёк дороги или узкая полоса вдоль
    if (h(7) < 0.06 + 0.3 * age) {
      const t = h(8),
        trench = t < 0.16,
        long = t > 0.8;
      out.forms.push({
        form: FORM.PATCH,
        x: trench ? (al + ar) / 2 : track(9, 0, 0.8) * (long ? 1 : 1),
        s: s0 + CELL * h(8, 1),
        rx: trench ? (ar - al) / 2 + 0.3 : long ? 0.24 + 0.2 * h(8, 2) : 0.5 + 0.9 * h(8, 2),
        rs: trench ? 0.28 + 0.3 * h(8, 3) : long ? 3 + 4.6 * h(8, 3) : 0.6 + 2.9 * h(8, 3) ** 1.4,
        amp: (h(8, 4) - 0.36) * 0.0105,
        rot: trench ? (h(8, 5) - 0.5) * 0.12 : (h(8, 5) - 0.5) * 0.07,
        id: h(8, 6),
        tone: 0.62 + 0.62 * h(8, 7), // свежая чёрная, старая светлее полотна
        seal: h(8, 8) < 0.62, // край промазан битумом
      });
    }
    // край лесной дороги ничем не укреплён: он обламывается кусками, и в выбоину набивается земля
    if (old && !calm)
      for (const o of [-1, 1]) {
        const g = (a, b = 0) => h(30 + a, b + (o > 0 ? 32 : 0)),
          n = Math.floor(0.6 + (1.5 + 3 * age) * g(0));
        for (let i = 0; i < n; i++) {
          const b = i * 6,
            big = g(1, b) ** 1.6,
            dark = 0.55 + 0.6 * g(1, b + 1);
          out.forms.push({
            form: FORM.PIT,
            x: (o < 0 ? al : ar) - o * (0.02 + 0.3 * g(1, b + 2) * (0.4 + big)),
            s: s0 + CELL * g(1, b + 3),
            rx: 0.13 + 0.34 * big,
            rs: 0.16 + 0.85 * big * (0.5 + g(1, b + 4)),
            amp: -(0.016 + 0.022 * g(1, b + 5)),
            rot: (g(2, b) - 0.5) * 0.5,
            id: g(2, b + 1),
            soil: [0.058 * dark, 0.046 * dark, 0.032 * dark],
          });
        }
        // вдоль обломанного края асфальт идёт мелкими плитками
        if (g(3) < 0.25 + 0.6 * age)
          out.nets.push({
            x: (o < 0 ? al : ar) - o * (0.18 + 0.25 * g(3, 1)),
            s: s0 + CELL * g(3, 2),
            rx: 0.2 + 0.26 * g(3, 3),
            rs: 0.9 + 3.2 * g(3, 4),
            rot: 0,
            id: g(3, 5),
            size: 0.07 + 0.06 * g(3, 6),
          });
      }
    this.split(out, k, h, age, { al, ar, el, er, lw, lanes, old });
    // сетка: асфальт в колее устал и пошёл мелкими плитками
    if (h(20) < 0.5 * age ** 1.4)
      out.nets.push({
        x: track(21, 0, 0.3),
        s: s0 + CELL * h(22),
        rx: 0.28 + 0.4 * h(22, 1),
        rs: 0.7 + 2.6 * h(22, 2),
        rot: (h(22, 3) - 0.5) * 0.1,
        id: h(22, 4),
        size: 0.09 + 0.07 * h(22, 5), // плитка сетки, м
      });
    return out;
  }
  /** Трещины клетки: ломаные { x0, s0, x1, s1, w, tar }. Поперечные стучат под колесом, продольные идут по стыкам рядов */
  split(out, k, h, age, { al, ar, el, er, lw, lanes, old }) {
    const s0 = k * CELL,
      seed = this.road.seed,
      off = this.road.xoff; // узор у обеих ветвей развилки общий, хотя оси разные
    const line = (f, a, b, step, w, tar) => {
      const n = Math.max(1, Math.ceil(Math.abs(b - a) / step));
      let p = f(a);
      for (let i = 1; i <= n; i++) {
        const q = f(a + ((b - a) * i) / n);
        out.cracks.push({ x0: p[0], s0: p[1], x1: q[0], s1: q[1], w, tar });
        p = q;
      }
    };
    for (let i = 0; i < 2; i++) {
      if (h(10, i) > 0.12 + 0.62 * age) continue;
      const id = 900 + k * 2 + i,
        at = s0 + CELL * (i * 0.5 + 0.5 * h(11, i)),
        skew = (h(12, i) - 0.5) * 0.35,
        half = h(13, i), // часть трещин не доходит до другого края
        xa = half < 0.28 ? al + (ar - al) * (0.3 + 0.4 * h(14, i)) : al - 0.1,
        xb = half > 0.75 ? al + (ar - al) * (0.35 + 0.45 * h(14, i)) : ar + 0.1,
        tar = h(15, i) < 0.5,
        w = 0.002 + 0.007 * h(16, i) ** 2;
      if (xb - xa < 1.2) continue;
      const run = x =>
        at +
        skew * (x + off) +
        0.34 * noise1((x + off) / 1.9, seed ^ id) +
        0.1 * noise1((x + off) / 0.43, seed ^ (id + 7));
      line(x => [x, run(x) + 0.035 * noise1((x + off) / 0.13, seed ^ (id + 13))], xa, xb, tar ? 0.24 : 0.12, w, tar);
      out.forms.push({ form: 9, s: at, skew, xa, xb, run, lift: (0.0025 + 0.0065 * h(17, i)) * (tar ? 1 : 0.8) }); // порожек: по нему колесо и стучит
    }
    // стык рядов и край колеи: тянутся через много клеток, поэтому форму задаёт сам путь, а не клетка
    for (let i = 0; i <= lanes.length; i++) {
      const j = Math.floor((s0 + 23 * i) / 144),
        q = hash(seed, 371 + i, j),
        rim = old && (!i || i === lanes.length); // у края старой дороги продольная трещина есть почти всегда
      if (q > (rim ? 0.42 + 0.5 * age : 0.16 + 0.62 * age)) continue;
      const x = el + i * lw + (i && i < lanes.length ? 0.16 : i ? -0.34 : 0.34) * ((q * 37) % 1 < 0.5 ? 1 : -1),
        tar = (q * 91) % 1 < 0.55;
      const run = s => x + 0.17 * noise1(s / 6.1, seed ^ (411 + i)) + 0.05 * noise1(s / 0.9, seed ^ (431 + i));
      const a = Math.max(s0, j * 144 - 23 * i + 6),
        b = Math.min(s0 + CELL, (j + 1) * 144 - 23 * i - 6);
      if (b - a > 1)
        line(
          s => [run(s) + 0.03 * noise1(s / 0.17, seed ^ (451 + i)), s],
          a,
          b,
          tar ? 0.4 : 0.16,
          0.0015 + 0.005 * ((q * 53) % 1),
          tar,
        );
    }
    // короткие ветки у края старой дороги
    if (old)
      for (let i = 0; i < 3; i++) {
        if (h(18, i * 4) > 0.7 * age) continue;
        const right = h(18, i * 4 + 1) < 0.5,
          x = right ? er : el,
          s = s0 + CELL * h(18, i * 4 + 2),
          len = 0.5 + 1.1 * h(18, i * 4 + 3),
          id = 1700 + k * 4 + i;
        line(
          t => [x + (right ? -t : t), s + 0.8 * t + 0.16 * noise1(t / 0.5, seed ^ id)],
          -0.3,
          len,
          0.22,
          0.0025,
          false,
        );
      }
  }
  /** Формы с высотой, до которых можно дотянуться из клетки k */
  around(k) {
    this.cell(k);
    return recall(this.near, k, this.join, 500, 200);
  }
  reach(k) {
    const a = [];
    for (let i = k - 1; i <= k + 1; i++)
      for (const f of this.cell(i).forms) {
        const r = f.form === 9 ? 3.5 : 2.4 * Math.max(f.rs, f.rx * Math.abs(Math.sin(f.rot)) + f.rs) + 0.2;
        if (f.s + r > k * CELL && f.s - r < (k + 1) * CELL) a.push(f);
      }
    return a;
  }
  /** Сколько изъяны добавляют к высоте полотна, м */
  height(x, s) {
    const T = this.road;
    let h = 0;
    for (const f of this.around(Math.floor(s / CELL))) {
      const ds = s - f.s;
      if (f.form === 9) {
        if (ds > 4 || ds < -4 || x < f.xa || x > f.xb) continue;
        const d = (s - f.run(x)) / 0.14;
        if (d < 2.4 && d > -2.4) h += f.lift * Math.exp(-d * d);
        continue;
      }
      if (Math.abs(ds) > f.rs * 2.3 + f.rx) continue;
      h += shape(f, x - f.x, ds);
    }
    const el = T.val('EL', s);
    if (x > el && x < T.val('ER', s)) {
      const lw = T.val('LW', s) || 3.5,
        u = x - T.val('L0', s),
        xl = u - Math.floor(u / lw) * lw - lw / 2,
        d = (Math.abs(xl) - 0.8) / 0.33;
      h -= this.rut(s) * Math.exp(-d * d);
    }
    return h;
  }
}

/** Высота одной формы в точке (dx, ds) от её середины. То же самое считает кисть в road/canvas.js */
export function shape(f, dx, ds) {
  const c = Math.cos(f.rot),
    n = Math.sin(f.rot),
    u = (dx * c + ds * n) / f.rx,
    v = (ds * c - dx * n) / f.rs;
  if (f.form === FORM.DIP) return f.amp * Math.exp(-u * u - v * v);
  if (f.form === FORM.PIT) {
    const r = Math.hypot(u, v) / ragged(Math.atan2(v, u), f.id);
    return r < 1 ? f.amp * smooth(1, 0.62, r) : 0;
  }
  const d = Math.max((Math.abs(u) - 1) * f.rx, (Math.abs(v) - 1) * f.rs); // метры до края, внутри — меньше нуля
  return f.amp * sat(0.5 - d / 0.05);
}
