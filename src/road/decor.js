// Что стоит вдоль серпантина, поля и моста: знаки, лампы, зеркала, автоматы, стога. Только места; из чего
// это сделано — в parts/, чем светится — в view/roadside.js. Предмет: { kind, x, y, s, a — поворот, k — случайное, flip }.
import { hash } from '../rng.js';
import { FORK } from './fork.js';
import { furnish } from './lot.js';
import { SIDE } from './plan.js';
import { THING } from './things.js';

/** Повороты серпантина на дороге: начало, конец, середина, радиус, наружная сторона, номер шпильки */
export function bends(q) {
  let n = 0;
  return (q.bends ??= q.turns.map(t => {
    const a = q.s0 + t.s;
    return {
      a,
      b: a + t.len,
      m: a + t.len / 2,
      ease: t.ease,
      R: 1 / Math.abs(t.k),
      out: t.k > 0 ? -1 : 1,
      n: t.tight ? n++ : -1,
    };
  }));
}

/** Перевал */
function touge(road, q, put) {
  const B = bends(q),
    tight = B.filter(b => b.n >= 0),
    h = (a, i = 0) => hash(q.seed, 900 + a, i);
  /** За отбойником: off метров от стены, dy — выше земли */
  const at = (kind, side, s, off, a = 0, more) => {
    const x = side * ((side > 0 ? road.sideR(s) : -road.sideL(s)) + off);
    put({ kind, x, y: road.ground(x, s), s, a, k: h(1, Math.round(s)), ...more });
  };
  for (const b of B) {
    if (b.R > 110) continue;
    // шевроны по наружной стороне: каждый повёрнут к тому, кто въезжает в поворот
    const step = Math.max(6.5, Math.min(b.R * 0.3, 13)),
      from = b.a + b.ease * 0.7,
      n = Math.max(2, Math.floor((b.b - b.ease * 0.7 - from) / step) + 1),
      turn = Math.min(0.75, (step * 1.6) / b.R + 0.12);
    for (let i = 0; i < n; i++) at('chevron', b.out, from + i * step, 0.45, -b.out * turn, { flip: b.out > 0 });
    // перед шпилькой — её буква, на выходе то же для встречных
    if (b.n < 0) continue;
    at('turn', b.out, b.a - 16, 0.55, -b.out * 0.22, { k: b.n });
    at('turn', -b.out, b.b + 16, 0.55, Math.PI + b.out * 0.22, { k: b.n });
    at('mirror', b.out, b.m - 2, 0.6, -b.out * 0.55);
    at('sodium', b.out, b.m + 3, 1.0, b.out > 0 ? 0 : Math.PI);
  }
  // знаки на въезде и у осыпей
  at('steep', 1, q.s0 + 34, 0.5, -0.1);
  at('bends', 1, q.s0 + 62, 0.5, -0.1);
  at('map', -1, q.s0 + 92, 1.4, 0.7);
  const straight = [];
  for (let i = 1; i < B.length; i++) {
    const a = B[i - 1].b,
      b = B[i].a;
    if (b - a > 24) straight.push([(a + b) / 2, b - a]);
  }
  straight.forEach(([s, len], i) => {
    const cliff = road.int('TR', s) === SIDE.CLIFF ? 1 : road.int('TL', s) === SIDE.CLIFF ? -1 : 0;
    if (cliff && h(2, i) < 0.6) at(h(3, i) < 0.5 ? 'rocks' : 'slip', 1, s - len * 0.3, 0.5, -0.1);
    if (h(4, i) < 0.35) at('post', cliff || 1, s + len * 0.2, 0.4, -0.15);
  });
  // автоматы с напитками на бетонной полке над обрывом: единственный свет на километр вокруг
  const shelf = tight[Math.min(1, tight.length - 1)];
  if (shelf) at('vending', shelf.out, shelf.b + 9, 1.75, shelf.out > 0 ? -Math.PI / 2 : Math.PI / 2, { y: 0 });
  // ворота храма на склоне
  const wide = straight.filter(([s, len]) => len > 40 && s > q.s0 + 260).sort((p, r) => r[1] - p[1])[0];
  if (wide) {
    const side = road.int('TR', wide[0]) === SIDE.CLIFF ? 1 : -1;
    at('torii', side, wide[0], 1.9, side > 0 ? -Math.PI / 2 : Math.PI / 2, { y: 1.5 });
  }
}

