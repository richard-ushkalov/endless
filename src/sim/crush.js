// Смятие: пластическая решётка внутри кузова. Удар сдвигает узлы, рёбра передают сдвиг дальше, пока не
// упрутся в предел: сначала складывается нос, потом нагрузка доходит до моторного щита. Металл не пружинит назад.
import { sat } from '../rng.js';

const q3 = new Float32Array(3),
  near = new Int32Array(8),
  part = new Float32Array(8),
  list = new Int32Array(400),
  fall = new Float32Array(400);

export class Crush {
  constructor(shape) {
    this.shape = shape;
    const n = shape.nodes;
    this.D = new Float32Array(n * 3);
    this.S = new Float32Array(n);
    this.version = 0;
    this.busy = 0;
    this.work = 0;
    this.depth = 0;
    this.hard = 1;
  }
  reset() {
    this.D.fill(0);
    this.S.fill(0);
    this.version++;
    this.busy = 0;
    this.work = 0;
    this.depth = 0;
  }

  /** Восемь узлов вокруг точки и их веса */
  locate(x, y, z) {
    const s = this.shape,
      [nx, ny, nz] = s.dims,
      u = Math.min(Math.max((x - s.org[0]) / s.cell[0], 0), nx - 1.0001),
      v = Math.min(Math.max((y - s.org[1]) / s.cell[1], 0), ny - 1.0001),
      w = Math.min(Math.max((z - s.org[2]) / s.cell[2], 0), nz - 1.0001);
    const i = u | 0,
      j = v | 0,
      k = w | 0;
    this.fx = u - i;
    this.fy = v - j;
    this.fz = w - k;
    this.i0 = i + nx * (j + ny * k);
    this.sx = 1;
    this.sy = nx;
    this.sz = nx * ny;
  }
  /** Смещение металла в точке целого кузова */
  at(x, y, z, out) {
    this.locate(x, y, z);
    const D = this.D,
      { fx, fy, fz, sy, sz } = this;
    let a = 0,
      b = 0,
      c = 0;
    for (let n = 0; n < 8; n++) {
      const w = (n & 1 ? fx : 1 - fx) * (n & 2 ? fy : 1 - fy) * (n & 4 ? fz : 1 - fz);
      if (!w) continue;
      const q = (this.i0 + (n & 1) + (n & 2 ? sy : 0) + (n & 4 ? sz : 0)) * 3;
      a += D[q] * w;
      b += D[q + 1] * w;
      c += D[q + 2] * w;
    }
    out[0] = a;
    out[1] = b;
    out[2] = c;
    return out;
  }
  /** Обратная задача: какой точке целого кузова соответствует место на мятом */
  rest(x, y, z, out) {
    out[0] = x;
    out[1] = y;
    out[2] = z;
    if (!this.version || !this.depth) return out;
    for (let i = 0; i < 3; i++) {
      this.at(out[0], out[1], out[2], q3);
      out[0] = x - q3[0];
      out[1] = y - q3[1];
      out[2] = z - q3[2];
    }
    return out;
  }

