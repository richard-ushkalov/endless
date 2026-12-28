// Растения выращивает код: ствол, сучья и ветки — настоящая сетка, листва — сложенные пополам веточки с нарисованными
// листьями. Одно зерно — одно и то же дерево. Оси: x — к дороге, y — вверх, z — вдоль; корень в нуле.
import * as THREE from 'three';
import { Rng, lerp, sat, smooth } from '../rng.js';
import { ROWS, TWIG } from './leaf.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  UP = V(0, 1, 0),
  TAU = Math.PI * 2;
/** Кора: номер узора в шейдере. Листва — номер клетки атласа + 10 */
export const BARK = { pine: 0, birch: 1, grey: 2, spruce: 3, aspen: 4 };
const CELL = Object.fromEntries(Object.entries(TWIG).map(([k, q]) => [k, q.at[0] + q.at[1] * 4]));
export const BLADE = 30;

/** Накопитель вершин: место, нормаль с затенением, картинка с видом поверхности, ветер */
class Mesh {
  /** lod 3 — для глубины леса: ствол как у третьей сетки, а веток втрое меньше, зато крупнее */
  constructor(seed, lod = 0) {
    this.r = new Rng(seed);
    this.skip = lod > 2 ? 3 : 1;
    this.twigs = 0;
    this.p = [];
    this.n = [];
    this.u = [];
    this.w = [];
    this.i = [];
  }
  get count() {
    return this.p.length / 3;
  }
  /** phase — своя волна у каждой ветки, flex — сколько ей ходить, flut — дрожь листа */
  vert(p, n, ao, u, v, kind, phase, flex, flut) {
    this.p.push(p.x, p.y, p.z);
    this.n.push(n.x, n.y, n.z, ao);
    this.u.push(u, v, kind);
    this.w.push(phase, flex, flut);
  }
  /** Труба по точкам: ствол или сук. flex растёт к концу */
  tube(pts, rad, sides, kind, { phase = 0, flex = [0, 0], ao = 1, flare = 0 } = {}) {
    const base = this.count,
      t = V(),
      a = V(),
      b = V(),
      q = V(),
      n = V(),
      m = pts.length;
    let len = 0;
    a.set(1, 0, 0);
    for (let i = 0; i < m; i++) {
      t.subVectors(pts[Math.min(m - 1, i + 1)], pts[Math.max(0, i - 1)]).normalize();
      if (Math.abs(a.dot(t)) > 0.95) a.set(0, 0, 1);
      a.addScaledVector(t, -a.dot(t)).normalize();
      b.crossVectors(t, a);
      if (i) len += pts[i].distanceTo(pts[i - 1]);
      const f = lerp(flex[0], flex[1], i / (m - 1));
      for (let k = 0; k <= sides; k++) {
        const g = (k / sides) * TAU,
          // у корней ствол расходится лапами
          R = rad[i] * (1 + flare * Math.exp(-len / 0.28) * (0.55 + 0.45 * Math.sin(g * 5 + phase * 9)));
        n.copy(a).multiplyScalar(Math.cos(g)).addScaledVector(b, Math.sin(g));
        q.copy(pts[i]).addScaledVector(n, R);
        this.vert(q, n, ao * (flare ? lerp(0.55, 1, sat(len / 0.5)) : 1), k / sides, len, kind, phase, f, 0);
      }
    }
    for (let i = 0; i < m - 1; i++)
      for (let k = 0; k < sides; k++) {
        const o = base + i * (sides + 1) + k;
        this.i.push(o, o + 1, o + sides + 1, o + 1, o + sides + 2, o + sides + 1);
      }
  }
  /**
   * Веточка с листьями: лента из точки at вдоль dir, сложенная вдоль черешка, концы свисают. Плоской она не бывает:
   * половины смотрят в разные стороны, и фара освещает их по-разному
   */
  twig(
    cell,
    at,
    dir,
    up,
    { k = 1, fold = 0.45, droop = 0.25, rows = 2, ao = 1, phase = 0, flex = 0.3, flut = 1, round } = {},
  ) {
    if (this.twigs++ % this.skip) return;
    if (this.skip > 1) k *= 1.5;
    const { l, crop = 1 } = TWIG[cell],
      w = TWIG[cell].w * crop,
      [cx, cy] = TWIG[cell].at,
      base = this.count,
      d = V().copy(dir).normalize(),
      s = V().crossVectors(d, up),
      n = V(),
      p = V(),
      e = V(),
      N = V();
    if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
    s.normalize();
    n.crossVectors(s, d).normalize();
    p.copy(at);
    const step = (l * k) / rows,
      m = 0.012; // от края клетки
    for (let i = 0; i <= rows; i++) {
      const t = i / rows;
      for (const x of [-1, 0, 1]) {
        e.copy(p)
          .addScaledVector(s, (x * w * k) / 2)
          .addScaledVector(n, Math.abs(x) * -0.5 * w * k * Math.sin(fold));
        N.copy(n)
          .addScaledVector(s, x * Math.sin(fold) * 1.2)
          .normalize();
        if (round) N.lerp(p.clone().sub(round).normalize(), 0.45).normalize();
        this.vert(
          e,
          N,
          ao * lerp(0.7, 1, t),
          (cx + 0.5 + (crop / 2 - m) * x) / 4,
          1 - (cy + lerp(1 - m, m, t)) / ROWS,
          10 + CELL[cell],
          phase + t * 0.15,
          flex * (0.7 + 0.5 * t),
          flut * (0.3 + 0.7 * Math.max(t, Math.abs(x))),
        );
      }
      p.addScaledVector(d, step);
      d.y -= droop / rows;
      d.normalize();
      n.crossVectors(s, d).normalize();
    }
    for (let i = 0; i < rows; i++)
      for (let c = 0; c < 2; c++) {
        const o = base + i * 3 + c;
        this.i.push(o, o + 1, o + 3, o + 1, o + 4, o + 3);
      }
  }
  /** Травинка: узкая лента, сужается к концу. tone 0…1 — от зелёной до сухой */
  blade(at, dir, len, wid, bend, tone, phase, segs = 3) {
    const base = this.count,
      s = V(-dir.z, 0, dir.x).normalize(),
      p = V().copy(at),
      d = V(dir.x * 0.25, 1, dir.z * 0.25).normalize(),
      n = V(),
      e = V();
    for (let i = 0; i <= segs; i++) {
      const t = i / segs,
        w = wid * (1 - t) ** 0.7;
      n.crossVectors(s, d).normalize();
      if (n.y < 0) n.negate();
      for (const x of i === segs ? [0] : [-1, 1]) {
        e.copy(p).addScaledVector(s, x * w);
        this.vert(
          e,
          V()
            .copy(n)
            .addScaledVector(s, x * 0.5)
            .normalize(),
          lerp(0.35, 1, t),
          t,
          tone,
          BLADE,
          phase,
          0.2 + 0.8 * t * t,
          0.5 * t,
        );
      }
      p.addScaledVector(d, len / segs);
      d.x += (dir.x * bend) / segs;
      d.z += (dir.z * bend) / segs;
      d.y -= (bend * 0.55) / segs;
      d.normalize();
    }
    for (let i = 0; i < segs; i++) {
      const o = base + i * 2;
      if (i === segs - 1) this.i.push(o, o + 1, o + 2);
      else this.i.push(o, o + 1, o + 2, o + 1, o + 3, o + 2);
    }
  }
  geo() {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute(
      'aN',
      new THREE.BufferAttribute(new Int8Array(this.n.map(v => Math.round(sat(v * 0.5 + 0.5) * 254 - 127))), 4, true),
    );
    g.setAttribute('aU', new THREE.Float32BufferAttribute(this.u, 3));
    g.setAttribute('aW', new THREE.Float32BufferAttribute(this.w, 3));
    g.setIndex(this.i);
    g.userData.tris = this.i.length / 3;
    return g;
  }
}
const path = (n, f) => Array.from({ length: n }, (_, i) => f(i / (n - 1)));
const round = (r, k = 1) => V((r.next() - 0.5) * 2 * k, (r.next() - 0.5) * 2 * k, (r.next() - 0.5) * 2 * k);

