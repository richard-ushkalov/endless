// Обо что руки бьются внутри машины: руль, торпедо, лобовое, дверь, тоннель, ноги, грудь и подушки.
// walls(p) — расстояние до ближайшей поверхности в осях машины, меньше нуля — уже внутри неё.
import { Euler, Matrix4, Quaternion, Vector3 } from 'three';
import { BAGS, bagMatrix } from '../cabin/bag.js';

const LEGS = [
  [
    [-0.455, 0.505, 0.3, 0.092],
    [-0.5, 0.56, 0.02, 0.08],
    [-0.53, 0.56, -0.215, 0.064],
    [-0.505, 0.44, -0.43, 0.056],
  ],
  [
    [-0.285, 0.505, 0.3, 0.092],
    [-0.262, 0.548, 0.02, 0.08],
    [-0.25, 0.545, -0.225, 0.064],
    [-0.268, 0.43, -0.45, 0.056],
  ],
].flatMap(L => [
  [L[0], L[1]],
  [L[1], L[2]],
  [L[2], L[3]],
]);
const cap = (x, y, z, a, b) => {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (y - a[1]) * dy + (z - a[2]) * dz) / (dx * dx + dy * dy + dz * dz)));
  return Math.hypot(x - a[0] - dx * t, y - a[1] - dy * t, z - a[2] - dz * t) - a[3] - (b[3] - a[3]) * t;
};

export class Walls {
  constructor(C, A, U, R) {
    Object.assign(this, { C, A, U, R });
    this.t = -1;
    this.inv = BAGS.map(() => new Matrix4());
    this.q = new Vector3();
    this.chest = [
      [-0.37, 0.6, 0.42, 0.15],
      [-0.37, 0.93, 0.36, 0.15],
    ];
    this.head = [-0.37, 1.13, 0.4];
    this.n = new Vector3();
  }
  /** t — секунды после срабатывания подушек, lean — куда подался корпус */
  set(t, lean) {
    this.t = t;
    if (t >= 0) BAGS.forEach((_, i) => bagMatrix(i, t, this.inv[i]).invert());
    const c = this.chest[1];
    c[0] = -0.37 + lean.x;
    c[1] = 0.93 + lean.y;
    c[2] = 0.36 + lean.z;
    const h = this.head;
    h[0] = -0.37 + lean.x * 1.6;
    h[1] = 1.13 + lean.y * 1.6;
    h[2] = 0.4 + lean.z * 1.6;
  }
  at(x, y, z) {
    const { C, A, U } = this;
    let d = Math.max((y - 0.5) * -0.348 + (z + 0.59) * 0.937, y - 0.92); // торпедо: лицо и верх
    d = Math.min(d, -(y - 0.925) * 0.899 + (z + 0.955) * 0.438, 0.735 - Math.abs(x), 1.24 - y); // лобовое, двери, потолок
    d = Math.min(
      d,
      Math.max(Math.abs(x) - 0.15, y - 0.525),
      Math.max(Math.abs(x) - 0.12, y - 0.592, z + 0.16),
      cap(x, y, z, this.chest[0], this.chest[1]),
    );
    for (const l of LEGS) d = Math.min(d, cap(x, y, z, l[0], l[1]));
    const wx = x - C.x,
      wy = (y - C.y) * U.y + (z - C.z) * U.z,
      wz = (y - C.y) * A.y + (z - C.z) * A.z,
      r = Math.hypot(wx, wy);
    d = Math.min(d, Math.hypot(r - this.R, wz) - 0.0155, Math.max(r - 0.085, Math.abs(wz) - 0.022)); // обод и ступица
    const h = this.head;
    return Math.min(d, 0.52 - z, Math.hypot(x - h[0], y - h[1], z - h[2]) - 0.15); // спинка сиденья и голова
  }
  /** Подушка мягкая, поэтому считается отдельно */
  bag(x, y, z) {
    let d = 9;
    if (this.t >= 0)
      for (const m of this.inv) {
        const q = this.q.set(x, y, z).applyMatrix4(m);
        d = Math.min(d, (q.length() - 1) * 0.19);
      }
    return d;
  }
  /** Куда выталкивать: наружу от поверхности f */
  out(f, x, y, z) {
    const h = 0.004;
    return this.n
      .set(
        f.call(this, x + h, y, z) - f.call(this, x - h, y, z),
        f.call(this, x, y + h, z) - f.call(this, x, y - h, z),
        f.call(this, x, y, z + h) - f.call(this, x, y, z - h),
      )
      .normalize();
  }
}
