// Оторванная деталь: коробка, которая кувыркается по асфальту, отскакивает от отбойников и замирает.
import { Vector3 } from 'three';
import { Rigid, GRAVITY } from './rigid.js';
import { FLAT } from './surface.js';

const r = new Vector3(),
  u = new Vector3(),
  f = new Vector3();

export class Debris extends Rigid {
  /** size — габариты, m — масса, drag — парусность (капот планирует, колесо катится) */
  constructor(size, m, { drag = 0.02, disc = 0, bounce = 0.3 } = {}) {
    super();
    this.size = size;
    this.m = m;
    const [a, b, c] = size;
    this.I = [(m * (b * b + c * c)) / 9, (m * (a * a + c * c)) / 9, (m * (a * a + b * b)) / 9].map(q =>
      Math.max(q, m * 0.004),
    );
    this.cy = this.cz = 0;
    this.drag = drag;
    this.disc = disc;
    this.bounce = bounce;
    this.on = null;
    this.surface = FLAT;
    this.t = 0;
  }
  step(dt, n = 4) {
    if (this.still > 0.6) return;
    const h = dt / n,
      k = this.m * 2600,
      d = this.m * 34 * (1 - this.bounce),
      e = this.R.elements,
      [a, b, c] = this.size,
      S = this.surface,
      wl = S.left(-this.p.z, this.p.x),
      wr = S.right(-this.p.z, this.p.x),
      slope = S.slope(-this.p.z),
      base = S.base(this.p.x, -this.p.z);
    this.t += dt;
    let hit = 0;
    for (let i = 0; i < n; i++) {
      this.begin(GRAVITY);
      this.F.z += this.m * GRAVITY * slope;
      const sp = this.v.length(),
        up = Math.abs(e[4]);
      this.F.addScaledVector(this.v, -this.drag * sp * (0.3 + 0.7 * up));
      if (this.drag > 0.1 && sp > 6) this.F.y += this.drag * sp * sp * 0.35 * (e[4] > 0 ? 1 : -1) * e[7];
      for (let j = 0; j < (this.disc ? 2 : 8); j++) {
        if (this.disc) {
          const q = this.disc / Math.max(0.05, Math.hypot(e[0] * e[1], 1 - e[1] * e[1], e[2] * e[1])),
            x = (j ? a : -a) / 2;
          r.set(e[0] * (x + e[1] * q), e[1] * x - (1 - e[1] * e[1]) * q, e[2] * (x + e[1] * q));
        } // нижняя точка обода
        else {
          const x = (j & 1 ? a : -a) / 2,
            y = (j & 2 ? b : -b) / 2,
            z = (j & 4 ? c : -c) / 2;
          r.set(e[0] * x + e[3] * y + e[6] * z, e[1] * x + e[4] * y + e[7] * z, e[2] * x + e[5] * y + e[8] * z);
        }
        const Y = this.p.y + r.y - base,
          X = this.p.x + r.x;
        if (Y < 0) {
          this.velocityAt(r, u);
          const N = Math.max(0, -Y * k - u.y * d);
          hit = Math.max(hit, -u.y);
          const vt = Math.hypot(u.x, u.z),
            mu = 0.52;
          const s = Math.min((mu * N) / (vt + 0.3), this.m * 30);
          this.force(r, f.set(-u.x * s, N, -u.z * s));
          if (this.on && vt > 6) this.on('drag', X, base + 0.03, this.p.z + r.z, vt, u);
        }
        const L = wl - X,
          Q = X - wr;
        if ((L > 0 || Q > 0) && Y < 1.1 && Math.max(L, Q) < 0.8) {
          this.velocityAt(r, u);
          const s = L > 0 ? 1 : -1,
            N = Math.max(0, Math.max(L, Q) * k - u.x * s * d);
          this.force(r, f.set(N * s, -u.y * N * 0.02, -u.z * Math.min((0.3 * N) / (Math.abs(u.z) + 0.4), this.m * 20)));
        }
      }
      this.w.multiplyScalar(1 - 0.35 * h);
      this.integrate(h);
    }
    if (hit > 1.6 && this.on) this.on('knock', this.p.x, 0.05, this.p.z, hit, this.v);
    if (this.v.lengthSq() < 0.05 && this.w.lengthSq() < 0.15 && this.p.y < 1) this.still += dt;
    else this.still = 0;
  }
}