/** Сосна: голый ствол, наверху прозрачная крона из лап с пучками хвои */
export function pine(seed, lod, { tall = [16, 21], clear = [0.5, 0.62] } = {}) {
  const M = new Mesh(seed, lod);
  lod = Math.min(lod, 2);
  const r = M.r,
    H = r.range(...tall),
    R = r.range(0.15, 0.22) * (H / 18.5) ** 0.6,
    b1 = r.range(-0.5, 0.5),
    b2 = r.range(-0.4, 0.4),
    ph = r.next() * 6,
    trunk = y =>
      V(
        b1 * Math.sin((y / H) * 2.6 + ph) - b1 * Math.sin(ph),
        y,
        b2 * Math.sin((y / H) * 3.1 + ph * 2) - b2 * Math.sin(ph * 2),
      ),
    c0 = r.range(...clear) * H,
    rad = y => R * (1 - 0.86 * Math.max(0, y / H) ** 1.35);
  const N = [17, 9, 7][lod], // у дальней сетки кольца внизу чаще: фары достают только до низа ствола
    ys = path(N, t => -0.35 + (H + 0.3) * t ** (lod > 1 ? 1.9 : 1.45));
  M.tube(ys.map(trunk), ys.map(rad), [12, 6, 4][lod], BARK.pine, { flare: 0.55, flex: [0, 0.05] });
  // сухие сучья
  for (let i = 0; i < (lod ? 0 : 13); i++) {
    const y = r.range(1.6, c0),
      a = r.next() * TAU,
      l = r.range(0.2, 1.3) * (0.5 + y / c0),
      o = trunk(y),
      d = V(Math.cos(a), r.range(-0.35, 0.15), Math.sin(a));
    M.tube(
      path(3, t =>
        o
          .clone()
          .addScaledVector(d, l * t)
          .add(V(0, -0.12 * l * t * t, 0)),
      ),
      [0.022, 0.014, 0.005],
      4,
      BARK.spruce,
      { phase: r.next(), flex: [0, 0.2] },
    );
  }
  const K = [31, 22, 9][lod];
  for (let i = 0; i < K; i++) {
    const t = (i + r.next()) / K,
      y = lerp(c0, H * 0.985, t ** 0.9),
      L = 3.1 * Math.sin(Math.PI * Math.min(1, 0.2 + 0.78 * t)) ** 0.8 * r.range(0.6, 1.1) + 0.35,
      a = i * 2.4 + r.range(-0.5, 0.5),
      o = trunk(y),
      out = V(Math.cos(a), 0, Math.sin(a)),
      ph2 = r.next(),
      rise = lerp(-0.1, 0.75, t),
      at = u =>
        o
          .clone()
          .addScaledVector(out, L * u)
          .add(
            V(
              Math.sin(u * 5 + ph2 * 9) * 0.12 * L * u,
              L * (rise * u + 0.35 * u * u),
              Math.cos(u * 4 + ph2 * 7) * 0.12 * L * u,
            ),
          );
    if (lod < 2)
      M.tube(
        path(lod ? 3 : 5, at),
        path(lod ? 3 : 5, u => lerp(0.05, 0.008, u) * (0.6 + 0.5 * (1 - t))),
        lod ? 3 : 4,
        BARK.pine,
        { phase: ph2, flex: [0.05, 0.5] },
      );
    const m = lod ? [0, 5, 3][lod] : Math.round(4 + 3.2 * L);
    for (let q = 0; q < m; q++) {
      const u = lerp(0.35, 1, (q + r.next()) / m),
        c = at(u),
        d = out
          .clone()
          .multiplyScalar(r.range(0.2, 0.9))
          .add(round(r, 0.8))
          .add(V(0, 0.45, 0))
          .normalize(),
        n = lod ? 1 : 2;
      for (let e = 0; e < n; e++) {
        const dd = d.clone().add(round(r, 0.75)).normalize(),
          ao = lerp(0.45, 1, sat((c.distanceTo(o) - 0.3) / 1.6));
        for (const roll of lod > 1 ? [round(r)] : [round(r), round(r)])
          M.twig('pine', c, dd, roll, {
            k: [1.25, 1.7, 3.4][lod] * r.range(0.85, 1.2),
            fold: 0.3,
            droop: 0.05,
            rows: 1,
            ao,
            phase: ph2,
            flex: 0.5,
            flut: 0.25,
          });
      }
    }
  }
  return M;
}

