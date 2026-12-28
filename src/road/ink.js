// Мазки краски и формы износа: что лежит на полотне и какой толщины. Печатает их кисть (draw/brush.js), а колесо
// чувствует (road/paint.js), поэтому список один.

/** Что умеет кисть. Первые три — формы из sim/wear.js */
export const INK = { DIP: 0, PIT: 1, PATCH: 2, CRACK: 3, TAR: 4, NET: 5, LINE: 6, BOX: 7, TIP: 8, GLYPH: 9 };

/** Список мазков одного листа. Мазки ложатся в том порядке, в каком их добавили */
export class Strokes {
  constructor(cap = 512) {
    this.n = 0;
    this.grow(cap);
  }
  grow(cap) {
    const was = this.a;
    this.cap = cap;
    this.a = new Float32Array(cap * 12);
    if (was) this.a.set(was);
  }
  clear() {
    this.n = 0;
    return this;
  }
  put(kind, x, s, rx, rs, rot = 0, id = 0, amp = 0, c = [0, 0, 0, 0]) {
    if (this.n === this.cap) this.grow(this.cap * 2);
    this.a.set([x, s, rx, rs, rot, kind, id, amp, ...c], this.n++ * 12);
    return this;
  }
  /** Отрезок от точки до точки, w — половина ширины */
  seg(kind, x0, s0, x1, s1, w, id = 0, amp = 0, c) {
    const dx = x1 - x0,
      ds = s1 - s0;
    return this.put(kind, (x0 + x1) / 2, (s0 + s1) / 2, Math.hypot(dx, ds) / 2, w, Math.atan2(ds, dx), id, amp, c);
  }
  /** Ломаная краской: pts — точки [x, s], w — ширина, m; ink — { color, thick, wear }: толщина слоя в метрах, износ — доля осыпавшейся краски */
  line(pts, w, ink) {
    for (let i = 1; i < pts.length; i++)
      this.seg(INK.LINE, ...pts[i - 1], ...pts[i], w / 2, ink.id ?? 0.3, ink.thick, [...ink.color, ink.wear]);
    return this;
  }
  /** Прямоугольник краской, w на h метров */
  box(x, s, w, h, rot, ink) {
    return this.put(INK.BOX, x, s, w / 2, h / 2, rot, ink.id ?? 0.6, ink.thick, [...ink.color, ink.wear]);
  }
  /** Стрелка остриём вперёд, h — длина */
  arrow(x, s, h, ink, rot = 0) {
    const c = Math.cos(rot),
      n = Math.sin(rot),
      at = q => [x - n * q, s + c * q];
    this.box(...at(-h * 0.2), 0.15, h * 0.6, rot, ink);
    return this.put(INK.TIP, ...at(h * 0.3), 0.36, h * 0.2, rot, 0.4, ink.thick, [...ink.color, ink.wear]);
  }
}
