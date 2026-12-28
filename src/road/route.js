// Маршрут: какие участки идут друг за другом и как на них вьётся дорога. Всё считается из номера трассы.
import { Rng, hash, noise1, sat, smooth } from '../rng.js';
import { BLOCK, MOOD, SHAPE } from './plan.js';
import { FORK, part } from './fork.js';
import { FIGURES, figure } from './figure.js';
import { knot, walk } from './pieces.js';

const PLAIN = ['led', 'half', 'forest', 'mist', 'city'];
// touge и avenue живы: впиши их сюда, и они снова попадутся на трассе. Развязок вдвое больше: каждая — своя фигура
const SPECIAL = ['grove', 'knot', 'alley', 'bridge', 'knot', 'field'];
const LONG = { avenue: [820, 1240], bridge: [700, 920], field: [900, 1300], grove: [1500, 2300], alley: [700, 1100] };

/**
 * Кривизна и уклон шоссе: дуги от 560 м радиусом, подъёмы до 6 %. Круче нельзя: на 260 км/ч машина не удержится. Подъёмы
 * длинные: с верха видно, как фонари уходят вниз и снова в гору. Перегиб плавный — за ним всегда видно метров на сто
 */
const bend = (s, seed) => 0.0014 * noise1(s / 300, seed + 1) + 0.0004 * noise1(s / 170, seed + 2);
const hill = (s, seed) => 0.045 * noise1(s / 440, seed + 3) + 0.015 * noise1(s / 190, seed + 4);

/** Ход одного поворота: плавный вход, дуга, плавный выход */
const arc = (c, t) =>
  t <= 0 || t >= c.len
    ? 0
    : c.k * smooth(0, 1, t < c.ease ? t / c.ease : t > c.len - c.ease ? (c.len - t) / c.ease : 1);

/** Серпантин. Курс держится в пределах ±85° от спуска, поэтому ветви не пересекаются */
function corners(seed) {
  const r = new Rng(seed),
    list = [],
    deg = Math.PI / 180;
  let s = 120,
    course = 0;
  const add = (R, angle, dir, tight = false) => {
    const ease = Math.min(R * 0.62, 22),
      k = dir / R,
      len = angle * R + ease;
    list.push({ s, len, ease, k, tight });
    s += len;
    course += dir * angle;
  };
  const first = r.next() < 0.5 ? -1 : 1;
  add(r.range(50, 70), r.range(56, 70) * deg, first);
  const n = 4 + r.int(3);
  for (let i = 0; i < n; i++) {
    s += r.range(46, 90);
    if (r.next() < 0.62) {
      // связка по пути к шпильке
      const a = r.range(22, 40) * deg,
        R = r.range(52, 95),
        d = course > 0 ? -1 : 1;
      add(R, a, d);
      s += r.range(6, 26);
      add(R * r.range(0.8, 1.2), a, -d);
      s += r.range(24, 70);
    }
    const next = -Math.sign(course) * r.range(62, 80) * deg;
    add(r.range(19, 26), Math.abs(next - course), Math.sign(next), true);
  }
  s += r.range(50, 90);
  add(r.range(55, 85), Math.abs(course), -Math.sign(course));
  return { list, len: Math.ceil(s + 130) };
}

/**
 * Участок: кто он, где кончается, как вьётся и куда клонится. list — куски фигуры, from — развилка, если это съезд с неё,
 * after — какой участок был до него
 */
