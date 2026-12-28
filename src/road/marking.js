// Разметка: ряды, края, двойная жёлтая, остров развилки, стрелки, зебры и прорези шумовой полосы. Её красит та же кисть,
// что и стоянку, поэтому у линии есть толщина, износ и старый слой под новым. Что где вытерто, решает номер трассы.
import { hash } from '../rng.js';
import { KIND } from './plan.js';
import { FORK, GORE } from './fork.js';
import { INK } from './ink.js';

const WHITE = [0.46, 0.45, 0.41],
  AGED = [0.27, 0.262, 0.235],
  YELLOW = [0.4, 0.2, 0.035],
  BLACK = [0.013, 0.013, 0.014],
  SLOT = [0.03, 0.0295, 0.029],
  STRETCH = 430, // метров от одного ремонта до другого: на столько же полотно меняется в sim/wear.js
  PIECE = 6; // длинная линия — цепочка коротких прямых

/** Краска одного ремонта: когда красили и чем. Горячий пластик на шоссе толще эмали на лесной дороге */
function coat(seed, s, old) {
  const j = Math.floor(s / STRETCH),
    h = k => hash(seed, 611 + k, j),
    wear = (old ? 0.1 : 0.03) + 0.4 * h(0) ** 1.7, // какая доля краски осыпалась
    thick = old ? 0.0022 : h(1) < 0.75 ? 0.0046 : 0.002,
    shift = (h(2) - 0.5) * 0.34;
  return {
    white: { color: WHITE, thick, wear, id: h(3) },
    yellow: { color: YELLOW, thick, wear: wear + 0.05, id: h(4) },
    // прошлую разметку не сошлифовали: она чуть в стороне, местами её замазали чёрным
    ghost:
      h(5) < 0.6 && Math.abs(shift) > 0.05 ? { color: AGED, thick: 0.0012, wear: 0.62 + 0.28 * h(6), id: h(7) } : null,
    hide: h(8) < 0.3 ? { color: BLACK, thick: 0.0011, wear: 0.3, id: h(9) } : null,
    shift,
    slip: 7 * (h(10) - 0.5),
  };
}

