// Проспект: дома вплотную к тротуару, витрины, вывески, экраны, светофоры, фонари и всё, что стоит у бордюра.
// Где что стоит, решает road/city.js; здесь — из чего оно сделано.
import * as THREE from 'three';
import { hash, Rng } from '../../rng.js';
import { BLOCK, LAMP_P } from '../plan.js';
import { FACE, LINE, ROOM, SHOP, STYLE, blades, lots, metro, screens, shed, shopAt, stopAt } from '../city.js';
import { phase } from '../signal.js';
import { Build } from '../build.js';
import { V } from '../strip.js';
import { facadeVS, facadeFS } from '../shade/facade.js';

const IRON = [0.05, 0.052, 0.055, 1],
  STEEL = [0.3, 0.31, 0.32, 1],
  DARK = [0.035, 0.035, 0.038, 0];
/** Положение предмета: сколько четвертей оборота он сделан. 10 + turn — просто поворот, 20 + turn — ещё и клетка атласа */
const TURN = 10,
  CELL = 20;
const toStreet = side => (side < 0 ? 1 : 3); // лицом от стены к мостовой

/** Все коробки домов квартала: [x, y, s, вид, глубина, высота, длина, случайное] */
function masses(q, i) {
  const all = (q.masses ??= new Map());
  let o = all.get(i);
  if (o) return o;
  all.set(i, (o = []));
  const c = q.cross[0] + i * BLOCK;
  for (const l of lots(q, i)) {
    const X = l.side,
      H1 = l.step || l.H,
      put = (out, y, kind, d, h, len, ds = 0) =>
        o.push([X * (FACE - out + d / 2), y, l.s + ds, kind, d, h, len, l.seed]),
      ledge = (y, h, p, kind = 20) => {
        const a = l.ends & 1 ? p : 0,
          b = l.ends & 2 ? p : 0;
        put(p, y, kind, l.D + p, h, l.len + a + b, (b - a) / 2);
      };
    put(0, 0, l.style, l.D, H1, l.len);
    if (l.style === STYLE.BRICK) {
      ledge(4.36, 0.32, 0.26);
      ledge(H1 - 1.0, 0.24, 0.28);
      ledge(H1 - 0.55, 0.8, 0.55);
    } else if (l.style === STYLE.STONE) {
      ledge(4.36, 0.5, 0.34);
      ledge(H1 - 4.0, 0.26, 0.24);
      ledge(H1 - 0.9, 1.15, 0.8);
      if (l.step) {
        put(-3.4, H1, 11, l.D - 3.4, l.H - H1, l.len - 2.6);
        put(-2.9, l.H - 0.8, 20, l.D - 2.9, 1.1, l.len - 1.6);
      }
    } else if (l.style === STYLE.GLASS) ledge(4.36, 0.24, 1.1, 21);
    else ledge(4.4, 0.24, 0.16);
    put(-l.D * 0.45, l.H, 21, 5, 3.1, Math.min(6, l.len * 0.4), l.len * 0.18);
  }
  const r = new Rng(q.seed + i * 401);
  for (const X of [-1, 1]) {
    // дома вдоль поперечных улиц: за угловыми
    for (const e of [0, 1]) {
      const len = r.range(16, 26);
      o.push([
        X * (FACE + ROOM + 17),
        0,
        e ? c + BLOCK - LINE - len / 2 : c + LINE + len / 2,
        10 + r.int(2),
        34,
        16 + r.int(7) * 3.3,
        len,
        r.next(),
      ]);
    }
    if (i < 0) continue;
    // улица упирается в дом, а дальше стоят башни
    o.push([X * 107, 0, c, 10 + r.int(2), 18, 26 + r.int(8) * 3.4, 42, r.next()]);
    for (let n = 0; n < 2; n++) {
      const w = r.range(20, 30);
      o.push([
        X * (FACE + ROOM + r.range(8, 30) + w / 2),
        0,
        c + 34 + n * 30,
        [11, 12, 12, 13][r.int(4)],
        w,
        52 + r.next() ** 1.6 * 110,
        r.range(20, 28),
        r.next(),
      ]);
    }
  }
  return o;
}

