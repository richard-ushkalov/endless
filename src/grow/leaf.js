// Листья: форма каждой породы — функция, краски — осенние. Отсюда берут картинку все: ветки на деревьях, листья в воздухе
// и ковёр на земле. Поэтому под клёном лежит именно клён.
import { Rng, lerp } from '../rng.js';

const TAU = Math.PI * 2,
  D = Math.PI / 180;
/** Половина ширины листа в доле t от черешка к кончику; у лопастных — радиус по углу */
const lobe = (a, list) => {
  let r = 0;
  for (const [at, len, w] of list) {
    const d = Math.abs(((a - at * D + Math.PI * 3) % TAU) - Math.PI) / (w * D);
    if (d < 1) r = Math.max(r, len * (1 - d) ** 0.62 * (1 - 0.18 * d));
  }
  return r;
};
const teeth = list =>
  list.flatMap(([a, l, w]) => [
    [a, l, w],
    [a - w * 0.62, l * 0.8, w * 0.42],
    [a + w * 0.62, l * 0.8, w * 0.42],
    [a - w * 0.3, l * 0.92, w * 0.22],
    [a + w * 0.3, l * 0.92, w * 0.22],
  ]);
const MAPLE = [
  ...teeth([
    [0, 1, 25],
    [47, 0.94, 25],
    [-47, 0.94, 25],
    [100, 0.64, 24],
    [-100, 0.64, 24],
  ]),
  [148, 0.3, 34],
  [-148, 0.3, 34],
  [0, 0.46, 170],
  [180, 0.12, 60],
];
/** Контур: точки [поперёк, вдоль], черешок в нуле, кончик около единицы */
const FORM = {
  maple: () =>
    Array.from({ length: 220 }, (_, i) => (i / 220) * TAU).map(a => {
      const r = lobe(a, MAPLE) * 0.6;
      return [Math.sin(a) * r, 0.36 + Math.cos(a) * r];
    }),
  oak: () =>
    side(
      t => 0.27 * Math.sin(Math.PI * t ** 1.25) ** 0.55 * (1 + 0.3 * Math.cos(t * TAU * 4.6 + 0.4)) * (0.55 + 0.6 * t),
    ),
  birch: () =>
    side(
      t =>
        0.37 *
        (t < 0.3 ? Math.sin((t / 0.3) * Math.PI * 0.5) ** 0.7 : ((1 - t) / 0.7) ** 0.85) *
        (1 + 0.05 * saw(t * 17)),
    ),
  linden: () => {
    const half = s =>
      Array.from({ length: 90 }, (_, i) => (i / 89) * Math.PI).map(a => {
        const c = Math.cos(a),
          x = 0.44 * Math.sin(a) ** 0.8 * (1 + 0.03 * saw(a * 9));
        return [
          s * x,
          0.4 +
            (c > 0 ? 0.47 * c ** 1.4 + 0.13 * Math.exp(-((x / 0.085) ** 2)) : 0.42 * c) +
            (c < 0 ? 0.13 * Math.exp(-((x / 0.11) ** 2)) : 0),
        ];
      });
    return [...half(1), ...half(-1).reverse()];
  },
  aspen: () => side(t => 0.44 * Math.sqrt(Math.max(0, 1 - (2 * t - 1) ** 2)) * (1 + 0.05 * Math.sin(t * 60)), 0),
  rowan: () => side(t => 0.17 * Math.sin(Math.PI * t) ** 0.6 * (1 + 0.06 * saw(t * 16))),
};
const saw = x => 1 - 2 * (x - Math.floor(x)),
  smoothT = (a, b, x) => {
    const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
function side(w, dip = 0) {
  const n = 70,
    r = [],
    l = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n,
      x = w(t),
      y = t - dip * Math.max(0, 1 - t / 0.16) * Math.min(1, x * 4);
    r.push([x, y]);
    l.unshift([-x, y]);
  }
  return [...r, ...l];
}
const PATH = Object.fromEntries(Object.entries(FORM).map(([k, f]) => [k, f()]));
/** Краски породы: [середина листа, край, как часто]. Первые — свежие, дальше — сохнущие */
export const HUES = {
  maple: [
    ['#c9941c', '#d9661a', 5],
    ['#d8a92a', '#caa02a', 6],
    ['#b4471a', '#8f1d12', 4],
    ['#8a8a2a', '#c79a26', 3],
    ['#7a4a20', '#5a3216', 3],
  ],
  oak: [
    ['#8a5a26', '#6a3c18', 6],
    ['#a2762c', '#84511d', 4],
    ['#6f6d2a', '#8f6a24', 3],
    ['#573517', '#42270f', 3],
  ],
  birch: [
    ['#d8b02c', '#cf9a22', 7],
    ['#b99a2c', '#a9791f', 4],
    ['#8d8c2e', '#c2a22c', 3],
    ['#7b5220', '#5f3c18', 2],
  ],
  linden: [
    ['#c9a92c', '#b98a22', 6],
    ['#97942c', '#c0a22a', 4],
    ['#a2742a', '#7a4f1e', 3],
    ['#6a4520', '#4f3216', 2],
  ],
  aspen: [
    ['#d2a526', '#c98320', 6],
    ['#b8611d', '#97341a', 3],
    ['#8f8f30', '#bda02c', 2],
    ['#6d4520', '#523317', 2],
  ],
  rowan: [
    ['#a8401c', '#8c2417', 5],
    ['#b96a20', '#a03a1a', 4],
    ['#7d7a2c', '#a8742a', 3],
  ],
};
export const hue = (kind, r, dry = 0) => {
  const L = HUES[kind],
    w = (q, i) => q[2] * (i === L.length - 1 ? 1 + 9 * dry : 1 - 0.75 * dry);
  let k = r.next() * L.reduce((a, q, i) => a + w(q, i), 0);
  for (const [i, q] of L.entries()) if ((k -= w(q, i)) < 0) return q;
  return L[0];
};
const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)),
  css = (c, k = 1, a = 1) => `rgba(${c.map(v => Math.max(0, Math.min(255, v * k)) | 0).join()},${a})`;

