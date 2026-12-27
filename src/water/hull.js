// Кузов как поверхность для воды: пять карт высот — сверху, с боков, спереди и сзади. По ним капля узнаёт, куда она
// ударила, как наклонён металл под ней и лак это или стекло.
import { MAT, PART } from '../draw/assets.js';

export const TOP = 0,
  LEFT = 1,
  RIGHT = 2,
  FRONT = 3,
  REAR = 4;
/** Стёкла, которые видно из салона. 0 — лак */
export const PANE = { FRONT: 1, LEFT: 2, RIGHT: 3, REAR: 4 };

/** Клетка карты, м */
export const CELL = 0.025;
const NONE = -9,
  STEEP = 1.75, // круче шестидесяти градусов карта врёт: дальше каплю ведёт соседняя
  // какие оси машины лежат вдоль карты и поперёк неё, куда карта смотрит и что считается кузовом, а не его дальней стенкой
  AXES = [
    { u: 0, v: 2, h: 1, sign: 1, from: 0.3 },
    { u: 2, v: 1, h: 0, sign: -1, from: 0.4 },
    { u: 2, v: 1, h: 0, sign: 1, from: 0.4 },
    { u: 0, v: 1, h: 2, sign: -1, from: 1.2 },
    { u: 0, v: 1, h: 2, sign: 1, from: 1.2 },
  ],
  SKIP = new Set([
    PART.WFL,
    PART.WFR,
    PART.WRL,
    PART.WRR,
    PART.CABIN,
    PART.ARMS,
    PART.ENG,
    PART.BAG,
    PART.MIRL,
    PART.MIRR,
  ]);

/** Одна карта: самое дальнее по своей оси, что есть над каждым узлом */
function chart(axes, P, U, I, X, box) {
  const min = [box.min.x, box.min.y, box.min.z],
    max = [box.max.x, box.max.y, box.max.z],
    { u: au, v: av, h: ah, sign, from } = axes,
    u0 = min[au] - 2 * CELL,
    v0 = min[av] - 2 * CELL,
    nu = Math.ceil((max[au] - u0) / CELL) + 3,
    nv = Math.ceil((max[av] - v0) / CELL) + 3,
    h = new Float32Array(nu * nv).fill(NONE),
    pane = new Uint8Array(nu * nv),
    of = new Uint8Array(nu * nv);
  for (let i = 0; i < X.length; i += 3) {
    const a = X[i],
      part = I[a * 4 + 1],
      mat = I[a * 4];
    if (SKIP.has(part) || part >= 23 || mat === MAT.INNER || mat === MAT.UNDER) continue;
    const b = X[i + 1],
      c = X[i + 2],
      ha = P[a * 3 + ah] * sign,
      hb = P[b * 3 + ah] * sign,
      hc = P[c * 3 + ah] * sign;
    if (Math.max(ha, hb, hc) < from) continue;
    const ax = (P[a * 3 + au] - u0) / CELL,
      ay = (P[a * 3 + av] - v0) / CELL,
      bx = (P[b * 3 + au] - u0) / CELL,
      by = (P[b * 3 + av] - v0) / CELL,
      cx = (P[c * 3 + au] - u0) / CELL,
      cy = (P[c * 3 + av] - v0) / CELL,
      D = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    if (Math.abs(D) < 1e-9) continue;
    const kind = mat === MAT.GLASS ? glass(U[a * 2 + 1], P[a * 3]) : 0,
      x1 = Math.ceil(Math.max(ax, bx, cx)),
      y1 = Math.ceil(Math.max(ay, by, cy));
    for (let y = Math.floor(Math.min(ay, by, cy)); y <= y1; y++)
      for (let x = Math.floor(Math.min(ax, bx, cx)); x <= x1; x++) {
        const p = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / D,
          q = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / D,
          w = 1 - p - q;
        if (p < -0.02 || q < -0.02 || w < -0.02) continue;
        const z = p * ha + q * hb + w * hc,
          k = y * nu + x;
        if (z > h[k]) {
          h[k] = z;
          pane[k] = kind;
          of[k] = part;
        }
      }
  }
  return { ...axes, u0, v0, nu, nv, h: closed(h, nu, nv), pane, of };
}
/** Какое это стекло: вид записан в развёртке модели (assets.js), сторону говорит x */
function glass(code, x) {
  const kind = Math.floor(code * 0.5 + 0.005);
  return kind === 0 ? PANE.FRONT : kind === 1 ? PANE.REAR : kind === 2 ? (x < 0 ? PANE.LEFT : PANE.RIGHT) : 0;
}
/** Щели между панелями уже клетки: узел, который в них провалился, поднимаем до соседей */
function closed(h, nu, nv) {
  const near = (src, pick) => {
    const o = new Float32Array(src);
    for (let y = 1; y < nv - 1; y++)
      for (let x = 1; x < nu - 1; x++) {
        const k = y * nu + x;
        let m = src[k];
        for (let j = -nu; j <= nu; j += nu) for (let i = -1; i <= 1; i++) m = pick(m, src[k + j + i]);
        o[k] = m;
      }
    return o;
  };
  return near(near(h, Math.max), Math.min);
}