export function city(W, sh) {
  // ---------- дома
  const g = new THREE.InstancedBufferGeometry(),
    bx = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  for (const n of ['position', 'normal', 'uv']) g.setAttribute(n, bx.attributes[n]);
  g.setIndex(bx.index);
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sh,
    vertexShader: facadeVS,
    fragmentShader: facadeFS,
  });
  /** Предметы кварталов: rows(q, i) — список того, что стоит в квартале */
  const blocks = (geo, mat, per, rows, ahead = 860, behind = 100) =>
    W.pool(
      geo,
      mat,
      BLOCK,
      ahead,
      behind,
      (t, k, j) => {
        const b = t.blockCell(k);
        return b && rows(b.q, b.i)[j];
      },
      0,
      per,
    );
  blocks(g, m, 72, masses);

  // ---------- пожарная лестница на четыре этажа, лицом к +z
  {
    const b = new Build(),
      w = 3.5,
      d = 1.05;
    for (let k = 0; k < 4; k++) {
      const y = 7.75 + k * 3.3,
        x0 = -w / 2,
        x1 = w / 2;
      b.box(0, y, d / 2, w, 0.05, d, IRON);
      for (const h of [0.45, 0.92]) {
        b.box(0, y + h, d, w, 0.035, 0.035, IRON);
        for (const x of [x0, x1]) b.box(x, y + h, d / 2, 0.035, 0.035, d, IRON);
      }
      for (let q = 0; q <= 8; q++) b.box(x0 + (w * q) / 8, y + 0.46, d, 0.022, 0.92, 0.022, IRON);
      for (const x of [x0, x1]) b.tube(V(x, y - 0.75, 0), V(x, y, d), 0.02, 0.02, IRON, 4);
      if (k < 3) {
        const s = k % 2 ? -1 : 1;
        for (const z of [0.45, 0.95])
          b.tube(V(-s * 1.2, y + 0.03, z), V(s * 1.1, y + 3.3, z), 0.03, 0.03, IRON, 4).tube(
            V(-s * 1.2, y + 0.9, z),
            V(s * 0.5, y + 3.3, z),
            0.016,
            0.016,
            IRON,
            4,
          );
        for (let q = 1; q < 10; q++) b.box(-s * 1.2 + (s * 2.3 * q) / 10, y + 0.33 * q, 0.7, 0.24, 0.025, 0.5, IRON);
      }
    }
    b.box(-0.9, 5.9, 0.9, 0.04, 3.6, 0.04, IRON).box(-0.5, 5.9, 0.9, 0.04, 3.6, 0.04, IRON);
    for (let q = 0; q < 9; q++) b.box(-0.7, 4.4 + q * 0.38, 0.9, 0.4, 0.03, 0.03, IRON);
    blocks(
      b.geo(),
      W.mInst,
      8,
      (q, i) =>
        lots(q, i).map(
          l =>
            l.style === STYLE.BRICK &&
            l.H > 21 && [l.side * FACE, 0, l.s + (l.seed < 0.5 ? 1.25 : -1.25), 0, 1, 1, 0, TURN + toStreet(l.side)],
        ),
      420,
      40,
    );
  }
  // ---------- водяной бак на крыше
  {
    const b = new Build(),
      wood = [0.1, 0.068, 0.045, 0];
    for (const x of [-1.2, 1.2]) for (const z of [-1.2, 1.2]) b.tube(V(x, 0, z), V(x, 3.2, z), 0.09, 0.09, IRON, 5);
    b.box(0, 3.2, 0, 3.4, 0.16, 3.4, IRON)
      .tube(V(0, 3.25, 0), V(0, 7.1, 0), 1.9, 1.8, wood, 16)
      .tube(V(0, 7.1, 0), V(0, 8.5, 0), 2.0, 0.05, [0.07, 0.07, 0.072, 0], 16);
    for (const y of [3.7, 4.5, 5.3, 6.2]) b.tube(V(0, y, 0), V(0, y + 0.07, 0), 1.94, 1.94, IRON, 16);
    blocks(b.geo(), W.mInst, 8, (q, i) =>
      lots(q, i).map(l => l.tank && [l.side * (FACE + 5), l.step || l.H, l.s - l.len * 0.22, 0, 1, 1, 0, 0]),
    );
  }
  // ---------- вывески
  {
    // над витриной: короб с надписью, выступает на 25 см
    const b = new Build(),
      u = 1 / 4,
      v = 1 / 16;
    b.box(0, 3.92, 0.13, 5.3, 0.98, 0.26, [0.03, 0.03, 0.032, 0], {
      col: [1, 1, 1, 23],
      uv: [0.002, 0.5 - v + 0.002, u - 0.002, 0.5 - 0.002],
    });
    for (const x of [-1.9, 1.9]) b.box(x, 4.5, 0.3, 0.05, 0.16, 0.5, IRON);
    const open = (q, i, f) => {
      const o = [];
      for (const side of [-1, 1])
        for (let m = 0; m < 10; m++) {
          const n = shopAt(q, i, side, m);
          if (n >= 0) o.push(f(side, q.cross[0] + i * BLOCK + LINE + (m + 0.5) * SHOP, n, m));
        }
      return o;
    };
    blocks(b.geo(), W.mInst, 20, (q, i) =>
      open(q, i, (side, s, n) => [side * FACE, 0, s, 0, 1, 1, n, CELL + toStreet(side)]),
    );
    // на кронштейне: видна с обеих сторон улицы
    const p = new Build(),
      F = [0.02, 0.02, 0.022, 0],
      z = 0.14,
      uv = [0.001, 0.502, 1 / 16 - 0.001, 0.998];
    p.quad([-0.5, 0, z], [0.5, 0, z], [0.5, 1, z], [-0.5, 1, z], [1, 1, 1, 23], uv)
      .quad([0.5, 0, -z], [-0.5, 0, -z], [-0.5, 1, -z], [0.5, 1, -z], [1, 1, 1, 23], uv)
      .quad([0.5, 0, z], [0.5, 0, -z], [0.5, 1, -z], [0.5, 1, z], F)
      .quad([-0.5, 0, -z], [-0.5, 0, z], [-0.5, 1, z], [-0.5, 1, -z], F)
      .quad([-0.5, 1, z], [0.5, 1, z], [0.5, 1, -z], [-0.5, 1, -z], F)
      .box(0, 0.12, 0, 1.5, 0.012, 0.05, IRON)
      .box(0, 0.88, 0, 1.5, 0.012, 0.05, IRON);
    blocks(p.geo(), W.mInst, 8, (q, i) =>
      blades(q, i).map(l => [l.side * (FACE - 0.72), l.y, l.s, 0, 1, l.h, l.c / 16, 1]),
    );
    // маркизы
    const a = new Build(),
      L = 3.4,
      cl = [1, 1, 1, 24];
    a.quad([-L, 2.72, 1.55], [L, 2.72, 1.55], [L, 3.36, 0.02], [-L, 3.36, 0.02], cl, [0, 0, 6.8, 1])
      .quad([-L, 2.46, 1.56], [L, 2.46, 1.56], [L, 2.72, 1.55], [-L, 2.72, 1.55], cl, [0, 1.2, 6.8, 1.4])
      .quad([-L, 2.72, 0.02], [-L, 2.72, 1.55], [-L, 3.36, 0.02], [-L, 3.36, 0.02], cl, [0, 0, 1, 1])
      .quad([L, 2.72, 1.55], [L, 2.72, 0.02], [L, 3.36, 0.02], [L, 3.36, 0.02], cl, [0, 0, 1, 1]);
    blocks(
      a.geo(),
      W.mInst,
      20,
      (q, i) =>
        open(q, i, (side, s, n, m) => {
          const h = hash(q.seed + i, 5700 + side, m);
          return h < 0.36 && [side * FACE, 0, s, 0, 1, 1, h * 2.77, TURN + toStreet(side)];
        }),
      420,
      40,
    );
  }
  // ---------- экраны
  {
    const b = new Build(),
      F = [0.03, 0.03, 0.032, 1];
    b.box(0, 0.5, -0.02, 1, 1, 0.36, F, { col: [1, 1, 1, 22] });
    blocks(b.geo(), W.mInst, 16, (q, i) =>
      screens(q, i).map(e => [e.x, e.y, e.s, Math.round(e.w * 10) + e.h / 100, e.w, e.h, e.k, TURN + e.turn]),
    );
  }
  signals(W);
  street(W, blocks);
}