/**
 * Нарисовать лист в точке (x, y): px — длина, rot — поворот, tilt — наклон [вправо, вверх] для карты нормалей.
 * g — цвет, n — нормали. pri — «очередь» листа 0…1 в альфе ковра
 */
export function leaf(g, n, kind, x, y, px, rot, r, { tilt = [0, 0], shade = 1, squash = 1, tone } = {}) {
  const P = PATH[kind],
    [a, b] = (tone ?? hue(kind, r)).slice(0, 2).map(rgb),
    stem = kind === 'rowan' ? 0.02 : 0.2,
    foot = kind === 'maple' ? 0.34 : kind === 'linden' ? 0.12 : 0.02;
  for (const c of [g, n]) {
    if (!c) continue;
    c.save();
    c.translate(x, y);
    c.rotate(rot);
    c.scale(px * squash, -px);
    c.beginPath();
    P.forEach(([u, v], i) => (i ? c.lineTo(u, v) : c.moveTo(u, v)));
    c.closePath();
  }
  if (g) {
    const q = g.createRadialGradient(0, 0.42, 0.04, 0, 0.42, 0.62),
      k = shade * (0.85 + 0.3 * r.next());
    q.addColorStop(0, css(a, k));
    q.addColorStop(
      0.55,
      css(
        a.map((v, i) => lerp(v, b[i], 0.45)),
        k,
      ),
    );
    q.addColorStop(1, css(b, k * 0.92));
    g.fillStyle = q;
    g.fill();
    g.save();
    g.clip();
    // пятна и подсохший край
    for (let i = 0; i < 9; i++) {
      g.fillStyle = css(r.next() < 0.6 ? [58, 34, 16] : a, 1, 0.1 + 0.2 * r.next());
      g.beginPath();
      g.ellipse((r.next() - 0.5) * 0.9, r.next(), 0.02 + 0.09 * r.next(), 0.02 + 0.06 * r.next(), r.next() * 3, 0, TAU);
      g.fill();
    }
    // жилки: светлые со стороны света, рядом тёмная тень
    g.lineCap = 'round';
    const vein = (x0, y0, x1, y1, w) => {
      for (const [d, c] of [
        [0.006, css([40, 24, 10], 1, 0.4)],
        [0, css(a, 1.28, 0.75)],
      ]) {
        g.strokeStyle = c;
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x0 + d, y0);
        g.lineTo(x1 + d, y1);
        g.stroke();
      }
    };
    if (kind === 'maple')
      for (const s of [0, 47, -47, 100, -100])
        vein(
          0,
          0.03,
          Math.sin(s * D) * 0.55,
          0.36 * (Math.abs(s) > 90 ? 0.6 : 1) + Math.cos(s * D) * 0.55 * (s ? 0.9 : 1),
          0.014,
        );
    else {
      vein(0, 0, 0, 0.97, 0.016);
      for (let i = 1; i < 8; i++) for (const s of [-1, 1]) vein(0, i * 0.115, s * 0.4, i * 0.115 + 0.2, 0.007);
    }
    g.restore();
    g.strokeStyle = css(b, 0.8);
    g.lineWidth = 0.02;
    g.beginPath();
    g.moveTo(0, foot);
    g.quadraticCurveTo(0.03, -stem * 0.6, 0.02, -stem);
    g.stroke();
  }
  if (n) {
    // лист сложен по средней жилке, края загнуты: левая и правая половины смотрят в разные стороны
    const c = Math.cos(rot),
      s = Math.sin(rot),
      enc = (u, v) => {
        // из осей листа в оси картинки: x вправо, y вверх
        const X = tilt[0] + u * c + v * s,
          Y = tilt[1] - u * s + v * c;
        return `rgb(${(128 + 127 * Math.max(-1, Math.min(1, X))) | 0},${(128 + 127 * Math.max(-1, Math.min(1, Y))) | 0},${(120 + 120 * shade) | 0})`;
      },
      q = n.createLinearGradient(-0.45, 0, 0.45, 0);
    q.addColorStop(0, enc(-0.75, 0));
    q.addColorStop(0.42, enc(-0.32, 0));
    q.addColorStop(0.58, enc(0.32, 0));
    q.addColorStop(1, enc(0.75, 0));
    n.fillStyle = q;
    n.fill();
    n.lineWidth = 0.02;
    n.strokeStyle = enc(0, 0);
    n.beginPath();
    n.moveTo(0, foot);
    n.quadraticCurveTo(0.03, -stem * 0.6, 0.02, -stem);
    n.stroke();
  }
  g?.restore();
  n?.restore();
}