/** Ель: лапы от самой земли, свисают и приподнимают концы */
export function spruce(seed, lod, small, { tall = [11, 17], low = [0.4, 1.4], kind = 'spruce' } = {}) {
  const M = new Mesh(seed, lod);
  lod = Math.min(lod, 2);
  const r = M.r,
    H = small ? r.range(1.6, 3.4) : r.range(...tall),
    gold = kind === 'larch',
    R = 0.0125 * Math.min(H, 13 + (H - 13) * 0.55),
    wide = small ? 0.34 * H : r.range(2.2, 3) * (H / 14) ** 0.45;
  M.tube(
    path(lod ? 4 : 8, t => V(0.05 * Math.sin(t * 6), -0.3 + (H + 0.3) * t, 0.04 * Math.cos(t * 5))),
    path(lod ? 4 : 8, t => R * (1 - t) + 0.008),
    lod ? 4 : 8,
    gold ? BARK.pine : BARK.spruce,
    { flare: 0.4, flex: [0, 0.05] },
  );
  // внутри леса нижние лапы засохли от темноты: торчат голые сучья
  const y0 = small ? 0.12 : r.range(...low);
  if (!lod && !small)
    for (let y = 1.2; y < y0; y += 0.24) {
      const a = r.next() * TAU,
        l = r.range(0.4, 1.7);
      M.tube(
        path(3, t => V(Math.cos(a) * l * t, y - 0.28 * l * t * t, Math.sin(a) * l * t)),
        [0.016, 0.01, 0.003],
        3,
        BARK.spruce,
        { phase: r.next(), flex: [0, 0.25] },
      );
    }
  const gap = (small ? 0.17 * (1 + lod) : [0.5, 0.9, 1.9][lod] * Math.max(1, H / 15)) * (gold ? 1.12 : 1);
  for (let y = y0; y < H - 0.15; y += gap * r.range(0.8, 1.2) * lerp(1, 0.6, y / H)) {
    const f = y / H,
      n = [small ? 5 : 7, 5, 4][lod];
    for (let q = 0; q < n; q++) {
      const a = (q / n) * TAU + r.next() * 0.9 + y * 3,
        L = wide * (1 - f) ** 0.82 * r.range(gold ? 0.5 : 0.72, 1.12) + 0.12,
        out = V(Math.cos(a), 0, Math.sin(a)),
        ph = r.next(),
        o = V(0, y, 0),
        drop = lerp(-0.5, 0.5, f ** 1.2),
        at = u =>
          o
            .clone()
            .addScaledVector(out, L * u)
            .add(V(0, L * (drop * u + 0.38 * u ** 2.2), 0)),
        len = TWIG[kind].l * (small ? 0.5 : 1) * [1, 1.7, 3][lod],
        m = Math.max(1, Math.ceil(L / (len * 0.62)));
      if (!lod && !small)
        M.tube(
          path(4, at),
          path(4, u => lerp(0.02, 0.005, u)),
          3,
          BARK.spruce,
          { phase: ph, flex: [0.05, 0.5] },
        );
      for (let e = 0; e < m; e++) {
        const u = e / m,
          c = at(u * 0.92 + 0.05),
          d = at(Math.min(1, u + 0.3)).sub(c),
          k = (len / TWIG[kind].l) * lerp(1.1, 0.72, u) * r.range(0.85, 1.1);
        M.twig(kind, c, d, UP, {
          k,
          fold: 0.42,
          droop: 0.18,
          rows: lod ? 1 : 2,
          ao: lerp(0.35, 1, u ** 0.7) * lerp(0.75, 1, f),
          phase: ph,
          flex: 0.25 + 0.5 * u,
          flut: 0.35,
        });
        if (!lod && !small && r.next() < 0.5)
          M.twig(
            kind,
            c,
            V()
              .copy(out)
              .multiplyScalar(0.4)
              .add(V(r.range(-0.6, 0.6), -0.7, r.range(-0.6, 0.6))),
            out,
            { k: k * 0.62, fold: 0.5, rows: 1, ao: 0.6, phase: ph, flex: 0.4, flut: 0.4 },
          );
      }
    }
  }
  return M;
}

