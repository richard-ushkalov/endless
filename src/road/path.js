// Ось дороги и её поперечник: страницы по 512 м, в каждой на каждый метр — место в пространстве, кривизна, уклон,
// ряды, стены, свет. Страницы считаются по порядку от начала, поэтому один номер трассы даёт одну дорогу.
import { lerp, noise1, sat, smooth } from '../rng.js';
import { BLOCK, MOOD, SIDE } from './plan.js';
import { FORK, between, tight, widen } from './fork.js';
import { LOT, beyond, isle, lotNear, rim } from './lot.js';
import { route } from './route.js';
import { sky } from './weather.js';

export const PAGE = 512;
const FIRST = -2; // с какой страницы начинается дорога
const F64 = ['X', 'Y', 'Z', 'H'];
const F32 = [
  ...['K', 'G', 'VK', 'NX', 'NZ', 'UX', 'UY', 'UZ'], // кривизна, уклон, кривизна профиля, вправо и вверх
  ...['L0', 'LW', 'EL', 'ER', 'AL', 'AR', 'WL', 'WR', 'OX', 'GRIP', 'PACE'], // ряды, краевые линии, асфальт, стены, встречная
  ...['BL', 'BR', 'KERB'], // край полотна, за которым начинается земля; высота тротуара
  ...['lamp', 'led', 'fog', 'town', 'wood', 'CITY', 'WATER', 'HILLS'], // настроение и земля вокруг
  ...['RYEL', 'RYER'], // рожь слева и справа: 0 — её нет, 1 — подступает к самой дороге
  'LEAF', // сколько на земле листьев, 0…1
  'PINE', // земля в хвое: 1 — сосновая роща, 0 — лиственный ковёр
  'WET', // мокрая ли дорога: 0 — дождя здесь не было
  'HAIR', // подход к шпильке и она сама: там цветной асфальт и полосы торможения
];
const U8 = ['M', 'O', 'KIND', 'TL', 'TR'];

/** Полосы земли: на таком расстоянии от стены взяты высоты */
export const BANDS = [0, 1.2, 3, 6, 10, 16, 24, 36, 54, 80, 125, 210, 400];
export const ROWS = PAGE / 4; // высоты земли — через 4 м
const NB = BANDS.length;

/** Отбойник: до его середины и до другой стороны; сколько леса за ним, м */
const THIN = 0.25,
  WILD = 34,
  OPEN = 390, // м поля по каждую сторону: дальше земля не нарисована, но туда и не доехать — раньше найдётся другая дорога
  OUT = 70, // кто заехал по полю так далеко вбок, того стены чужого участка уже не касаются
  AROUND = { hw: true, bridge: true, fork: true, ramp: true }; // где за отбойником лес, а не стена
/** Ряд закрывается за Z метров, следующий — через GAP */
const Z = 80,
  GAP = 105;

/**
 * Поле: пологие волны, одни и те же для любой дороги, потому что считаются от места в мире. Свернул на другую — земля под
 * колёсами осталась прежней
 */
const rise = (x, z, seed) =>
  0.2 * noise1(x / 47 + noise1(z / 83, seed + 5), seed + 11) +
  0.13 * noise1(z / 39 + noise1(x / 71, seed + 6), seed + 12);

function joint(a, b) {
  const A = a.shape,
    B = b.shape,
    s = b.s0,
    list = [];
  if (A !== B && b.type !== 'ramp') {
    const same = i => (A.open >> i) & 1 && (B.open >> i) & 1 && ((A.op >> i) & 1) === ((B.op >> i) & 1);
    const keep = [];
    for (let i = 0; i < 8; i++) if (same(i)) keep.push(i);
    const lo = keep[0],
      hi = keep[keep.length - 1];
    const shut = [],
      open = [];
    for (let i = 0; i < 8; i++) {
      if ((A.open >> i) & 1 && !same(i)) shut.push(i);
      if ((B.open >> i) & 1 && !same(i)) open.push(i);
    }
    // сначала закрываются крайние, открываются — ближние к тем, что остались
    const far = i => (i > hi ? i - hi : lo - i);
    shut.sort((p, q) => far(p) - far(q) || p - q);
    open.sort((p, q) => far(p) - far(q) || q - p);
    shut.forEach((i, n) => {
      const e = s - 50 - GAP * n;
      list.push({ i, left: i < lo, shut: true, a: e - Z, b: e });
    });
    open.forEach((i, n) => {
      const e = s + 40 + 80 * n;
      list.push({ i, left: i < lo, shut: false, a: e, b: e + 60 });
    });
    return { s, a, b, list, lo, hi };
  }
  return { s, a, b, list, lo: 0, hi: 0, same: true };
}