/** Поле */
function field(road, q, put) {
  const h = (a, i = 0) => hash(q.seed, 940 + a, i),
    at = (kind, side, s, off, a = 0, more) => {
      const x = side * ((side > 0 ? road.val('BR', s) : -road.val('BL', s)) + off);
      put({ kind, x, y: road.ground(x, s), s, a, k: h(1, Math.round(s)), ...more });
    };
  at('farm', 1, q.s0 + 40, 1.7, -0.25);
  at('deer', -1, q.s1 - 130, 0.9, 0.12);
  // линия столбов вдоль колеи: провод тянется от столба к следующему
  const side = h(2) < 0.5 ? -1 : 1,
    n = Math.floor((q.s1 - q.s0 - 60) / 46);
  for (let i = 0; i <= n; i++) {
    const s = q.s0 + 30 + i * 46;
    at('pole', side, s, 4.6, 0, { solid: [0.15, 8] });
    if (i < n) at('wire', side, s, 4.6);
  }
  const mid = q.s0 + (q.s1 - q.s0) * (0.4 + 0.2 * h(3));
  at('house', -side, mid, 41, -side * 0.85);
  at('scarecrow', -side, mid - 120, 2.6, 0, { thing: true });
  // в начале и в конце поле скошено: стерня, тюки и покосившийся забор
  for (const [s0, d] of [
    [q.s0 + 14, 1],
    [q.s1 - 14, -1],
  ]) {
    for (let i = 0; i < 5; i++)
      at('bale', h(4, i) < 0.5 ? -1 : 1, s0 + d * (6 + 11 * i + 6 * h(5, i)), 7 + 17 * h(6, i), h(7, i) * 6, {
        solid: [0.75, 1.4],
      });
    for (let i = 0; i < 12; i++) if (h(8, i) < 0.86) at('fence', -side, s0 + d * i * 2.4, 2.2, Math.PI / 2);
  }
}

/** Развилка: две таблички над дорогой, дальше ещё две — каждая над своими рядами, потом остров и труба */
function fork(road, q, put) {
  const F = q.nose,
    at = (kind, x, s, more) => put({ kind, x, y: 0, s, a: 0, k: 0, ...more });
  for (const [far, frame, x0, x1] of [
    [500, 'gantry', -1.95, 5.75],
    [150, 'gantry2', 0, FORK.axis],
  ]) {
    const s = F - far;
    at(frame, 0, s);
    at('way0' + q.ways[0], x0, s);
    at('way1' + q.ways[1], x1, s);
  }
  at('nose', FORK.gap, F - 3.4, { solid: [0.95, 1.05] });
  if (road.cut?.s === F) return;
  pipe(F, FORK.axis, put);
  at('cap', FORK.axis, F + FORK.tube);
}
function ramp(road, q, put) {
  pipe(q.nose, FORK.own, put);
  put({ kind: 'portal', x: FORK.own, y: 0, s: q.nose + FORK.tube, a: Math.PI, k: 0 });
}
function pipe(s0, x, put) {
  put({ kind: 'portal', x, y: 0, s: s0, a: 0, k: 0 });
  for (let s = 0; s < FORK.tube; s += 20) put({ kind: 'tube', x, y: 0, s: s0 + s, a: 0, k: 0 });
}

/** За 130 м до нового места — табличка с его названием. У развилки они свои, над дорогой */
function soon(road, q, put) {
  const s = q.s1 - 130;
  road.section(q.s1 + 1);
  const next = road.sections[road.sections.indexOf(q) + 1].type;
  if (next === q.type || next === 'fork' || next === 'ramp' || road.tunnelAt(s) || road.nearBridge(s, 30)) return;
  const x = road.sideR(s) + (q.shape.deep ? 0.3 : 0.75);
  put({ kind: 'soon' + next, x, y: road.ground(x + 1, s), s, a: -0.12, k: 0 });
}

/** Шоссе: с его первого участка всё начинается, там стоянка */
function hw(road, q, put) {
  if (q.i === 0) furnish(put);
  soon(road, q, put);
}

/** Лесная дорога: белые столбики с отражателем через 48 метров по обеим сторонам */
function lane(road, q, put) {
  soon(road, q, put);
  for (let k = Math.ceil((q.s0 - 11) / 48); k * 48 + 11 < q.s1; k++) {
    const s = k * 48 + 11;
    if (road.join && Math.abs(s - road.join.s) < 12) continue;
    for (const side of [-1, 1]) {
      const x = (side > 0 ? road.val('BR', s) : road.val('BL', s)) + side * 0.55;
      put({ kind: 'stub', x, y: road.ground(x, s), s, a: 0, k: 0, turn: side < 0 ? 2 : 0, thing: true });
    }
  }
}

const MAKE = { hw, touge, field, bridge: soon, fork, ramp, grove: lane, alley: lane };

/** Предметы участка q, один раз на участок: их клетки по 32 м раздаёт road.decor() */
export function decor(road, q) {
  const o = [];
  MAKE[q.type]?.(road, q, e => {
    // то, что сбивается, живёт по тем же правилам, что городская мелочь
    if (e.thing) {
      const { r, h, hold } = THING[e.kind];
      Object.assign(e, { r, h, hold, turn: e.turn || 0, gone: false });
    }
    o.push(e);
  });
  return o;
}