function build(type, mood, s0, seed, i, list, from, after) {
  const own = (hash(seed, 7001, i) * 1e9) | 0,
    q = { type, mood, s0, i, seed: own, shape: SHAPE[type === 'fork' ? 'hw' : type], amb: MOOD[mood] ?? mood };
  if (list) {
    const f = (q.fig = list.near ? list : figure(list)); // у второго круга фигура та же, что у первого
    q.s1 = s0 + f.len;
    // развязка на трассе у стыков продолжает изгиб и уклон шоссе. Дорога от руки не продолжает ничего: она должна совпадать
    // с линией на плане, а шоссе за её концом выходит из неё само, см. route()
    const join = s => (list.join ? 2 - smooth(0, 90, s - s0) - smooth(0, 90, q.s1 - s) : 0);
    q.k = s => f.k(s - s0) + bend(s, seed) * join(s);
    q.g = s => f.g(s - s0) + hill(s, seed) * join(s);
    return q;
  }
  if (type === 'hw') {
    q.k = s => bend(s, seed) * smooth(150, 700, s);
    q.g = s => hill(s, seed) * smooth(100, 600, s);
    return q;
  }
  if (type === 'fork') {
    // перед развилкой дорога спокойнее, чтобы успеть выбрать ряд; за «носом» у каждой свой изгиб и свой уклон
    q.nose = Math.ceil((s0 + FORK.nose) / 4) * 4; // высоты земли взяты через 4 м: «нос» стоит ровно на такой строке
    q.s1 = q.nose + FORK.len - FORK.nose;
    const end = q.s1, // у того, кто свернул, участок обрывается на «носу», а форма дороги до него та же
      { main, side, turn } = part(own),
      calm = s => 1 - 0.6 * smooth(s0, s0 + 150, s) * (1 - smooth(q.nose + 260, end, s)),
      fade = s => 0.4 * (1 - smooth(q.nose + 60, q.nose + FORK.ramp - 90, s)),
      way = (o, base) => ({
        k: s => bend(s, seed) * base(s) + o.k(s - q.nose),
        g: s => hill(s, seed) * base(s) + o.g(s - q.nose),
      });
    Object.assign(q, way(main, calm), { turn });
    q.side = way(side, fade);
    return q;
  }
  if (type === 'ramp') {
    q.s1 = s0 + FORK.ramp;
    q.nose = s0;
    q.from = from;
    q.k = from.side.k;
    q.g = from.side.g;
    return q;
  }
  if (type === 'touge') {
    const { list, len } = corners(own);
    let j = 0;
    q.turns = list;
    q.s1 = s0 + len;
    const at = t => {
      while (j && t < list[j].s) j--;
      while (j < list.length - 1 && t > list[j].s + list[j].len) j++;
      return arc(list[j], t - list[j].s);
    };
    q.k = s => at(s - s0);
    q.g = s => {
      const t = s - s0,
        tight = sat(Math.abs(at(t)) * 18);
      return -(0.074 - 0.036 * tight + 0.012 * noise1(s / 60, own)) * smooth(0, 120, t) * smooth(0, 120, len - t);
    };
    return q;
  }
  const [a, b] = LONG[type],
    len = Math.round(a + (b - a) * hash(own, 1));
  q.s1 = s0 + len;
  const edge = s => smooth(0, 90, s - s0) * smooth(0, 90, q.s1 - s),
    // на стыках дорога продолжает изгиб и уклон шоссе, иначе она бы там ломалась. Съезд к своему концу уже ровный
    base = s => (after === 'ramp' ? 0 : 1 - smooth(0, 90, s - s0)) + 1 - smooth(0, 90, q.s1 - s),
    joined = () => {
      const { k, g } = q;
      q.k = s => k(s) + bend(s, seed) * base(s);
      q.g = s => g(s) + hill(s, seed) * base(s);
      return q;
    };
  if (type === 'grove' || type === 'alley') {
    // лесная дорога петляет: радиусы от 110 м, холмы до 5 %. Аллея почти прямая
    const m = type === 'alley' ? 0.0016 : 0.0078;
    q.k = s => {
      const n = noise1(s / (type === 'alley' ? 170 : 96), own + 7);
      return edge(s) * m * Math.sign(n) * smooth(0.08, 0.75, Math.abs(n));
    };
    q.g = s => edge(s) * (0.036 * noise1(s / 120, own + 8) + 0.014 * noise1(s / 47, own + 9));
  } else if (type === 'field') {
    // поле ровное: дорога по нему вьётся, но не поднимается, поэтому рядом с ней можно построить другую на той же земле
    q.k = s => edge(s) * (0.0062 * noise1(s / 92, own) + 0.0024 * noise1(s / 41, own + 1));
    q.g = () => 0;
  } else if (type === 'bridge') {
    q.k = () => 0;
    q.g = s => 0.03 * edge(s) * Math.cos(((s - s0) / len) * Math.PI);
  } else {
    // улица гнётся и идёт в горку: радиус от 240 м, уклон до 7,5 %. Дома, фонари и витрины идут за осью сами
    q.k = s => edge(s) * 0.0042 * noise1(s / 190, own + 5);
    q.g = s => edge(s) * 0.075 * noise1(s / 150, own + 6);
    // столбы фонарей стоят через 16 м, перекрёсток ложится ровно между ними
    q.cross = [];
    for (let c = Math.ceil((s0 + 112) / 16) * 16 + 8; c < q.s1 - 90; c += BLOCK) q.cross.push(c);
  }
  return joined();
}

/** Выдаёт участки по порядку. Между особенными всегда есть кусок шоссе, чтобы разогнаться. Перед каждым вторым
 *  особенным — развилка; way — куда на них свернули: '0' — прямо, '1' — направо. Что не выбрали, будет следующим.
 *  from — дорога, которую строят посреди поля перед тем, кто едет по нему без дороги, см. game/field.js */
