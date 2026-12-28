// Дорога целиком: к оси и рядам добавлены туннели, ремонт, путепроводы и камеры. Всё это бывает только на шоссе.
import { hash, lerp, noise1, sat, smooth } from '../rng.js';
import { BLOCK, LAMP_P } from './plan.js';
import { PAGE, Path, ROWS } from './path.js';
import { FORK } from './fork.js';
import { LOT, lotNear, paved, rim } from './lot.js';
import { YardWear } from './yard.js';
import { litter, posts } from './city.js';
import { CELL, plants, trunk } from './grove.js';
import { CELL as COAT, dry, under } from './paint.js';
import { decor } from './decor.js';
import { rainAt, windAt } from './weather.js';

const THICK = 0.3; // м: толщина отбойника
const WORK_P = 3800; // раз в столько метров попадается ремонт, если есть место

/** Износ стартовой площадки: он у всех трасс один */
export const YARD = new YardWear();

export class Road extends Path {
  start(seed, only, way, from) {
    super.start(seed, only, way, from);
    this.memo = {}; // место под номером k спрашивают каждый такт, а считать его долго
    this.tunnels = [];
    this.dug = { s: (from ? from.until + 400 : 1900) + hash(seed, 21) * 900, i: 0 };
  }
  /** Построить заранее всё, что видно на отрезке, по кусочку за раз */
  *jobs(a, b) {
    while (this.last <= Math.max(b, this.on(b).s1 + 1) / PAGE) {
      this.grow();
      yield;
    }
    for (let n = Math.floor(a / PAGE); n <= Math.floor(b / PAGE); n++)
      while (this.page(n).rows <= ROWS) {
        this.land(n, 5);
        yield;
      }
    for (let k = Math.floor(a / 32); k <= Math.floor(b / 32); k++) {
      this.decor(k);
      this.things(k);
      this.posts(k);
      yield;
    }
  }

  once(name, k, make) {
    const m = (this.memo[name] ??= new Map());
    let v = m.get(k);
    if (v === undefined) m.set(k, (v = make()));
    return v;
  }

  // ---------- туннели
  /** Достраивает список туннелей до метра s: они ложатся только на прямые куски шоссе */
  dig(s) {
    const d = this.dug;
    while (d.s < s + 1500) {
      const L = 420 + hash(this.seed, 22, d.i) * 520;
      let a = d.s,
        ok = false;
      for (let j = 0; j < 12 && !ok; j++, a += 170) ok = this.plain(a, a + L, 380);
      if (ok) {
        a -= 170;
        this.tunnels.push([a, a + L]);
        d.s = a + L + 2600 + hash(this.seed, 23, d.i) * 2600;
      } else d.s = a;
      d.i++;
    }
    return this.tunnels;
  }
  tunnelAt(s) {
    for (const t of this.dig(s)) {
      if (s < t[0] - 1) return 0;
      if (s < t[1]) return 1;
    }
    return 0;
  }
  /** Метры внутрь от ближайшего портала, снаружи меньше нуля */
  inTunnel(s) {
    let b = -1e9;
    for (const t of this.dig(s)) {
      if (t[0] - s > 200) break;
      b = Math.max(b, Math.min(s - t[0], t[1] - s));
    }
    return b;
  }
  nextTunnel(s) {
    for (const t of this.dig(s)) if (t[1] > s - 200) return t;
    return null;
  }
  /** Развилка рядом с метром s: { s — где «нос», dx — на сколько левее ось главной дороги, turn — как круто расходятся } */
  parting(s) {
    const c = this.cut;
    if (c && Math.abs(s - c.s) < 1200) return { s: c.s, dx: FORK.off, turn: c.turn };
    const q = this.forkNear(s, 1200);
    return q ? { s: q.nose, dx: 0, turn: q.turn } : null;
  }
  /** Большой мост рядом с метром s — участок целиком */
  deck(s) {
    for (let i = this.section(s - 200); i < this.sections.length && this.sections[i].s0 < s + 1100; i++)
      if (this.sections[i].type === 'bridge') return this.sections[i];
    return null;
  }
  /** Нет туннеля на отрезке */
  clear(a, b) {
    for (const t of this.dig(b)) if (t[0] < b && t[1] > a) return false;
    return true;
  }