export const CELL = 512;
/** Рядов в атласе: три с ветками, под ними два с одиночными листьями */
export const ROWS = 5;
/** Клетки атласа: [столбец, строка], размеры в метрах — ширина и длина; crop — какая доля ширины занята */
export const TWIG = {
  maple: { at: [0, 0], w: 0.47, l: 0.47 },
  linden: { at: [1, 0], w: 0.43, l: 0.43, crop: 0.72 },
  oak: { at: [2, 0], w: 0.43, l: 0.43, crop: 0.8 },
  birch: { at: [3, 0], w: 0.66, l: 0.66, crop: 0.3 },
  pine: { at: [0, 1], w: 0.42, l: 0.42, crop: 0.62 },
  spruce: { at: [1, 1], w: 0.8, l: 0.8 },
  rowan: { at: [2, 1], w: 0.48, l: 0.48, crop: 0.9 },
  fern: { at: [3, 1], w: 0.42, l: 0.95 },
  larch: { at: [0, 2], w: 0.5, l: 0.8, crop: 0.7 },
  bare: { at: [1, 2], w: 0.9, l: 0.9 },
  aspen: { at: [2, 2], w: 0.5, l: 0.5, crop: 0.8 },
  weed: { at: [3, 2], w: 0.62, l: 1.25, crop: 0.9 },
};
/** Одиночные листья: по 8 оттенков, клетки по 256 */
export const LEAVES = ['maple', 'oak', 'birch', 'linden'];
const S = CELL * 4;

