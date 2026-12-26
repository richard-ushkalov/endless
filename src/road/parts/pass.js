// Обстановка перевала: белый отбойник, подпорная стена, буквы шпилек, зеркала, лампы, автоматы с напитками, ворота храма.
import { SIDE } from '../plan.js';
import { PLATE } from '../../draw/plates.js';
import { Build } from '../build.js';
import { strip, V, TO } from '../strip.js';

const STEEL = [0.34, 0.35, 0.36, 1],
  WHITE = [0.6, 0.61, 0.59, 1],
  CONC = [0.2, 0.196, 0.185, 0],
  BLACK = [0.02, 0.02, 0.022, 0],
  ORANGE = [0.55, 0.13, 0.01, 1],
  SODIUM = [1, 0.55, 0.205, 27];
const lit = k => [k, 1, 1, 30],
  plate = [1, 1, 1, 29];

/** Щит на столбике. Обратная сторона показывает то же самое, как будто щит прозрачный: стрела указывает верно обоим */
function board(uv, w, h, y, { back = [0.16, 0.165, 0.17, 1], both = false, legs = 1, pole = STEEL } = {}) {
  const b = new Build();
  for (let i = 0; i < legs; i++) {
    const x = legs > 1 ? (i - 0.5) * w * 0.7 : 0;
    b.tube(V(x, -0.8, -0.05), V(x, y + h / 2, -0.05), 0.035, 0.035, pole, 7);
  }
  b.box(0, y, 0, w, h, 0.03, back, { col: plate, uv });
  if (both) {
    const x = w / 2,
      z = -0.02;
    b.quad([x, y - h / 2, z], [-x, y - h / 2, z], [-x, y + h / 2, z], [x, y + h / 2, z], plate, [
      uv[2],
      uv[1],
      uv[0],
      uv[3],
    ]);
  }
  return b;
}

export function pass(W) {
  rail(W);
  signs(W);
  lights(W);
  machines(W);
  shrine(W);
}

/** Отбойник над обрывом и стена под склоном */
function rail(W) {
  const wave = d =>
    [
      [0.12, 0.42],
      [0.065, 0.47],
      [0.065, 0.515],
      [0.108, 0.565],
      [0.065, 0.615],
      [0.065, 0.66],
      [0.12, 0.71],
    ].map(([x, y]) => [x * d, y, WHITE]);
  const valley = { sides: 1 << SIDE.VALLEY };
  W.add(strip(wave(1), { to: TO.WALL_R, ...valley }), W.mStrip, 1);
  W.add(strip(wave(-1).reverse(), { to: TO.WALL_L, ...valley }), W.mStrip, 1);
  // обратная сторона: её видно из соседней ветви и с обрыва
  const wall = d => [
    [0.0, -0.1, CONC],
    [0.06 * d, 1.5, CONC],
    [0.07 * d, 1.56, CONC],
    [0.4 * d, 1.56, CONC],
    [0.42 * d, 1.2, CONC],
  ];
  const cliff = { sides: 1 << SIDE.CLIFF };
  W.add(strip(wall(1), { to: TO.WALL_R, ...cliff }), W.mStrip, 1);
  W.add(strip(wall(-1).reverse(), { to: TO.WALL_L, ...cliff }), W.mStrip, 1);
  // столбики, на каждом втором — белая вешка с катафотами в обе стороны
  const post = new Build().tube(V(0.2, -0.6, 0), V(0.2, 0.78, 0), 0.057, 0.057, WHITE, 8),
    pin = new Build()
      .tube(V(0.2, 0.7, 0), V(0.2, 1.12, 0), 0.03, 0.03, [0.62, 0.62, 0.6, 0], 7)
      .box(0.2, 1.03, 0, 0.085, 0.085, 0.075, [0.1, 0.1, 0.1, 0], { col: [1, 0.42, 0.04, 5] })
      .box(0.2, 1.03, -0.002, 0.085, 0.085, 0.075, [1, 0.42, 0.04, 5]);
  const row = (geo, step, ahead) =>
    W.pool(
      geo,
      W.mInst,
      step,
      ahead,
      40,
      (t, k, j) => {
        const s = k * step;
        if (t.int(j ? 'TL' : 'TR', s) !== SIDE.VALLEY) return null;
        return [j ? t.wallL(s) : t.wallR(s), 0, s, 0, j ? -1 : 1, 1, 0, 0];
      },
      0,
      2,
    );
  row(post.geo(), 2, 150);
  row(pin.geo(), 6, 320);
}