/** Берёза: белый ствол, тонкие плети с мелким жёлтым листом. arch — молодая, согнулась к дороге */
export function birch(seed, lod, arch = 0, { tall = [12, 16] } = {}) {
  const M = new Mesh(seed, lod);
  lod = Math.min(lod, 2);
  const r = M.r,
    H = arch ? r.range(5, 7) : r.range(...tall),
    R = arch ? 0.04 : r.range(0.085, 0.13) * (H / 14) ** 0.9,
    ph = r.next() * 6,
    trunk = y => {
      const t = y / H;
      // согнутая: верхушка уходит вбок и книзу
      return arch
        ? V(H * 0.62 * t ** 1.9, y - H * 0.34 * t ** 2.6, 0.25 * Math.sin(t * 3 + ph))
        : V(
            0.35 * Math.sin(t * 2.4 + ph) - 0.35 * Math.sin(ph),
            y,
            0.25 * Math.sin(t * 3 + ph * 2) - 0.25 * Math.sin(ph * 2),
          );
    },
    n = [13, 7, 6][lod],
    ys = path(n, t => -0.3 + (H + 0.3) * t ** (lod > 1 && !arch ? 1.7 : 1));
  M.tube(
    ys.map(y => trunk(Math.max(0, y)).add(V(0, Math.min(0, y), 0))),
    ys.map(y => R * (1 - 0.93 * sat(y / H) ** 1.1)),
    [9, 5, 4][lod],
    BARK.birch,
    { flare: 0.35, flex: [0, arch ? 0.35 : 0.08] },
  );
  const K = arch ? [22, 14, 7][lod] : [46, 38, 24][lod];
  for (let i = 0; i < K; i++) {
    const t = (i + r.next()) / K,
      y = H * lerp(arch ? 0.3 : 0.3, 0.98, t),
      L = (arch ? 1.0 : 2.5) * Math.sin(Math.PI * Math.min(1, 0.22 + 0.76 * t)) ** 0.8 * r.range(0.6, 1.1) + 0.25,
      a = i * 2.4 + r.range(-0.6, 0.6),
      o = trunk(y),
      out = V(Math.cos(a), 0, Math.sin(a)),
      p2 = r.next(),
      at = u =>
        o
          .clone()
          .addScaledVector(out, L * u ** 0.9)
          .add(V(0, L * (0.95 * u - 0.95 * u ** 2.3), 0));
    if (lod < 2)
      M.tube(
        path(lod ? 3 : 5, at),
        path(lod ? 3 : 5, u => lerp(0.02, 0.004, u)),
        3,
        BARK.spruce,
        { phase: p2, flex: [0.05, 0.6] },
      );
    const m = lod ? [0, 9, 7][lod] : Math.round(6 + 5 * L);
    for (let q = 0; q < m; q++) {
      const u = lerp(0.35, 1, (q + r.next()) / m),
        c = at(u);
      // плеть висит: две-три веточки друг под другом
      const drops = lod ? 1 : 1 + ((r.next() * 2.4) | 0);
      let p = c.clone();
      const d = V(out.x * 0.35, -0.6, out.z * 0.35)
        .add(round(r, 0.35))
        .normalize();
      for (let e = 0; e < drops; e++) {
        M.twig('birch', p, d, round(r).add(out), {
          k: [0.9, 1.05, 1.5][lod] * r.range(0.7, 1.25),
          fold: 0.6,
          droop: 0.6,
          rows: lod ? 1 : 2,
          ao: lerp(0.6, 1, u),
          phase: p2,
          flex: 0.6 + 0.3 * e,
          flut: 1,
        });
        p.addScaledVector(d, 0.5);
        d.y -= 0.4;
        d.normalize();
      }
    }
  }
  return M;
}