function pen(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c.getContext('2d', { willReadFrequently: false });
}
export function atlas() {
  const g = pen(S, CELL * ROWS),
    n = pen(S, CELL * ROWS),
    r = new Rng(77);
  n.lineCap = g.lineCap = 'round';
  const stick = (x0, y0, x1, y1, w, c, bend = 0) => {
    const mx = (x0 + x1) / 2 + bend,
      my = (y0 + y1) / 2;
    for (const [q, s] of [
      [g, c],
      [n, 'rgb(128,128,150)'],
    ]) {
      q.strokeStyle = s;
      q.lineWidth = w;
      q.beginPath();
      q.moveTo(x0, y0);
      q.quadraticCurveTo(mx, my, x1, y1);
      q.stroke();
    }
  };
  const inCell = ([cx, cy], f) => {
    for (const q of [g, n]) {
      q.save();
      q.beginPath();
      q.rect(cx * CELL + 2, cy * CELL + 2, CELL - 4, CELL - 4);
      q.clip();
      q.translate(cx * CELL, cy * CELL);
    }
    f();
    g.restore();
    n.restore();
  };
  const tilt = k => [(r.next() - 0.5) * k, (r.next() - 0.5) * k];
  // ---------- ветки лиственных: веточка снизу вверх, листья на черешках в обе стороны
  const spray = (kind, count, px, open, tint) =>
    inCell(TWIG[kind].at, () => {
      const tone = HUES[kind][tint]; // на одной ветке листья желтеют вместе
      stick(CELL / 2, CELL - 4, CELL / 2 + 14, 70, 5, '#3a2a1c', -20);
      const list = [];
      for (let i = 0; i < count; i++) {
        const t = (i + 0.5) / count,
          s = i % 2 ? 1 : -1;
        list.push({
          y: CELL - 30 - t * (CELL - 170),
          a: s * (open * (1 - 0.75 * t) + 0.25 * (r.next() - 0.5)),
          k: 0.78 + 0.35 * r.next(),
          z: r.next(),
        });
      }
      list.sort((a, b) => a.z - b.z);
      for (const q of list) {
        const x0 = CELL / 2 + 6 + (CELL / 2 - q.y) * 0.02,
          d = px * 0.24,
          x = x0 + Math.sin(q.a) * d,
          y = q.y - Math.cos(q.a) * d;
        stick(x0, q.y, x, y, 2.5, '#4a3520');
        leaf(g, n, kind, x, y, px * q.k, q.a + (r.next() - 0.5) * 0.5, r, {
          tilt: tilt(1.1),
          shade: 0.55 + 0.45 * q.z,
          squash: 0.62 + 0.38 * r.next(),
          tone: r.next() < 0.7 ? tone : undefined,
        });
      }
      if (kind !== 'birch') leaf(g, n, kind, CELL / 2 + 14, 40 + px * 0.8, px * 0.8, 0.1, r, { tilt: tilt(0.6), tone });
    });
  spray('maple', 10, 178, 1.3, 0);
  spray('linden', 13, 138, 1.3, 1);
  spray('oak', 14, 165, 1.2, 1);
  spray('birch', 20, 48, 0.95, 0);
  spray('aspen', 12, 104, 1.25, 0);
  // рябина: лист из многих листочков
  inCell(TWIG.rowan.at, () => {
    for (let f = 0; f < 5; f++) {
      const a = (f - 2) * 0.33 + (r.next() - 0.5) * 0.2,
        L = (330 + 90 * r.next()) * (1 - 0.16 * Math.abs(f - 2)),
        x0 = CELL / 2,
        y0 = CELL - 14,
        X = x0 + Math.sin(a) * L,
        Y = y0 - Math.cos(a) * L,
        tone = hue('rowan', r);
      stick(x0, y0, X, Y, 4, '#4a2a18');
      for (let i = 0; i < 7; i++)
        for (const s of i === 6 ? [0] : [-1, 1]) {
          const t = 0.3 + i * 0.115;
          leaf(g, n, 'rowan', lerp(x0, X, t), lerp(y0, Y, t), 88 * (1 - 0.35 * Math.abs(t - 0.6)), a + s * 1.05, r, {
            tilt: tilt(0.9),
            shade: 0.7 + 0.3 * r.next(),
            tone,
          });
        }
    }
  });
  // ---------- хвоя: каждая иголка — штрих
  const needle = (x, y, a, l, w, c, k) => {
    const X = x + Math.sin(a) * l,
      Y = y - Math.cos(a) * l;
    g.strokeStyle = c;
    n.strokeStyle = `rgb(${(128 + 100 * Math.sin(a)) | 0},${(128 + 90 * Math.cos(a)) | 0},${(90 + 150 * k) | 0})`;
    for (const q of [g, n]) {
      q.lineWidth = w;
      q.beginPath();
      q.moveTo(x, y);
      q.lineTo(X, Y);
      q.stroke();
    }
  };
  const green = (k, a, b) =>
    css(
      a.map((v, i) => lerp(v, b[i], r.next())),
      k,
    );
  inCell(TWIG.pine.at, () => {
    const x0 = CELL / 2;
    for (let q = 0; q < 1500; q++) {
      const t = r.next() ** 0.8,
        s = r.next() < 0.5 ? -1 : 1,
        z = q / 1500,
        y = CELL - 40 - t * (CELL - 190);
      needle(
        x0 + s * 3 * r.next(),
        y,
        s * (0.95 - 0.6 * t + (r.next() - 0.5) * 0.7),
        (120 + 55 * r.next()) * (0.75 + 0.25 * t),
        2.2,
        green(0.4 + 0.75 * z, [44, 66, 34], [98, 118, 58]),
        z,
      );
    }
    stick(x0, CELL, x0, 150, 8, '#5b4030');
    for (let q = 0; q < 420; q++)
      needle(
        x0 + (r.next() - 0.5) * 10,
        CELL - 60 - r.next() * (CELL - 210),
        (r.next() - 0.5) * 1.5,
        90 + 50 * r.next(),
        2.2,
        green(1, [70, 92, 44], [128, 142, 74]),
        1,
      );
  });
  inCell(TWIG.spruce.at, () => {
    const x0 = CELL / 2,
      twig = (x, y, a, L, z) => {
        const X = x + Math.sin(a) * L,
          Y = y - Math.cos(a) * L;
        stick(x, y, X, Y, 4, '#4a3224');
        for (let q = 0; q < L * 1.5; q++) {
          const t = r.next(),
            s = r.next() < 0.5 ? -1 : 1;
          needle(
            lerp(x, X, t),
            lerp(y, Y, t),
            a + s * (0.55 + 0.5 * r.next()),
            20 + 12 * r.next(),
            2.4,
            green((0.45 + 0.6 * z) * (0.7 + 0.5 * t), [36, 58, 32], [76, 100, 48]),
            z,
          );
        }
      };
    stick(x0, CELL, x0, 30, 7, '#4a3224');
    for (let i = 0; i < 15; i++)
      for (const s of [-1, 1])
        twig(x0, CELL - 24 - i * 31, s * (0.95 + 0.12 * r.next()), (235 - i * 13) * (0.8 + 0.25 * r.next()), r.next());
    twig(x0, CELL - 20, 0, CELL - 60, 1);
  });
  // ---------- лиственница: хвоя пучками, перед тем как осыпаться — золотая
  inCell(TWIG.larch.at, () => {
    const tuft = (x, y, z) => {
        for (let q = 0; q < 34; q++)
          needle(
            x,
            y,
            r.next() * TAU,
            17 + 13 * r.next(),
            2.3,
            green(0.5 + 0.6 * z, [150, 104, 26], [216, 170, 58]),
            z,
          );
      },
      shoot = (x, y, a, L, z) => {
        stick(x, y, x + Math.sin(a) * L, y - Math.cos(a) * L, 4, '#4a3322', 6);
        for (let d = 14; d < L; d += 15 + 9 * r.next()) tuft(x + Math.sin(a) * d, y - Math.cos(a) * d, z * r.next());
      };
    for (let i = 0; i < 9; i++)
      for (const s of [-1, 1])
        shoot(CELL / 2, CELL - 40 - i * 48, s * (0.75 + 0.3 * r.next()), (185 - i * 11) * (0.6 + 0.4 * r.next()), 1);
    shoot(CELL / 2, CELL, 0, CELL - 36, 1);
  });
  // ---------- голая ветка: листья уже облетели, остались последние
  inCell(TWIG.bare.at, () => {
    const fork = (x, y, a, L, w) => {
      const X = x + Math.sin(a) * L,
        Y = y - Math.cos(a) * L;
      stick(x, y, X, Y, w, w > 3 ? '#3b2f26' : '#4c3b2e', (r.next() - 0.5) * L * 0.16);
      if (L < 34) {
        if (r.next() < 0.07) leaf(g, n, 'aspen', X, Y + 14, 34, a + r.next(), r, { tilt: tilt(1), shade: 0.8 });
        return;
      }
      for (let i = 0; i < 3; i++) {
        const t = 0.35 + 0.3 * i + 0.1 * r.next();
        fork(
          lerp(x, X, t),
          lerp(y, Y, t),
          a + (i % 2 ? 1 : -1) * (0.45 + 0.4 * r.next()),
          L * (0.62 - 0.1 * i),
          w * 0.62,
        );
      }
    };
    fork(CELL / 2, CELL, 0, 330, 7);
  });
  // ---------- сухой бурьян: стебель с зонтиками семян, стоит до снега
  inCell(TWIG.weed.at, () => {
    const dry = () => css([lerp(92, 140, r.next()), lerp(70, 108, r.next()), lerp(42, 66, r.next())], 0.9),
      cap = (x, y, a, R) => {
        for (let i = 0; i < 13; i++) {
          const u = (i / 12 - 0.5) * 1.9,
            X = x + Math.sin(a + u) * R,
            Y = y - Math.cos(a + u) * R * 0.8;
          stick(x, y, X, Y, 1.8, dry());
          for (let k = 0; k < 9; k++) needle(X, Y, a + u + (r.next() - 0.5) * 2.4, 5 + 9 * r.next(), 3.2, dry(), 0.7);
        }
      };
    stick(CELL / 2, CELL, CELL / 2 + 8, 84, 6, '#5d4930', -14);
    cap(CELL / 2 + 8, 84, 0.05, 66);
    for (const [y, s, L] of [
      [330, -1, 150],
      [270, 1, 140],
      [200, -1, 96],
      [176, 1, 84],
    ]) {
      const a = s * 0.62;
      stick(CELL / 2, y, CELL / 2 + Math.sin(a) * L, y - Math.cos(a) * L, 3.4, '#6a5436', s * -10);
      cap(CELL / 2 + Math.sin(a) * L, y - Math.cos(a) * L, a * 0.6, 46);
    }
    // засохшие листья у стебля
    for (let i = 0; i < 9; i++) {
      const y = 470 - i * 34,
        a = (i % 2 ? 1 : -1) * (1.5 + 0.7 * r.next());
      for (let k = 0; k < 16; k++)
        needle(CELL / 2, y, a + (r.next() - 0.5) * 0.35, 30 + 34 * r.next(), 3.4, dry(), 0.5);
    }
  });
  // ---------- папоротник: перья по обе стороны стебля, осенью бурый с зеленью
  inCell(TWIG.fern.at, () => {
    const x0 = CELL / 2;
    stick(x0, CELL, x0, 14, 5, '#6a4a22');
    for (let i = 0; i < 27; i++)
      for (const s of [-1, 1]) {
        const t = i / 27,
          y = CELL - 40 - t * (CELL - 60),
          L = 190 * smoothT(-0.12, 0.2, t) * (1 - t) ** 0.72 + 8,
          a = s * (1.25 - 0.35 * t),
          dry = r.next(),
          c0 = dry < 0.55 ? [120, 78, 34] : [84, 96, 38];
        for (let k = 0; k < 15; k++)
          for (const u of [-1, 1]) {
            const q = (k + 0.5) / 15,
              x = x0 + Math.sin(a) * L * q,
              yy = y - Math.cos(a) * L * q;
            needle(
              x,
              yy,
              a + u * 1.0,
              (30 * (1 - q) + 7) * (L / 205 + 0.25),
              5.2 * (1 - 0.5 * q),
              css(c0, 0.7 + 0.5 * r.next()),
              0.8,
            );
          }
      }
  });
  // ---------- одиночные листья
  LEAVES.forEach((kind, row) => {
    for (let i = 0; i < 8; i++) {
      const x = i * 256 + 128,
        y = CELL * 3 + row * 256;
      leaf(g, n, kind, x, y + 206, 188, 0, r, { shade: 1 });
    }
  });
  return [g.canvas, n.canvas];
}

