// План мастерской: дорогу рисуют прямо поверх живой картинки, камера смотрит на неё отвесно вниз.
// Веди мышью — линия продолжается от конца, щелчок ставит точку, точку можно тащить, щелчок по линии вставляет новую.
import { el } from '../ui/list.js';
import { clamp } from '../rng.js';

const HIGH = [70, 2600], // м: высота камеры
  WIDE = 17, // м: ширина полотна
  LOW = 100, // точек экрана: поля сверху и снизу
  GRAB = 11, // точек экрана: ближе этого мышь берёт точку или линию
  INK = 'rgba(238,240,236,',
  RED = '#e2341f',
  AMBER = '#ffb347',
  CELLS = [5, 10, 20, 50, 100, 200, 500, 1000];
const num = (v, n = 0) => v.toFixed(n).replace('.', ',').replace('-', '−');
/** Что написать у ошибки */
export const WORDS = {
  bend: v => `радиус ${num(v)} м`,
  steep: v => `уклон ${num(v * 100, 1)} %`,
  low: v => `просвет ${num(v, 1)} м`,
  two: () => 'со встречкой над собой не пройти',
};

/** Прямая от a до b почти проходит через остальные точки — они лишние. Допуск t метров */
function thin(P, t) {
  if (P.length < 3) return P;
  const a = P[0],
    b = P[P.length - 1],
    l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  let far = 0,
    at = 0;
  for (let i = 1; i < P.length - 1; i++) {
    const d = Math.abs((b[0] - a[0]) * (P[i][1] - a[1]) - (b[1] - a[1]) * (P[i][0] - a[0])) / l;
    if (d > far) [far, at] = [d, i];
  }
  if (far <= t) return [a, b];
  return [...thin(P.slice(0, at + 1), t).slice(0, -1), ...thin(P.slice(at), t)];
}