function signs(W) {
  W.decor('chevron', board(PLATE.chevron, 0.62, 0.62, 1.35, { both: true }), 7, 330);
  W.decor('steep', board(PLATE.steep, 0.95, 0.95, 2.35), 1, 260);
  W.decor('bends', board(PLATE.bends, 0.95, 0.95, 2.35), 1, 260);
  W.decor('rocks', board(PLATE.rocks, 0.95, 0.95, 2.35), 2, 260);
  W.decor('slip', board(PLATE.slip, 0.95, 0.95, 2.35), 2, 260);
  W.decor('deer', board(PLATE.deer, 0.95, 0.95, 2.35), 1, 260);
  W.decor('post', board(PLATE.post, 0.6, 0.6, 1.5), 2, 200);
  W.decor('map', board(PLATE.map, 2.6, 1.3, 1.9, { legs: 2, pole: [0.12, 0.07, 0.04, 31] }), 1, 260);
  // буква шпильки: у каждой своя клетка, поэтому и свой набор
  for (let i = 0; i < 8; i++) {
    const g = board(PLATE['turn' + i], 1.15, 1.15, 2.05, { legs: 2 });
    W.pool(
      g.geo(),
      W.mInst,
      32,
      300,
      40,
      (t, k, j) => {
        for (const o of t.decor(k))
          if (o.kind === 'turn' && o.k === i && !j--) return [o.x, o.y, o.s, o.a, 1, 1, 0, 30];
        return null;
      },
      0,
      2,
    );
  }
  // круглое выпуклое зеркало в оранжевой раме
  const m = new Build().tube(V(0, -0.8, -0.06), V(0, 2.9, -0.06), 0.045, 0.045, ORANGE, 9),
    R = 0.44,
    N = 18;
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2,
      b = ((i + 1) / N) * Math.PI * 2,
      p = (r, t, z) => [Math.cos(t) * r, 2.45 + Math.sin(t) * r, z],
      uv = t => [0.5 + Math.cos(t) * 0.5, 0.5 + Math.sin(t) * 0.5];
    // клин зеркала: четырёхугольник, у которого две точки сходятся в середине
    const k = m.p.length / 3,
      mid = [0, 2.45, 0.09];
    m.p.push(...mid, ...p(R, a, 0.02), ...p(R, b, 0.02));
    m.n.push(0, 0, 1, 0, 0, 1, 0, 0, 1);
    for (let q = 0; q < 3; q++) m.c.push(1, 1, 1, 28);
    m.u.push(0.5, 0.5, ...uv(a), ...uv(b));
    m.i.push(k, k + 1, k + 2);
    m.quad(p(R, a, 0.02), p(R + 0.05, a, 0.05), p(R + 0.05, b, 0.05), p(R, b, 0.02), ORANGE);
    m.quad(p(R + 0.05, a, 0.05), p(R + 0.05, a, -0.03), p(R + 0.05, b, -0.03), p(R + 0.05, b, 0.05), ORANGE);
    m.quad(p(R + 0.05, a, -0.03), [0, 2.45, -0.05], [0, 2.45, -0.05], p(R + 0.05, b, -0.03), ORANGE);
  }
  m.box(0, 2.45 + R + 0.09, 0.08, 0.62, 0.03, 0.26, ORANGE); // козырёк от снега
  W.decor('mirror', m, 2, 220);
}

/** Одинокая натриевая лампа на шпильке */
function lights(W) {
  const b = new Build()
    .tube(V(0, -1, 0), V(0, 7.4, 0), 0.1, 0.07, STEEL, 9)
    .tube(V(0, 7.35, 0), V(-1.1, 8.05, 0), 0.045, 0.04, STEEL, 6)
    .tube(V(-1.1, 8.05, 0), V(-2.2, 8.15, 0), 0.04, 0.04, STEEL, 6)
    .box(-2.45, 8.13, 0, 0.7, 0.11, 0.26, STEEL, { bottom: SODIUM })
    .box(0.02, 1.35, 0.1, 0.2, 0.34, 0.08, [0.22, 0.23, 0.23, 1]);
  W.decor('sodium', b, 2, 620, 200);
}

