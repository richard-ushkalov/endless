// Рекорд и настройки. localStorage может быть закрыт — тогда просто живём до перезагрузки.
const K = 'shashki.v1';
const HOME = 34034;
export class Store {
  constructor() {
    let d = {};
    try {
      d = JSON.parse(localStorage.getItem(K) || '{}') || {};
    } catch {
      d = {};
    }
    this.d = { runs: 0, best: null, seed: HOME, ...d };
    const h = decodeURIComponent(((typeof location === 'object' && location.hash) || '').slice(1));
    const s = textToSeed(h);
    if (s !== null) this.d.seed = s;
  }
  get best() {
    return this.d.best;
  }
  get seed() {
    return this.d.seed;
  }
  set seed(v) {
    this.d.seed = v;
    this.put();
  }
  save(b) {
    this.d.best = b;
    this.put();
  }
  /** Деньги, ₽: на них на площадке будут покупаться машины */
  get cash() {
    return this.d.cash || 0;
  }
  earn(n) {
    this.set('cash', this.cash + n);
  }
  count() {
    this.d.runs++;
    this.put();
  }
  set(k, v) {
    this.d[k] = v;
    this.put();
  }
  put() {
    try {
      localStorage.setItem(K, JSON.stringify(this.d));
    } catch {
      /* приватный режим */
    }
  }
}
const A = 'АВЕКМНОРСТУХ';
export const HOME_SEED = HOME;
export const textToSeed = t => {
  const m = /^([АВЕКМНОРСТУХ])(\d{3})([АВЕКМНОРСТУХ])([АВЕКМНОРСТУХ])$/i.exec(t || '');
  if (!m) return null;
  const i = c => A.indexOf(c.toUpperCase());
  return i(m[1]) + 12 * (+m[2] + 1000 * (i(m[3]) + 12 * i(m[4])));
};
export const SEEDS = 12 * 1000 * 12 * 12;
