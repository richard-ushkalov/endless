// Стартовая площадка: кафе со стеклянной стеной, фонари, остров, стела, забор из бетонных плит. Свет внутри кафе
// посчитан здесь же и записан в цвет вершин: снаружи он ни на что не влияет, а шейдеру он бесплатен.
import { CAFE } from '../../draw/cafe.js';
import { PLATE } from '../../draw/plates.js';
import { lerp, smooth } from '../../rng.js';
import { Build } from '../build.js';
import { LOT } from '../lot.js';
import { V } from '../strip.js';

const STEEL = [0.2, 0.205, 0.21, 1],
  BLACK = [0.02, 0.02, 0.022, 0],
  KERB = [0.3, 0.29, 0.27, 0],
  TURF = [0.04, 0.04, 0.03, 10],
  PLASTER = [0.34, 0.335, 0.32, 40],
  COLD = [0.8, 0.9, 1, 27],
  WARM = [1, 0.55, 0.205, 27];

export function lot(W) {
  lamps(W);
  island(W);
  fence(W);
  totem(W);
  porch(W);
  cafe(W);
}

/** Фонари: столб, один или два кронштейна, плоские светильники */
function lamps(W) {
  const pole = (c, arms) => {
    const b = new Build()
      .tube(V(0, -0.1, 0), V(0, 7.45, 0), 0.085, 0.055, STEEL, 10)
      .box(0, 0.2, 0, 0.42, 0.6, 0.42, KERB)
      .box(0.07, 1.25, 0, 0.05, 0.4, 0.12, STEEL);
    for (const e of arms)
      b.tube(V(0, 7.3, 0), V(e * 1.25, 7.56, 0), 0.035, 0.03, STEEL, 6).box(e * 1.5, 7.57, 0, 0.64, 0.07, 0.26, STEEL, {
        bottom: c,
      });
    return b;
  };
  W.decor('lotcold', pole(COLD, [-1, 1]), 2, 420, 200);
  W.decor('lotwarm', pole(WARM, [-1, 1]), 2, 420, 200);
  W.decor('lotside', pole(WARM, [-1]), 2, 420, 200);
}

/** Газон между площадкой и шоссе: бордюры с обеих сторон, на конце — полукруг и бетонный блок */
function island(W) {
  const w = LOT.left - LOT.back,
    b = new Build()
      .quad([-w, 0.11, 4], [-0.16, 0.11, 4], [-0.16, 0.11, -4], [-w, 0.11, -4], TURF)
      .box(-0.08, 0.05, 0, 0.16, 0.22, 8, KERB)
      .box(0.08 - w, 0.04, 0, 0.16, 0.18, 8, KERB);
  W.decor('isle', b, 5, 300, 160);
  const r = w / 2,
    cx = LOT.left - r - 11.7,
    t = new Build()
      .quad([cx - r, 0.11, 3.5], [cx + r, 0.11, 3.5], [cx + r, 0.11, r], [cx - r, 0.11, r], TURF)
      .box(cx + r - 0.08, 0.05, (3.5 + r) / 2, 0.16, 0.22, 3.5 - r, KERB)
      .box(cx - r + 0.08, 0.05, (3.5 + r) / 2, 0.16, 0.22, 3.5 - r, KERB);
  const at = (i, q) => {
    const a = (i / 10) * Math.PI;
    return [cx + Math.cos(a) * q, r - Math.sin(a) * q];
  };
  for (let i = 0; i < 10; i++) {
    const [ax, az] = at(i, r),
      [bx, bz] = at(i + 1, r),
      [px, pz] = at(i, r - 0.16),
      [qx, qz] = at(i + 1, r - 0.16);
    t.quad([ax, -0.06, az], [bx, -0.06, bz], [bx, 0.16, bz], [ax, 0.16, az], KERB)
      .quad([ax, 0.16, az], [bx, 0.16, bz], [qx, 0.16, qz], [px, 0.16, pz], KERB)
      .quad([px, 0.11, pz], [qx, 0.11, qz], [cx, 0.11, r], [cx, 0.11, r], TURF);
  }
  const stripe = { col: [1, 1, 1, 29], uv: PLATE.stripe };
  t.box(0, 0.42, 1.3, 1.3, 0.66, 0.55, PLASTER, stripe).box(0, 0.42, 1.02, 1.28, 0.62, 0.02, PLASTER);
  W.decor('tip', t, 1, 300, 160);
}