/** Ковёр: плитка с листьями одной рощи. В альфе цвета — очередь листа: шейдер показывает столько листьев, сколько просят */
export const TILE = 1024;
export function carpet(mix, count, seed, { px = [52, 92], under } = {}) {
  const g = pen(TILE, TILE),
    n = pen(TILE, TILE),
    m = pen(TILE, TILE),
    r = new Rng(seed);
  n.fillStyle = 'rgb(128,128,40)';
  n.fillRect(0, 0, TILE, TILE);
  m.fillStyle = '#000';
  m.fillRect(0, 0, TILE, TILE);
  under?.(g, n, m, r);
  const total = mix.reduce((a, q) => a + q[1], 0);
  for (let i = 0; i < count; i++) {
    let k = r.next() * total,
      kind = mix[0][0];
    for (const [t, w] of mix)
      if ((k -= w) < 0) {
        kind = t;
        break;
      }
    const z = i / count,
      x = r.next() * TILE,
      y = r.next() * TILE,
      L = lerp(px[0], px[1], r.next()) * (kind === 'birch' ? 0.55 : kind === 'oak' ? 0.9 : 1),
      a = r.next() * TAU,
      tone = hue(kind, r, 1 - z),
      o = {
        tilt: [(r.next() - 0.5) * 0.9, (r.next() - 0.5) * 0.9],
        shade: 0.35 + 0.65 * z,
        squash: 0.7 + 0.3 * r.next(),
        tone,
      },
      pri = ((r.next() * 0.96 + 0.03) * 255) | 0,
      s0 = r.s;
    for (const dx of [-TILE, 0, TILE])
      for (const dy of [-TILE, 0, TILE]) {
        if (Math.abs(x + dx - TILE / 2) > TILE / 2 + L * 1.3 || Math.abs(y + dy - TILE / 2) > TILE / 2 + L * 1.3)
          continue;
        r.s = s0; // копия за краем — тот же самый лист
        for (const [e, k] of [
          [5, 0.22],
          [2.5, 0.38],
        ])
          mark(g, kind, x + dx + e, y + dy + e, L * 1.04, a, o.squash, `rgba(0,0,0,${k})`); // тень под листом
        leaf(g, n, kind, x + dx, y + dy, L, a, r, o);
        mark(m, kind, x + dx, y + dy, L, a, o.squash, `rgb(${256 - pri},${256 - pri},${256 - pri})`);
      }
  }
  return [g.canvas, n.canvas, m.canvas];
}
function mark(m, kind, x, y, px, rot, squash, c) {
  m.save();
  m.translate(x, y);
  m.rotate(rot);
  m.scale(px * squash, -px);
  m.beginPath();
  PATH[kind].forEach(([u, w], i) => (i ? m.lineTo(u, w) : m.moveTo(u, w)));
  m.closePath();
  m.fillStyle = c;
  m.fill();
  m.restore();
}
/** Подстилка из хвои: ею усыпана сосновая роща */
export const needles =
  (count = 9000) =>
  (g, n, m, r) => {
    g.fillStyle = '#2a1c10';
    g.fillRect(0, 0, TILE, TILE);
    g.lineCap = n.lineCap = m.lineCap = 'round';
    for (let i = 0; i < count; i++) {
      const x = r.next() * TILE,
        y = r.next() * TILE,
        a = r.next() * TAU,
        l = 14 + 22 * r.next(),
        z = i / count,
        k = 0.35 + 0.8 * z,
        c = r.next() < 0.75 ? [142, 84, 40] : [104, 78, 44];
      for (const dx of [-TILE, 0, TILE])
        for (const dy of [-TILE, 0, TILE]) {
          const X = x + dx,
            Y = y + dy;
          if (X < -40 || X > TILE + 40 || Y < -40 || Y > TILE + 40) continue;
          for (const [q, s] of [
            [g, css(c, k)],
            [n, `rgb(${(128 + 70 * Math.cos(a)) | 0},${(128 - 70 * Math.sin(a)) | 0},${(60 + 120 * z) | 0})`],
          ]) {
            q.strokeStyle = s;
            q.lineWidth = 2;
            q.beginPath();
            q.moveTo(X, Y);
            q.quadraticCurveTo(
              X + Math.cos(a) * l * 0.5 + 3,
              Y + Math.sin(a) * l * 0.5,
              X + Math.cos(a) * l,
              Y + Math.sin(a) * l,
            );
            q.stroke();
          }
        }
    }
    m.fillStyle = '#fff';
    m.fillRect(0, 0, TILE, TILE);
  };
