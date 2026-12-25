// Форма и прочность кузова для столкновений: силуэт, точки, которыми машина бьётся, и сколько ньютонов
// держит каждое место. Перед и корма мягкие и гасят удар, салон жёсткий — как у настоящих кузовов.
import { clamp, lerp, sat, smooth } from '../rng.js';

/** Верх кузова вдоль машины: [z от носа 0 до кормы 1, доля высоты] */
const TOP = {
  hero: [
    [0, 0.5],
    [0.06, 0.57],
    [0.3, 0.66],
    [0.36, 0.68],
    [0.5, 0.97],
    [0.56, 1],
    [0.72, 0.97],
    [0.86, 0.73],
    [1, 0.71],
  ],
  sedan: [
    [0, 0.5],
    [0.05, 0.56],
    [0.28, 0.66],
    [0.33, 0.68],
    [0.45, 0.97],
    [0.54, 1],
    [0.71, 0.96],
    [0.87, 0.73],
    [1, 0.7],
  ],
  hatch: [
    [0, 0.52],
    [0.05, 0.58],
    [0.24, 0.67],
    [0.28, 0.68],
    [0.42, 0.97],
    [0.52, 1],
    [0.86, 0.97],
    [0.96, 0.72],
    [1, 0.62],
  ],
  suv: [
    [0, 0.52],
    [0.05, 0.59],
    [0.25, 0.67],
    [0.29, 0.68],
    [0.41, 0.96],
    [0.52, 1],
    [0.88, 0.97],
    [0.97, 0.7],
    [1, 0.6],
  ],
  old: [
    [0, 0.56],
    [0.08, 0.61],
    [0.27, 0.65],
    [0.32, 0.66],
    [0.42, 0.95],
    [0.5, 1],
    [0.7, 0.96],
    [0.8, 0.67],
    [1, 0.63],
  ],
  van: [
    [0, 0.38],
    [0.06, 0.46],
    [0.15, 0.52],
    [0.3, 0.93],
    [0.4, 1],
    [0.96, 0.99],
    [1, 0.8],
  ],
};
const BELT = { hero: 0.905, sedan: 0.94, hatch: 0.96, suv: 1.1, old: 0.915, van: 1.29 };

const FRONT = 56e3,
  REAR = 44e3; // Н на точку: лоб в стену на 56 км/ч сминает нос на полметра, пик под 30 g
const cache = new Map();
export function shapeOf(c) {
  let s = cache.get(c.type);
  if (!s) cache.set(c.type, (s = c.big ? new BigShape(c) : new Shape(c)));
  return s;
}

class Base {
  constructor(c) {
    this.c = c;
    this.W = c.W;
    this.L = c.L;
    this.H = c.H;
    this.hx = c.W / 2;
    this.hz = c.L / 2;
    this.pts = [];
    this.out = { d: 0, nx: 0, ny: 0, nz: 0 };
  }
  /** Точка контакта: место на целом кузове и предел прочности, Н */
  add(x, y, z, F) {
    this.pts.push({ x, y, z, F });
  }
  finish() {
    const n = this.pts.length;
    this.n = n;
    this.P = new Float32Array(n * 3);
    this.F = new Float32Array(n);
    this.pts.forEach((p, i) => {
      this.P.set([p.x, p.y, p.z], i * 3);
      this.F[i] = p.F;
    });
    this.grid();
    return this;
  }
  /** Решётка узлов: по ней гнётся кузов. Соседи связаны рёбрами, у каждого ребра предел сжатия и растяжения */
  grid() {
    const [nx, ny, nz] = this.dims,
      n = nx * ny * nz,
      pad = 0.06;
    this.nodes = n;
    this.org = [-this.hx - pad, this.y0 - 0.1, -this.hz - pad];
    this.cell = [
      (this.W + pad * 2) / (nx - 1),
      (this.H + 0.1 + 0.05 - this.y0) / (ny - 1),
      (this.L + pad * 2) / (nz - 1),
    ];
    const X = (this.X = new Float32Array(n * 3)),
      mob = (this.mob = new Float32Array(n));
    const id = (i, j, k) => i + nx * (j + ny * k);
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++) {
          const q = id(i, j, k) * 3,
            x = this.org[0] + i * this.cell[0],
            y = this.org[1] + j * this.cell[1],
            z = this.org[2] + k * this.cell[2];
          X[q] = x;
          X[q + 1] = y;
          X[q + 2] = z;
          mob[id(i, j, k)] = this.mobility(x, y, z);
        }
    const E = [];
    for (let k = 0; k < nz; k++)
      for (let j = 0; j < ny; j++)
        for (let i = 0; i < nx; i++)
          for (const [a, b, c] of [
            [1, 0, 0],
            [0, 1, 0],
            [0, 0, 1],
            [1, 1, 0],
            [-1, 1, 0],
            [1, 0, 1],
            [-1, 0, 1],
            [0, 1, 1],
            [0, -1, 1],
          ]) {
            const I = i + a,
              J = j + b,
              K = k + c;
            if (I < 0 || J < 0 || I >= nx || J >= ny || K >= nz) continue;
            const p = id(i, j, k),
              q = id(I, J, K),
              l = Math.hypot(X[p * 3] - X[q * 3], X[p * 3 + 1] - X[q * 3 + 1], X[p * 3 + 2] - X[q * 3 + 2]),
              diag = Math.abs(a) + Math.abs(b) + Math.abs(c) > 1;
            const soft = Math.max(mob[p], mob[q]);
            E.push([
              p,
              q,
              l,
              l * lerp(0.9, diag ? 0.34 : 0.26, sat(soft)),
              l * lerp(1.02, diag ? 1.16 : 1.06, sat(soft)),
            ]);
          }
    this.ne = E.length;
    this.eA = Uint16Array.from(E, e => e[0]);
    this.eB = Uint16Array.from(E, e => e[1]);
    this.eL = Float32Array.from(E, e => e[2]);
    this.eMin = Float32Array.from(E, e => e[3]);
    this.eMax = Float32Array.from(E, e => e[4]);
  }
}