export class Plan {
  /** on: { draw(точки), put(точка), insert(номер, точка), move(номер, точка), pick(номер), done() } */
  constructor(fly, pipe, on) {
    this.fly = fly;
    this.pipe = pipe;
    this.on = on;
    this.node = el('<canvas class="plan" aria-label="План дороги"></canvas>');
    this.g = this.node.getContext('2d');
    this.act = null; // что делает мышь: draw, move или pan
    this.view = { x: 0, z: 0, h: 700 };
    const n = this.node,
      at = e => [e.offsetX, e.offsetY];
    n.addEventListener('contextmenu', e => e.preventDefault());
    n.addEventListener('pointerdown', e => {
      n.setPointerCapture?.(e.pointerId);
      this.down(...at(e), e.button);
    });
    n.addEventListener('pointermove', e => this.drag(...at(e)));
    n.addEventListener('pointerup', () => this.up());
    n.addEventListener('pointercancel', () => (this.act = null));
    n.addEventListener('wheel', e => {
      e.preventDefault();
      this.zoom(...at(e), Math.exp(clamp(e.deltaY, -60, 60) * (e.ctrlKey ? 0.012 : 0.0035)));
    });
  }
  /** Метров в точке экрана на высоте y */
  scale(y = 0) {
    return (2 * Math.tan((this.fly.fov * Math.PI) / 360) * (this.view.h - y)) / this.node.clientHeight;
  }
  /** Точка экрана → место на земле. y — на какой высоте */
  spot(px, py, y = 0) {
    const k = this.scale(y),
      { clientWidth: W, clientHeight: H } = this.node;
    return [this.view.x + (px - W / 2) * k, this.view.z + (py - H / 2) * k];
  }
  /** Место → точка экрана */
  pix([x, z, y = 0]) {
    const k = this.scale(y),
      { clientWidth: W, clientHeight: H } = this.node;
    return [W / 2 + (x - this.view.x) / k, H / 2 + (z - this.view.z) / k];
  }
  aim() {
    const { x, z, h } = this.view;
    this.fly.top(x, z, h);
  }
  zoom(px, py, k) {
    const [x, z] = this.spot(px, py);
    this.view.h = clamp(this.view.h * k, ...HIGH);
    const [a, b] = this.spot(px, py);
    this.view.x += x - a;
    this.view.z += z - b;
  }
  /** Показать линию целиком. left — сколько точек экрана слева занято меню */
  fit(q, left = 0) {
    if (!q?.length) return Object.assign(this.view, { x: 0, z: 0, h: 700 });
    const { clientWidth: W, clientHeight: H } = this.node,
      xs = q.map(p => p[0]),
      zs = q.map(p => p[1]),
      [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)],
      k = Math.max((x1 - x0) / Math.max(200, W - left - 90), (z1 - z0) / Math.max(150, H - 2 * LOW), 0.14);
    this.view.h = clamp((k * H) / (2 * Math.tan((this.fly.fov * Math.PI) / 360)), ...HIGH);
    this.view.x = (x0 + x1) / 2 - (left / 2) * this.scale();
    this.view.z = (z0 + z1) / 2 + (LOW / 3) * this.scale(); // внизу строки с пояснениями
  }

  // ---------- мышь
  /** Что под мышью: { i } — точка, { m } — метр линии */
  under(px, py) {
    const { P, L } = this.of,
      near = p => {
        const [x, y] = this.pix(p);
        return Math.hypot(x - px, y - py);
      };
    let hit = null,
      r = GRAB;
    P.forEach((p, i) => {
      const d = near(p);
      if (d < r) {
        r = d;
        hit = { i };
      }
    });
    if (hit || !L) return hit;
    r = GRAB * 0.8;
    L.q.forEach((p, m) => {
      const d = near(p);
      if (d < r) {
        r = d;
        hit = { m };
      }
    });
    return hit;
  }
  down(px, py, button) {
    const { P, marks } = this.of;
    this.last = [px, py];
    if (button) return (this.act = { is: 'pan' });
    const hit = this.under(px, py);
    if (hit?.i !== undefined) {
      this.on.pick(hit.i);
      this.act = { is: 'move', i: hit.i, still: true };
    } else if (hit) {
      const n = marks.findLastIndex(m => m <= hit.m) + 1,
        q = this.of.L.q[hit.m];
      this.on.insert(n, [q[0], q[1], q[2]]);
      this.act = { is: 'move', i: n };
    } else this.act = { is: 'draw', path: [[...this.spot(px, py), 0]], y: P.length ? P[P.length - 1][2] : 0 };
  }
  drag(px, py) {
    const a = this.act;
    this.hover = a ? null : this.under(px, py);
    this.node.style.cursor = a?.is === 'pan' || a?.is === 'move' ? 'grabbing' : this.hover ? 'grab' : 'crosshair';
    if (!a) return;
    const [dx, dy] = [px - this.last[0], py - this.last[1]];
    if (a.is === 'pan') {
      this.view.x -= dx * this.scale();
      this.view.z -= dy * this.scale();
    } else if (a.is === 'move') {
      if (a.still && Math.hypot(dx, dy) < 3) return;
      const y = this.of.P[a.i][2];
      this.on.move(a.i, [...this.spot(px, py, y), y], a.still);
      a.still = false;
    } else {
      const p = [...this.spot(px, py, a.y), a.y],
        l = a.path[a.path.length - 1];
      if (Math.hypot(p[0] - l[0], p[1] - l[1]) > Math.max(3, 4 * this.scale())) a.path.push(p);
      return;
    }
    this.last = [px, py];
  }
  up() {
    const a = this.act;
    this.act = null;
    if (a?.is === 'move' && !a.still) this.on.done();
    if (a?.is !== 'draw') return;
    if (a.path.length < 3) this.on.put([a.path[0][0], a.path[0][1], a.y]);
    else {
      a.path[0][2] = a.y;
      this.on.draw(thin(a.path, Math.max(1.5, 2 * this.scale())));
    }
  }

  // ---------- картинка
  /** of: { P — точки, L — линия, marks — их метры, bad — ошибки, sel — выбранная точка, solo — дорога не видна } */
  draw(of) {
    this.of = of;
    const n = this.node,
      g = this.g,
      { clientWidth: W, clientHeight: H } = n,
      d = Math.min(2, devicePixelRatio || 1);
    if (!W) return;
    if (n.width !== Math.round(W * d) || n.height !== Math.round(H * d)) {
      n.width = Math.round(W * d);
      n.height = Math.round(H * d);
    }
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, W, H);
    g.font = '500 12px Cam, Menlo, monospace';
    g.lineJoin = g.lineCap = 'round';
    this.grid(W, H);
    const { P, L, marks, bad, sel } = of,
      line = (q, a, b, style, w) => {
        g.beginPath();
        for (let i = a; i <= b; i += 3) g.lineTo(...this.pix(q[Math.min(i, b)]));
        g.lineTo(...this.pix(q[b]));
        g.strokeStyle = style;
        g.lineWidth = w;
        g.stroke();
      };
    if (L) {
      const q = L.closed ? [...L.q, L.q[0]] : L.q;
      line(q, 0, q.length - 1, INK + '.09)', Math.max(3, WIDE / this.scale()));
      line(q, 0, q.length - 1, INK + '.75)', 1.5);
      for (const e of bad) line(q, Math.max(0, e.i - 14), Math.min(q.length - 1, e.till + 14), RED, 4);
      // начало дороги: стрелка туда, куда едут
      const [x, y] = this.pix(q[0]),
        [a, b] = this.pix(q[Math.min(12, q.length - 1)]),
        l = Math.hypot(a - x, b - y) || 1,
        [ux, uy] = [(a - x) / l, (b - y) / l];
      g.beginPath();
      g.moveTo(x + ux * 20, y + uy * 20);
      g.lineTo(x + ux * 9 - uy * 7, y + uy * 9 + ux * 7);
      g.lineTo(x + ux * 9 + uy * 7, y + uy * 9 - ux * 7);
      g.fillStyle = INK + '1)';
      g.fill();
    }
    P.forEach((p, i) => {
      const [x, y] = this.pix(p),
        on = i === sel,
        r = on || this.hover?.i === i ? 5 : 3;
      g.beginPath();
      g.arc(x, y, r, 0, 7);
      g.fillStyle = on ? AMBER : INK + '1)';
      g.fill();
      if (on) this.word(x + 11, y - 9, `высота ${num(L ? L.q[marks[i]][2] : p[2], 1)} м`, AMBER);
    });
    if (L) for (const e of bad) this.word(...this.pix(L.q[Math.min(e.i, L.q.length - 1)]), WORDS[e.bad](e.v), RED, 12);
    if (this.act?.is === 'draw') {
      g.beginPath();
      if (P.length) g.moveTo(...this.pix(P[P.length - 1]));
      for (const p of this.act.path) g.lineTo(...this.pix(p));
      g.strokeStyle = AMBER;
      g.lineWidth = 2;
      g.stroke();
    }
  }
  word(x, y, t, color, dx = 0) {
    const g = this.g;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(0,0,0,.75)';
    g.strokeText(t, x + dx, y);
    g.fillStyle = color;
    g.fillText(t, x + dx, y);
  }
  grid(W, H) {
    const g = this.g,
      k = this.scale(),
      step = CELLS.find(c => c / k > 64) ?? 1000,
      [x0, z0] = this.spot(0, 0),
      [x1, z1] = this.spot(W, H);
    g.beginPath();
    for (let x = Math.ceil(x0 / step) * step; x < x1; x += step) {
      const [a] = this.pix([x, 0]);
      g.moveTo(a, 0);
      g.lineTo(a, H);
    }
    for (let z = Math.ceil(z0 / step) * step; z < z1; z += step) {
      const [, b] = this.pix([0, z]);
      g.moveTo(0, b);
      g.lineTo(W, b);
    }
    g.strokeStyle = INK + '.06)';
    g.lineWidth = 1;
    g.stroke();
    const w = step / k;
    g.beginPath();
    g.moveTo(W - 28 - w, H - 30);
    g.lineTo(W - 28, H - 30);
    g.strokeStyle = INK + '.6)';
    g.lineWidth = 2;
    g.stroke();
    g.textAlign = 'right';
    this.word(W - 28, H - 38, `${step} м`, INK + '.7)');
    g.textAlign = 'left';
  }
}