/** Светофоры на консолях за перекрёстком: две головы над мостовой и одна на столбе, сбоку — для поперечной улицы */
function signals(W) {
  const b = new Build(),
    Y = [0.42, 0.26, 0.02, 0],
    lens = i => [i / 8, 0, 0, 21];
  const head = (x, y, z, turn, from) => {
    const c = Math.cos((turn * Math.PI) / 2),
      s = Math.sin((turn * Math.PI) / 2),
      P = (a, h, d) => [x + a * c + d * s, y + h, z - a * s + d * c];
    const face = (a0, h0, a1, h1, d, col, uv) =>
      b.quad(P(a0, h0, d), P(a1, h0, d), P(a1, h1, d), P(a0, h1, d), col, uv);
    face(-0.19, -0.56, 0.19, 0.56, 0.13, DARK);
    face(0.19, -0.56, -0.19, 0.56, -0.13, Y);
    b.quad(P(0.19, -0.56, 0.13), P(0.19, -0.56, -0.13), P(0.19, 0.56, -0.13), P(0.19, 0.56, 0.13), Y);
    b.quad(P(-0.19, -0.56, -0.13), P(-0.19, -0.56, 0.13), P(-0.19, 0.56, 0.13), P(-0.19, 0.56, -0.13), Y);
    for (let k = 0; k < 3; k++) {
      const h = 0.36 - k * 0.36;
      face(-0.15, h - 0.15, 0.15, h + 0.15, 0.14, lens(from + k));
      // козырёк над линзой
      b.quad(P(-0.17, h + 0.16, 0.13), P(0.17, h + 0.16, 0.13), P(0.15, h + 0.12, 0.36), P(-0.15, h + 0.12, 0.36), Y);
      for (const e of [-1, 1])
        b.quad(
          P(e * 0.17, h + 0.16, 0.13),
          P(e * 0.15, h + 0.12, 0.36),
          P(e * 0.16, h - 0.02, 0.24),
          P(e * 0.17, h - 0.1, 0.13),
          Y,
        );
    }
  };
  for (const side of [-1, 1]) {
    const x = side * 9.95;
    b.tube(V(x, 0.1, 0), V(x, 6.7, 0), 0.13, 0.09, STEEL, 10)
      .tube(V(x, 6.2, 0), V(side * 1.7, 6.75, 0), 0.07, 0.045, STEEL, 8)
      .tube(V(x, 0.12, 0), V(x, 0.55, 0), 0.2, 0.17, STEEL, 10);
    for (const u of [2.0, 5.0]) {
      const y = 6.75 - ((u - 1.7) * 0.55) / 8.25;
      b.box(side * u, y - 0.12, 0, 0.05, 0.26, 0.05, STEEL);
      head(side * u, y - 0.8, 0, 0, 0);
    }
    head(x, 3.1, 0.24, 0, 0);
    head(x + side * 0.26, 3.1, 0, side > 0 ? 1 : 3, 3); // тем, кто ждёт на поперечной улице
  }
  W.pool(b.geo(), W.mInst, BLOCK, 620, 60, (t, k) => {
    const c = t.crossCell(k);
    return c && [0, 0, c.s + 6.9, 0, 1, 1, phase(c), 0];
  });
}