export class Path {
  constructor(seed, only) {
    this.start(seed, only);
  }
  /** from — дорогу строят на ходу посреди поля: { base — первая страница, pose — курс и место её начала, at — метр, где на
   *  неё выезжают, side — с какой стороны рожь, until — докуда она тянется, type, mood, key — из какого числа её рисунок } */
  start(seed, only = this.only, way = '', from = null) {
    this.seed = seed;
    this.from = from;
    this.base = from ? from.base : (only?.base ?? FIRST); // первая страница
    this.only = only; // 'hw' — одно шоссе, для проверок
    this.way = way; // куда свернули на развилках
    this.cut = null; // последняя развилка, на которой ушли направо: позади неё ось и номера рядов чужие
    this.xoff = FORK.off * [...way].filter(c => c === '1').length; // узор асфальта у обеих ветвей общий
    this.route = route(from ? from.key : seed, only, way, from);
    this.sections = [this.route.next().value];
    this.joints = [null];
    this.pages = new Map();
    this.last = this.base - 1;
  }

  // ---------- участки
  /** Номер участка на метре s; недостающие участки достраиваются */
  section(s) {
    const L = this.sections;
    while (L[L.length - 1].s1 <= s + 700) {
      const q = this.route.next().value;
      this.joints.push(joint(L[L.length - 1], q));
      L.push(q);
    }
    let a = 0,
      b = L.length - 1;
    while (a < b) {
      const m = (a + b + 1) >> 1;
      if (L[m].s0 <= s) a = m;
      else b = m - 1;
    }
    return a;
  }
  /** Участок на метре s */
  on(s) {
    return this.sections[this.section(s)];
  }
  /** Развилка рядом с метром s: участок с «носом», от которого не дальше r метров */
  forkNear(s, r) {
    for (let i = this.section(s + r); i >= 0; i--) {
      const q = this.sections[i];
      if (q.type === 'fork' && Math.abs(q.nose - s) < r) return q;
      if (q.s1 < s - r) return null;
    }
    return null;
  }
  /** Стать второй ветвью развилки q дороги main: до «носа» та же дорога, но от своей оси, дальше — съезд */
  branch(main, q) {
    this.start(main.seed, main.only, main.way.slice(0, q.f).padEnd(q.f, '0') + '1', main.from);
    this.cut = { s: q.nose, turn: q.turn };
    this.last = Math.floor((q.nose - 1100) / PAGE) - 1;
    if (this.last < this.base) this.last = this.base - 1;
    for (const [n, p] of main.pages) if (n <= this.last) this.pages.set(n, p);
    return this;
  }
  /** С какого метра начинают: обычно с нулевого, а на своей дороге — с её начала. На кольце — со второго круга, чтобы и
   *  позади уже была дорога */
  get home() {
    const { fig, s0 } = this.sections[0];
    return this.only?.base === undefined ? 0 : s0 + 40 + (fig?.closed ? fig.len : 0);
  }
  /** Отрезок целиком лежит на шоссе, и до стыков с другими участками не ближе m метров */
  plain(a, b, m = 0) {
    if (this.from && a - m < this.from.until + 60) return false; // здесь выезжают из поля
    for (let i = this.section(a - m); i < this.sections.length; i++) {
      const q = this.sections[i];
      if (q.type !== 'hw' || q.fig) return false;
      if (q.s1 > b + m) return true;
      this.section(b + m);
    }
    return false;
  }

