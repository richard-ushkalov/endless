// Фигура дороги: список кусков или линия от руки превращается в кривизну и уклон на каждый метр. Здесь же дорога узнаёт сама
// себя: где над ней проходит другой её виток, где она сама идёт над чем-то и на какой высоте над землёй.
import { smooth } from '../rng.js';
import { ride, trace } from './line.js';

const RAD = Math.PI / 180,
  LEAST = 60; // м: короче участка не бывает
/** Кусок: len — прямая; R, deg, dir — поворот; rise — на сколько метров поднимается */
export const FIGURES = {
  // петля клеверного листа: 270 градусов вправо и поперёк самой себя
  loop: [
    { len: 170 },
    { R: 70, deg: 270, dir: 1, rise: 8 },
    { len: 150 },
    { R: 160, deg: 90, dir: 1, rise: -8 },
    { len: 80 },
  ],
  // спираль: два полных витка друг над другом
  helix: [{ len: 60 }, { R: 90, deg: 720, dir: 1, rise: 17 }, { len: 120 }, { len: 420, rise: -17 }, { len: 60 }],
  // восьмёрка: петля вправо, потом влево, оба раза над собой
  eight: [
    { len: 170 },
    { R: 80, deg: 270, dir: 1, rise: 8 },
    { len: 260 },
    { R: 80, deg: 270, dir: -1, rise: 8 },
    { len: 200, rise: 0 },
    { len: 460, rise: -16 },
    { len: 60 },
  ],
};

/** list — куски или { P — точки, closed — кольцо }. Из негодной линии выходит короткая прямая */
export function figure(list) {
  if (list.P) {
    const L = trace(list.P, list.closed) ?? trace([[0, 0, 0], [0, -LEAST, 0]]), // prettier-ignore
      { k, g } = ride(L);
    return { ...self(L.len, k, g, [L.H[0], L.x, L.y, L.z], L.closed), len: L.len, k, g, closed: L.closed, lift: L.y };
  }
  const parts = [];
  let s = 0;
  for (const e of list) {
    const q = { ...e, s };
    if (e.R) {
      q.k = (e.dir ?? 1) / e.R;
      q.ease = Math.min(45, e.R * 0.5);
      q.len = e.deg * RAD * e.R + q.ease; // вход и выход плавные, поэтому поворот чуть длиннее
    }
    parts.push(q);
    s += q.len;
  }
  const len = Math.ceil(s) + 2;
  let i = 0;
  const at = t => {
      while (i && t < parts[i].s) i--;
      while (i < parts.length - 1 && t >= parts[i].s + parts[i].len) i++;
      return parts[i];
    },
    k = t => {
      const q = at(t),
        u = t - q.s;
      return q.k ? q.k * smooth(0, q.ease, u) * (1 - smooth(q.len - q.ease, q.len, u)) : 0;
    },
    g = t => {
      const q = at(t),
        u = t - q.s,
        e = Math.min(40, q.len * 0.3);
      return q.rise ? (q.rise / (q.len - e)) * smooth(0, e, u) * (1 - smooth(q.len - e, q.len, u)) : 0;
    };
  return { len, k, g, ...self(len, k, g) };
}
/** Проехать фигуру один раз и посмотреть, что над чем проходит. pose — курс и место её начала */
function self(len, k, g, pose = [0, 0, 0, 0], closed = false) {
  const X = new Float64Array(len + 1),
    Y = new Float64Array(len + 1),
    Z = new Float64Array(len + 1),
    H = new Float64Array(len + 1),
    roof = new Float32Array(len + 1).fill(1e3), // м до плиты над головой
    below = new Float32Array(len + 1).fill(1e3), // м до дороги под нами
    cells = new Map(),
    C = 16;
  let h = pose[0];
  [H[0], X[0], Y[0], Z[0]] = pose;
  for (let i = 0; i < len; i++) {
    const hm = h + k(i + 0.5) / 2;
    X[i + 1] = X[i] + Math.sin(hm);
    Z[i + 1] = Z[i] - Math.cos(hm);
    Y[i + 1] = Y[i] + g(i + 0.5);
    h += k(i + 0.5);
    H[i + 1] = h;
  }
  const key = (x, z) => Math.round(x / C) * 4096 + Math.round(z / C);
  for (let i = 0; i <= len; i++) {
    const c = key(X[i], Z[i]);
    (cells.get(c) ?? cells.set(c, []).get(c)).push(i);
  }
  /** Соседи точки (x, z): другие витки не дальше r метров */
  const near = (x, z, r, f) => {
    const n = Math.ceil(r / C);
    for (let a = -n; a <= n; a++)
      for (let b = -n; b <= n; b++)
        for (const j of cells.get(key(x + a * C, z + b * C)) ?? []) if (Math.hypot(X[j] - x, Z[j] - z) < r) f(j);
  };
  for (let i = 0; i <= len; i++)
    near(X[i], Z[i], 15, j => {
      const d = Y[j] - Y[i];
      if (d > 3) roof[i] = Math.min(roof[i], d);
      if (d < -3) below[i] = Math.min(below[i], -d);
    });
  /** Место в x метрах сбоку от метра i не занято другим витком: до его оси не ближе r. Мешают только те, что не ниже lo и не
   *  выше hi относительно своего полотна */
  const free = (i, x, r, lo = -1e9, hi = 1e9) => {
    let ok = true;
    near(X[i] + Math.cos(H[i]) * x, Z[i] + Math.sin(H[i]) * x, r, j => {
      const d = Math.abs(j - i),
        up = Y[j] - Y[i];
      if (d > 24 && (!closed || len - d > 24) && up > lo && up < hi) ok = false;
    });
    return ok;
  };
  /** Другой виток рядом с метром i: такое место дальше back позади или дальше fore впереди, где дорога подходит ближе
   *  всего, но не дальше r метров. m — его метр, dir — идёт ли он в ту же сторону. null — рядом такого нет */
  const again = (i, back, fore, r) => {
    const q = Math.min(Math.max(i, 0), len),
      far = j => Math.hypot(X[j] - X[q], Z[j] - Z[q]),
      a = closed ? q + fore : 0,
      b = closed ? q + len - back : len,
      at = j => (closed ? j % len : j);
    let best = null;
    for (let j = a + 4, l0 = far(at(a)), l = far(at(j)); j < b; j += 4) {
      const l1 = far(at(Math.min(j + 4, b)));
      if (l < r && l <= l0 && l < l1 && (closed || j < q - back || j > q + fore)) {
        r = l;
        best = { m: j, dir: Math.cos(H[at(j)] - H[q]) < 0 ? -1 : 1 };
      }
      l0 = l;
      l = l1;
    }
    return best;
  };
  return {
    ...{ X, Y, Z, H, roof, below, near, free, again, pose },
    lift: 0, // на какой высоте над землёй начинается
    /** Сколько метров от земли до полотна на метре i. Высота своя, без уклона шоссе на стыках: там земля идёт за дорогой */
    high(i) {
      return Y[i] - Y[0] + this.lift;
    },
  };
}