/** Ветви тянутся к точкам в объёме кроны: так растут широкие деревья — клён, липа, дуб */
function colonize(r, cloud, trunk, { step = 0.42, reach = 3.4, kill = 0.75, turns = 60 } = {}) {
  const pts = trunk.map(p => p.clone()),
    par = trunk.map((_, i) => i - 1);
  let left = cloud;
  for (let z = 0; z < turns && left.length; z++) {
    const pull = new Map();
    for (const c of left) {
      let b = -1,
        d = reach * reach;
      for (let i = Math.max(0, trunk.length - 3); i < pts.length; i++) {
        const q = pts[i].distanceToSquared(c);
        if (q < d) {
          d = q;
          b = i;
        }
      }
      if (b >= 0) (pull.get(b) ?? pull.set(b, V()).get(b)).add(c.clone().sub(pts[b]).normalize());
    }
    if (!pull.size) break;
    const from = pts.length;
    for (const [i, v] of pull) {
      pts.push(
        pts[i].clone().addScaledVector(
          v
            .normalize()
            .add(round(r, 0.14))
            .add(V(0, 0.04, 0))
            .normalize(),
          step,
        ),
      );
      par.push(i);
    }
    left = left.filter(c => {
      for (let i = from; i < pts.length; i++) if (pts[i].distanceToSquared(c) < kill * kill) return false;
      return true;
    });
  }
  return { pts, par };
}
/** kind — порода листа. reach — ветви с одной стороны тянутся над дорогой */
export function broad(
  seed,
  lod,
  kind,
  { H = 14, crown = 4.4, clear = 0.3, reach = 0, bark = BARK.grey, dense = 1, tip = 0.0125 } = {},
) {
  const M = new Mesh(seed, lod);
  lod = Math.min(lod, 2);
  const r = M.r;
  H *= r.range(0.9, 1.1);
  const mid = V(reach * 0.12 * crown, H * (clear + 1) * 0.5, 0),
    half = (H * (1 - clear)) / 2,
    cloud = [];
  for (let i = 0; i < 430; i++) {
    const q = round(r);
    if (q.lengthSq() > 1) continue;
    q.multiplyScalar(lerp(0.72, 1, r.next()) / Math.max(0.35, q.length() ** 0.35));
    cloud.push(V(mid.x + q.x * crown, mid.y + q.y * half, mid.z + q.z * crown));
  }
  // сучья над дорогой: на высоте пять-семь метров, концы ниже
  if (reach)
    for (let i = 0; i < 90; i++) {
      const u = r.next();
      cloud.push(
        V(crown * 0.5 + u * reach * 4.2, lerp(6.6, 5.3, u) + r.range(-0.7, 1.1), r.range(-2.4, 2.4) * (1 - 0.4 * u)),
      );
    }
  const n0 = Math.round((H * clear) / 0.42) + 1,
    ph = r.next() * 6,
    trunk = Array.from({ length: n0 }, (_, i) =>
      V(0.1 * Math.sin(i * 0.4 + ph), i * 0.42, 0.08 * Math.cos(i * 0.5 + ph)),
    ),
    { pts, par } = colonize(r, cloud, trunk),
    N = pts.length,
    area = new Float32Array(N),
    kids = Array.from({ length: N }, () => []);
  // толщина по закону труб: сечение ветки — сумма сечений того, что из неё растёт
  for (let i = N - 1; i > 0; i--) {
    if (!area[i]) area[i] = tip ** 2.15; // радиус самой тонкой ветки, м
    area[par[i]] += area[i];
    kids[par[i]].push(i);
  }
  const rad = Array.from(area, a => a ** (1 / 2.15)),
    // ствол и главные сучья живут дольше тонких веток и успевают потолстеть: у старого дерева они вдвое толще
    girth = rad.map(q => q * (1 + 0.95 * smooth(0.055, 0.1, q))),
    deep = new Float32Array(N);
  for (let i = 1; i < N; i++) deep[i] = deep[par[i]] + (rad[i] < 0.07 ? 1 : 0);
  // цепочки: от развилки до развилки продолжает самый толстый сук
  const start = [[-1, 0]];
  while (start.length) {
    const [from, first] = start.pop(),
      chain = from >= 0 ? [from, first] : [first];
    for (;;) {
      const k = kids[chain[chain.length - 1]];
      if (!k.length) break;
      k.sort((a, b) => rad[b] - rad[a]);
      for (const o of k.slice(1)) start.push([chain[chain.length - 1], o]);
      chain.push(k[0]);
    }
    const big = rad[chain[Math.min(1, chain.length - 1)]];
    if (big < [0, 0.045, 0.1][lod] || chain.length < 2) continue;
    const step = [1, 2, 4][lod],
      keep = chain.filter((_, i) => i % step === 0 || i === chain.length - 1),
      ph2 = r.next();
    M.tube(
      keep.map((i, q) => (from < 0 && !q ? pts[i].clone().add(V(0, -0.35, 0)) : pts[i])),
      keep.map((i, q) => (from >= 0 && !q ? Math.min(girth[i], girth[chain[1]] * 1.15) : girth[i])),
      from < 0 ? [12, 7, 5][lod] : big > 0.06 ? 5 : 3,
      bark,
      {
        flare: from < 0 ? 0.6 : 0,
        phase: ph2,
        flex: [0.02 + 0.05 * deep[keep[0]], Math.min(0.7, 0.05 + 0.06 * deep[keep[keep.length - 1]])],
      },
    );
  }
  // листва — на тонких ветках
  const thin = [];
  for (let i = n0; i < N; i++) if (rad[i] < 0.044) thin.push(i);
  const want = Math.round([1650, 640, 260][lod] * dense);
  for (let q = 0; q < want; q++) {
    const i = thin[(r.next() * thin.length) | 0],
      c = pts[i].clone().add(round(r, 0.22)),
      out = c.clone().sub(mid);
    const shell = sat(Math.hypot(out.x / crown, out.y / half, out.z / crown)),
      over = reach ? smooth(crown * 0.9, crown * 1.3, c.x) : 0,
      d = pts[i]
        .clone()
        .sub(pts[par[i]])
        .normalize()
        .multiplyScalar(0.7)
        .add(round(r, 0.9))
        .add(V(0, -0.25, 0))
        .normalize();
    M.twig(kind, c, d, round(r, 0.5).add(UP), {
      k: [1.12, 1.6, 2.3][lod] * r.range(0.8, 1.2),
      fold: r.range(0.3, 0.7),
      droop: 0.45,
      rows: lod ? 1 : 2,
      ao: Math.max(lerp(0.3, 1, shell ** 1.6), over),
      phase: (i % 17) / 17,
      flex: Math.min(0.8, 0.2 + 0.06 * deep[i]),
      flut: 1,
      round: over > 0.5 ? undefined : mid,
    });
  }
  return M;
}

