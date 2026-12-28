// Где на дороге стоит вода. Берём настоящую высоту полотна с колеями, ямами и уклоном и заливаем её сверху: вода находит
// самый низкий край каждой впадины и держится на его уровне. Дождь наполняет впадины постепенно, мелкие раньше глубоких.
// Считается страницами по десять метров и только один раз; по этому же расчёту вода входит в кадр (water/flow.js).
import { sat } from '../rng.js';
import { recall } from './memo.js';

export const STEP = 0.16, // клетка, м
  WIDE = 128, // клеток поперёк у дороги
  ROWS = 64, // клеток вдоль на странице
  LEFT = -9.6, // левый край полосы, где ищем воду
  PAGE = ROWS * STEP;
/** Метров воды в секунду при обычном дожде. В жизни в десять раз меньше, но ждать, пока наполнится лужа, никто не будет */
export const RAIN = 2e-5;
/** Какая доля продольного уклона достаётся воде: трасса в игре холмистее настоящей, и при полном уклоне луж не осталось бы */
export const GRADE = 0.12;
const PAD = 22, // запас с обеих сторон: лужа на границе страниц должна выйти одинаковой в обеих
  LONG = ROWS + PAD * 2,
  CATCH = 3; // с какой площади собирает воду впадина: во сколько раз больше её самой

/** Залить рельеф h: L — уровень, на котором вода перельётся через край. Клетки за краем полотна — сток */
function fill({ H, L, done, heap, open, wide: WIDE, N }) {
  let n = 0;
  const up = i => {
    let k = n++;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (L[heap[p]] <= L[i]) break;
      heap[k] = heap[p];
      k = p;
    }
    heap[k] = i;
  };
  const down = () => {
    const top = heap[0],
      i = heap[--n];
    let k = 0;
    for (;;) {
      let c = 2 * k + 1;
      if (c >= n) break;
      if (c + 1 < n && L[heap[c + 1]] < L[heap[c]]) c++;
      if (L[heap[c]] >= L[i]) break;
      heap[k] = heap[c];
      k = c;
    }
    heap[k] = i;
    return top;
  };
  done.fill(0);
  for (let j = 0, i = 0; j < LONG; j++)
    for (let x = 0; x < WIDE; x++, i++)
      if (open[i] || j === 0 || j === LONG - 1 || x === 0 || x === WIDE - 1) {
        L[i] = H[i];
        done[i] = 1;
        up(i);
      }
  while (n) {
    const i = down(),
      x = i % WIDE;
    for (let q = 0; q < 4; q++) {
      const k = q === 0 ? i - 1 : q === 1 ? i + 1 : q === 2 ? i - WIDE : i + WIDE;
      if ((q === 0 && !x) || (q === 1 && x === WIDE - 1) || k < 0 || k >= N || done[k]) continue;
      done[k] = 1;
      L[k] = Math.max(L[i], H[k]);
      up(k);
    }
  }
}