/** Фонари, гидранты, урны, ящики, киоски, остановка, леса и деревья */
function street(W, blocks) {
  const H = [1, 1, 1, 2],
    P = [0.12, 0.13, 0.13, 1];
  // фонари проспекта светят оттуда же, откуда шоссейные: слева над мостовой, справа у самого тротуара
  const la = new Build(),
    lb = new Build();
  la.tube(V(-9.95, 0.1, 0), V(-9.95, 9.6, 0), 0.12, 0.08, P)
    .tube(V(-9.95, 9.5, 0), V(-7.4, 10.4, 0), 0.05, 0.045, P, 6)
    .tube(V(-7.4, 10.4, 0), V(-5.8, 10.5, 0), 0.045, 0.04, P, 6)
    .tube(V(-9.95, 0.1, 0), V(-9.95, 1.0, 0), 0.2, 0.15, P)
    .box(-5.5, 10.46, 0, 0.74, 0.1, 0.28, P, { bottom: H });
  lb.tube(V(9.95, 0.1, 0), V(9.95, 9.6, 0), 0.12, 0.08, P)
    .tube(V(9.95, 9.5, 0), V(9.0, 10.45, 0), 0.05, 0.04, P, 6)
    .tube(V(9.95, 0.1, 0), V(9.95, 1.0, 0), 0.2, 0.15, P)
    .box(8.7, 10.46, 0, 0.74, 0.1, 0.28, P, { bottom: H });
  [la, lb].forEach((b, f) =>
    W.pool(b.geo(), W.mInst, LAMP_P, 840, 130, (t, k) => {
      const s = (k + f / 2) * LAMP_P;
      return t.on(s).type === 'avenue' && [0, 0, s, f, 1, 1, 0, 0];
    }),
  );
  // на поперечных улицах столбы стоят парами наискосок, см. crossE() в draw/street.js
  const lc = new Build();
  lc.tube(V(0, 0, 0), V(0, 7.9, 0), 0.1, 0.07, P)
    .tube(V(0, 7.8, 0), V(0, 8.3, 1.8), 0.045, 0.04, P, 6)
    .box(0, 8.28, 2, 0.26, 0.1, 0.6, P, { bottom: [1, 0.62, 0.3, 25] });
  W.pool(
    lc.geo(),
    W.mInst,
    BLOCK,
    420,
    40,
    (t, k, j) => {
      const c = t.crossCell(k),
        near = j < 2;
      return (
        c && [(j & 1 ? 1 : -1) * (near ? 27 : 57), 0, c.s + (near ? 7.6 : -7.6), 0, 1, 1, 0, TURN + (near ? 0 : 2)]
      );
    },
    0,
    4,
  );
  const RED = [0.28, 0.02, 0.012, 1];
  const hyd = new Build()
    .tube(V(0, 0, 0), V(0, 0.08, 0), 0.19, 0.19, RED, 10)
    .tube(V(0, 0.08, 0), V(0, 0.58, 0), 0.12, 0.11, RED, 10)
    .tube(V(0, 0.58, 0), V(0, 0.72, 0), 0.14, 0.05, [0.4, 0.4, 0.4, 1], 10)
    .tube(V(-0.2, 0.42, 0), V(0.2, 0.42, 0), 0.055, 0.055, [0.4, 0.4, 0.4, 1], 8)
    .tube(V(0, 0.4, 0), V(0, 0.4, 0.2), 0.07, 0.07, [0.4, 0.4, 0.4, 1], 8);
  W.things('hydrant', hyd, 4, 300);
  const bin = new Build()
    .tube(V(0, 0, 0), V(0, 0.86, 0), 0.24, 0.33, [0.03, 0.055, 0.04, 1], 12)
    .tube(V(0, 0.84, 0), V(0, 0.9, 0), 0.35, 0.35, [0.05, 0.08, 0.06, 1], 12)
    .tube(V(0, 0.8, 0), V(0, 0.95, 0), 0.3, 0.12, [0.09, 0.085, 0.08, 0], 8);
  W.things('bin', bin, 6, 260);
  const bag = new Build();
  for (const [x, z, r] of [
    [0, 0, 0.34],
    [0.5, 0.12, 0.3],
    [0.2, 0.5, 0.32],
    [0.25, 0.22, 0.28],
  ])
    bag
      .tube(V(x, r > 0.3 ? 0 : 0.36, z), V(x, r > 0.3 ? 0.3 : 0.6, z), r * 0.8, r, [0.012, 0.012, 0.014, 26], 9)
      .tube(V(x, r > 0.3 ? 0.3 : 0.6, z), V(x + 0.03, r > 0.3 ? 0.58 : 0.86, z), r, 0.05, [0.012, 0.012, 0.014, 26], 9);
  W.things('bags', bag, 6, 220);
  const box = new Build();
  [
    [0.4, 0.02, 0.015],
    [0.02, 0.07, 0.22],
    [0.42, 0.24, 0.01],
  ].forEach((c, i) =>
    box
      .box((i - 1) * 0.52, 0.68, 0, 0.46, 0.92, 0.4, [...c, 1], { col: [0.05, 0.05, 0.055, 1] })
      .box((i - 1) * 0.52, 0.14, 0, 0.1, 0.24, 0.1, IRON),
  );
  W.things('press', box, 4, 240);
  // киоск со светящейся рекламой
  const link = new Build()
    .box(0, 1.5, 0, 0.32, 3.0, 0.95, [0.06, 0.062, 0.066, 1])
    .quad([0.17, 0.75, 0.42], [0.17, 0.75, -0.42], [0.17, 2.8, -0.42], [0.17, 2.8, 0.42], [1, 1, 1, 22])
    .quad([-0.17, 0.75, -0.42], [-0.17, 0.75, 0.42], [-0.17, 2.8, 0.42], [-0.17, 2.8, -0.42], [1, 1, 1, 22]);
  W.things('kiosk', link, 4, 420);
  // парковочный счётчик
  const meter = new Build()
    .tube(V(0, 0, 0), V(0, 1.05, 0), 0.03, 0.03, STEEL, 6)
    .box(0, 1.2, 0, 0.17, 0.32, 0.12, [0.16, 0.165, 0.17, 1]);
  W.things('meter', meter, 8, 220);
  // оранжевая труба над люком: теплотрасса дышит паром поверх голов
  const stack = new Build(),
    OR = [0.75, 0.16, 0.015, 0],
    WH = [0.62, 0.6, 0.55, 5];
  stack.tube(V(0, 0, 0), V(0, 0.12, 0), 0.4, 0.38, OR, 14);
  for (let k = 0; k < 6; k++)
    stack.tube(V(0, 0.12 + k * 0.41, 0), V(0, 0.53 + k * 0.41, 0), 0.3, 0.3, k % 2 ? WH : OR, 14);
  stack.tube(V(0, 2.57, 0), V(0, 2.6, 0), 0.31, 0.27, [0.01, 0.01, 0.01, 0], 14);
  W.things('stack', stack, 2, 420);
  // остановка: стекло, скамья и световая реклама в торце
  const stop = new Build(),
    G = [0.09, 0.095, 0.1, 1];
  for (const x of [-2, 2]) stop.box(x, 1.25, -0.65, 0.08, 2.5, 0.08, G).box(x, 1.25, 0.55, 0.08, 2.5, 0.08, G);
  stop
    .box(0, 2.54, 0, 4.4, 0.1, 1.6, G, { bottom: [1, 0.95, 0.85, 25] })
    .box(0, 0.48, -0.42, 2.8, 0.06, 0.36, [0.1, 0.065, 0.04, 0])
    .box(0, 0.24, -0.42, 0.08, 0.48, 0.3, G)
    .box(0, 0.12, -0.66, 4, 0.06, 0.04, G);
  stop
    .box(2.02, 1.3, -0.05, 0.12, 1.9, 1.15, G)
    .quad([2.09, 0.42, 0.46], [2.09, 0.42, -0.56], [2.09, 2.18, -0.56], [2.09, 2.18, 0.46], [1, 1, 1, 22])
    .quad([1.95, 0.42, -0.56], [1.95, 0.42, 0.46], [1.95, 2.18, 0.46], [1.95, 2.18, -0.56], [1, 1, 1, 22]);
  blocks(
    stop.geo(),
    W.mInst,
    2,
    (q, i) =>
      [-1, 1].map(side => {
        const s = stopAt(q, i, side);
        return s && [side * 11.2, 0.15, s, 0, 1, 1, hash(q.seed + i, 5903 + side), TURN + toStreet(side)];
      }),
    420,
    30,
  );
  // спуск в метро: перила, ступени в темноту и шары-фонари на углу
  const sub = new Build(),
    GR = [0.02, 0.06, 0.035, 1];
  for (const z of [-0.95, 0.95]) {
    for (const h of [0.35, 0.7, 1.05]) sub.box(0, h, z, 5.2, 0.05, 0.05, GR);
    for (let k = 0; k <= 13; k++) sub.box(-2.6 + k * 0.4, 0.52, z, 0.03, 1.05, 0.03, GR);
  }
  for (const h of [0.35, 0.7, 1.05]) sub.box(-2.6, h, 0, 0.05, 0.05, 1.9, GR);
  sub.box(0, 0.02, 0, 5.2, 0.02, 1.86, [0.004, 0.004, 0.005, 0]);
  for (const z of [-0.95, 0.95])
    sub
      .tube(V(2.6, 0, z), V(2.6, 2.4, z), 0.06, 0.05, GR, 8)
      .tube(V(2.6, 2.4, z), V(2.6, 2.62, z), 0.09, 0.2, [0.03, 0.9, 0.3, 25], 10)
      .tube(V(2.6, 2.62, z), V(2.6, 2.84, z), 0.2, 0.06, [0.03, 0.9, 0.3, 25], 10);
  sub.box(2.6, 2.05, 0, 0.1, 0.42, 1.7, [0.02, 0.02, 0.022, 0]);
  sub.quad([2.66, 1.87, 0.82], [2.66, 1.87, -0.82], [2.66, 2.23, -0.82], [2.66, 2.23, 0.82], [0.9, 0.9, 0.85, 25]);
  blocks(
    sub.geo(),
    W.mInst,
    1,
    (q, i) => {
      const m = metro(q, i);
      return [m && [m.side * 11.9, 0.15, m.s, 0, 1, 1, 0, TURN + 1]];
    },
    320,
    30,
  );
  // строительные леса над тротуаром: по одной секции на витрину
  const roof = new Build(),
    PL = [0.03, 0.05, 0.036, 0];
  for (const x of [-3.6, 0, 3.6])
    for (const z of [0.5, 3.9]) roof.tube(V(x, 0.15, z), V(x, 3.1, z), 0.045, 0.045, STEEL, 6);
  roof
    .box(0, 3.2, 2.2, 7.5, 0.18, 4.1, PL)
    .box(0, 3.75, 4.2, 7.5, 1.0, 0.05, PL)
    .box(0, 2.95, 3.9, 7.5, 0.06, 0.06, STEEL)
    .box(0, 3.06, 2.2, 0.9, 0.06, 0.12, [1, 0.86, 0.62, 25]);
  for (const x of [-3.6, 0]) roof.tube(V(x, 0.6, 3.9), V(x + 3.6, 2.9, 3.9), 0.025, 0.025, STEEL, 5);
  blocks(
    roof.geo(),
    W.mInst,
    16,
    (q, i) => {
      const o = [];
      for (const l of lots(q, i))
        if (shed(l))
          for (let k = 0; k < l.w; k++)
            o.push([l.side * FACE, 0, l.s - l.len / 2 + (k + 0.5) * SHOP, 0, 1, 1, 0, TURN + toStreet(l.side)]);
      return o;
    },
    420,
    40,
  );
}
