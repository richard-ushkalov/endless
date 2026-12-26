// Ржаное поле: стена колосьев у колеи, трава, столбы с проводами, пугало, тюки соломы и одинокий дом.
import { hash } from '../../rng.js';
import { cross, pick, PLANT } from '../../draw/flora.js';
import { PLATE } from '../../draw/plates.js';
import { plants } from '../shade/tree.js';
import { Build } from '../build.js';
import { V } from '../strip.js';

const WOOD = [0.13, 0.095, 0.065, 31],
  OLD = [0.1, 0.092, 0.08, 31],
  STRAW = [0.42, 0.31, 0.13, 32],
  WIRE = [0.02, 0.02, 0.022, 1],
  ROOF = [0.075, 0.03, 0.022, 0];
export const POLES = 46; // м между столбами

const VERGE = [
  ['turf', 0.72],
  ['hogweed', 0.025],
  ['reed', 0.13],
  ['bush', 0.03],
  ['fern', 0.095],
];

export function field(W, sh, tex) {
  const rye = [1, 2].map(RYE => plants(sh, tex.pic, { RYE })),
    edge = (t, side, s) => (side > 0 ? t.val('BR', s) : -t.val('BL', s));
  /** Ряды ржи: rows — сколько рядов с каждой стороны, at(i) — расстояние ряда от края колеи */
  const stand = (step, rows, at, ahead, behind, wide) =>
    W.pool(
      cross(),
      rye[wide > 1 ? 1 : 0],
      step,
      ahead,
      behind,
      (t, k, j) => {
        const h = a => hash(t.seed, 700 + j * 5 + a + step * 40, k),
          s = (k + h(0)) * step,
          dense = t.val('RYE', s);
        if (dense < 0.04 || h(1) > dense * 1.15) return null;
        const side = j % 2 ? 1 : -1,
          i = j >> 1,
          x = edge(t, side, s) + at(i) + h(2) * Math.max(0.4, at(i + 1) - at(i)),
          o = h(3) < 0.5 ? PLANT.rye : PLANT.rye2,
          z = 0.9 + 0.22 * h(4);
        return [side * x, t.ground(side * x, s) - 0.04, s, o.i, o.w * z * wide, o.h * z, h(1), h(2)];
      },
      0,
      rows * 2,
    );
  stand(1.1, 13, i => 0.22 + 0.42 * i ** 1.33, 74, 26, 1);
  stand(2.6, 11, i => 0.5 + 1.0 * i ** 1.45, 210, 40, 1.35);

  // трава у колеи и валик травы посередине
  W.pool(
    cross(),
    rye[0],
    1.5,
    120,
    26,
    (t, k, j) => {
      const h = a => hash(t.seed, 790 + j * 5 + a, k),
        s = (k + h(0)) * 1.5;
      if (t.val('RYE', s) < 0.4) return null;
      const mid = j < 3,
        o = mid ? PLANT.turf : pick(VERGE, h(3)),
        z = mid ? 0.24 + 0.22 * h(4) : 0.55 + 0.5 * h(4),
        side = j % 2 ? 1 : -1,
        x = mid ? t.laneX(2, s) + (h(2) - 0.5) * 0.34 : side * (edge(t, side, s) - 0.25 + h(2) * 0.7);
      return [x, t.ground(x, s) - 0.03, s, o.i, o.w * (mid ? 0.55 : z), o.h * z, h(1), h(5)];
    },
    0,
    9,
  );
  poles(W);
  things(W);
}

function poles(W) {
  const p = new Build()
    .tube(V(0, -1, 0), V(0.05, 8.2, 0), 0.13, 0.095, OLD, 9)
    .tube(V(-0.95, 7.55, 0), V(0.95, 7.55, 0), 0.05, 0.05, OLD, 6)
    .tube(V(0.05, 6.4, 0), V(1.5, -0.6, 0), 0.08, 0.1, OLD, 7);
  for (const x of [-0.85, 0.05, 0.85]) {
    const y = x === 0.05 ? 8.2 : 7.55;
    p.tube(V(x, y, 0), V(x, y + 0.16, 0), 0.016, 0.016, WIRE, 5);
    p.tube(V(x, y + 0.13, 0), V(x, y + 0.28, 0), 0.055, 0.035, [0.32, 0.36, 0.33, 26], 7);
  }
  W.decor('pole', p, 1, 420, 60);
  // провода висят от столба до столба и вместе с дорогой гнутся
  const w = new Build(),
    N = 12;
  for (const x of [-0.85, 0.05, 0.85]) {
    const y = (x === 0.05 ? 8.2 : 7.55) + 0.24,
      at = i => {
        const t = i / N;
        return V(x, y - 1.25 * 4 * t * (1 - t), -t * POLES);
      };
    for (let i = 0; i < N; i++) w.tube(at(i), at(i + 1), 0.014, 0.014, WIRE, 4);
  }
  W.decor('wire', w, 1, 300, 70);
}