/** Плита забора с выпуклыми «бриллиантами» и бордюр под ней */
function fence(W) {
  const L = 2.46,
    H = 2.25,
    nx = 5,
    ny = 4,
    b = new Build().box(0.07, H / 2, 0, 0.1, H, L, PLASTER).box(-0.06, 0.05, 0, 0.2, 0.2, 2.5, KERB);
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const z0 = -L / 2 + 0.1 + (i * (L - 0.2)) / nx,
        z1 = z0 + (L - 0.2) / nx - 0.03,
        y0 = 0.14 + (j * (H - 0.24)) / ny,
        y1 = y0 + (H - 0.24) / ny - 0.03,
        x = 0.018,
        top = [-0.045, (y0 + y1) / 2, (z0 + z1) / 2];
      b.quad([x, y0, z0], [x, y0, z1], top, top, PLASTER)
        .quad([x, y0, z1], [x, y1, z1], top, top, PLASTER)
        .quad([x, y1, z1], [x, y1, z0], top, top, PLASTER)
        .quad([x, y1, z0], [x, y0, z0], top, top, PLASTER);
    }
  for (const z of [-1, 1]) b.box(0.07, 0.95, z * 1.235, 0.16, 2.5, 0.12, PLASTER);
  W.decor('panel', b, 15, 300, 200);
}

/** Стела: её видно с шоссе */
function totem(W) {
  const lit = { col: [1, 1, 1, 4], uv: CAFE.totem },
    b = new Build().box(0, 2.75, 0, 1.78, 4.0, 0.3, BLACK, lit).box(0, 0.35, 0, 1.3, 0.9, 0.42, KERB);
  b.quad(
    [0.87, 0.77, -0.16],
    [-0.87, 0.77, -0.16],
    [-0.87, 4.73, -0.16],
    [0.87, 4.73, -0.16],
    [1, 1, 1, 4],
    CAFE.totem,
  );
  W.decor('totem', b, 1, 420, 200, W.mCafe);
}

/** Мелочь на крыльце. Лицом предметы смотрят на +z, поворот добавляет расстановка */
function porch(W) {
  W.decor(
    'bollard',
    new Build()
      .tube(V(0, -0.05, 0), V(0, 0.94, 0), 0.055, 0.055, [0.03, 0.03, 0.032, 1], 10)
      .tube(V(0, 0.74, 0), V(0, 0.84, 0), 0.057, 0.057, [0.75, 0.73, 0.68, 5], 10)
      .box(0, 0.945, 0, 0.09, 0.012, 0.09, [0.03, 0.03, 0.032, 1]),
    18,
    160,
    160,
  );
  const b = new Build(),
    wood = [0.16, 0.085, 0.038, 31];
  for (let i = 0; i < 4; i++) b.box(0, 0.45, 0.06 + i * 0.11, 1.8, 0.035, 0.09, wood);
  for (let i = 0; i < 3; i++) b.box(0, 0.6 + i * 0.13, -0.03 - i * 0.035, 1.8, 0.1, 0.03, wood);
  for (const x of [-0.72, 0.72])
    b.box(x, 0.22, 0.2, 0.05, 0.44, 0.4, STEEL).box(x, 0.68, -0.05, 0.04, 0.5, 0.04, STEEL);
  W.decor('bench', b, 1, 160, 160);
  const c = new Build(),
    face = { col: [1, 1, 1, 20], uv: CAFE.chalk };
  c.quad([-0.33, 0.02, 0.26], [0.33, 0.02, 0.26], [0.33, 1.0, 0.03], [-0.33, 1.0, 0.03], face.col, face.uv).quad(
    [0.33, 0.02, -0.26],
    [-0.33, 0.02, -0.26],
    [-0.33, 1.0, -0.03],
    [0.33, 1.0, -0.03],
    face.col,
    face.uv,
  );
  W.decor('chalk', c, 1, 160, 160, W.mCafe);
}

