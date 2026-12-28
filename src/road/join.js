// Проба: перекрёсток двух лесных дорог, на котором можно свернуть. Поперечная дорога — ещё одна лента со своим лесом,
// она проходит через ось главной на той же высоте. join — метр, на котором дороги сходятся, у каждой свой.
import { across } from '../game/across.js';
import { Shift } from './hop.js';

const F0 = -1024, // с какого метра начинается любая лента
  /** Что переходит от дороги к дороге при обмене сверх того, что уже меняет Track.swap() */
  OWN = ['join', 'range', 'origin', 'only', 'open', 'roofAt', 'over', 'dark', 'avoid', 'unlock'];

export function crossing(kit, G, at, kind = 'alley', half = 420) {
  const T = kit.track,
    N = kit.net;
  T.join = { s: at, main: true };
  T.start(T.seed, T.only);
  const H = T.val('H', at) + Math.PI / 2,
    c = Math.cos(H),
    n = Math.sin(H);
  T.join.side = N.add({
    list: [{ len: 2 * half }],
    shape: kind,
    mood: kind,
    pose: [H, T.val('X', at) - n * half, T.val('Y', at) - 0.015, T.val('Z', at) + c * half],
    half: 4,
    wood: true,
    join: { s: F0 + half, main: false },
  });
}

export class Joins {
  constructor(kit) {
    this.kit = kit;
  }
  after(G) {
    const T = this.kit.track,
      J = T.join,
      c = G.car;
    if (!J?.side || G.state !== 'run') return;
    // свернул тот, кто выехал за край своей дороги и смотрит вдоль боковой
    if (Math.abs(c.s - J.s) < 7 && c.x > T.val('AR', c.s) - 0.6 && c.psi > 0.85 && c.psi < 2.3) this.turn(G, J.side);
  }
  /** Боковая дорога становится своей. Мир стоит на месте, поворачиваются только оси, в которых он записан */
  turn(G, q) {
    const T = this.kit.track,
      B = q.T,
      c = G.car,
      at = T.join.s;
    across(G, new Shift(T, c.x, c.s, B, B.join.s), () => {
      // бывшая главная остаётся видна как боковая
      T.swap(B);
      for (const k of OWN) [T[k], B[k]] = [B[k], T[k]];
      [q.a, q.b] = [at - 420, at + 420];
      B.range = [q.a, q.b];
      T.range = null;
      for (const t of [T, B]) {
        t.pages.clear();
        t.last = -3;
        t.first = t.r0 = null;
      }
      B.join.side = null;
    });
    q.W.reset();
  }
}