  // ---------- страницы
  page(n) {
    if (n < this.base) n = this.base;
    while (this.last < n) this.grow();
    return this.pages.get(n);
  }
  grow() {
    const n = ++this.last,
      p = { s0: n * PAGE, land: new Float32Array((ROWS + 1) * NB * 4), done: new Uint8Array(ROWS + 1), rows: 0 };
    for (const k of F64) p[k] = new Float64Array(PAGE + 1);
    for (const k of F32) p[k] = new Float32Array(PAGE + 1);
    for (const k of U8) p[k] = new Uint8Array(PAGE + 1);
    this.pages.set(n, p);
    this.axis(p, this.pages.get(n - 1));
    for (let j = 0; j <= PAGE; j++) this.across(p, j, p.s0 + j);
  }
  /** Ось: интеграл кривизны и уклона */
  axis(p, prev) {
    let h = 0,
      x = 0,
      y = 0,
      z = 0;
    if (prev) [h, x, y, z] = prev.end;
    else if (this.from) [h, x, y, z] = this.from.pose;
    else if (this.origin) [h, x, y, z] = this.origin;
    else if (this.sections[0].fig) [h, x, y, z] = this.sections[0].fig.pose;
    const nose = this.cut?.s ?? -1e9;
    for (let j = 0; j <= PAGE; j++) {
      const s = p.s0 + j,
        q = this.on(s),
        still = this.join ? smooth(25, 130, Math.abs(s - this.join.s)) : 1,
        k = q.k(s) * still,
        g = q.g(s) * still;
      if (j === PAGE) p.end = [h, x, y, z];
      const c = Math.cos(h),
        n = Math.sin(h);
      if (s === nose) {
        // у съезда ось своя: она правее
        x += c * FORK.off;
        z += n * FORK.off;
      }
      const off = s < nose ? FORK.off : 0;
      p.X[j] = x + c * off;
      p.Y[j] = y;
      p.Z[j] = z + n * off;
      p.H[j] = h;
      p.K[j] = k;
      p.G[j] = g;
      const l = 1 / Math.hypot(1, g);
      p.NX[j] = c;
      p.NZ[j] = n;
      p.UX[j] = -g * n * l;
      p.UY[j] = l;
      p.UZ[j] = g * c * l;
      if (this.range && (s < this.range[0] || s > this.range[1]))
        for (const e of ['NX', 'NZ', 'UX', 'UY', 'UZ']) p[e][j] = 0;
      const m = s + 0.5,
        km = this.on(m).k(m) * still,
        gm = this.on(m).g(m) * still,
        hm = h + km / 2;
      p.VK[j] = q.g(s + 0.5) - q.g(s - 0.5);
      x += Math.sin(hm);
      z -= Math.cos(hm);
      y += gm;
      h += km;
    }
  }
  /** Поперечник: ряды, стены, свет */
  across(p, j, s) {
    const i = this.section(s),
      q = this.sections[i],
      S = q.shape;
    let A = S,
      B = S,
      t = 0,
      M = S.open,
      O = S.op,
      lo = 31 - Math.clz32(M & -M),
      hi = 31 - Math.clz32(M),
      ox = S.opp ? 0 : 1;
    let J = i > 0 && s < q.s0 + 280 ? this.joints[i] : null;
    if (q.s1 - s < 360) {
      this.section(q.s1 + 1);
      J = this.joints[i + 1];
    }
    if (J && !J.same) {
      const after = s >= J.s,
        L = [J.lo],
        R = [J.hi + 1];
      A = J.a.shape;
      B = J.b.shape;
      t = smooth(J.s - 170, J.s + 50, s);
      M = after ? B.open : A.open;
      O = after ? B.op : A.op;
      for (const e of J.list) {
        if (e.shut === after) continue;
        const c = e.shut ? smooth(e.a, e.b, s) : 1 - smooth(e.a, e.b, s); // 0 — ряд открыт, 1 — закрыт
        if (e.shut ? s >= e.a : s < e.b) M &= ~(1 << e.i);
        if (c < 1) (e.left ? L : R).push(e.left ? e.i + c : e.i + 1 - c);
      }
      lo = Math.min(...L);
      hi = Math.max(...R) - 1;
      ox = lerp(A.opp ? 0 : 1, B.opp ? 0 : 1, smooth(J.s - 300, J.s + 90, s));
    }
    const mix = k => lerp(A[k], B[k], t),
      L0 = (p.L0[j] = mix('l0')),
      LW = (p.LW[j] = mix('lw')),
      EL = (p.EL[j] = L0 + LW * lo),
      ER = (p.ER[j] = L0 + LW * (hi + 1));
    // ряд сходится в один — обочина справа остаётся до конца горла: аварию там должно быть чем объехать
    const tr1 =
        !J || J.same
          ? t
          : B.lanes1 && !A.lanes1
            ? smooth(J.s + 60, J.s + 180, s)
            : A.lanes1 && !B.lanes1
              ? smooth(J.s - 180, J.s - 60, s)
              : t,
      mixR = k => lerp(A[k], B[k], tr1);
    p.AL[j] = EL - mix('al');
    p.AR[j] = ER + mixR('ar');
    p.WL[j] = EL - mix('wl');
    p.WR[j] = ER + mixR('wr');
    p.OX[j] = p.WL[j] - 1 - 62 * ox * ox;
    const land = T => (q.type === T ? smooth(0, 60, s - q.s0) * smooth(0, 60, q.s1 - s) : 0);
    // в поле рожь с обеих сторон, а вдоль дороги, на которую из него выехали, — только с той, откуда приехали
    const F = i ? null : this.from,
      rye = (F ? 1 - smooth(F.until - 50, F.until, s) : 0) || land('field'),
      ryeL = (p.RYEL[j] = F && F.side > 0 ? 0 : rye),
      ryeR = (p.RYER[j] = F && F.side < 0 ? 0 : rye),
      // там, где нет отбойника, земля начинается сразу за асфальтом
      soft = Math.max(land('grove'), land('alley'));
    p.BL[j] = lerp(Math.min(p.AL[j] - 0.02, p.WL[j] - 0.15), p.AL[j] - 0.02, Math.max(soft, ryeL));
    p.BR[j] = lerp(Math.max(p.AR[j] + 0.02, p.WR[j] + 0.15), p.AR[j] + 0.02, Math.max(soft, ryeR));
    p.KERB[j] = 0.15 * ((S.tl === SIDE.KERB) * smooth(0, 14, s - q.s0) * smooth(0, 14, q.s1 - s) * this.dip(q, s));
    p.GRIP[j] = mix('grip');
    p.PACE[j] = mix('pace');
    p.M[j] = M;
    p.O[j] = O;
    p.KIND[j] = (t < 0.5 ? A : B).kind;
    // настроение перетекает плавно, лампы — быстрее
    const pr = i > 0 ? this.sections[i - 1] : q,
      // дорогу посреди поля сначала накрывает та же погода, что и поле: смены дорог не должно быть видно
      sky0 = F ? MOOD.field : pr.amb,
      w = F ? smooth(F.at, F.at + 240, s) : smooth(0, 160, s - q.s0),
      wl = smooth(0, 50, s - q.s0);
    for (const k of ['led', 'fog', 'town']) p[k][j] = lerp(sky0[k], q.amb[k], w);
    if (F) p.led[j] = q.amb.led;
    p.wood[j] = lerp(pr.amb.wood, q.amb.wood, w);
    p.LEAF[j] =
      lerp(pr.amb.leaf ?? pr.amb.wood * 0.22, q.amb.leaf ?? q.amb.wood * 0.22, w) *
      (0.75 + 0.5 * noise1(s / 37, this.seed + 41));
    p.PINE[j] = lerp(pr.amb.pine ?? 0.5, q.amb.pine ?? 0.5, w);
    p.WET[j] = lerp(sky0.dry ? 0 : 1, q.amb.dry ? 0 : 1, w);
    p.lamp[j] =
      lerp(pr.type === 'ramp' ? 0 : pr.amb.lamp, q.amb.lamp, wl) *
      // съезд освещён, пока он рядом с шоссе, дальше по нему едут в темноту
      (q.type === 'ramp' ? 1 - smooth(190, 300, s - q.s0) : 1) *
      (q.fig && q.fig.roof[Math.max(0, s - q.s0)] < 13 ? 0 : 1) *
      (this.roofAt?.(s) ? 0 : 1);
    p.CITY[j] = land('avenue');
    p.WATER[j] = land('bridge');
    p.HILLS[j] = land('touge');
    p.fog[j] = Math.min(1 / 62, p.fog[j] * lerp(sky(this.seed, s, 'murk'), 1, Math.max(p.HILLS[j], p.WATER[j])));
    if (q.type === 'touge') {
      p.fog[j] *= lerp(1, 0.45 + 1.5 * sat(0.5 + 0.8 * noise1(s / 85, q.seed + 3)), p.HILLS[j]); // туман лежит клочьями
      p.HAIR[j] = this.hair(q, s);
    }
    // стороны: у серпантина склон меняет сторону после каждой шпильки
    let tl = S.tl,
      tr = S.tr;
    if (q.type === 'touge') {
      const n = Math.sin(p.H[j] - this.course(q));
      if (n > 0.3) {
        tl = SIDE.VALLEY;
        tr = SIDE.CLIFF;
      } else if (n < -0.3) {
        tl = SIDE.CLIFF;
        tr = SIDE.VALLEY;
      }
    }
    // у въезда на стартовую площадку и у выезда с неё отбойника нет
    if (i === 0 && !F && lotNear(s) && !isle(s)) tr = SIDE.OPEN;
    if (ryeR > 0) tr = SIDE.OPEN;
    if (ryeL > 0) tl = SIDE.OPEN;
    if (this.open?.r?.some(e => s > e[0] && s < e[1])) tr = SIDE.OPEN;
    if (this.open?.l?.some(e => s > e[0] && s < e[1])) tl = SIDE.OPEN;
    p.TL[j] = tl;
    p.TR[j] = tr;
    if (q.type === 'fork') this.split(p, j, q, s - q.nose);
  }
  /** Развилка: лишние ряды справа, за «носом» обочина ещё узкая. На второй ветви до него всё то же, но от другой оси */
  split(p, j, q, d) {
    const own = this.cut?.s === q.nose,
      { mask, edge: wide } = widen(d),
      w = (wide - 4) * p.LW[j],
      k = tight(d);
    p.M[j] |= mask;
    p.ER[j] += w;
    p.AR[j] += w - 2.5 * k;
    p.WR[j] += w - 1.75 * k;
    p.BR[j] = p.WR[j] + 0.15;
    if (!own || d >= 0) return;
    for (const c of ['EL', 'ER', 'AL', 'AR', 'WL', 'WR', 'BL', 'BR', 'OX']) p[c][j] -= FORK.off;
    p.M[j] >>= FORK.slots;
  }
  /** Насколько близко шпилька: 0…1 */
  hair(q, s) {
    let k = 0;
    for (const t of q.turns) {
      const a = q.s0 + t.s;
      if (t.tight) k = Math.max(k, smooth(a - 44, a - 40, s) * (1 - smooth(a + t.len - 6, a + t.len, s)));
    }
    return k;
  }
  /** На перекрёстке тротуар опускается до мостовой: 0 — опущен, 1 — нет */
  dip(q, s) {
    const c = q.cross;
    if (!c?.length) return 1;
    const k = Math.min(Math.max(Math.round((s - c[0]) / BLOCK), 0), c.length - 1);
    return smooth(6.1, 7.3, Math.abs(s - c[k]));
  }
  /** Под каким углом к полотну видна дорога через d метров: туда и смотрит водитель */
  bearing(s, d) {
    const n = 6,
      h = d / n;
    let turn = 0,
      sum = 0;
    for (let i = 0; i < n; i++) {
      turn += this.curv(s + (i + 0.5) * h) * h;
      sum += turn;
    }
    return sum / n;
  }
  /** Курс дороги в начале участка: у серпантина это направление спуска */
  course(q) {
    return (q.h0 ??= this.val('H', q.s0));
  }