/** @param T дорога. Вернёт художника для Canvas: art(мазки, метр от, метр до, лист, грунт поверх всего) */
export function paintRoad(T) {
  const at = (k, s) => T.val(k, s);
  let ink,
    a,
    b,
    nose = 1e9; // «нос» развилки: на нём край дороги перескакивает на несколько метров
  const straight = (p, q, t0, t1, w, paint) =>
    ink.box((p + q) / 2, (t0 + t1) / 2 - a, w, Math.hypot(t1 - t0, q - p), -Math.atan2(q - p, t1 - t0), paint);
  /** Линия вдоль дороги от s0 до s1: x — функция метра, w — ширина */
  const run = (x, s0, s1, w, paint) => {
    const first = Math.max(0, Math.floor((a - 0.3 - s0) / PIECE));
    for (let t0 = s0 + first * PIECE; t0 < Math.min(s1, b + 0.3); t0 += PIECE) {
      const t1 = Math.min(t0 + PIECE, s1);
      if (t1 < a - 0.3 || t1 - t0 < 0.02) continue;
      if (t0 < nose && t1 >= nose) {
        straight(x(t0), x(nose - 1), t0, nose, w, paint);
        if (t1 > nose) straight(x(nose), x(t1), nose, t1, w, paint);
      } else straight(x(t0), x(t1), t0, t1, w, paint);
    }
  };
  const near = (s, r) => s + r > a && s - r < b;
  /** Линия со всеми слоями: прошлая, замазанная и свежая */
  const layers = (x, s0, s1, w, c, paint, dashed) => {
    if (c.ghost) {
      const d = dashed ? c.slip : 0;
      run(s => x(s) + c.shift, s0 + d, s1 + d, w * 0.92, c.ghost);
      if (c.hide) run(s => x(s) + c.shift, s0 + d - 0.12, s1 + d + 0.12, w * 1.35, c.hide);
    }
    run(x, s0, s1, w, paint);
  };
  /** Осевая лесной дороги, у каждого участка своя: 1 — пунктир, 2 — двойная жёлтая, 3 — сплошная белая */
  const axis = s => {
    const h = hash(T.seed, 640, Math.round(T.on(s).s0));
    return h < 0.36 ? 3 : h < 0.7 ? 1 : 2;
  };
  /** Полосы одного полотна: line(i, s) — где i-я граница рядов, kind(i, s) — 0 нет, 1 пунктир, 2 граница со встречным */
  const lanes = (n, line, kind, city, old) => {
    const per = city ? 8 : 16,
      w = city || old ? 0.13 : 0.17;
    for (let k = Math.floor((a - 12) / per); k <= Math.floor((b + 12) / per); k++) {
      const mid = per * (k + 0.5),
        c = coat(T.seed, mid, old);
      for (let i = 1; i < n; i++) {
        let what = kind(i, mid);
        const x = s => line(i, s);
        if (what === 2 && old) what = axis(mid);
        if (what === 3) layers(x, k * per, (k + 1) * per, w, c, c.white);
        if (what === 1) {
          const whole = city && nearCross(mid) < 34;
          layers(
            x,
            whole ? k * per : mid - per * 0.165,
            whole ? (k + 1) * per : mid + per * 0.165,
            w,
            c,
            c.white,
            true,
          );
        }
        // жёлтые идут без разрыва: каждая клетка пути красит свой кусок
        if (what === 2)
          for (const o of [-0.105, 0.105]) layers(s => x(s) + o, k * per, (k + 1) * per, 0.11, c, c.yellow);
      }
    }
  };
  const cross = s => {
    const q = T.on(s);
    return q.type === 'avenue' ? q.cross : null;
  };
  const nearCross = s => Math.min(1e3, ...(cross(s) ?? []).map(c => Math.abs(s - c)));
  const edge = (x, w, old) => {
    for (let k = Math.floor((a - 1) / 24); k <= Math.floor((b + 1) / 24); k++) {
      const c = coat(T.seed, k * 24 + 12, old);
      layers(x, k * 24, (k + 1) * 24, w, c, c.white);
    }
  };
  /** Стрелка на ряду: прямо, а если side — уходящая в сторону */
  const arrow = (x, s, side, paint) => {
    if (!near(s, 4)) return;
    if (!side) return ink.arrow(x, s - a, 4.6, paint);
    ink.box(x, s - a - 1.1, 0.15, 2.2, 0, paint);
    ink.box(x + side * 0.3, s - a + 0.42, 0.15, 1.1, -side * 0.66, paint);
    ink.put(INK.TIP, x + side * 0.78, s - a + 1.05, 0.34, 0.5, -side * 0.66, paint.id, paint.thick, [
      ...paint.color,
      paint.wear,
    ]);
  };

  return (list, from, to, sheet, soil) => {
    ink = list;
    a = from;
    b = to;
    const mid = (a + b) / 2,
      kind = T.int('KIND', mid),
      city = kind === KIND.CITY,
      old = kind === KIND.OLD;
    if (kind === KIND.DIRT) return;
    nose = T.parting(mid)?.s ?? 1e9;
    const join = T.join?.s ?? 1e9;
    if (Math.abs(mid - join) > 5) {
      lanes(
        8,
        (i, s) => at('L0', s) + at('LW', s) * i,
        (i, s) => {
          const M = T.int('M', s),
            O = T.int('O', s),
            x = at('L0', s) + at('LW', s) * i;
          if (x < at('EL', s) + 0.4 || x > at('ER', s) - 0.4 || Math.abs(s - join) < 9) return 0;
          return ((O >> (i - 1)) & 1) !== ((O >> i) & 1) && (M >> (i - 1)) & 1 && (M >> i) & 1 ? 2 : 1;
        },
        city,
        old,
      );
      if (!city) {
        edge(s => at('EL', s), old ? 0.16 : 0.22, old);
        edge(s => at('ER', s), old ? 0.16 : 0.22, old);
      }
    }
    if (T.join && !T.join.main) {
      // боковая дорога: стоп-линия в своём ряду с обеих сторон перекрёстка
      const c = coat(T.seed, join, old).white;
      for (const way of [-1, 1])
        if (near(join + way * 6.2, 1)) {
          const m = (at('EL', join) + at('ER', join)) / 2,
            e = way < 0 ? at('ER', join) : at('EL', join);
          ink.box((m + e) / 2, join + way * 6.2 - a, Math.abs(e - m) - 0.3, 0.4, 0, c);
        }
    }
    if (city)
      for (const s of cross(mid) ?? []) {
        if (!near(s, 16)) continue;
        const c = coat(T.seed, s, false).white,
          l = at('AL', s) + 0.15,
          r = at('AR', s) - 0.15;
        for (const way of [-1, 1])
          for (let x = l + 0.25; x < r; x++)
            ink.box(x, s + way * 9.6 - a, 0.5, 3.4, 0, { ...c, id: hash(T.seed, 660, x | 0) });
        ink.box((l + r) / 2, s - 13.1 - a, r - l, 0.44, 0, c);
      }
    // встречное полотно: четыре ряда в зеркале
    const ox = at('OX', mid);
    if (sheet && ox > -24) {
      const X = u => s => at('OX', s) - 1.4 - u;
      lanes(
        4,
        (i, s) => X(3.6 * i)(s),
        () => 1,
        false,
        false,
      );
      edge(X(0), 0.22, false);
      edge(X(14.4), 0.22, false);
    }
    island(mid);
    if (!sheet && kind === KIND.ROAD && !T.tunnelAt(mid)) rumble();
    if (old && soil) creep(soil);
  };

  /** Развилка: клин из косых полос, по краям сплошные, перед ним стрелки по рядам */
  function island(mid) {
    const p = T.parting(mid);
    if (!p) return;
    const dx = p.dx, // на съезде та же дорога до «носа», но от своей оси
      d0 = a - nose,
      d1 = b - nose,
      c = coat(T.seed, nose, false),
      fresh = { ...c.white, wear: 0.08 },
      half = d => 1.8 * Math.max(0, Math.min(1, (d + GORE) / 55)),
      x0 = FORK.gap - dx;
    if (d1 > -GORE && d0 < 0)
      for (let k = Math.floor((d0 - 3) / 3); k * 3 < Math.min(d1 + 1, 0); k++) {
        const d = k * 3,
          h = half(d) - 0.25;
        if (h < 0.2 || d < -GORE) continue;
        for (const o of [-1, 1])
          ink.box(x0 + (o * h) / 2, d + nose - a + h * 0.55, h * 1.487, 0.68, Math.atan2(1.1, o), fresh); // на метр вбок — 1,1 м вперёд
      }
    if (d1 > -GORE && d0 < 0)
      for (const o of [-1, 1]) run(s => x0 + o * half(Math.min(s - nose, 0)), nose - GORE, nose, 0.22, c.white);
    for (const d of [-318, -232, -150]) {
      if (!near(nose + d, 4)) continue;
      const s = nose + d,
        M = T.int('M', s) & ~T.int('O', s);
      for (let i = 0; i < 8; i++)
        if ((M >> i) & 1)
          arrow(at('L0', s) + at('LW', s) * (i + 0.5), s, i + (dx ? FORK.slots : 0) > 3 ? 1 : 0, c.white);
    }
  }
  /** Шумовая полоса: настоящие прорези в асфальте. Едешь по ним — гудят, в дождь в них стоит вода */
  function rumble() {
    const slot = { color: SLOT, thick: -0.009, wear: 0, id: 0.2 };
    for (let k = Math.floor(a / 0.32); k * 0.32 < b + 0.2; k++) {
      const s = k * 0.32,
        e = s < nose ? Math.min(s, nose - 1) : s;
      if (T.on(s).type === 'bridge') continue;
      ink.box(at('EL', e) - 0.36, s - a, 0.36, 0.15, 0, slot);
      ink.box(at('ER', e) + 0.36, s - a, 0.36, 0.15, 0, slot);
    }
  }
  /** Лесная дорога: земля и прелая листва наползают на край языками */
  function creep(soil) {
    for (let k = Math.floor((a - 7) / 9); k <= Math.floor((b + 7) / 9); k++)
      for (const o of [-1, 1]) {
        const h = i => hash(T.seed, 640 + i + o, k);
        if (h(0) > 0.62) continue;
        const s = 9 * (k + h(10)),
          rs = 0.9 + 3.4 * h(20) ** 1.5,
          rx = 0.22 + 0.42 * h(30);
        if (!near(s, rs * 1.5)) continue;
        const x = (o < 0 ? at('AL', s) : at('AR', s)) - o * (0.02 + 0.16 * h(40)),
          t = 0.6 + 0.7 * h(50);
        soil.put(INK.PIT, x, s - a, rx, rs, (h(60) - 0.5) * 0.16, h(70), 0.007, [0.05 * t, 0.037 * t, 0.024 * t, 0.12]);
      }
  }
}
