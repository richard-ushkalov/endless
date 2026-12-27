// Где на дороге стоит вода. Берём настоящую высоту полотна с колеями, ямами и уклоном и заливаем её сверху: вода находит
// самый низкий край каждой впадины и держится на его уровне. Дождь наполняет впадины постепенно, мелкие раньше глубоких.
// Считается страницами по десять метров и только один раз; по этому же расчёту вода входит в кадр (draw/flow.js).
import { sat } from '../rng.js';
import { KIND } from '../road/plan.js';

export const STEP = 0.16, // клетка, м
  WIDE = 128, // клеток поперёк
  ROWS = 64, // клеток вдоль на странице
  LEFT = -9.6, // левый край полосы, где ищем воду
  PAGE = ROWS * STEP;
/** Метров воды в секунду при обычном дожде. В жизни в десять раз меньше, но ждать, пока наполнится лужа, никто не будет */
export const RAIN = 2e-5;
/** Какая доля продольного уклона достаётся воде: трасса в игре холмистее настоящей, и при полном уклоне луж не осталось бы */
export const GRADE = 0.12;
const PAD = 22, // запас с обеих сторон: лужа на границе страниц должна выйти одинаковой в обеих
  LONG = ROWS + PAD * 2,
  N = WIDE * LONG,
  CATCH = 3; // с какой площади собирает воду впадина: во сколько раз больше её самой

const H = new Float32Array(N),
  L = new Float32Array(N),
  done = new Uint8Array(N),
  heap = new Int32Array(N + 1),
  walk = new Int32Array(N);

/** Залить рельеф h: L — уровень, на котором вода перельётся через край. Клетки за краем полотна — сток */
function fill(open) {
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
  /** @param surface высота полотна (surface.js); rain — сколько воды уже выпало, м */
  constructor(surface) {
    this.surface = surface;
    this.rain = 0;
    this.pages = new Map();
    this.rows = Array.from({ length: 256 }, () => ({ j: NaN, h: new Float32Array(WIDE), out: new Uint8Array(WIDE) }));
  }
  /** Высоты ряда j поперёк дороги с уклоном к обочине, но без подъёма вдоль */
  row(j) {
    const q = this.rows[((j % 256) + 256) % 256];
    if (q.j === j) return q;
    const S = this.surface,
      T = S.road,
      s = (j + 0.5) * STEP,
      al = T.val('AL', s) + 0.05,
      ar = T.val('AR', s) - 0.05;
    for (let x = 0; x < WIDE; x++) {
      const X = LEFT + (x + 0.5) * STEP;
      q.out[x] = X < al || X > ar ? 1 : 0;
      q.h[x] = q.out[x] ? -0.4 : S.height(X, s) + S.wear.camber(X, s);
    }
    q.j = j;
    return q;
  }
  /** Подготовить n рядов страницы k заранее, чтобы её расчёт не дёрнул кадр */
  work(k, n) {
    this.fresh();
    if (this.pages.has(k)) return;
    for (let j = k * ROWS - PAD; j < (k + 1) * ROWS + PAD && n > 0; j++)
      if (this.rows[((j % 256) + 256) % 256].j !== j) {
        this.row(j);
        n--;
      }
  }
  fresh() {
    const of = this.surface.road.sections;
    if (this.of === of) return;
    this.of = of; // другая трасса или другая ветвь
    this.pages.clear();
    for (const q of this.rows) q.j = NaN;
  }
  /** Страница k: полная глубина в каждой клетке и впадина, которой клетка принадлежит */
  page(k) {
    this.fresh();
    let p = this.pages.get(k);
    if (!p) {
      if (this.pages.size > 96) this.pages.clear();
      this.pages.set(k, (p = this.solve(k)));
    }
    return p;
  }
  solve(k) {
    const S = this.surface,
      T = S.road,
      s0 = k * PAGE - PAD * STEP,
      sm = s0 + (LONG * STEP) / 2,
      dry = T.int('KIND', sm) === KIND.DIRT || T.tunnelAt(sm),
      deep = new Float32Array(WIDE * ROWS),
      of = new Uint16Array(WIDE * ROWS),
      top = [0],
      mean = [1];
    if (dry) return { deep, of, top, mean };
    const open = (this.open ??= new Uint8Array(N));
    for (let j = 0, i = 0; j < LONG; j++) {
      const s = s0 + (j + 0.5) * STEP,
        up = S.slope(s) * (s - sm) * GRADE,
        q = this.row(k * ROWS - PAD + j);
      for (let x = 0; x < WIDE; x++, i++) {
        open[i] = q.out[x];
        H[i] = q.h[x] + up;
      }
    }
    fill(open);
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
    const c = j * WIDE + i,
      d = p.deep[c];
    if (d <= 0) return 0;
    const q = p.of[c],
      full = Math.sqrt(Math.min(1, (this.rain * CATCH) / p.mean[q]));
    return Math.max(0, d - (1 - full) * p.top[q]);
  }
  /** Глубина воды под точкой, м: между клетками сглажено */
  depth(x, s) {
    const u = (x - LEFT) / STEP - 0.5,
      i = Math.floor(u);
    if (i < 0 || i >= WIDE - 1) return 0;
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