  // ---------- камеры
  /** Знак «фотовидеофиксация» */
  camSign(k) {
    return k * 1900 + (hash(this.seed, 52, k) - 0.5) * 760;
  }
  /** Рамка с камерами через 240 м после знака */
  camGate(k) {
    return this.once('cam', k, () => this.gate(k));
  }
  gate(k) {
    const s = this.camSign(k),
      g = Math.floor((s + 240) / LAMP_P) * LAMP_P + 8;
    return s > 200 &&
      this.plain(s, g, 60) &&
      !this.nearBridge(g, 24) &&
      !this.tunnelAt(s) &&
      !this.tunnelAt(g - 30) &&
      !this.tunnelAt(g + 30)
      ? g
      : 0;
  }
  nextCam(s) {
    const k0 = Math.floor((s - 700) / 1900);
    for (let k = k0; k < k0 + 6; k++) {
      const g = this.camGate(k);
      if (g > s) return g;
    }
    return s + 9000;
  }

  // ---------- ремонт: начало, конец, закрытый ряд
  work(k) {
    return this.once('work', k, () => {
      const h = i => hash(this.seed, 91 + i, k),
        L = 190 + h(1) * 110;
      let s = 2900 + k * WORK_P + h(0) * 600;
      for (let i = 0; i < 8; i++, s += 300)
        if (this.plain(s - 300, s + L + 60, 120) && this.clear(s - 420, s + L + 120))
          return [s, s + L, h(2) < 0.7 ? 3 : 0];
      return null;
    });
  }
  nextWork(s) {
    const k0 = Math.max(0, Math.floor((s - 2900) / WORK_P) - 1);
    for (let k = k0; k < k0 + 4; k++) {
      const w = this.work(k);
      if (w && w[1] > s - 60) return w;
    }
    return null;
  }

  // ---------- путепроводы: посередине между мачтами
  over(j) {
    return Math.round((j * 3100 + (hash(this.seed, 61, j) - 0.5) * 1550 - 8) / 16) * 16 + 8;
  }
  bridge(j) {
    return this.once('over', j, () => {
      const s = this.over(j);
      return s > 700 && this.plain(s, s, 150) && this.clear(s - 80, s + 80) ? s : 0;
    });
  }
  nearBridge(s, r) {
    const j = Math.round(s / 3100);
    for (let i = j - 1; i <= j + 1; i++) {
      const b = this.bridge(i);
      if (b && Math.abs(b - s) < r) return b;
    }
    return 0;
  }

  // ---------- стартовая площадка
  inYard(x, s) {
    if (!lotNear(s, 4)) return -1e3;
    const { cafe: c } = LOT,
      house = Math.min(s - c.s0 + 3, c.s1 + 3 - s) > 0 ? c.x + c.deep + 1 : 0;
    return Math.min(x - 10, Math.max(rim(s) + 2.6, house) - x, s - LOT.in[0], LOT.out[1] - s);
  }
  paved(x, s) {
    return lotNear(s, 4) && paved(x, s);
  }
  /** На сколько износ площадки поднимает или опускает асфальт в точке, м */
  swell(x, s) {
    return lotNear(s) && x > LOT.left && paved(x, s) ? YARD.height(x, s) : 0;
  }
  /** Толщина краски под шиной, м; прорези шумовой полосы — со знаком минус */
  paint(x, s) {
    const k = Math.floor(s / COAT);
    return under(
      this.once('paint', k, () => dry(this, k)),
      x,
      s,
    );
  }
  /** Где справа нет фонарей шоссе: выезд со стартовой площадки или мост. { s0, s1 } рядом с метром s или null */
  unlit(s) {
    return s < 1200 ? { s0: LOT.dark[0], s1: LOT.dark[1] } : this.deck(s);
  }