const H = 3.3, // потолок
  F = LOT.step + 0.02, // пол
  HALF = (LOT.cafe.s1 - LOT.cafe.s0) / 2,
  DEEP = LOT.cafe.deep,
  TABLES = [-10.3, -7.9, 5.6, 8, 10.4],
  /** Подвесы: x, y, z, сила */
  BULBS = [
    ...[-4.6, -2.4, -0.2, 2, 3.8].map(z => [5, 2.4, z, 2.1]),
    ...TABLES.map(z => [1.5, 2.2, z, 1.5]),
    [7.5, 2.7, -3.5, 1],
    [7.5, 2.7, 1.5, 1],
  ];

/** Сколько тёплого света падает в точку p на грань с нормалью n */
function light(p, n) {
  let e = 0.32;
  for (const [x, y, z, k] of BULBS) {
    const dx = x - p[0],
      dy = y - p[1],
      dz = z - p[2],
      r2 = dx * dx + dy * dy + dz * dz,
      r = Math.sqrt(r2) || 1,
      down = dy / r; // абажур: вверх почти не светит
    e += (k * Math.max((dx * n[0] + dy * n[1] + dz * n[2]) / r, 0) * (down > 0 ? 0.4 + 0.6 * down : 0.1)) / (r2 + 0.15);
  }
  return e * lerp(0.45, 1, smooth(0, 0.7, p[1] - F)); // у пола темнее: туда не достаёт отражённый
}
/** Грань от точки o по сторонам u и v, мелко разбитая: у каждой вершины свой свет. tile — сторона плитки */
function baked(b, o, u, v, c, { step = 0.8, tile = 0, k = 1 } = {}) {
  const len = q => Math.hypot(...q),
    nu = Math.max(1, Math.round(len(u) / step)),
    nv = Math.max(1, Math.round(len(v) / step)),
    n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
    l = len(n),
    at = (i, j) => o.map((q, a) => q + (u[a] * i) / nu + (v[a] * j) / nv);
  for (let a = 0; a < 3; a++) n[a] /= l;
  for (let i = 0; i < nu; i++)
    for (let j = 0; j < nv; j++) {
      const q = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)],
        uv = tile
          ? [100 + q[0][0] / tile, 100 + q[0][2] / tile, 100 + q[2][0] / tile, 100 + q[2][2] / tile]
          : [0, 0, 0, 0];
      b.quad(...q, [0, 0, 0, 39], uv);
      const e = b.c.length - 16;
      q.forEach((p, m) => {
        const w = light(p, n) * k;
        b.c[e + m * 4] = c[0] * w;
        b.c[e + m * 4 + 1] = c[1] * w * 0.72;
        b.c[e + m * 4 + 2] = c[2] * w * 0.44;
      });
    }
}
function block(b, x, y, z, sx, sy, sz, c) {
  const X = x - sx / 2,
    Y = y - sy / 2,
    Z = z - sz / 2,
    o = { step: 1.2 };
  baked(b, [X, Y, Z], [0, 0, sz], [0, sy, 0], c, o);
  baked(b, [X + sx, Y, Z + sz], [0, 0, -sz], [0, sy, 0], c, o);
  baked(b, [X, Y, Z + sz], [sx, 0, 0], [0, sy, 0], c, o);
  baked(b, [X + sx, Y, Z], [-sx, 0, 0], [0, sy, 0], c, o);
  baked(b, [X, Y + sy, Z + sz], [sx, 0, 0], [0, 0, -sz], c, o);
}