export class Flood {
  /**
   * @param surface высота полотна (surface.js); wear — его износ и поперечник; left, wide — полоса, где ищем воду.
   * rain — сколько воды уже выпало, м
   */
  constructor(surface, wear = surface.wear, left = LEFT, wide = WIDE) {
    const N = (this.N = wide * LONG);
    Object.assign(this, { surface, wear, left, wide });
    this.H = new Float32Array(N);
    this.L = new Float32Array(N);
    this.done = new Uint8Array(N);
    this.open = new Uint8Array(N);
    this.heap = new Int32Array(N + 1);
    this.walk = new Int32Array(N);
    this.rain = 0;
    this.store = new WeakMap(); // дорога → её страницы. Вторую ветвь развилки считают заранее, см. road/side.js
    this.pages = new Map();
    this.count = k => this.solve(k);
    this.rows = Array.from({ length: 256 }, () => ({ j: NaN, h: new Float32Array(wide), out: new Uint8Array(wide) }));
  }
  /** Высоты ряда j поперёк дороги с уклоном к обочине, но без подъёма вдоль */
  row(j) {
    const q = this.rows[((j % 256) + 256) % 256];
    if (q.j === j) return q;
    const S = this.surface,
      s = (j + 0.5) * STEP,
      { al, ar } = this.wear.frame(s);
    for (let x = 0; x < this.wide; x++) {
      const X = this.left + (x + 0.5) * STEP;
      q.out[x] = X < al + 0.05 || X > ar - 0.05 ? 1 : 0;
      q.h[x] = q.out[x] ? -0.4 : S.height(X, s) + this.wear.camber(X, s);
    }
    q.j = j;
    return q;
  }
  /** Подготовить n рядов страницы k заранее, чтобы её расчёт не дёрнул кадр. Вернёт, нашлось ли что делать */
  work(k, n) {
    this.fresh();
    if (this.pages.has(k)) return false;
    let left = n;
    for (let j = k * ROWS - PAD; j < (k + 1) * ROWS + PAD && left > 0; j++)
      if (this.rows[((j % 256) + 256) % 256].j !== j) {
        this.row(j);
        left--;
      }
    return left < n;
  }
  fresh() {
    const of = this.surface.road.sections;
    if (this.of === of) return;
    this.of = of; // другая трасса или другая ветвь
    let p = this.store.get(of);
    if (!p) this.store.set(of, (p = new Map()));
    this.pages = p;
    for (const q of this.rows) q.j = NaN;
  }
  /** Страница k: полная глубина в каждой клетке и впадина, которой клетка принадлежит */
  page(k) {
    this.fresh();
    return recall(this.pages, k, this.count, 128, 60);
  }
  solve(k) {
    const { H, L, N, done, open, walk, wide: WIDE, surface: S } = this,
      s0 = k * PAGE - PAD * STEP,
      sm = s0 + (LONG * STEP) / 2,
      deep = new Float32Array(WIDE * ROWS),
      of = new Uint16Array(WIDE * ROWS),
      top = [0],
      mean = [1];
    if (!this.wear.frame(sm).wet) return { deep, of, top, mean };
    for (let j = 0, i = 0; j < LONG; j++) {
      const s = s0 + (j + 0.5) * STEP,
        up = S.slope(s) * (s - sm) * GRADE,
        q = this.row(k * ROWS - PAD + j);
      for (let x = 0; x < WIDE; x++, i++) {
        open[i] = q.out[x];
        H[i] = q.h[x] + up;
      }
    }
    fill(this);
    // впадины по одной: у каждой своя наибольшая и средняя глубина, от них зависит, как скоро она наполнится
    done.fill(0);
    for (let i = 0; i < N; i++) {
      if (done[i] || L[i] - H[i] < 0.0006) continue;
      let n = 1,
        max = 0,
        sum = 0;
      walk[0] = i;
      done[i] = 1;
      for (let q = 0; q < n; q++) {
        const c = walk[q],
          x = c % WIDE,
          d = L[c] - H[c];
        max = Math.max(max, d);
        sum += d;
        for (const e of [x ? c - 1 : -1, x < WIDE - 1 ? c + 1 : -1, c - WIDE, c + WIDE])
          if (e >= 0 && e < N && !done[e] && L[e] - H[e] >= 0.0006) {
            done[e] = 1;
            walk[n++] = e;
          }
      }
      if (max < 0.0015 || top.length > 65000) continue;
      const id = top.length;
      top.push(max);
      mean.push(sum / n);
      for (let q = 0; q < n; q++) {
        const c = walk[q] - PAD * WIDE;
        if (c < 0 || c >= WIDE * ROWS) continue;
        deep[c] = L[walk[q]] - H[walk[q]];
        of[c] = id;
      }
    }
    return { deep, of, top, mean };
  }
  /** Глубина воды в клетке (i — поперёк, j — вдоль на странице p), м */
  cell(p, i, j) {
    const c = j * this.wide + i,
      d = p.deep[c];
    if (d <= 0) return 0;
    const q = p.of[c],
      full = Math.sqrt(Math.min(1, (this.rain * CATCH) / p.mean[q]));
    return Math.max(0, d - (1 - full) * p.top[q]);
  }
  /** Глубина воды под точкой, м: между клетками сглажено */
  depth(x, s) {
    const u = (x - this.left) / STEP - 0.5,
      i = Math.floor(u);
    if (i < 0 || i >= this.wide - 1) return 0;
    const v = s / STEP - 0.5,
      j = Math.floor(v),
      a = u - i,
      b = v - j;
    let d = 0;
    for (let q = 0; q < 2; q++) {
      const J = j + q,
        k = Math.floor(J / ROWS),
        p = this.page(k),
        r = J - k * ROWS;
      d += (q ? b : 1 - b) * (this.cell(p, i, r) * (1 - a) + this.cell(p, i + 1, r) * a);
    }
    return d;
  }
  /** То же для шин и брызг, 0…1: сантиметр воды — уже полная лужа */
  under(x, s) {
    return sat((this.depth(x, s) - 0.0008) / 0.0085);
  }
}