function things(W) {
  // круглый тюк лежит на боку
  const bale = new Build().tube(V(-0.62, 0.7, 0), V(0.62, 0.7, 0), 0.72, 0.72, STRAW, 18);
  for (const s of [-1, 1])
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2,
        b = ((i + 1) / 18) * Math.PI * 2,
        q = t => [s * 0.62, 0.7 + Math.cos(t) * 0.72, Math.sin(t) * 0.72 * s],
        m = [s * 0.64, 0.7, 0];
      bale.quad(m, q(a), q(b), m, STRAW);
    }
  W.decor('bale', bale, 4, 260, 40);

  const f = new Build();
  for (const x of [0, 2.4]) f.tube(V(x, -0.5, 0), V(x, 1.15, 0), 0.055, 0.05, OLD, 7);
  for (const y of [0.45, 0.9]) f.box(1.2, y, 0.05, 2.5, 0.11, 0.03, OLD);
  W.decor('fence', f, 14, 200, 30);

  // пугало: крест, драная куртка, мешок вместо головы, шляпа
  const c = new Build()
    .tube(V(0, -0.6, 0), V(0, 1.9, 0), 0.035, 0.03, WOOD, 6)
    .tube(V(-0.95, 1.55, 0), V(0.95, 1.6, 0), 0.028, 0.025, WOOD, 6)
    .tube(V(0, 1.86, 0), V(0, 2.16, 0), 0.115, 0.13, [0.3, 0.24, 0.15, 0], 10)
    .tube(V(0, 2.13, 0), V(0, 2.15, 0), 0.27, 0.27, [0.05, 0.035, 0.025, 0], 14)
    .tube(V(0, 2.15, 0), V(0.02, 2.36, 0), 0.14, 0.09, [0.05, 0.035, 0.025, 0], 12);
  const CLOTH = [0.055, 0.06, 0.075, 0];
  c.tube(V(0, 0.75, 0), V(0, 1.72, 0), 0.3, 0.17, CLOTH, 9);
  for (const s of [-1, 1]) {
    c.tube(V(s * 0.12, 1.6, 0), V(s * 0.72, 1.52, 0), 0.1, 0.085, CLOTH, 8);
    for (let i = 0; i < 5; i++)
      c.tube(V(s * 0.72, 1.52, 0), V(s * (0.9 + 0.03 * i), 1.3 + 0.08 * i, (i - 2) * 0.05), 0.02, 0.006, STRAW, 4);
    c.box(s * 0.045, 2.03, 0.125, 0.035, 0.035, 0.012, [0.01, 0.01, 0.01, 0]);
  }
  for (let i = 0; i < 7; i++)
    c.box(Math.sin(i * 0.9) * 0.26, 0.62 - 0.05 * (i % 3), Math.cos(i * 0.9) * 0.22, 0.13, 0.42, 0.012, CLOTH);
  W.things('scarecrow', c, 1, 200);

  house(W);
  const sign = new Build();
  for (const x of [-0.8, 0.8]) sign.tube(V(x, -0.8, -0.05), V(x, 2.2, -0.05), 0.055, 0.05, WOOD, 7);
  sign.box(0, 1.65, 0, 2.2, 1.1, 0.045, WOOD, { col: [1, 1, 1, 29], uv: PLATE.farm });
  W.decor('farm', sign, 1, 260);
}

/** Одинокий дом: сруб, двускатная крыша, труба, крыльцо с лампой, в окне горит свет */
function house(W) {
  const b = new Build(),
    w = 4.6,
    d = 3.6,
    h = 2.9,
    LOG = [0.12, 0.085, 0.055, 33];
  b.box(0, h / 2 - 0.4, 0, w * 2, h + 0.8, d * 2, LOG);
  // фронтоны и крыша: конёк вдоль x
  const top = h + 2.6;
  for (const s of [-1, 1]) b.quad([s * w, h, s * d], [s * w, h, -s * d], [s * w, top, 0], [s * w, top, 0], LOG);
  const o = 0.55,
    e = h - 0.38;
  for (const s of [-1, 1]) {
    b.quad(
      [-s * (w + o), e, s * (d + o)],
      [s * (w + o), e, s * (d + o)],
      [s * (w + o), top + 0.08, 0],
      [-s * (w + o), top + 0.08, 0],
      ROOF,
    );
    b.quad(
      [s * (w + o), e - 0.1, s * (d + o)],
      [-s * (w + o), e - 0.1, s * (d + o)],
      [-s * (w + o), top - 0.02, 0],
      [s * (w + o), top - 0.02, 0],
      WOOD,
    );
  }
  b.box(1.6, top - 0.1, -0.9, 0.6, 1.7, 0.6, [0.16, 0.06, 0.04, 0]);
  for (const x of [-2.9, 2.6])
    b.box(x, 1.55, d + 0.03, 1.25, 1.25, 0.06, WOOD, { col: [x < 0 ? 1.5 : 0.9, 1, 1, 30], uv: PLATE.window });
  b.box(0, 0.95, d + 0.03, 0.95, 2.1, 0.07, [0.05, 0.075, 0.085, 31]);
  b.box(0, -0.2, d + 0.9, 2.4, 0.4, 1.8, WOOD);
  for (const x of [-1.1, 1.1]) b.tube(V(x, 0, d + 1.7), V(x, 2.4, d + 1.7), 0.06, 0.06, WOOD, 7);
  b.box(0, 2.45, d + 0.95, 2.7, 0.09, 2.1, ROOF);
  b.box(0.75, 2.12, d + 0.1, 0.13, 0.2, 0.13, [1, 0.66, 0.3, 25]);
  W.decor('house', b, 1, 420, 120);
}