/** Кафе: x — вглубь от стекла, z — вдоль стены, вперёд по дороге минус */
function cafe(W) {
  const b = new Build(),
    wall = [0.085, 0.088, 0.092, 11],
    soffit = [0.3, 0.29, 0.27, 40],
    w = LOT.cafe.x - LOT.right,
    /** Плоская картинка лицом к площадке */
    sheet = (x, z0, z1, y0, y1, uv, kind) =>
      b.quad([x, y0, z0], [x, y0, z1], [x, y1, z1], [x, y1, z0], [1, 1, 1, kind], uv);
  // крыльцо и цоколь
  b.box(-w / 2, LOT.step / 2 - 0.1, 0, w, LOT.step + 0.2, HALF * 2 + 1.6, [0.2, 0.195, 0.185, 0]);
  b.box(-w + 0.08, LOT.step / 2 - 0.1, 0, 0.17, LOT.step + 0.21, HALF * 2 + 1.6, KERB);
  // коробка: торцы, задняя стена, крыша с навесом
  b.box(DEEP / 2, H / 2, -HALF - 0.11, DEEP + 0.3, H + 0.3, 0.2, wall);
  b.box(DEEP / 2, H / 2, HALF + 0.11, DEEP + 0.3, H + 0.3, 0.2, wall);
  b.box(DEEP + 0.12, H / 2, 0, 0.2, H + 0.3, HALF * 2 + 0.4, wall);
  const rx = (DEEP + 0.4 - 2.7) / 2;
  b.box(rx, H + 0.3, 0, DEEP + 3.1, 0.42, HALF * 2 + 1.2, [0.03, 0.031, 0.033, 38], { bottom: soffit });
  b.box(-2.72, H + 0.13, 0, 0.03, 0.035, HALF * 2 + 1.2, [0.3, 0.012, 0.006, 25]); // красная нить по краю навеса
  for (let i = 0; i < 9; i++) b.box(-1.3, H + 0.085, -9.6 + i * 2.4, 0.2, 0.02, 0.2, [0.9, 0.62, 0.36, 25]);
  for (const z of [-HALF - 0.2, -HALF / 3, HALF / 3, HALF + 0.2]) b.box(-2.5, H / 2, z, 0.12, H, 0.12, BLACK);
  // рамы
  for (let i = 0; i <= 10; i++) b.box(0, (F + H) / 2, -HALF + i * 2.4, 0.07, H - F, i % 5 ? 0.05 : 0.09, BLACK);
  b.box(0, F + 0.1, 0, 0.09, 0.2, HALF * 2, BLACK).box(0, 2.72, 0, 0.07, 0.05, HALF * 2, BLACK);
  b.box(0, H - 0.06, 0, 0.1, 0.16, HALF * 2, BLACK);
  for (const z of [0.12, -0.12]) b.box(-0.08, 1.15, z, 0.035, 0.7, 0.035, [0.5, 0.5, 0.5, 1]);
  b.box(0, 1.4, 0, 0.08, 2.5, 0.07, BLACK);
  // комната
  baked(b, [0, F, HALF], [DEEP, 0, 0], [0, 0, -HALF * 2], [0.5, 0.48, 0.45], { step: 0.7, tile: 0.6 });
  baked(b, [0, H, -HALF], [DEEP, 0, 0], [0, 0, HALF * 2], [0.16, 0.15, 0.14], { step: 2 });
  baked(b, [DEEP, F, -HALF], [0, 0, HALF * 2], [0, H - F, 0], [0.34, 0.22, 0.13]);
  baked(b, [0, F, -HALF], [DEEP, 0, 0], [0, H - F, 0], [0.1, 0.16, 0.13]);
  baked(b, [DEEP, F, HALF], [-DEEP, 0, 0], [0, H - F, 0], [0.1, 0.16, 0.13]);
  // стойка, витрина с выпечкой, кофемашина, полки, меню
  block(b, 5.5, F + 0.52, -0.4, 0.62, 1.04, 9.2, [0.07, 0.11, 0.09]);
  block(b, 5.45, F + 1.07, -0.4, 0.8, 0.05, 9.3, [0.5, 0.42, 0.32]);
  sheet(5.08, -4.7, -2.5, F + 1.1, F + 1.68, CAFE.cakes, 4);
  block(b, 5.4, F + 1.7, -3.6, 0.62, 0.05, 2.2, [0.3, 0.3, 0.3]);
  block(b, 5.55, F + 1.35, 1.1, 0.5, 0.5, 0.85, [0.55, 0.55, 0.57]);
  block(b, 5.4, F + 1.32, 2.9, 0.3, 0.4, 0.4, [0.05, 0.05, 0.06]);
  for (const z of [-3.6, 1.4]) sheet(7.9, z - 1.45, z + 1.45, 1.15, 2.6, CAFE.shelf, 4);
  ['menu0', 'menu1', 'menu2'].forEach((n, i) => sheet(5.9, -2.6 + i * 1.45, -1.25 + i * 1.45, 2.2, 3.22, CAFE[n], 4));
  sheet(0.12, 5.1, 6.7, 1.95, 2.57, CAFE.open, 4);
  // столики у окна
  for (const z of TABLES) {
    block(b, 1.5, F + 0.74, z, 0.72, 0.04, 0.72, [0.42, 0.27, 0.15]);
    block(b, 1.5, F + 0.36, z, 0.07, 0.72, 0.07, [0.05, 0.05, 0.05]);
    for (const e of [-1, 1]) {
      block(b, 1.5, F + 0.45, z + e * 0.72, 0.42, 0.04, 0.42, [0.3, 0.07, 0.04]);
      block(b, 1.5, F + 0.7, z + e * 0.92, 0.42, 0.42, 0.03, [0.3, 0.07, 0.04]);
      block(b, 1.5, F + 0.22, z + e * 0.72, 0.05, 0.44, 0.05, [0.05, 0.05, 0.05]);
    }
  }
  for (const [x, y, z] of BULBS) {
    if (x > 7) continue;
    b.tube(V(x, y - 0.02, z), V(x, y + 0.2, z), 0.19, 0.05, BLACK, 10)
      .tube(V(x, y + 0.2, z), V(x, H, z), 0.008, 0.008, BLACK, 4)
      .box(x, y - 0.01, z, 0.15, 0.04, 0.15, [1, 0.72, 0.42, 25]);
  }
  // вывеска на крыше: название игры
  const y0 = H + 1.0,
    sw = 9.6;
  for (const z of [-4, -1.4, 1.4, 4]) b.tube(V(-2.1, H + 0.4, z), V(-2.1, y0 + 2, z), 0.04, 0.04, STEEL, 6);
  b.box(-2.05, y0 + 1.09, 0, 0.1, 2.3, sw + 0.3, BLACK);
  sheet(-2.14, -sw / 2, sw / 2, y0, y0 + (sw * 232) / 1024, CAFE.sign, 23);
  W.decor('cafe', b, 1, 460, 220, W.mCafe);
  // строка с рекордом под вывеской
  const r = new Build().box(-2.4, H + 0.72, 0, 0.12, 0.42, 6.4, BLACK),
    q = 3.1;
  r.quad(
    [-2.47, H + 0.55, -q],
    [-2.47, H + 0.55, q],
    [-2.47, H + 0.89, q],
    [-2.47, H + 0.89, -q],
    [1, 1, 1, 9],
    [0.06, 0.06, 0.94, 0.97],
  );
  W.decor('cafe', r, 1, 460, 220, W.mBoard);
}