  /** Сдвинуть место кузова (координаты целого) на вектор. Соседей в радиусе R тянет за собой */
  push(x, y, z, dx, dy, dz, R = 0.42) {
    const s = this.shape,
      [nx, ny, nz] = s.dims,
      X = s.X,
      D = this.D,
      mob = s.mob,
      len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    this.locate(x, y, z);
    const { i0, fx, fy, fz, sy, sz } = this;
    for (let n = 0; n < 8; n++) {
      near[n] = i0 + (n & 1) + (n & 2 ? sy : 0) + (n & 4 ? sz : 0);
      part[n] = (n & 1 ? fx : 1 - fx) * (n & 2 ? fy : 1 - fy) * (n & 4 ? fz : 1 - fz);
    }
    // сдвиг узла падает с расстоянием; множитель подбираем так, чтобы сама точка прошла ровно dx, dy, dz
    const ci = i0 % nx,
      cj = ((i0 / nx) | 0) % ny,
      ck = (i0 / (nx * ny)) | 0,
      rx = Math.ceil(R / s.cell[0]),
      ry = Math.ceil(R / s.cell[1]),
      rz = Math.ceil(R / s.cell[2]),
      r2 = 1 / (R * R);
    let own = 0,
      m = 0;
    for (let k = Math.max(0, ck - rz), k1 = Math.min(nz - 1, ck + 1 + rz); k <= k1; k++)
      for (let j = Math.max(0, cj - ry), j1 = Math.min(ny - 1, cj + 1 + ry); j <= j1; j++)
        for (let i = Math.max(0, ci - rx), i2 = Math.min(nx - 1, ci + 1 + rx); i <= i2; i++) {
          const q = i + nx * (j + ny * k),
            a = X[q * 3] - x,
            b = X[q * 3 + 1] - y,
            c = X[q * 3 + 2] - z,
            t = 1 - (a * a + b * b + c * c) * r2;
          if (t <= 0 || m >= 400) continue;
          const f = t * t * (0.35 + 0.65 * Math.sqrt(mob[q]));
          list[m] = q;
          fall[m++] = f;
          for (let n = 0; n < 8; n++) if (near[n] === q) own += part[n] * f;
        }
    if (own < 1e-4) return;
    const g = Math.min(1 / own, 6);
    for (let i = 0; i < m; i++) {
      const q = list[i] * 3,
        f = fall[i] * g;
      D[q] += dx * f;
      D[q + 1] += dy * f;
      D[q + 2] += dz * f;
    }
    this.busy = 3;
    this.version++;
    this.depth = Math.max(this.depth, len);
  }

  /** Рёбра держат форму: сжатое до предела толкает соседа, растянутое тащит */
  relax(iter = 4) {
    if (!this.busy) return;
    this.busy--;
    const s = this.shape,
      X = s.X,
      D = this.D,
      m = s.mob,
      A = s.eA,
      B = s.eB,
      lo = s.eMin,
      hi = s.eMax,
      L0 = s.eL,
      n = s.ne;
    for (let t = 0; t < iter; t++)
      for (let e = 0; e < n; e++) {
        const i = A[e],
          j = B[e],
          a = i * 3,
          b = j * 3,
          dx = X[b] + D[b] - X[a] - D[a],
          dy = X[b + 1] + D[b + 1] - X[a + 1] - D[a + 1],
          dz = X[b + 2] + D[b + 2] - X[a + 2] - D[a + 2],
          q = dx * dx + dy * dy + dz * dz;
        if (q >= lo[e] * lo[e] && q <= hi[e] * hi[e]) continue;
        const l = Math.sqrt(q) || 1e-6,
          d = l < lo[e] ? l - lo[e] : l - hi[e],
          k = (0.85 * d) / (l * (m[i] + m[j])),
          p = k * m[i],
          r = k * m[j];
        D[a] += dx * p;
        D[a + 1] += dy * p;
        D[a + 2] += dz * p;
        D[b] -= dx * r;
        D[b + 1] -= dy * r;
        D[b + 2] -= dz * r;
      }
    // насколько металл измят: по нему шейдер рисует складки и содранную краску
    const S = this.S;
    for (let e = 0; e < n; e++) {
      const a = A[e] * 3,
        b = B[e] * 3,
        l = Math.hypot(
          X[b] + D[b] - X[a] - D[a],
          X[b + 1] + D[b + 1] - X[a + 1] - D[a + 1],
          X[b + 2] + D[b + 2] - X[a + 2] - D[a + 2],
        ),
        r = Math.abs(l / L0[e] - 1);
      if (r > 0.02) {
        const v = sat((r - 0.02) * 1.9);
        if (v > S[A[e]]) S[A[e]] = v;
        if (v > S[B[e]]) S[B[e]] = v;
      }
    }
    this.version++;
  }
  /** Наибольшая вмятина, м */
  get worst() {
    let m = 0;
    const D = this.D;
    for (let i = 0; i < D.length; i += 3) m = Math.max(m, D[i] * D[i] + D[i + 1] * D[i + 1] + D[i + 2] * D[i + 2]);
    return Math.sqrt(m);
  }
}
