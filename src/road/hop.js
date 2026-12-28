// С оси одной дороги на ось другой. Мир при этом стоит на месте: меняется только то, от чего в нём отсчитывают.

/** Та же точка на другой дороге: место (x, s) дороги A → место на B. turn — на сколько повернулись оси. near — откуда искать */
export function hop(A, x, s, B, near) {
  const X = A.val('X', s) + A.val('NX', s) * x,
    Z = A.val('Z', s) + A.val('NZ', s) * x;
  let t = near;
  for (let i = 0; i < 24; i++) {
    const h = B.val('H', t),
      d = (X - B.val('X', t)) * Math.sin(h) - (Z - B.val('Z', t)) * Math.cos(h);
    t += d;
    if (Math.abs(d) < 1e-9) break;
  }
  return {
    s: t,
    x: (X - B.val('X', t)) * B.val('NX', t) + (Z - B.val('Z', t)) * B.val('NZ', t),
    turn: A.val('H', s) - B.val('H', t),
  };
}
/** Повернуть вектор вместе с осями дороги */
export function swing(v, turn, kx = 'x', kz = 'z') {
  const c = Math.cos(turn),
    n = Math.sin(turn),
    x = v[kx],
    z = v[kz];
  v[kx] = x * c - z * n;
  v[kz] = x * n + z * c;
  return v;
}

/** Переход для всего, что рядом с точкой (x, s): там дорога почти прямая, и хватает одного сдвига и поворота */
export class Shift {
  constructor(A, x, s, B, near = s) {
    const p = hop(A, x, s, B, near);
    this.from = { x, s };
    this.to = p;
    this.turn = p.turn;
    this.cos = Math.cos(p.turn);
    this.sin = Math.sin(p.turn);
    this.up = B.ground(p.x, p.s) - A.ground(x, s);
  }
  /** Место, записанное как «вправо, вперёд». Ответ — [x, s] */
  at(x, s) {
    const dx = x - this.from.x,
      ds = s - this.from.s;
    return [this.to.x + dx * this.cos + ds * this.sin, this.to.s + ds * this.cos - dx * this.sin];
  }
}
