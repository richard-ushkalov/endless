// Стартовая площадка как полотно: её трещины, просадки, заплатки и краска. Всё это — мазки той же кисти, что и на дороге,
// только места заданы руками, поэтому площадку можно срисовать с фотографии: добавил строку — появилась ямка или черта.
import { hash, noise1 } from '../rng.js';
import { CELL, FORM, shape } from '../sim/wear.js';
import { BAY_L, BAY_W, LOT, rim, ROWS } from './lot.js';

const h = (a, b = 0) => hash(20261227, a, b),
  WHITE = [0.46, 0.45, 0.41],
  YELLOW = [0.4, 0.22, 0.03],
  BLUE = [0.05, 0.11, 0.24];

/** Просадки, где копится вода: x, метр, полуразмеры, глубина */
const HOLLOWS = [
  [24.6, -101.6, 1.5, 2.3, 0.019],
  [20.4, -98.2, 0.9, 1.7, 0.014],
  [22.4, -106.4, 0.8, 0.6, 0.012],
  [29.8, -94.6, 2.1, 1.3, 0.021],
  [33.7, -101.9, 1.1, 0.8, 0.015],
  [17.1, -104.2, 0.7, 1.2, 0.013],
  [26.2, -86.4, 1.3, 2.6, 0.018],
  [21.2, -74.5, 1.0, 2.2, 0.016],
  [36.4, -93.2, 0.9, 1.4, 0.014],
];
/** Выбоины */
const PITS = [
  [23.2, -96.7, 0.34, 0.42, 0.03],
  [27.4, -99.8, 0.22, 0.27, 0.024],
  [19.2, -88.6, 0.3, 0.46, 0.028],
  [31.6, -88.1, 0.26, 0.3, 0.022],
  [22.6, -64.2, 0.32, 0.5, 0.03],
];
/** Заплатки: x, метр, полуразмеры, поворот, тон, битум по краю */
const PATCHES = [
  [28.9, -103.4, 1.3, 0.9, 0.03, 0.7, 1],
  [18.6, -95.1, 0.8, 1.9, -0.04, 0.8, 1],
  [25.3, -91.2, 2.4, 0.42, 0.02, 0.66, 0],
  [34.6, -97.7, 1.0, 1.5, 0.05, 1.2, 1],
  [21.8, -80.7, 1.4, 1.1, -0.02, 0.72, 1],
];

/** Износ площадки: те же ответы, что у Wear, поэтому полотно и расчёт воды разницы не видят */
export class YardWear {
  constructor() {
    this.list = [];
    this.memo = new Map();
    const put = (form, x, s, rx, rs, amp, more) =>
      this.list.push({ form, x, s, rx, rs, amp, rot: 0, id: h(1, this.list.length), ...more });
    for (const q of HOLLOWS) put(FORM.DIP, q[0], q[1], q[2], q[3], -q[4]);
    for (const q of PITS) put(FORM.PIT, q[0], q[1], q[2], q[3], -q[4]);
    for (const q of PATCHES) put(FORM.PATCH, q[0], q[1], q[2], q[3], 0.004, { rot: q[4], tone: q[5], seal: !!q[6] });
    // остальное — мелочь, для которой места не важны
    for (let i = 0; i < 70; i++) {
      const s = LOT.in[0] + h(2, i) * (LOT.out[1] - LOT.in[0]),
        r = rim(s);
      if (r < LOT.left + 3) continue;
      put(
        FORM.DIP,
        LOT.left + h(3, i) * (r - LOT.left),
        s,
        0.5 + 1.1 * h(4, i),
        0.5 + 1.4 * h(5, i),
        -0.004 - 0.009 * h(6, i),
      );
    }
  }
  /** Поперечник: колей нет, края — по бордюрам, уклон к выезду */
  frame(s) {
    return {
      el: 0,
      er: 0,
      l0: 0,
      lw: 3,
      al: LOT.left,
      ar: Math.max(rim(s), LOT.left),
      rut: 0,
      rough: 1,
      tilt: -0.003,
      mid: 27,
      xoff: 0,
      wet: true,
    };
  }
  cell(k) {
    let c = this.memo.get(k);
    if (c) return c;
    c = { forms: [], cracks: [], nets: [] };
    this.memo.set(k, c);
    const a = k * CELL,
      b = a + CELL;
    if (b < LOT.in[0] || a > LOT.out[1]) return c;
    c.forms = this.list.filter(f => f.s >= a && f.s < b);
    const line = (f, p, q, step, w, tar) => {
      const n = Math.ceil(Math.abs(q - p) / step);
      let u = f(p);
      for (let i = 1; i <= n; i++) {
        const v = f(p + ((q - p) * i) / n);
        c.cracks.push({ x0: u[0], s0: u[1], x1: v[0], s1: v[1], w, tar });
        u = v;
      }
    };
    const left = LOT.left - 0.3,
      right = Math.max(rim(a), rim(b)) + 0.3;
    if (right < left + 3) return c;
    // швы укладки: полосами по четыре метра, часть залита
    for (let i = 1; i * 4.1 + left < right; i++) {
      const tar = h(11, i) < 0.5,
        x = left + i * 4.1;
      line(
        s => [x + 0.05 * noise1(s / 1.3, 700 + i) + 0.02 * noise1(s / 0.15, 730 + i), s],
        a,
        b,
        tar ? 0.4 : 0.16,
        0.0022,
        tar,
      );
    }
    // поперечные трещины
    for (let i = 0; i < 2; i++) {
      const id = k * 4 + i;
      if (h(12, id) < 0.35) continue;
      const s = a + CELL * h(13, id),
        q = h(14, id) * 0.5,
        x0 = left + (right - left) * q,
        x1 = right - (right - left) * h(15, id) * 0.4,
        tar = h(16, id) < 0.4;
      line(
        x => [
          x,
          s + 0.5 * noise1(x / 2.7, 800 + id) + 0.12 * noise1(x / 0.5, 850 + id) + 0.03 * noise1(x / 0.12, 890 + id),
        ],
        x0,
        x1,
        tar ? 0.24 : 0.13,
        0.002 + 0.006 * h(17, id),
        tar,
      );
    }
    for (let i = 0; i < 2; i++)
      if (h(18, k * 4 + i) < 0.55)
        c.nets.push({
          x: left + 1 + h(19, k * 4 + i) * (right - left - 2),
          s: a + CELL * h(20, k * 4 + i),
          rx: 0.5 + 0.9 * h(21, k * 4 + i),
          rs: 0.5 + 1.2 * h(22, k * 4 + i),
          rot: h(23, k * 4 + i) * 3,
          id: h(24, k * 4 + i),
          size: 0.1 + 0.06 * h(25, k * 4 + i),
        });
    return c;
  }
  camber(x) {
    return -0.003 * Math.abs(x - 27);
  }
  height(x, s) {
    let z = 0;
    for (let k = Math.floor((s - 8) / CELL); k <= Math.floor((s + 8) / CELL); k++)
      for (const f of this.cell(k).forms)
        if (Math.abs(s - f.s) < f.rs * 2.4 + f.rx && Math.abs(x - f.x) < f.rx * 2.4 + f.rs)
          z += shape(f, x - f.x, s - f.s);
    return z;
  }
}

