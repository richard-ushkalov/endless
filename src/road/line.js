// Линия от руки становится осью дороги. Точки соединяет плавная кривая, по ней дорога идёт с шагом 1 м. Там, где линия легла
// поверх самой себя, позднее полотно поднимается над ранним, и подъём к нему начинается заранее.
const SOFT = 12, // м: на столько сглажен излом
  CLEAR = 8, // м от полотна до полотна у двух ярусов
  RISE = 0.05, // уклон, с которым дорога забирается на ярус
  WIDE = 17, // м между осями: ближе полотна уже одно под другим
  APART = 30, // м вдоль: соседние метры одной дороги — это не ярусы
  LAP = 32; // м: длина кольца кратна шагу фонарей

const mix = (a, b, t) => a.map((v, k) => v + (b[k] - v) * t);

/** Кривая через точки [x, z, высота]. Чем дальше точки друг от друга, тем медленнее она поворачивает, поэтому не петляет */
function through(P, closed) {
  const n = P.length,
    at = i =>
      closed ? P[((i % n) + n) % n] : i < 0 ? mix(P[0], P[1], i) : i >= n ? mix(P[n - 1], P[n - 2], n - 1 - i) : P[i],
    out = [];
  for (let i = 0; i < (closed ? n : n - 1); i++) {
    const [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)],
      gap = (p, q) => Math.max(1, Math.sqrt(Math.hypot(p[0] - q[0], p[1] - q[1]))),
      t1 = gap(a, b),
      t2 = t1 + gap(b, c),
      t3 = t2 + gap(c, d),
      m = Math.max(2, Math.ceil(Math.hypot(c[0] - b[0], c[1] - b[1]) * 2));
    for (let j = 0; j < m; j++) {
      const t = t1 + ((t2 - t1) * j) / m,
        A = mix(a, b, t / t1),
        B = mix(b, c, (t - t1) / (t2 - t1)),
        C = mix(c, d, (t - t2) / (t3 - t2)),
        D = mix(A, B, t / t2),
        E = mix(B, C, (t - t1) / (t3 - t1));
      out.push(mix(D, E, (t - t1) / (t2 - t1)));
    }
  }
  out.push(closed ? out[0] : P[n - 1]);
  return out;
}
/** Та же линия точками через равные промежутки около метра. У кольца последняя точка — это первая */
function pace(q, closed) {
  const S = [0];
  for (let i = 1; i < q.length; i++) S.push(S[i - 1] + Math.hypot(q[i][0] - q[i - 1][0], q[i][1] - q[i - 1][1]));
  const L = S[S.length - 1],
    n = closed ? Math.max(4, Math.round(L / LAP)) * LAP : Math.max(1, Math.floor(L)),
    k = closed ? L / n : 1,
    out = [];
  for (let i = 0, j = 0; i <= n; i++) {
    const s = i * k;
    while (j < q.length - 2 && S[j + 1] < s) j++;
    out.push(mix(q[j], q[j + 1], (s - S[j]) / Math.max(1e-9, S[j + 1] - S[j])));
  }
  if (closed) out.pop();
  return { q: out, k };
}
/** Среднее по соседям: w штук в каждую сторону, у концов открытой линии меньше */
function blur(v, w, closed) {
  const n = v.length,
    many = Array.isArray(v[0]),
    at = i => v[closed ? ((i % n) + n) % n : i];
  return v.map((_, i) => {
    const r = closed ? w : Math.min(w, i, n - 1 - i);
    if (!many) {
      let s = 0;
      for (let j = -r; j <= r; j++) s += at(i + j);
      return s / (2 * r + 1);
    }
    const s = [0, 0, 0];
    for (let j = -r; j <= r; j++) for (let k = 0; k < 3; k++) s[k] += at(i + j)[k];
    return s.map(a => a / (2 * r + 1));
  });
}

/** Где дорога проходит рядом с собой же: пары метров [ранний, поздний] */
function meets(q, closed, wide = WIDE) {
  const n = q.length,
    cells = new Map(),
    key = (a, b) => a * 65536 + b,
    cell = v => Math.floor(v / wide),
    apart = Math.max(APART, wide * 1.6),
    out = [];
  for (let i = 0; i < n; i += 2) {
    const [x, z] = q[i],
      a = cell(x),
      b = cell(z);
    for (let p = -1; p <= 1; p++)
      for (let r = -1; r <= 1; r++)
        for (const j of cells.get(key(a + p, b + r)) ?? []) {
          const d = i - j;
          if (d > apart && (!closed || n - d > apart) && Math.hypot(q[j][0] - x, q[j][1] - z) < wide) out.push([j, i]);
        }
    const k = key(a, b);
    (cells.get(k) ?? cells.set(k, []).get(k)).push(i);
  }
  return out;
}
/** Высоты: поздний виток поднимается над ранним, если рисунок сам не развёл их по высоте */
function raise(q, closed) {
  const n = q.length,
    y = q.map(p => p[2]),
    pairs = meets(q, closed),
    reach = Math.ceil((CLEAR * 4) / RISE);
  for (let pass = 0; pass < 12; pass++) {
    let done = true;
    for (const [i, j] of pairs) {
      if (Math.abs(y[j] - y[i]) > CLEAR - 0.6) continue;
      const top = y[i] + CLEAR + 1; // сглаживание потом срежет верх
      done = false;
      for (let d = -reach; d <= reach; d++) {
        const k = closed ? (j + d + n * 8) % n : j + d;
        if (k >= 0 && k < n) y[k] = Math.max(y[k], top - Math.abs(d) * RISE);
      }
    }
    if (done) break;
  }
  return pairs.length ? blur(blur(y, 14, closed), 14, closed) : y;
}