function machines(W) {
  const b = new Build().box(0, -1.45, 0, 5.4, 2.9, 1.9, CONC);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 1.12 - 0.5,
      body = [
        [0.3, 0.012, 0.014, 1],
        [0.42, 0.46, 0.5, 1],
        [0.02, 0.05, 0.17, 1],
      ][i];
    b.box(x, 0.95, -0.35, 1.02, 1.83, 0.74, body, { col: lit([1.1, 1.0, 1.2][i]), uv: PLATE['vend' + i] });
    b.box(x, 0.03, -0.35, 0.94, 0.06, 0.66, BLACK);
  }
  // урна для банок, скамейка, козырёк на двух стойках
  b.tube(V(1.62, 0, -0.3), V(1.62, 0.78, -0.3), 0.2, 0.22, [0.02, 0.09, 0.05, 0], 10);
  b.box(2.2, 0.42, 0.1, 0.42, 0.05, 1.5, [0.16, 0.085, 0.045, 31]);
  for (const z of [-0.5, 0.7]) b.box(2.2, 0.2, z, 0.36, 0.4, 0.07, STEEL);
  for (const x of [-2.35, 2.5]) b.tube(V(x, 0, -0.75), V(x, 2.55, -0.75), 0.04, 0.04, STEEL, 7);
  b.box(0.05, 2.6, -0.2, 5.3, 0.06, 1.7, [0.1, 0.11, 0.12, 1], { bottom: [0.12, 0.145, 0.17, 25] });
  // за полкой — леер над обрывом
  for (const y of [0.55, 1.05]) b.tube(V(-2.6, y, -0.9), V(2.6, y, -0.9), 0.025, 0.025, WHITE, 6);
  for (const x of [-2.6, -1.3, 0, 1.3, 2.6]) b.tube(V(x, 0, -0.9), V(x, 1.08, -0.9), 0.03, 0.03, WHITE, 6);
  W.decor('vending', b, 1, 420, 120);
}

/** Ворота тории, каменные фонари и ступени вверх по склону */
function shrine(W) {
  const RED = [0.36, 0.032, 0.012, 31],
    STONE = [0.13, 0.13, 0.12, 0],
    b = new Build();
  for (const x of [-1.5, 1.5]) {
    b.tube(V(x * 1.04, -1.2, 0), V(x * 0.97, 3.1, 0), 0.17, 0.145, RED, 12);
    b.tube(V(x * 1.04, -1.2, 0), V(x * 1.035, 0.28, 0), 0.22, 0.21, BLACK, 12);
  }
  b.box(0, 2.45, 0, 3.7, 0.22, 0.17, RED);
  // верхняя балка загнута к небу
  const lift = x => 3.2 + 0.05 * x * x;
  for (let i = 0; i < 10; i++) {
    const x0 = -2.4 + i * 0.48,
      x1 = x0 + 0.48,
      y0 = lift(x0),
      y1 = lift(x1);
    for (const [d, h, z, c] of [
      [0, 0.24, 0.15, RED],
      [0.24, 0.1, 0.24, BLACK],
    ]) {
      b.quad([x0, y0 + d, z], [x1, y1 + d, z], [x1, y1 + d + h, z], [x0, y0 + d + h, z], c);
      b.quad([x1, y1 + d, -z], [x0, y0 + d, -z], [x0, y0 + d + h, -z], [x1, y1 + d + h, -z], c);
      b.quad([x0, y0 + d, -z], [x1, y1 + d, -z], [x1, y1 + d, z], [x0, y0 + d, z], c);
      b.quad([x0, y0 + d + h, z], [x1, y1 + d + h, z], [x1, y1 + d + h, -z], [x0, y0 + d + h, -z], c);
    }
  }
  b.box(0, 2.84, 0.1, 0.42, 0.62, 0.05, BLACK, { col: lit(0.5), uv: PLATE.shrine });
  // соломенный канат с бумажными молниями
  for (let i = 0; i < 12; i++) {
    const f = t => V(-1.42 + t * 2.84, 2.3 - 0.42 * Math.sin(Math.PI * t), 0.02);
    b.tube(f(i / 12), f((i + 1) / 12), 0.05, 0.05, [0.24, 0.18, 0.08, 31], 6);
    if (i % 4 === 2) {
      const p = f((i + 0.5) / 12);
      for (let j = 0; j < 3; j++)
        b.box(p.x + (j % 2 ? 0.05 : -0.03), p.y - 0.12 - j * 0.12, 0.04, 0.09, 0.12, 0.006, [0.6, 0.6, 0.58, 0]);
    }
  }
  for (const x of [-2.35, 2.35]) {
    b.box(x, -0.3, 0.35, 0.62, 0.9, 0.62, STONE);
    b.tube(V(x, 0.1, 0.35), V(x, 0.95, 0.35), 0.13, 0.12, STONE, 8);
    b.box(x, 1.0, 0.35, 0.5, 0.1, 0.5, STONE);
    b.box(x, 1.24, 0.35, 0.32, 0.38, 0.32, [1, 0.62, 0.26, 25]);
    for (const [dx, dz] of [
      [-0.16, -0.16],
      [0.16, -0.16],
      [-0.16, 0.16],
      [0.16, 0.16],
    ])
      b.box(x + dx, 1.24, 0.35 + dz, 0.07, 0.38, 0.07, STONE);
    b.tube(V(x, 1.43, 0.35), V(x, 1.72, 0.35), 0.4, 0.06, STONE, 6);
  }
  for (let i = 0; i < 9; i++) b.box(0, -0.35 + i * 0.36, -0.5 - i * 0.42, 1.9, 0.4, 0.5, STONE);
  W.decor('torii', b, 1, 340, 80);
}