export function* route(seed, only = null, way = '', from = null) {
  let s = -1024,
    i = 0,
    mixes = 0,
    bag = [],
    prev = 'city',
    last = '',
    was = '',
    flat = -1e9; // за своей дорогой ещё полкилометра ровно: земля вокруг неё плоская и не должна лечь поверх подъёма
  const level = (o, a) => {
    const { k, g } = o;
    o.k = t => k(t) * smooth(a, a + 90, t);
    o.g = t => g(t) * smooth(a + 260, a + 560, t);
  };
  const put = (type, mood, len, list, from) => {
    const q = build(type, mood, s, seed, i++, list, from, was);
    if (s < flat + 560) for (const o of [q, q.side]) if (o) level(o, flat);
    if (len) q.s1 = s + len;
    s = q.s1;
    was = type;
    return q;
  };
  /** Два куска обычного шоссе */
  const plains = function* (n) {
    for (let j = 0; j < 2; j++) {
      const rest = PLAIN.filter(m => m !== prev),
        m = rest[(hash(seed, 7200 + n * 7 + j, s) * rest.length) | 0];
      prev = m;
      yield put('hw', m, 700 + Math.round(hash(seed, 7300 + j, n) * 900));
    }
  };
  /** Достать из мешка первый особенный участок, которого нет среди but. Не нашлось — в мешок кладём ещё по одному */
  const draw = (...but) => {
    const find = () => bag.findIndex(t => !but.includes(t));
    if (find() < 0) {
      const more = [...SPECIAL];
      for (let j = more.length - 1; j > 0; j--) {
        const q = (hash(seed, 7100 + mixes, j) * (j + 1)) | 0;
        [more[j], more[q]] = [more[q], more[j]];
      }
      mixes++;
      bag.push(...more);
    }
    return bag.splice(find(), 1)[0];
  };
  if (from) {
    // там, где на неё выезжают, дорога прямая и ровная, а дальше вьётся, как все
    s = from.base * 512 - 8;
    i = 1;
    const q = put(from.type, from.mood, from.until + 340 + Math.round(hash(seed, 2) * 520) - s),
      { k, g } = q;
    q.k = t => k(t) * smooth(from.at + 40, from.at + 260, t);
    q.g = t => g(t) * smooth(from.until + 20, from.until + 240, t);
    yield q;
    last = from.type;
    prev = from.mood;
    if (from.type !== 'hw') yield* plains(99);
  } else if (only?.list) {
    if (only.base !== undefined) s = only.base * 512;
    const q = put(only.shape || 'knot', only.mood || 'line', 0, only.list);
    q.fig.lift ||= only.lift || 0;
    yield q;
    // кольцо: круг за кругом, каждый — такой же участок
    while (q.fig.closed) yield Object.assign(put(q.type, q.mood, 0, q.fig), { seed: q.seed });
    flat = q.s1;
    only = only.then === 'fork' ? null : 'hw'; // дальше — развилка и обычная трасса или одно шоссе
  }
  if (!from && s < 0) {
    const q = put('hw', only === 'over' ? 'half' : 'city', 1024 + 1150 + Math.round(hash(seed, 1) * 350));
    if (only === 'over') q.k = q.g = () => 0;
    yield q;
  }
  if (only === 'over') only = 'hw';
  if (only?.startsWith?.('fig:')) {
    // проба: фигуры подряд, между ними короткое шоссе
    for (const name of only.slice(4).split(',')) {
      yield put('knot', 'knot', 0, FIGURES[name]);
      yield put('hw', 'half', 700);
    }
    only = 'hw';
  }
  for (let n = from ? 1 : 0, f = from ? from.f : 0; ; n++) {
    if (only !== 'hw') {
      if (only) last = only;
      else if (n % 2 === 0) {
        const right = way[f] === '1',
          q = put('fork', 'fork'),
          a = draw(last),
          b = draw(last, a);
        q.ways = [a, b];
        q.f = f++; // которая она по счёту
        if (right) s = q.s1 = q.nose;
        yield q;
        if (right) yield put('ramp', 'ramp', 0, null, q);
        last = right ? b : a;
        bag.unshift(right ? a : b);
      } else last = draw(last);
      if (last === 'knot') {
        const h = j => hash(seed, 7400 + j, i);
        yield put('knot', h(8) < 0.6 ? 'warm' : 'knot', 0, { P: [[0, 0, 0], ...walk(knot(h))], join: true }); // prettier-ignore
      } else yield put(last, last);
    }
    yield* plains(n);
  }
}