/** Куст: стебли дугой в стороны */
export function bush(seed, lod, kind, { H = 1.9, spread = 1.1, stems = 15, reach = 0 } = {}) {
  const M = new Mesh(seed),
    r = M.r,
    mid = V(0, H * 0.45, 0);
  for (let i = 0; i < (lod ? stems * 0.6 : stems); i++) {
    const a = r.next() * TAU,
      lean = r.next() ** 0.6,
      out = V(Math.cos(a) * spread * lean + reach * lean, 0, Math.sin(a) * spread * lean),
      h = H * r.range(0.6, 1) * (1 - 0.2 * lean),
      ph = r.next(),
      at = t => V(out.x * (0.12 + t ** 1.4), h * (t - 0.16 * lean * t * t), out.z * (0.12 + t ** 1.4));
    M.tube(
      path(lod ? 3 : 5, at),
      path(lod ? 3 : 5, t => lerp(0.013, 0.003, t)),
      3,
      BARK.spruce,
      { phase: ph, flex: [0, 0.7] },
    );
    const m = lod ? 4 : 11;
    for (let q = 0; q < m; q++) {
      const t = lerp(0.2, 1, (q + r.next()) / m),
        c = at(t),
        d = c
          .clone()
          .sub(mid)
          .normalize()
          .add(round(r, 0.9))
          .add(V(0, 0.2, 0))
          .normalize();
      M.twig(kind, c, d, round(r, 0.6).add(UP), {
        k: (lod ? 1.7 : 0.95) * r.range(0.75, 1.15),
        fold: r.range(0.3, 0.7),
        droop: 0.5,
        rows: lod ? 1 : 2,
        ao: lerp(0.35, 1, sat(c.distanceTo(mid) / (H * 0.55))),
        phase: ph,
        flex: 0.35 + 0.5 * t,
        flut: 1,
      });
    }
  }
  return M;
}
/** Сухостой: сосна, которая умерла стоя. Кора местами сошла, верхушку сломал ветер, остались обломки сучьев */
export function snag(seed, lod) {
  const M = new Mesh(seed, lod);
  lod = Math.min(lod, 2);
  const r = M.r,
    H = r.range(5, 12),
    R = r.range(0.13, 0.19),
    lean = r.range(-0.05, 0.05),
    trunk = y => V(lean * y, y, 0.4 * lean * y);
  M.tube(
    path([9, 6, 4][lod], t => trunk(-0.3 + (H + 0.3) * t)),
    path([9, 6, 4][lod], t => R * (1 - 0.45 * t)),
    [10, 6, 4][lod],
    BARK.grey,
    { flare: 0.5 },
  );
  // излом: щепа торчит вверх
  for (let i = 0; i < (lod ? 0 : 7); i++) {
    const a = r.next() * TAU,
      o = trunk(H - 0.05).add(V(Math.cos(a) * R * 0.35, 0, Math.sin(a) * R * 0.35));
    M.tube(
      [o, o.clone().add(V(Math.cos(a) * 0.05, r.range(0.15, 0.55), Math.sin(a) * 0.05))],
      [0.035, 0.006],
      3,
      BARK.grey,
    );
  }
  for (let i = 0; i < [16, 7, 0][lod]; i++) {
    const y = r.range(1.4, H - 0.3),
      a = r.next() * TAU,
      l = r.range(0.3, 1.6),
      o = trunk(y),
      d = V(Math.cos(a), r.range(-0.3, 0.2), Math.sin(a));
    M.tube(
      path(3, t => o.clone().addScaledVector(d, l * t)),
      [0.03, 0.02, 0.008],
      3,
      BARK.grey,
      { flex: [0, 0.05], phase: r.next() },
    );
  }
  return M;
}
/** Поваленный ствол: лежит вдоль z, комель и обломки сучьев */
export function log(seed, lod) {
  const M = new Mesh(seed),
    r = M.r,
    L = r.range(5, 11),
    R = r.range(0.13, 0.21),
    n = [8, 5][lod] ?? 3,
    bend = r.range(-0.4, 0.4),
    at = t => V(bend * Math.sin(t * 3), R * lerp(0.75, 0.5, t), (t - 0.5) * L);
  M.tube(
    path(n, at),
    path(n, t => R * (1 - 0.5 * t)),
    [10, 6, 4][lod],
    r.next() < 0.5 ? BARK.birch : BARK.grey,
    {
      flare: 0.5,
    },
  );
  for (let i = 0; i < (lod ? 3 : 11); i++) {
    const t = r.range(0.25, 0.98),
      a = r.range(-0.5, Math.PI + 0.5),
      l = r.range(0.3, 1.7),
      o = at(t),
      d = V(Math.cos(a), Math.abs(Math.sin(a)) * 0.9 + 0.1, r.range(0.1, 0.7));
    M.tube(
      path(3, u => o.clone().addScaledVector(d, l * u)),
      [0.025, 0.015, 0.005],
      3,
      BARK.spruce,
      { flex: [0, 0.2], phase: r.next() },
    );
  }
  return M;
}
/** Сухой бурьян: несколько стеблей с зонтиками, каждый — своей веточкой с картинки, крест-накрест */
export function weed(seed, lod) {
  const M = new Mesh(seed),
    r = M.r;
  for (let i = 0; i < (lod ? 4 : 7); i++) {
    const a = r.next() * TAU,
      q = 0.3 * Math.sqrt(r.next()),
      b = r.next() * TAU,
      o = V(Math.cos(b) * q, -0.04, Math.sin(b) * q),
      d = V(Math.cos(a) * 0.16, 1, Math.sin(a) * 0.16),
      k = r.range(0.62, 1.15),
      ph = r.next();
    for (let e = 0; e < (lod ? 1 : 2); e++)
      M.twig('weed', o, d, V(Math.cos(a + e * 1.57), 0, Math.sin(a + e * 1.57)), {
        k,
        fold: 0.35,
        droop: 0.12,
        rows: lod ? 2 : 4,
        phase: ph,
        flex: 0.7,
        flut: 0.5,
      });
  }
  return M;
}
/** Папоротник: перья дугой от одного корня */
export function fern(seed, lod) {
  const M = new Mesh(seed),
    r = M.r,
    n = lod ? 6 : 11;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU + r.range(-0.3, 0.3),
      d = V(Math.cos(a), r.range(1.1, 2.2), Math.sin(a));
    M.twig('fern', V(Math.cos(a) * 0.05, 0, Math.sin(a) * 0.05), d, V(-Math.cos(a) * 0.4, 1, -Math.sin(a) * 0.4), {
      k: r.range(0.7, 1.15),
      fold: 0.3,
      droop: r.range(1.5, 2.3),
      rows: lod ? 3 : 6,
      ao: 0.95,
      phase: r.next(),
      flex: 0.8,
      flut: 0.6,
    });
  }
  return M;
}
/** Трава: пучок настоящих травинок. dry — доля сухих */
export function grass(seed, lod, { H = 0.42, R = 0.34, count = 46, dry = 0.4 } = {}) {
  const M = new Mesh(seed),
    r = M.r;
  for (let i = 0; i < (lod ? count * 0.45 : count); i++) {
    const a = r.next() * TAU,
      q = R * Math.sqrt(r.next()),
      b = r.next() * TAU,
      d = V(Math.cos(a), 0, Math.sin(a)),
      old = r.next() < dry;
    M.blade(
      V(Math.cos(b) * q, -0.03, Math.sin(b) * q),
      d,
      H * r.range(0.5, 1.15) * (old ? 1.15 : 1),
      (lod ? 0.008 : 0.0042) * r.range(0.7, 1.3),
      r.range(0.5, 2.1),
      old ? r.range(0.55, 1) : r.range(0, 0.4),
      r.next(),
      lod ? 2 : 4,
    );
  }
  return M;
}
