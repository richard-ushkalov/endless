// Сборщик мелкой геометрии: коробки, трубы и грани с цветом и видом поверхности в одном буфере.
import * as THREE from 'three';

export class Build {
  // сборщик мелкой геометрии с цветом и видом поверхности
  constructor() {
    this.p = [];
    this.n = [];
    this.c = [];
    this.u = [];
    this.i = [];
  }
  quad(a, b, c, d, col, uv = [0, 0, 1, 1]) {
    const k = this.p.length / 3,
      e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const l = Math.hypot(...n) || 1;
    n = n.map(x => x / l);
    this.p.push(...a, ...b, ...c, ...d);
    for (let q = 0; q < 4; q++) {
      this.n.push(...n);
      this.c.push(...col);
    }
    this.u.push(uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]);
    this.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    return this;
  }
  box(x, y, z, sx, sy, sz, col, front) {
    const X = x + sx / 2,
      x0 = x - sx / 2,
      Y = y + sy / 2,
      y0 = y - sy / 2,
      Z = z + sz / 2,
      z0 = z - sz / 2;
    const f = front || {};
    this.quad([x0, y0, Z], [X, y0, Z], [X, Y, Z], [x0, Y, Z], f.col || col, f.uv);
    this.quad([X, y0, z0], [x0, y0, z0], [x0, Y, z0], [X, Y, z0], col);
    this.quad([X, y0, Z], [X, y0, z0], [X, Y, z0], [X, Y, Z], col);
    this.quad([x0, y0, z0], [x0, y0, Z], [x0, Y, Z], [x0, Y, z0], col);
    this.quad([x0, Y, Z], [X, Y, Z], [X, Y, z0], [x0, Y, z0], col);
    this.quad([x0, y0, z0], [X, y0, z0], [X, y0, Z], [x0, y0, Z], f.bottom || col);
    return this;
  }
  tube(a, b, r0, r1, col, seg = 8) {
    const d = new THREE.Vector3().subVectors(b, a).normalize(),
      u = new THREE.Vector3(Math.abs(d.y) > 0.9 ? 1 : 0, Math.abs(d.y) > 0.9 ? 0 : 1, 0).cross(d).normalize(),
      v = d.clone().cross(u);
    const k = this.p.length / 3;
    for (const [o, r] of [
      [a, r0],
      [b, r1],
    ])
      for (let q = 0; q <= seg; q++) {
        const t = (q / seg) * Math.PI * 2,
          n = u.clone().multiplyScalar(Math.cos(t)).addScaledVector(v, Math.sin(t));
        this.p.push(o.x + n.x * r, o.y + n.y * r, o.z + n.z * r);
        this.n.push(n.x, n.y, n.z);
        this.c.push(...col);
        this.u.push(q / seg, 0);
      }
    for (let q = 0; q < seg; q++)
      this.i.push(k + q, k + q + 1, k + seg + 1 + q, k + q + 1, k + seg + 2 + q, k + seg + 1 + q);
    return this;
  }
  grid(us, vs, f, col) {
    const k = this.p.length / 3,
      n = vs.length,
      e = 0.05;
    for (const u of us)
      for (const v of vs) {
        const a = f(u, v),
          b = f(u + e, v),
          c = f(u, v + e),
          p = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
          q = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        let m = [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
        const l = (Math.hypot(...m) || 1) * (m[1] < 0 ? -1 : 1);
        this.p.push(...a);
        this.n.push(...m.map(x => x / l));
        this.c.push(...col);
        this.u.push(u, v);
      }
    for (let i = 0; i < us.length - 1; i++)
      for (let j = 0; j < n - 1; j++) {
        const q = k + i * n + j;
        this.i.push(q, q + 1, q + n, q + 1, q + n + 1, q + n);
      }
    return this;
  }
  geo() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('col', new THREE.Float32BufferAttribute(this.c, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.u, 2));
    g.setIndex(this.i);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    return g;
  }
}