  // ---------- чтение
  /** Величина k на метре s, между метрами — по прямой */
  val(k, s) {
    const i = Math.floor(s),
      p = this.page(Math.floor(i / PAGE)),
      j = i - p.s0,
      a = p[k];
    if (j < 0) return a[0];
    const v = a[j];
    return v + (a[j + 1] - v) * (s - i);
  }
  /** Целые величины: ряды, вид покрытия, стороны */
  int(k, s) {
    const i = Math.floor(s),
      p = this.page(Math.floor(i / PAGE));
    return p[k][Math.max(0, i - p.s0)];
  }
  curv(s) {
    return this.val('K', s);
  }
  vcurv(s) {
    return this.val('VK', s);
  }
  grade(s) {
    return this.val('G', s);
  }
  at(s, k) {
    return this.val(k, s);
  }
  /** Середина ряда i */
  laneX(i, s) {
    return this.val('L0', s) + (i + 0.5) * this.val('LW', s);
  }
  /** Открыт ли ряд: 1 — попутный, −1 — встречный, 0 — ряда нет */
  lane(i, s) {
    if (i < 0 || i > 7) return 0;
    const b = 1 << i;
    return this.int('M', s) & b ? (this.int('O', s) & b ? -1 : 1) : 0;
  }
  /** Попутные ряды на метре s */
  lanes(s) {
    const m = this.int('M', s) & ~this.int('O', s),
      o = [];
    for (let i = 0; i < 8; i++) if ((m >> i) & 1) o.push(i);
    return o;
  }
  /** Повороты, которые к метру s уже сделаны: до «носа» съезд и главная дорога — одно полотно */
  taken(s) {
    return this.cut && s < this.cut.s ? this.way.slice(0, -1) : this.way;
  }
  /** Все попутные ряды полотна: на съезде до «носа» рядом ещё и ряды главной дороги, их номера меньше нуля */
  span(s) {
    const o = this.lanes(s);
    if (this.cut && s < this.cut.s) for (let i = 1; i <= FORK.slots; i++) o.unshift(-i);
    return o;
  }
  /** Ближайший попутный ряд к месту x */
  nearest(x, s) {
    let b = 2,
      d = 1e9;
    for (const i of this.lanes(s)) {
      const q = Math.abs(this.laneX(i, s) - x);
      if (q < d) {
        d = q;
        b = i;
      }
    }
    return b;
  }
  /** Обочина слева и справа: здесь стоит отбойник, а где его нет — докуда ещё ездят и ставят машины. У стартовой площадки,
   *  пока не кончился остров, у неё и у шоссе они разные */
  sideL(s, x) {
    if (this.join && Math.abs(s - this.join.s) < 4.6) return -1e3; // перекрёсток: обочины нет
    if (beyond(x) && isle(s)) return LOT.back;
    return this.val('WL', s);
  }
  sideR(s, x) {
    if (this.join && Math.abs(s - this.join.s) < 4.6) return 1e3;
    if (x !== undefined && lotNear(s) && (beyond(x) || !isle(s))) return rim(s);
    return this.val('WR', s);
  }
  /** Сколько ржи со стороны side на метре s, 0…1 */
  rye(side, s) {
    return this.val(side > 0 ? 'RYER' : 'RYEL', s);
  }
  /** Сколько метров за обочиной открыто с этой стороны: лес или поле. 0 — там отбойник */
  deep(side, s) {
    const q = this.on(s),
      F = this.from;
    if (q.type === 'field' || (F && F.side === side && s < F.until && q === this.sections[0])) return OPEN;
    return q.shape.deep ?? 0;
  }
  /** Потерял ли едущий дорогу: 0 — он на ней, 1 — в поле, откуда её не видно */
  astray(x, s) {
    const side = x > 0 ? 1 : -1,
      rye = this.rye(side, s);
    return rye > 0 ? rye * smooth(0.5, 3.5, side > 0 ? x - this.val('BR', s) : this.val('BL', s) - x) : 0;
  }
  /** Есть ли тут где ехать мимо дороги: лес, поле или полоса за отбойником. В туннеле — нет */
  wild(s) {
    const { type, shape } = this.on(s);
    return !!shape.deep || type === 'field' || (AROUND[type] && !this.shut?.(s));
  }
  /** По какую сторону отбойников точка: 0 — на дороге, 1 — за правым, −1 — за левым. Там, где их нет, — всегда 0 */
  past(s, x) {
    if (x === undefined || (this.join && Math.abs(s - this.join.s) < 24)) return 0;
    if (this.deep(x > 0 ? 1 : -1, s) || !this.wild(s)) return 0;
    return x > this.sideR(s, x) + THIN ? 1 : x < this.sideL(s, x) - THIN ? -1 : 0;
  }
  /** Кто едет мимо дороги, упрётся в холм туннеля: на каком метре. way — куда едет */
  brow(s, x, way) {
    if (!this.past(s, x) && !(this.deep(x > 0 ? 1 : -1, s) && this.verge(x, s) > 0)) return null;
    for (let d = 0; d <= 9; d += 0.5) if (!this.wild(s + d * way)) return s + d * way;
    return null;
  }
  /** Стена: то, что не пустит машину. На шоссе это отбойник, а кто оказался за ним, того держит его обратная сторона.
   *  У лесной дороги стены нет до конца леса, в поле её нет вовсе */
  wallL(s, x) {
    const e = this.sideL(s, x),
      deep = this.deep(-1, s),
      p = deep ? 0 : this.past(s, x);
    if (x < e - OUT) return -1e3;
    if (deep) return Math.max(e - deep, 1 - this.room(-1, s));
    if (p > 0) return this.sideR(s, x) + 2 * THIN;
    if (!p) return e;
    const ox = this.val('OX', s);
    return ox > e - 40 ? ox - 18.7 : e - this.slot(-1, s, -e);
  }
  /** Сколько метров от своего отбойника до следующей стены за ним: за «носом» развилки это спина соседнего отбойника */
  slot(side, s, e) {
    const p = this.beside(s);
    return p && p.side === side < 0 ? Math.min(WILD, Math.max(0.6, 2 * (this.room(side, s) - e) - 0.3)) : WILD;
  }
  wallR(s, x) {
    const e = this.sideR(s, x),
      deep = this.deep(1, s),
      p = deep ? 0 : this.past(s, x);
    if (x > e + OUT) return 1e3;
    if (deep) return Math.min(e + deep, this.room(1, s) - 1);
    return p < 0 ? this.sideL(s, x) - 2 * THIN : p > 0 ? e + this.slot(1, s, e) : e;
  }
  /** Сколько метров от края полотна до точки, если она на земле; на асфальте и там, куда не попасть, — меньше нуля */
  verge(x, s) {
    const bl = this.val('BL', s),
      ox = this.val('OX', s),
      right = x - this.val('BR', s),
      out = Math.max(right, (ox > bl - 40 ? ox - 19.6 : bl) - x); // слева может идти встречное полотно
    if (out <= 0 || (this.join && Math.abs(s - this.join.s) < 24)) return -1;
    return (this.deep(right > 0 ? 1 : -1, s) || this.past(s, x)) && !this.paved(x, s) ? out : -1;
  }
  /** Ось главной дороги относительно своей: на съезде всё, что стоит до «носа», левее */
  seam(s) {
    return this.cut && s < this.cut.s ? -FORK.off : 0;
  }