class Shape extends Base {
  constructor(c) {
    super(c);
    this.y0 = c.type === 'van' ? 0.26 : 0.2;
    this.top_ = TOP[c.type] || TOP.sedan;
    this.belt = BELT[c.type] || 0.94;
    this.dims = c.type === 'van' ? [7, 7, 16] : [7, 5, 14];
    this.zf = c.zf;
    this.zr = c.zr;
    this.fire = c.zf + 0.52;
    this.aft = c.zr + 0.2; // моторный щит и задняя стенка салона
    const W = this.hx,
      L = this.hz,
      H = c.H,
      M = c.m / 1450,
      b = this.belt;
    for (const y of [0.34, 0.52, 0.7])
      for (const x of [-0.86, -0.44, 0, 0.44, 0.86]) {
        this.add(x * W, y, this.nose(x * W) + 0.01, FRONT * M * (y > 0.6 ? 0.75 : 1));
        this.add(x * W, y * 1.12, -this.nose(x * W) - 0.01, REAR * M * (y > 0.6 ? 0.8 : 1));
      }
    for (let k = 0; k < 9; k++)
      for (const y of [0.33, 0.56, b - 0.06])
        for (const s of [-1, 1]) {
          const z = lerp(-L + 0.42, L - 0.42, k / 8);
          this.add(s * this.half(z, y), y, z, (y < 0.4 ? 26e3 : 16e3) * M);
        }
    for (const [t, y, w] of [
      [0.4, 0.8, 0.74],
      [0.52, 1, 0.6],
      [0.64, 1, 0.6],
      [0.8, 0.88, 0.66],
    ])
      for (const s of [-1, 1])
        this.add(
          s * W * w * (c.type === 'van' ? 1.35 : 1),
          Math.min(H * y, this.top(lerp(-L, L, t)) - 0.005),
          lerp(-L, L, t),
          15e3 * M,
        ); // крыша и стойки
    for (const t of [0.16, 0.92])
      for (const s of [-0.5, 0.5]) this.add(s * W, this.top(lerp(-L, L, t)) - 0.01, lerp(-L, L, t), 7e3 * M); // капот и крышка багажника
    this.finish();
  }
  nose(x) {
    const r = 0.46,
      q = Math.abs(x) - (this.hx - r);
    return -this.hz + (q > 0 ? r - Math.sqrt(Math.max(0, r * r - q * q)) : 0) * 0.72;
  }
  half(z, y) {
    const r = 0.46,
      q = Math.abs(z) - (this.hz - r),
      w = this.hx - (q > 0 ? r - Math.sqrt(Math.max(0, r * r - q * q)) : 0) * 0.62;
    return y > this.belt ? w * lerp(0.96, 0.66, sat((y - this.belt) / (this.H - this.belt))) : w;
  }
  top(z) {
    const T = this.top_,
      t = clamp((z + this.hz) / this.L, 0, 1);
    let i = 1;
    while (i < T.length - 1 && T[i][0] < t) i++;
    const [a, h0] = T[i - 1],
      [b, h1] = T[i];
    return this.H * lerp(h0, h1, sat((t - a) / (b - a)));
  }
  /** Насколько узел поддаётся: 1 — нос и корма, около нуля — пол и стойки салона */
  mobility(x, y, z) {
    const f = smooth(this.fire + 0.1, this.fire - 0.45, z),
      r = smooth(this.aft - 0.05, this.aft + 0.45, z),
      side = smooth(0.45, 1, Math.abs(x) / this.hx) * (y > 0.3 ? 1 : 0.4),
      up = smooth(this.belt - 0.15, this.belt + 0.25, y);
    return Math.max(0.012, f, r * 0.95, 0.42 * side, 0.2 * up);
  }
  /** Прочность в месте удара с учётом того, как глубоко его уже смяли */
  strength(x, y, z, crush) {
    const M = this.c.m / 1450,
      f = z < this.fire,
      r = z > this.aft,
      base = f ? FRONT : r ? REAR : y > this.belt ? 15e3 : y < 0.4 ? 26e3 : 16e3,
      room = f ? 0.72 : r ? 0.62 : 0.34;
    const q = crush / room;
    return M * base * (1 + 1.1 * q * q + (q > 1 ? 9 * (q - 1) : 0));
  }
  /** Насколько точка внутри кузова (плюс — внутри) и куда её выталкивать */
  probe(x, y, z, tumble) {
    const o = this.out,
      top = this.top(z),
      dy = Math.min(y - this.y0 + 0.06, top - y);
    o.d = -1;
    if (dy <= 0) return o;
    const r = 0.46,
      hx = this.half(z, y),
      qx = Math.abs(x),
      qz = Math.abs(z);
    const dx = hx - qx,
      dz = this.hz - qz;
    if (dx <= 0 || dz <= 0) return o;
    const ex = qx - (this.hx - r),
      ez = qz - (this.hz - r);
    if (ex > 0 && ez > 0 && y < this.belt + 0.1) {
      const l = Math.hypot(ex, ez) || 1e-6,
        d = r * 1.1 - l;
      if (d <= 0) return o;
      o.d = d;
      o.nx = (Math.sign(x) * ex) / l;
      o.nz = (Math.sign(z) * ez) / l;
      o.ny = 0;
    } else if (dx < dz) {
      o.d = dx;
      o.nx = Math.sign(x) || 1;
      o.nz = o.ny = 0;
    } else {
      o.d = dz;
      o.nz = Math.sign(z) || 1;
      o.nx = o.ny = 0;
    }
    if (tumble && dy < o.d) {
      o.d = dy;
      o.nx = o.nz = 0;
      o.ny = y - this.y0 + 0.06 < top - y ? -1 : 1;
    }
    return o;
  }
}