export class Hull {
  constructor(geo, meta) {
    const { position, uv, ids } = geo.attributes;
    geo.computeBoundingBox();
    this.half = meta.L / 2;
    this.map = AXES.map(q => chart(q, position.array, uv.array, ids.array, geo.index.array, geo.boundingBox));
    for (const m of this.map) this.slopes(m);
    this.wheels(meta);
    this.skin = this.nodes();
    // ответ at(): высота над плоскостью карты, наклоны, стекло
    this.h = this.gu = this.gv = 0;
    this.pane = 0;
    // ответ nearest() и hit(): карта, место на ней, стекло и точка удара
    this.c = this.kind = 0;
    this.u = this.v = 0;
    this.x = this.y = this.z = 0;
    this.lost = 0; // каких деталей уже нет: биты по номерам PART
    this.out = 0; // каких стёкол уже нет: биты по PANE
  }
  /** Наклон в каждом узле. ok — по этому месту капля может ползти */
  slopes(m) {
    const { h, nu, nv } = m;
    m.gu = new Float32Array(nu * nv);
    m.gv = new Float32Array(nu * nv);
    m.ok = new Uint8Array(nu * nv);
    const side = (a, b, c) => {
      // у края листа наклон берём с той стороны, где есть металл
      const l = a > NONE && Math.abs(b - a) < CELL * STEEP * 1.4 ? b - a : null,
        r = c > NONE && Math.abs(c - b) < CELL * STEEP * 1.4 ? c - b : null;
      return l === null && r === null ? 9 : l === null ? r / CELL : r === null ? l / CELL : (l + r) / (2 * CELL);
    };
    for (let y = 1; y < nv - 1; y++)
      for (let x = 1; x < nu - 1; x++) {
        const k = y * nu + x;
        if (h[k] <= NONE) continue;
        m.gu[k] = side(h[k - 1], h[k], h[k + 1]);
        m.gv[k] = side(h[k - nu], h[k], h[k + nu]);
        m.ok[k] = m.gu[k] ** 2 + m.gv[k] ** 2 < STEEP * STEEP ? 1 : 0;
      }
    m.solid = h.slice();
  }
  /** Колёсную арку закрывает колесо: в него капля ударит, но ползти по нему не станет */
  wheels(meta) {
    for (const c of [LEFT, RIGHT]) {
      const m = this.map[c];
      for (let y = 0; y < m.nv; y++)
        for (let x = 0; x < m.nu; x++) {
          const z = m.u0 + x * CELL,
            t = m.v0 + y * CELL - meta.wheel_r,
            f = Math.min(Math.hypot(z + meta.axle_f, t), Math.hypot(z - Math.abs(meta.axle_r), t));
          if (f < meta.wheel_r + 0.05 && m.solid[y * m.nu + x] <= NONE) m.solid[y * m.nu + x] = meta.track + 0.09;
        }
    }
  }
  /**
   * Все узлы, где капля держится, каждый в той карте, которая смотрит на него прямее: лобовое с боковыми стёклами, лак
   * спереди и с боков, а отдельно — крыша, багажник и корма, которых из-за руля не видно
   */
  nodes() {
    const glass = [],
      front = [],
      rest = [];
    this.map.forEach((m, c) => {
      for (let k = 0; k < m.ok.length; k++) {
        if (!m.ok[k] || m.gu[k] ** 2 + m.gv[k] ** 2 > 1.05) continue;
        const z =
          c === TOP ? m.v0 + Math.floor(k / m.nu) * CELL : c === LEFT || c === RIGHT ? m.u0 + (k % m.nu) * CELL : 0;
        const p = m.pane[k];
        (p && p !== PANE.REAR ? glass : c === REAR || (c === TOP && z > -0.25) || z > 0.75 ? rest : front).push(c, k);
      }
    });
    return [glass, front, rest].map(a => Uint32Array.from(a));
  }
  /** Что под каплей в точке u, v карты c. false — здесь капля не удержится */
  at(c, u, v) {
    const m = this.map[c],
      x = (u - m.u0) / CELL,
      y = (v - m.v0) / CELL,
      i = Math.floor(x),
      j = Math.floor(y);
    if (i < 0 || j < 0 || i >= m.nu - 1 || j >= m.nv - 1) return false;
    const k = j * m.nu + i,
      n = m.nu,
      ok = m.ok;
    if (!(ok[k] & ok[k + 1] & ok[k + n] & ok[k + n + 1])) return false;
    if (this.lost && (this.lost >> m.of[k]) & 1) return false;
    const a = x - i,
      b = y - j,
      p = (1 - a) * (1 - b),
      q = a * (1 - b),
      s = (1 - a) * b,
      t = a * b,
      { h, gu, gv } = m;
    this.h = h[k] * p + h[k + 1] * q + h[k + n] * s + h[k + n + 1] * t;
    this.gu = gu[k] * p + gu[k + 1] * q + gu[k + n] * s + gu[k + n + 1] * t;
    this.gv = gv[k] * p + gv[k + 1] * q + gv[k + n] * s + gv[k + n + 1] * t;
    this.pane = m.pane[k + (a > 0.5 ? 1 : 0) + (b > 0.5 ? n : 0)];
    return !(this.out && this.pane && (this.out >> this.pane) & 1);
  }
  /** Насколько глубоко точка сидит под картой c; меньше нуля — снаружи */
  under(c, x, y, z) {
    const m = this.map[c],
      p = c === TOP ? y : c === LEFT ? -x : c === RIGHT ? x : c === FRONT ? -z : z,
      i = Math.round(((c === LEFT || c === RIGHT ? z : x) - m.u0) / CELL),
      j = Math.round(((c === TOP ? z : y) - m.v0) / CELL);
    if (i < 0 || j < 0 || i >= m.nu || j >= m.nv) return -1;
    return m.solid[j * m.nu + i] - p;
  }
  inside(x, y, z) {
    return (
      this.under(TOP, x, y, z) > 0 &&
      this.under(LEFT, x, y, z) > 0 &&
      this.under(RIGHT, x, y, z) > 0 &&
      this.under(FRONT, x, y, z) > 0 &&
      this.under(REAR, x, y, z) > 0
    );
  }
  /** Ближайшая к точке карта, по которой капля может ползти: c, u, v. false — такой нет. reach — как далеко искать, м */
  nearest(x, y, z, reach) {
    let best = reach;
    this.c = -1;
    for (let c = 0; c < 5; c++) {
      const u = c === LEFT || c === RIGHT ? z : x,
        v = c === TOP ? z : y;
      if (!this.at(c, u, v)) continue;
      const p = c === TOP ? y : c === LEFT ? -x : c === RIGHT ? x : c === FRONT ? -z : z,
        d = Math.abs(this.h - p) / Math.sqrt(1 + this.gu * this.gu + this.gv * this.gv);
      if (d < best) {
        best = d;
        this.c = c;
        this.u = u;
        this.v = v;
        this.kind = this.pane;
      }
    }
    return this.c >= 0;
  }
  /** Капля летела из a в b, в осях машины. 0 — мимо, 1 — ударила, но сползла, 2 — села: где — в c, u, v; −1 — она внутри */
  hit(ax, ay, az, bx, by, bz) {
    if (this.inside(ax, ay, az)) return this.inside(bx, by, bz) ? -1 : 0;
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.09));
    for (let i = 1; i <= n; i++) {
      let t = i / n;
      if (!this.inside(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t)) continue;
      let out = (i - 1) / n;
      for (let k = 0; k < 4; k++) {
        const m = (t + out) / 2;
        if (this.inside(ax + (bx - ax) * m, ay + (by - ay) * m, az + (bz - az) * m)) t = m;
        else out = m;
      }
      this.x = ax + (bx - ax) * t;
      this.y = ay + (by - ay) * t;
      this.z = az + (bz - az) * t;
      return this.nearest(this.x, this.y, this.z, 0.07) ? 2 : 1;
    }
    return 0;
  }
}
