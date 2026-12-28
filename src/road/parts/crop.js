// Поле ржи вокруг дороги. Пучки стоят на сетке мира, а не дороги: построилась новая дорога — рожь осталась на своих местах.
// Расставлены только те, что видно: полоса вдоль обеих кромок и круг около своей машины. За ними стебли закрывают всё.
import * as THREE from 'three';
import { hash, noise1, sat } from '../../rng.js';
import { CLUMP, ear, rye } from '../../grow/rye.js';
import { crop, SPAN } from '../shade/crop.js';
import { hop } from '../hop.js';

const F = v => ({ value: v }),
  TILE = 4, // м: клетка, которую считаем за раз
  SIDE = TILE / CLUMP, // пучков в её стороне
  COUNT = SIDE * SIDE,
  NEAR = 13, // м вокруг машины, где рожь стоит целиком
  FORE = 95, // полоса у кромок: впереди и позади
  AFT = 20,
  WALL = 2.7, // и насколько она глубока
  FIELDS = 12, // чисел на пучок в списке
  STEP = 0.6, // через сколько метров списки пересобираются. На него же раньше начинается подробный уровень
  LOD = [3.6 + STEP + CLUMP, 8.8 + STEP + CLUMP], // до скольких метров идёт первый и второй уровень
  CAP = [420, 1500, 3400, 5200],
  mod = (a, n) => ((a % n) + n) % n,
  at = { x: 0, z: 0 };