  // ---------- земля вокруг
  /** Высоты земли по обе стороны: строка на каждые 4 м, в ней NB пар «расстояние от оси, высота» слева и справа */
  land(n, rows = 1e9) {
    const p = this.page(n);
    for (let k = 0; k < rows && p.rows <= ROWS; p.rows++) if (this.strip(p, p.rows)) k++;
    return p.land;
  }
  /** Одна строка страницы p, если её ещё нет: ради одного столбика не считаем землю на полкилометра */
  strip(p, j) {
    if (p.done[j]) return false;
    p.done[j] = 1;
    this.relief(p.land, j * NB * 4, p.s0 + j * 4);
    return true;
  }
  /**
   * Дорога строится заранее, понемногу каждый кадр: иначе раз в 512 м кадр бы дёргался. Впереди нужен весь участок целиком:
   * столбики и таблички расставляют сразу до его конца
   */
  ahead(s) {
    const n = Math.floor(s / PAGE);
    if (this.last <= Math.max(n, Math.floor((this.on(s).s1 + 1) / PAGE))) this.grow();
    else this.land(n, 5);
  }
  relief(D, o, s) {
    const q = this.on(s),
      hills = this.val('HILLS', s),
      BL = this.val('BL', s),
      BR = this.val('BR', s),
      kerb = this.val('KERB', s),
      ox = this.val('OX', s),
      px = this.val('X', s),
      py = this.val('Y', s),
      pz = this.val('Z', s),
      nx = this.val('NX', s),
      nz = this.val('NZ', s),
      near = [];
    let cr = 400,
      cl = 400;
    if (q.type === 'touge' || q.type === 'field' || q.type === 'grove' || q.type === 'alley') {
      // срединная линия между ветвями: земля каждой ветви кончается там, где ближе уже другая
      for (let d = 6; d < 620; d += 6)
        for (const g of [-1, 1]) {
          const u = s + d * g;
          if (u < this.base * PAGE + 24) continue;
          const dx = this.val('X', u) - px,
            dz = this.val('Z', u) - pz,
            l2 = dx * dx + dz * dz,
            a = dx * nx + dz * nz;
          if (l2 > 260 * 260) continue;
          near.push(dx, dz, this.val('Y', u) - py, d);
          if (a > 0.2) cr = Math.min(cr, l2 / (2 * a));
          else if (a < -0.2) cl = Math.min(cl, l2 / (-2 * a));
        }
    }
    const tl = this.int('TL', s),
      tr = this.int('TR', s),
      wtr = this.val('WATER', s),
      city = this.val('CITY', s),
      opp = ox > BL - 40,
      part = this.beside(s);
    const S0 = { grove: q.type === 'grove' || q.type === 'alley' },
      high = q.fig ? q.fig.high(Math.min(Math.round(s - q.s0), q.fig.len)) : 0; // м от земли до полотна
    for (let side = 0; side < 2; side++) {
      const c = side ? cr : cl,
        e = side ? BR : opp ? ox - 19.6 : BL,
        sg = side ? 1 : -1,
        type = side ? tr : tl,
        rye = this.rye(sg, s),
        half = part && side === (part.side ? 0 : 1) ? between(part.q, part.side, part.d) : null, // до соседней дороги
        room = half ? Math.max(0.2, half.x - Math.abs(e)) : Math.max(0.3, c - Math.abs(e));
      for (let b = 0; b < NB; b++) {
        // последний столбец заходит на чужую половину: иначе между землёй двух дорог останется щель
        const w =
            room < 399 ? Math.min(BANDS[b], room * (b / (NB - 1)) ** 1.6) + (half && b === NB - 1 ? 0.3 : 0) : BANDS[b],
          x = e + sg * w,
          i = o + (side * NB + b) * 2,
          wx = px + nx * x,
          wz = pz + nz * x,
          rough = noise1(wx / 23 + noise1(wz / 31, 5), this.seed + 11) * 0.6 + noise1(wz / 17, this.seed + 12) * 0.4;
        let y =
          kerb -
          0.25 * smooth(0, 1.6, w) -
          0.8 * smooth(1, 8, w) -
          0.3 * smooth(20, 200, w) +
          0.25 * rough * smooth(3, 12, w);
        if (hills > 0) {
          let sw = 1 / Math.max(1, Math.abs(x) - 4) ** 2.4,
            sy = 0;
          const tw = sw,
            lx = nx * x,
            lz = nz * x;
          let all = tw;
          for (let j = 0; j < near.length; j += 4) {
            const d = Math.hypot(near[j] - lx, near[j + 1] - lz);
            if (d > 150) continue;
            const v = 1 / Math.max(1, d - 4) ** 2.4;
            all += v;
            sy += v * near[j + 2];
          }
          const t = w / room,
            face = type === SIDE.CLIFF ? 5.5 * smooth(0.0, 5, w) + 0.32 * w : -(1.4 * smooth(0, 4, w) + 0.3 * w);
          const h =
            sy / all +
            face * (1 - t) +
            (type === SIDE.CLIFF ? 1.5 * smooth(0, 0.02, w) : 0) * (1 - t) +
            2.2 * rough * smooth(4, 16, w) * (1 - t * t);
          y = lerp(y, h, hills);
        }
        if (q.fig) {
          // высокая часть стоит на опорах, низкая — на насыпи; земля вокруг ровная
          const up = Math.max(0, high),
            slope = -0.2 - Math.max(0, w - 0.6) / 1.5;
          y = up > 3.2 ? -up - 0.9 + 0.2 * rough : Math.max(-up - 0.9 + 0.2 * rough * smooth(3, 12, w), slope);
        }
        if (half) y += half.up * sat((w - 0.8) / Math.max(0.2, room - 0.8)); // откос от одной дороги к другой
        if (S0.grove) {
          // лесная обочина: неглубокая канава, за ней земля волнами, местами откос
          const bank = 1.5 * noise1(s / 64, this.seed + 51 + side) + 0.35;
          const own = q.fig ? 1 - smooth(8, 15, w) : 1, // у боковой дороги своя земля только вдоль неё
            // там, где лес кончается, склон: на него уже не въехать
            dim = smooth(0, 60, s - q.s0) * smooth(0, 60, q.s1 - s),
            cross = this.join ? smooth(9, 24, Math.abs(s - this.join.s)) : 1;
          y =
            -0.1 * smooth(0, 0.8, w) -
            0.32 * smooth(1, 2.3, w) +
            0.3 * smooth(2.3, 4, w) +
            (bank * smooth(3, 11, w) + 0.5 * rough * smooth(3, 9, w) + 7 * smooth(24, 36, w) * dim) * own * cross -
            0.2 * (1 - cross) * smooth(0, 2, w);
        }
        if (rye > 0)
          y = lerp(
            y,
            lerp(-0.07 * smooth(0, 1, w), this.level(q) + rise(wx, wz, this.seed) - py, smooth(1.5, 9, w)),
            rye,
          );
        if (city > 0) y = lerp(y, kerb, city);
        if (wtr > 0) y = lerp(y, -16 - (py - this.val('Y', q.s0)), smooth(0.05, 0.6, wtr) * smooth(0, 1, w));
        if (side) y = lerp(y, -0.07, smooth(-2.5, 0, this.inYard(x, s))); // под площадкой земля ровная
        D[i] = high > 3.2 ? x + sg * 2.3 : x;
        D[i + 1] = y;
      }
    }
  }
  /** На какой высоте лежит поле участка q: дорога по нему идёт ровно, начиная с девяностого метра */
  level(q) {
    return (q.level ??= this.from && q === this.sections[0] ? this.from.pose[2] : this.val('Y', q.s0 + 92));
  }
  /** Где точка дороги стоит в мире: { x, z } */
  spot(x, s, out) {
    out.x = this.val('X', s) + this.val('NX', s) * x;
    out.z = this.val('Z', s) + this.val('NZ', s) * x;
    return out;
  }
  /** Другая дорога развилки идёт рядом: { q — чья развилка, side — мы на съезде, d — метров от «носа» } */
  beside(s) {
    const e = this.on(s),
      q = e.type === 'ramp' ? e.from : e.type === 'fork' ? e : null,
      d = q ? s - q.nose : -1;
    return d >= 0 && d <= FORK.fan ? { q, side: e.type === 'ramp', d } : null;
  }
  /** Ближе r метров к точке — уже земля другой дороги. Здесь ничего не растёт и не стоит */
  avoid(x, s, r) {
    if (this.rye(x > 0 ? 1 : -1, s) > 0.3) return true; // здесь поле
    const { fig, s0 } = this.on(s);
    if (fig && !fig.free(Math.round(s - s0), x, r / 2 + Math.max(this.val('AR', s), -this.val('AL', s)))) return true;
    const p = this.beside(s);
    return !!p && x > 0 !== p.side && Math.abs(x) > this.room(p.side ? -1 : 1, s) - r;
  }
  /** Метров от точки до края площадки у дороги, внутри — больше нуля. Какие они бывают, знает Road */
  inYard() {
    return -1e3;
  }
  /** Точка — на асфальте площадки */
  paved() {
    return false;
  }
  /** Высота земли в точке x, s — туда ставятся деревья и столбы */
  ground(x, s) {
    const r = Math.floor(s / 4),
      n = Math.max(this.base, Math.floor(r / ROWS)),
      p = this.page(n),
      D = p.land,
      j = Math.max(0, r - n * ROWS),
      f = sat(s / 4 - r),
      g = o => {
        const k = o * NB * 4 + (x > 0 ? NB * 2 : 0),
          a = Math.abs(x);
        for (let b = 1; b < NB; b++) {
          const x1 = Math.abs(D[k + b * 2]);
          if (a <= x1 || b === NB - 1) {
            const x0 = Math.abs(D[k + b * 2 - 2]),
              t = sat((a - x0) / Math.max(1e-3, x1 - x0));
            return lerp(D[k + b * 2 - 1], D[k + b * 2 + 1], t);
          }
        }
        return 0;
      };
    this.strip(p, j);
    this.strip(p, j + 1);
    return lerp(g(j), g(j + 1), f);
  }
  /** Сколько места сбоку от оси до соседней ветви дороги */
  room(side, s) {
    const r = Math.floor(s / 4),
      n = Math.max(this.base, Math.floor(r / ROWS)),
      p = this.page(n),
      D = p.land,
      j = Math.max(0, r - n * ROWS);
    this.strip(p, j);
    return Math.abs(D[j * NB * 4 + (side > 0 ? NB * 2 : 0) + (NB - 1) * 2]);
  }
}