/**
 * Точки [x, z, высота] в метрах → дорога: len метров, у каждого курс, кривизна и уклон. x вправо, z назад, как в игре.
 * Точек меньше двух или среди них не числа — null
 */
export function trace(P, closed = false) {
  const own = [];
  for (const p of P) {
    if (!p.every(Number.isFinite)) return null;
    const l = own[own.length - 1];
    if (!l || Math.hypot(p[0] - l[0], p[1] - l[1]) > 3) own.push(p);
  }
  if (closed && own.length > 1) {
    const [a, b] = [own[0], own[own.length - 1]];
    if (Math.hypot(a[0] - b[0], a[1] - b[1]) < 3) own.pop();
  }
  closed &&= own.length > 2;
  if (own.length < 2) return null;
  let k = 1,
    { q } = pace(through(own, closed), closed);
  for (let i = 0; i < 3; i++) ({ q, k } = pace(close(blur(q, SOFT, closed), closed), closed));
  const y = raise(q, closed),
    n = q.length,
    N = closed ? n : n - 1,
    at = i => q[closed ? ((i % n) + n) % n : Math.min(Math.max(i, 0), n - 1)],
    way = new Float64Array(N + 2), // куда смотрит отрезок от метра i к следующему
    H = new Float64Array(N + 1),
    G = new Float32Array(N);
  let last = 0;
  for (let i = -1; i <= N; i++) {
    const a = at(!closed && i < 0 ? 0 : !closed && i >= N ? N - 1 : i),
      b = at(!closed && i < 0 ? 1 : !closed && i >= N ? N : i + 1);
    let h = Math.atan2(b[0] - a[0], a[1] - b[1]);
    if (i >= 0) h += Math.round((last - h) / (2 * Math.PI)) * 2 * Math.PI;
    way[i + 1] = last = h;
  }
  // первый отрезок задаёт отсчёт углов: у нулевого и минус первого он один
  way[0] += Math.round((way[1] - way[0]) / (2 * Math.PI)) * 2 * Math.PI;
  for (let i = 0; i <= N; i++) H[i] = (way[i] + way[Math.min(i + 1, N + 1)]) / 2;
  for (let i = 0; i < N; i++) G[i] = (y[closed ? (i + 1) % n : i + 1] - y[i]) / k;
  return { len: N, H, G, k, x: q[0][0], z: q[0][1], y: y[0], closed, q: q.map(([x, z], i) => [x, z, y[i]]) };
}

/** Пределы: круче и теснее дорог не строят, а под низкой плитой не пройдёт фура */
export const LIMIT = { bend: 45, steep: 0.065, low: 5.5 };
/** Что с дорогой не так: { i — метр, till — где кончается, bad — bend, steep, low или two, v — сколько }. two: дорога со
 *  встречной вдвое шире, и над собой её не поднять */
export function faults(L, two = false) {
  const { len, H, q, closed } = L,
    out = [],
    add = (i, bad, v, worse) => {
      const l = out.findLast(e => e.bad === bad);
      if (l && i - l.till < 40) {
        l.till = i;
        if (worse(v, l.v)) Object.assign(l, { i, v });
      } else out.push({ i, till: i, bad, v });
    },
    less = (a, b) => a < b;
  for (let i = 0; i + 10 < q.length; i += 2) {
    const r = 10 / Math.max(1e-9, Math.abs(H[i + 10] - H[i])),
      g = Math.abs(q[i + 10][2] - q[i][2]) / 10;
    if (r < LIMIT.bend) add(i + 5, 'bend', r, less);
    if (g > LIMIT.steep) add(i + 5, 'steep', g, (a, b) => a > b);
  }
  for (const [a, b] of meets(q, closed)) {
    const d = Math.abs(q[a][2] - q[b][2]);
    if (d < LIMIT.low) add(b, 'low', d, less);
  }
  if (two) for (const [, b] of meets(q, closed, 44)) add(b, 'two', 0, less);
  return out.sort((a, b) => a.i - b.i).filter(e => e.i <= len);
}
/** Метр линии, у которого стоит каждая из точек P */
export function marks(L, P) {
  const out = [];
  let i = 0;
  for (const p of P) {
    let best = i,
      d = 1e9;
    for (let j = i; j < L.q.length; j++) {
      const l = Math.hypot(L.q[j][0] - p[0], L.q[j][1] - p[1]);
      if (l < d) {
        d = l;
        best = j;
      } else if (d < 30 && l > d + 12) break; // дальше линия может пройти рядом ещё раз
    }
    out.push((i = best));
  }
  return out;
}
const close = (q, closed) => (closed ? [...q, q[0]] : q);

/** Линия как два ряда чисел для оси: кривизна и уклон на метре t */
export function ride(L) {
  const { len: n, H, G, closed } = L,
    at = t => (closed ? ((Math.floor(t) % n) + n) % n : Math.floor(t));
  return {
    k: t => {
      const i = at(t);
      return i >= 0 && i < n ? H[i + 1] - H[i] : 0;
    },
    g: t => {
      const i = at(t);
      return i >= 0 && i < n ? G[i] : 0;
    },
  };
}
