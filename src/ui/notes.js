// Подсказки штурмана: что впереди, как в ралли. Стрелка показывает, куда и насколько круто уходит дорога, под ней —
// сколько до поворота. Цвет отвечает на вопрос «впишусь ли на такой скорости»: белая — да, жёлтая — на пределе,
// красная — сбрасывай. Поворот, который на этой скорости и не заметишь, не показываем вовсе.
import { sat } from '../rng.js';
import { PLACE } from '../draw/plates.js';

const FORE = 620, // м: дальше штурман молчит
  STEP = 8,
  SIDE = 7.2, // м/с²: столько машина держит в повороте на мокром
  BRAKE = 7, // и столько на торможении
  WHITE = '238,240,236',
  AMBER = '255,179,71',
  RED = '255,72,44',
  D = Math.PI / 180;

/** Что впереди: { kind, d — метров до начала, dir, deg, tone }. Ближнее — первым */
export function notes(G) {
  const T = G.kit.track,
    { s, vS: v } = G.car,
    out = [];
  if (G.state !== 'run' || G.face < 0 || v < 4) return out;
  const q = T.forkNear(s, FORE);
  if (q && q.nose > s && T.cut?.s !== q.nose) out.push({ kind: 'fork', d: q.nose - s, ways: q.ways, tone: WHITE });
  bends(T, s, v, q ? q.nose : 1e9, out);
  // ряды кончаются: дорога сужается или один из них закрыт на ремонт
  const w = T.nextWork(s);
  if (w && w[0] > s && w[0] - s < 420) out.push({ kind: 'shut', d: w[0] - s, dir: w[2] > 1 ? -1 : 1, tone: WHITE });
  const n = T.lanes(s, G.car.x).length;
  for (let d = 0; d < 420 && !(q && s + d > q.s0); d += STEP)
    if (T.lanes(s + d).length < n) {
      if (d > 20) out.push({ kind: 'thin', d, tone: WHITE });
      break;
    }
  return out.sort((a, b) => a.d - b.d);
}
/** Повороты: кусок, где дорога гнётся в одну сторону. end — дальше выбирают дорогу, и поворот у каждой свой */
function bends(T, s, v, end, out) {
  let b = null;
  const done = () => {
    const c = b;
    b = null;
    if (!c || c.b < s) return;
    // начало поворота — там, где кривизна доросла до половины самой крутой
    let a = c.a;
    while (Math.abs(T.curv(a)) < c.k / 2) a += 4;
    const deg = c.turn / D,
      hold = Math.sqrt((SIDE * T.val('GRIP', c.top)) / c.k), // м/с: быстрее не удержать
      d = Math.max(0, a - s),
      need = (v * v - hold * hold) / (2 * Math.max(d, 6)); // как тормозить, чтобы успеть
    if (deg < 14 || v < hold * 0.62 || s > c.top + (c.b - c.top) * 0.4) return;
    out.push({ kind: 'bend', d, dir: c.dir, deg, tone: need > BRAKE * 0.55 ? RED : need > 0 ? AMBER : WHITE });
  };
  for (let t = s - 120; t < Math.min(s + FORE, end); t += STEP) {
    if (t < -900) continue;
    const k = T.curv(t),
      dir = Math.abs(k) < 1 / 1500 ? 0 : Math.sign(k);
    if (b && dir !== b.dir) done();
    if (!dir) continue;
    b ??= { dir, a: t, k: 0, turn: 0, top: t };
    b.b = t;
    b.turn += Math.abs(k) * STEP;
    if (Math.abs(k) > b.k) {
      b.k = Math.abs(k);
      b.top = t;
    }
  }
  done();
}