/** Фура и автобус: жёсткая коробка, под прицепом пусто — туда уходит капот легковушки */
class BigShape extends Base {
  constructor(c) {
    super(c);
    this.y0 = 0.42;
    const t = c.type === 'truck';
    this.dims = t ? [5, 6, 26] : [5, 6, 20];
    const z = this.hz;
    this.boxes = t
      ? [
          [0.42, 3.6, -z, -z + 2.35],
          [1.02, 3.98, -z + 2.9, z],
          [0.42, 0.62, z - 0.3, z - 0.06],
          [0.42, 1.05, -z + 2.35, -z + 4.6],
        ]
      : [[0.36, 3.25, -z, z]];
    for (const [y0, y1, a, b] of this.boxes) {
      const ys = y1 - y0 < 0.4 ? [(y0 + y1) / 2] : [y0 + 0.12, y0 + 0.45, Math.min(y1 - 0.1, y0 + 1.4)];
      for (const y of ys) {
        for (const x of [-0.95, -0.5, 0, 0.5, 0.95]) {
          this.add(x * this.hx, y, a, 60e3);
          this.add(x * this.hx, y, b, 60e3);
        }
        const n = Math.max(2, Math.round((b - a) / 0.7));
        for (let i = 1; i < n; i++) for (const s of [-1, 1]) this.add(s * this.hx, y, lerp(a, b, i / n), 42e3);
      }
    }
    for (const k of [-0.96, -0.4, 0.4, 0.96]) for (const s of [-1, 1]) this.add(s * this.hx, c.H - 0.02, z * k, 60e3);
    this.finish();
  }
  mobility(x, y, z) {
    return Math.max(
      0.02,
      0.55 * smooth(-this.hz + 1.5, -this.hz + 0.3, z),
      0.35 * smooth(this.hz - 0.9, this.hz - 0.1, z),
      0.22 * smooth(0.7, 1, Math.abs(x) / this.hx),
    );
  }
  strength(x, y, z, crush) {
    return 55e3 * (1 + 6 * crush);
  }
  probe(x, y, z, tumble) {
    const o = this.out;
    o.d = -1;
    let best = 0;
    for (const [y0, y1, a, b] of this.boxes) {
      if (y < y0 || y > y1 || z < a || z > b) continue;
      const dx = this.hx - Math.abs(x);
      if (dx <= 0) continue;
      const bar = y1 - y0 < 0.4,
        da = bar ? 9 : z - a,
        db = b - z,
        dz = Math.min(da, db),
        dy = Math.min(y - y0, y1 - y),
        d = Math.min(dx, dz);
      if (d <= best) continue;
      best = d;
      o.d = d;
      o.nx = o.ny = o.nz = 0;
      if (dx < dz) o.nx = Math.sign(x) || 1;
      else o.nz = da < db ? -1 : 1;
      if (tumble && dy < d) {
        o.d = dy;
        o.nx = o.nz = 0;
        o.ny = y - y0 < y1 - y ? -1 : 1;
      }
    }
    return o;
  }
}