/** Краска площадки. Красили её не раз: старый слой чуть в стороне, новый поверх, оба вытерты */
export function paintYard(ink, a, b) {
  const near = (s, r) => s + r > a && s - r < b,
    old = { color: WHITE, thick: 0.0012, wear: 0.8, id: 0.31 },
    white = { color: WHITE, thick: 0.0016, wear: 0.28, id: 0.77 },
    yellow = { color: YELLOW, thick: 0.0015, wear: 0.46, id: 0.52 },
    blue = { color: BLUE, thick: 0.0012, wear: 0.42, id: 0.13 };
  for (const [n, layer] of [old, white].entries())
    for (const r of ROWS) {
      const dx = n ? 0 : 0.09,
        ds = n ? 0 : -0.14;
      for (let i = 0; i <= r.n; i++) {
        const o = (i - 0.5) * BAY_W,
          x = r.x + (r.yaw ? 0 : o) + dx,
          s = r.s + (r.yaw ? o : 0) + ds;
        if (near(s, BAY_L)) ink.box(x, s - a, r.yaw ? BAY_L : 0.11, r.yaw ? 0.11 : BAY_L, 0, layer);
      }
    }
  // место для инвалидов: синий прямоугольник, белый знак поверх
  const p = [ROWS[1].x, ROWS[1].s + 5 * BAY_W];
  if (near(p[1], 3)) {
    ink.box(p[0], p[1] - a, 1.7, 1.7, 0, blue);
    ink.box(p[0] + 0.05, p[1] - a + 0.42, 0.24, 0.24, 0.78, white);
    ink.line(
      [
        [p[0] - 0.02, p[1] - a + 0.25],
        [p[0] - 0.02, p[1] - a - 0.18],
        [p[0] + 0.34, p[1] - a - 0.18],
        [p[0] + 0.5, p[1] - a - 0.55],
      ],
      0.11,
      white,
    );
    ink.line(
      Array.from({ length: 12 }, (_, i) => [
        p[0] - 0.02 + 0.42 * Math.cos(2.2 + i * 0.36),
        p[1] - a - 0.24 + 0.42 * Math.sin(2.2 + i * 0.36),
      ]),
      0.09,
      white,
    );
  }
  for (const [x, s] of [
    [22, -86],
    [22.5, -52],
  ])
    if (near(s, 3)) {
      ink.arrow(x + 0.12, s - a - 0.2, 3.4, old);
      ink.arrow(x, s - a, 3.4, white);
    }
  // у крыльца кафе стоять нельзя: жёлтая зебра
  for (let i = 0; i < 9; i++) {
    const s = LOT.cafe.s0 + 12 + i * 0.9;
    if (near(s, 1.2))
      ink.line(
        [
          [LOT.right - 1.7, s - a - 0.5],
          [LOT.right - 0.15, s - a + 0.5],
        ],
        0.14,
        yellow,
      );
  }
  if (near(LOT.cafe.s0 + 15.6, 6)) ink.box(LOT.right - 1.75, LOT.cafe.s0 + 15.6 - a, 0.11, 8.4, 0, yellow);
}