/** Линия знака и наконечник: сначала тёмная подложка, чтобы знак читался и на свету, потом сам знак */
function stroke(g, path, tip, w, tone) {
  g.lineCap = 'butt';
  g.lineJoin = 'round';
  for (const [c, more] of [
    ['0,0,0', w * 0.55],
    [tone, 0],
  ]) {
    g.strokeStyle = g.fillStyle = `rgba(${c},${more ? 0.42 : 0.96})`;
    g.lineWidth = w + more;
    g.beginPath();
    path(g);
    g.stroke();
    for (const [x, y, a] of tip) {
      const L = w * 1.75,
        dx = Math.sin(a),
        dy = -Math.cos(a);
      g.beginPath();
      g.moveTo(x + dx * L, y + dy * L);
      g.lineTo(x - dy * L * 0.92 - dx * w * 0.3, y + dx * L * 0.92 - dy * w * 0.3);
      g.lineTo(x + dy * L * 0.92 - dx * w * 0.3, y - dx * L * 0.92 - dy * w * 0.3);
      g.closePath();
      if (more) {
        g.lineWidth = more;
        g.stroke();
      }
      g.fill();
    }
  }
}
const SIGNS = {
  /** Поворот: сколько дорога повернёт, на столько повёрнута и стрелка */
  bend(g, n, w) {
    const a = Math.min(Math.max(n.deg, 32), 172) * D,
      r = 46 - 30 * sat((n.deg - 30) / 110), // чем круче, тем туже
      k = n.dir,
      y0 = 6,
      x = k * r * (1 - Math.cos(a)),
      y = y0 - r * Math.sin(a),
      e = 12,
      ex = x + k * e * Math.sin(a),
      ey = y - e * Math.cos(a);
    stroke(
      g,
      c => {
        c.moveTo(0, 44);
        c.lineTo(0, y0);
        c.arc(k * r, y0, r, k > 0 ? Math.PI : 0, k > 0 ? Math.PI + a : -a, k < 0);
        c.lineTo(ex, ey);
      },
      [[ex, ey, k * a]],
      w,
      n.tone,
    );
  },
  fork(g, n, w) {
    stroke(
      g,
      c => {
        c.moveTo(0, 44);
        c.lineTo(0, -26);
        c.moveTo(0, 26);
        c.bezierCurveTo(0, 4, 26, 6, 30, -20);
      },
      [
        [0, -26, 0],
        [30, -20, 0.16],
      ],
      w,
      n.tone,
    );
  },
  /** Рядов становится меньше */
  thin(g, n, w) {
    stroke(
      g,
      c => {
        for (const k of [-1, 1]) {
          c.moveTo(k * 25, 44);
          c.lineTo(k * 25, 22);
          c.lineTo(k * 9, -4);
          c.lineTo(k * 9, -38);
        }
      },
      [],
      w * 0.8,
      n.tone,
    );
  },
  /** Ряд закрыт: объезжать в сторону dir */
  shut(g, n, w) {
    const k = n.dir;
    stroke(
      g,
      c => {
        c.moveTo(-k * 12, 44);
        c.lineTo(-k * 12, 22);
        c.lineTo(k * 12, -4);
        c.lineTo(k * 12, -24);
        c.moveTo(-k * 24, -20);
        c.lineTo(-k * 4, -20);
      },
      [[k * 12, -24, 0]],
      w,
      n.tone,
    );
  },
};
/** Нарисовать у правого края: x — край, y — верх. Ближнее крупно, следующее рядом, меньше и тише */
export function draw(o, list, x, y) {
  const g = o.g,
    put = (n, cx, k, a) => {
      g.save();
      g.globalAlpha = a;
      g.translate(cx, y + 46 * k);
      g.scale(k, k);
      SIGNS[n.kind](g, n, 11);
      g.restore();
    };
  const [a, b] = list;
  if (!a) return;
  const cx = x - 52;
  put(a, cx, 1, 1);
  const m = Math.round(a.d / 10) * 10;
  if (m > 0) o.text(String(m), cx, y + 122, 26, { w: 700, a: 'center' });
  if (a.kind === 'fork')
    a.ways.forEach((name, i) =>
      o.text(PLACE[name], cx - 58, y + (i ? 58 : 26), 21, { a: 'right', c: i ? 'rgba(238,240,236,.68)' : undefined }),
    );
  else if (b) put(b, cx - 98, 0.58, 0.6);
}