  // ---------- перекрёстки проспекта
  /** Перекрёсток, который попал в клетку номер k по 96 м: { s, q — участок, i — номер в нём } */
  crossCell(k) {
    return this.once('cross', k, () => this.inCell(k, 0));
  }
  /** Квартал, который начинается в клетке номер k. Перед первым перекрёстком тоже есть квартал, у него i = −1 */
  blockCell(k) {
    return this.once('block', k, () => this.inCell(k, -1));
  }
  inCell(k, from) {
    const a = k * BLOCK;
    for (const at of [a, a + BLOCK - 1]) {
      const q = this.on(at);
      if (!q.cross?.length) continue;
      const i = Math.ceil((a - q.cross[0]) / BLOCK),
        s = q.cross[0] + i * BLOCK;
      if (i >= from && i < q.cross.length && s < a + BLOCK) return { s, q, i };
    }
    return null;
  }
  /** Сюда не попасть мимо стен: туннель */
  shut(s) {
    return this.tunnelAt(s) > 0;
  }
  /** Столбы и стволы, о которые можно сложить машину, в клетке номер k по 32 м */
  posts(k) {
    return this.once('posts', k, () => {
      const a = k * 32,
        o = posts(this, a, a + 32);
      for (const e of this.decor(k))
        if (e.solid) o.push({ x: e.x + this.seam(e.s), s: e.s, r: e.solid[0], h: e.solid[1] });
      for (let c = a / CELL; c * CELL < a + 32; c++)
        for (const e of plants(this, c).all) {
          const t = trunk(e);
          if (t) o.push(t);
        }
      // там, где лесная или полевая дорога выходит на шоссе, отбойник начинается торцом
      for (let s = a; s < a + 32; s++)
        for (const side of [-1, 1]) {
          const w = this.wallLess(side, s);
          if (w === this.wallLess(side, s - 1)) continue;
          o.push(
            side > 0
              ? { x: this.sideR(s) + THICK / 2, s, r: 0.16, h: 0.82 }
              : { x: this.sideL(s) - THICK, s, r: 0.3, h: 0.9 },
          );
        }
      return o;
    });
  }
  /** Отбойника с этой стороны нет: там лес или поле */
  wallLess(side, s) {
    return this.deep(side, s) > 0;
  }
  /** Всё, что можно сбить, в клетке номер k по 32 м: { kind, x, y, s, r, h, turn, k, gone } */
  things(k) {
    return this.once('things', k, () => {
      const a = k * 32,
        q = this.on(a),
        o = [];
      if (q.cross?.length)
        for (let i = Math.floor((a - q.cross[0]) / BLOCK) - 1, n = i + 2; i <= n; i++)
          if (i >= -1 && i < q.cross.length) o.push(...litter(q, i).filter(e => e.s >= a && e.s < a + 32));
      for (const e of this.decor(k)) if (e.thing) o.push(e);
      return o;
    });
  }
  /** Просвет в лесу над обрывом, 0…1: оттуда видно город внизу */
  vista(s) {
    return this.val('HILLS', s) * smooth(0.02, 0.2, noise1(s / 48, this.seed + 21));
  }
  /** Обстановка вне города в клетке номер k по 32 м: { kind, x, y, s, a, k, flip }. Без y предмет стоит на земле */
  decor(k) {
    return this.once('decor', k, () => {
      const a = k * 32,
        o = [];
      for (const q of new Set([this.on(a), this.on(a + 31)])) {
        const all = (q.decor ??= decor(this, q));
        for (const e of all)
          if (e.s >= a && e.s < a + 32) {
            e.y ??= this.ground(e.x, e.s);
            o.push(e);
          }
      }
      return o;
    });
  }
  /** Ближайший впереди перекрёсток: { s, q, i } или null. dir = −1 — ближайший позади */
  nextCrossing(s, dir = 1) {
    const q = this.on(s);
    if (!q.cross?.length) return null;
    const t = (s - q.cross[0]) / BLOCK,
      i = dir > 0 ? Math.max(0, Math.ceil(t)) : Math.min(q.cross.length - 1, Math.floor(t));
    return i >= 0 && i < q.cross.length ? { s: q.cross[i], q, i } : null;
  }

  /** Дождь: от мороси до ливня */
  rainAt(s) {
    return rainAt(this, s);
  }
  /** Ветер: { x — вправо, z — назад, gust, side — толчок вбок } */
  windAt(s, t, v, out) {
    return windAt(this, s, t, v, out);
  }
}