export class Crop {
  constructor(W, sh) {
    this.base = W.base;
    this.nose = F(new THREE.Vector4());
    this.half = F(new THREE.Vector4(2.4, 0.9, 0, 0));
    this.deep = sh.uDeep;
    const own = { tEar: F(ear()), uWake: F(W.woods.wake), uNose: this.nose, uHalf: this.half },
      mats = [crop(sh, own), crop(sh, own, { PLAIN: 1 })];
    // три уровня для глаза и один самый простой для зеркал и луж
    this.sets = [0, 1, 2, 2].map((level, i) => {
      const g = rye(level),
        data = new Float32Array(CAP[i] * FIELDS),
        b = new THREE.InstancedInterleavedBuffer(data, FIELDS);
      b.setUsage(THREE.DynamicDrawUsage);
      ['iA', 'iB', 'iC'].forEach((k, j) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(b, 4, j * 4)));
      g.instanceCount = 0;
      const m = W.add(g, mats[i === 3 ? 1 : 0], 2);
      m.visible = false;
      return { m, b, data, n: 0 };
    });
    this.tiles = new Map();
    this.land = new Map(); // высота земли в мире: она не меняется от того, какой дорогой мы её меряем
    this.want = [];
    this.reset();
  }
  reset() {
    this.tiles.clear();
    this.land.clear();
    this.at = this.built = null;
    this.of = null;
    this.all = true; // первый раз — всё сразу
  }
  /** Для зеркал и отражения в лужах — самые простые стебли */
  plain(on) {
    this.sets.forEach((q, i) => (q.m.visible = q.n > 0 && on === i > 2));
  }
  /** Где своя машина: стебли гнутся о её бампер */
  touch(G) {
    const c = G.car,
      T = G.kit.track,
      { x, z } = G.kit.shared.uBeam.value,
      s = c.s - z,
      up = c.R.elements[4] > 0.7,
      deep = side => (T.rye(side, s) > 0.1 ? (side > 0 ? x - T.val('BR', s) : T.val('BL', s) - x) - 0.2 : -60);
    this.deep.value.set(deep(-1), deep(1));
    this.nose.value.set(c.x, c.p.y - c.c.h, c.psi, sat((c.vx - 1.5) / 7));
    this.half.value.set(c.c.L / 2, c.c.W / 2, up ? sat((c.vx + 0.4) / 0.4) : 0, up ? 1 : 0);
  }

  update(T, s, x, base, face) {
    // своей дороги больше нет: рожь та же, но записана относительно новой
    if (T.sections !== this.of) {
      this.of = T.sections;
      this.tiles.clear();
      this.at = this.built = null;
    }
    const moved = p => !p || Math.abs(p.s - s) > p.r || Math.abs(p.x - x) > p.r || p.face !== face;
    if (moved(this.at)) {
      this.at = { s, x, r: 1, face };
      this.pick(T, s, x, face);
    }
    let left = this.all ? 1e9 : 10,
      fresh = false;
    while (this.next < this.want.length && left > 0) {
      const w = this.want[this.next++];
      if (this.tiles.has(w.k)) continue;
      const known = this.land.has(w.k);
      this.tiles.set(w.k, this.tile(T, w));
      fresh = true;
      if (!known) left--;
    }
    this.all = false;
    if (!this.want.length) {
      if (this.on) for (const q of this.sets) ((q.n = 0), (q.m.visible = false));
      this.on = false;
      return;
    }
    if (fresh || moved(this.built) || base !== this.b) {
      this.built = { s, x, r: STEP, face };
      this.b = base;
      this.on = true;
      this.sort(s, x, base, face);
    }
  }
  /** Какие клетки нужны: ближние вперёд */
  pick(T, s, x, face) {
    const want = new Map(),
      add = (X, Z, near) => {
        const i = Math.floor(X / TILE),
          j = Math.floor(Z / TILE),
          k = i * 262144 + j;
        if (!want.has(k)) want.set(k, { k, i, j, near });
      };
    if (T.rye(-1, s) + T.rye(1, s) > 0.02 || T.rye(1, s + 30 * face) + T.rye(-1, s + 30 * face) > 0.02) {
      T.spot(x, s, at);
      const { x: X, z: Z } = at,
        n = Math.ceil(NEAR / TILE);
      for (let r = 0; r <= n; r++)
        for (let i = -r; i <= r; i++)
          for (let j = -r; j <= r; j++)
            if (Math.max(Math.abs(i), Math.abs(j)) === r) add(X + i * TILE, Z + j * TILE, s);
    }
    const [a, b] = face > 0 ? [AFT, FORE] : [FORE, AFT];
    for (let d = 0; d < FORE; d += 2)
      for (const q of d ? [d, -d] : [0]) {
        if (q < -a || q > b) continue;
        for (const side of [-1, 1]) {
          if (T.rye(side, s + q) < 0.02) continue;
          const e = side > 0 ? T.val('BR', s + q) : T.val('BL', s + q);
          for (const w of [0.3, 2.3]) {
            T.spot(e + side * w, s + q, at);
            add(at.x, at.z, s + q);
          }
        }
      }
    this.want = [...want.values()];
    this.next = 0;
    if (this.tiles.size > 700) for (const k of this.tiles.keys()) if (!want.has(k)) this.tiles.delete(k);
    if (this.land.size > 900) for (const k of this.land.keys()) if (!want.has(k)) this.land.delete(k);
  }
  /** Клетка: пучки с местом на дороге. Дорога в пределах клетки — дуга, поэтому точку ищем один раз */
  tile(T, { k, i, j, near }) {
    const X = (i + 0.5) * TILE,
      Z = (j + 0.5) * TILE,
      p = hop({ val: n => (n === 'X' ? X : n === 'Z' ? Z : 0) }, 0, 0, T, near),
      h = T.val('H', p.s),
      K = T.curv(p.s),
      ch = Math.cos(h),
      sh = Math.sin(h),
      data = new Float32Array(COUNT * FIELDS),
      known = this.land.get(k),
      land = known ?? new Float32Array(COUNT).fill(NaN);
    if (!known) this.land.set(k, land);
    let n = 0;
    for (let q = 0; q < COUNT; q++) {
      const u = q % SIDE,
        v = (q / SIDE) | 0,
        r = c => hash(i * SIDE + u, j * SIDE + v, 8100 + c),
        dx = (u + 0.5) * CLUMP - TILE / 2 + (r(0) - 0.5) * 0.3,
        dz = (v + 0.5) * CLUMP - TILE / 2 + (r(1) - 0.5) * 0.3,
        b = (dx * sh - dz * ch) / Math.max(0.3, 1 - K * p.x),
        s = p.s + b,
        x = p.x + dx * ch + dz * sh - (K * b * b) / 2,
        side = x > 0 ? 1 : -1,
        dense = T.rye(side, s);
      if (dense < 0.02 || r(2) > dense * 1.1) continue;
      const wx = X + dx,
        wz = Z + dz,
        ragged = 0.34 + 0.22 * noise1(wx / 1.7 + noise1(wz / 2.3, 77) * 2, 78),
        e = (side > 0 ? x - T.val('BR', s) : T.val('BL', s) - x) - ragged;
      if (e < 0 || (e < 0.5 && r(3) > 0.45 + e)) continue;
      if (land[q] !== land[q]) land[q] = T.ground(x, s) + T.val('Y', s);
      const o = n++ * FIELDS,
        turn = r(4) * 6.283;
      data[o] = x;
      data[o + 1] = land[q] - T.val('Y', s) - 0.03;
      data[o + 2] = b; // от середины клетки: до километров точности Float32 не хватит
      data[o + 3] = r(5);
      data[o + 4] = turn + h;
      data[o + 5] = 0.93 + 0.14 * r(6);
      data[o + 6] = e;
      data[o + 7] = side;
      data[o + 8] = mod(wx, SPAN);
      data[o + 9] = mod(wz, SPAN);
      data[o + 10] = h;
    }
    return { s: p.s, x: p.x, n, data };
  }
  /** Разложить пучки по уровням */
  sort(s, x, base, face) {
    const S = this.sets;
    for (const q of S) q.n = 0;
    const put = (i, D, o, w) => {
      const q = S[i];
      if (q.n >= CAP[i]) return;
      const a = q.n++ * FIELDS;
      for (let c = 0; c < FIELDS; c++) q.data[a + c] = D[o + c];
      q.data[a + 2] = w;
    };
    for (const { k } of this.want) {
      const t = this.tiles.get(k);
      if (!t || !t.n) continue;
      const D = t.data;
      for (let n = 0; n < t.n; n++) {
        const o = n * FIELDS,
          ds = t.s - s + D[o + 2],
          d = Math.hypot(ds, D[o] - x);
        if (d > NEAR && (D[o + 6] > WALL || d > FORE + 2)) continue;
        const w = t.s - base + D[o + 2];
        put(3, D, o, w);
        if (ds * face > -7) put(d < LOD[0] ? 0 : d < LOD[1] ? 1 : 2, D, o, w);
      }
    }
    S.forEach((q, i) => {
      q.m.geometry.instanceCount = q.n;
      q.m.visible = q.n > 0 && i < 3;
      q.b.clearUpdateRanges();
      q.b.addUpdateRange(0, q.n * FIELDS);
      q.b.needsUpdate = true;
    });
  }
}
