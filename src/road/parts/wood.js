// Живой лес: выращивает по нескольку деревьев каждой породы и расставляет их копии. Вблизи — подробная сетка, дальше —
// та же крона из крупных веток, ещё дальше ночью ничего не видно.
import * as THREE from 'three';
import { atlas, carpet, needles, TILE } from '../../grow/leaf.js';
import { birch, broad, bush, fern, grass, pine, spruce } from '../../grow/tree.js';
import { CELL, KINDS, plants } from '../grove.js';
import { wood, WAKES } from '../shade/wood.js';
import { Q } from '../../draw/quality.js';

const F = v => ({ value: v });
/** Как растёт порода: (зерно, упрощённое ли) → сетка; soft — гнётся от ветра целиком; per — сколько помещается в клетке */
export const GROW = {
  pine: { make: (i, l) => pine(31 + i, l), per: 34 },
  spruce: { make: (i, l) => spruce(41 + i, l), per: 22 },
  sapling: { make: (i, l) => spruce(51 + i, l, true), per: 10, soft: 1 },
  birch: { make: (i, l) => birch(61 + i, l), per: 20 },
  arch: { make: (i, l) => birch(71 + i, l, 1), per: 3 },
  maple: { make: (i, l) => broad(81 + i, l, 'maple', { H: 13.5, crown: 4.6, clear: 0.27, reach: 1 }), per: 8 },
  linden: { make: (i, l) => broad(91 + i, l, 'linden', { H: 15, crown: 4.3, clear: 0.27, reach: 1 }), per: 8 },
  oak: { make: (i, l) => broad(101 + i, l, 'oak', { H: 13, crown: 5, clear: 0.24, dense: 1.15 }), per: 14 },
  rowan: { make: (i, l) => bush(111 + i, l, 'rowan', { H: 2.1 }), per: 10, soft: 1 },
  hazel: { make: (i, l) => bush(121 + i, l, 'linden', { H: 2.3, spread: 1.3 }), per: 14, soft: 1 },
  fern: { make: (i, l) => fern(131 + i, l), per: 24, soft: 1 },
  turf: { make: (i, l) => grass(141 + i, l), per: 90, soft: 1 },
  reed: { make: (i, l) => grass(151 + i, l, { H: 0.95, R: 0.22, count: 34, dry: 0.9 }), per: 30, soft: 1 },
};
/** Уровни: откуда уровень проявляется, где уже в полную силу, где начинает и где кончает исчезать, м */
const LOD = {
  tall: [
    [-2, -1, 14, 17],
    [14, 17, 46, 52],
    [46, 52, 140, 156],
  ],
  low: [
    [-2, -1, 9, 11],
    [9, 11, 42, 50],
  ],
};
const STEP = 4, // через сколько метров списки пересобираются
  AFT = 26, // сколько леса остаётся позади: его видно в зеркалах
  CAST = { tall: 62, low: 34 }, // до скольких метров растения дают тень от фар
  SHY = ['fern', 'turf', 'reed']; // а эти тени не дают вовсе: слишком мелкие

/** Картинки листвы и ковры: рисуются один раз при запуске */
export function foliage(aniso = 8) {
  const [c, n] = atlas(),
    tex = (img, srgb) => {
      const t = new THREE.CanvasTexture(img);
      t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.minFilter = THREE.LinearMipmapLinearFilter;
      t.anisotropy = aniso;
      t.premultiplyAlpha = true;
      return t;
    },
    layers = [
      carpet(
        [
          ['maple', 5],
          ['linden', 4],
          ['oak', 1.5],
          ['birch', 2],
        ],
        1700,
        5,
      ),
      carpet(
        [
          ['birch', 5],
          ['oak', 2.5],
          ['maple', 1],
        ],
        95,
        6,
        { under: needles() },
      ),
    ],
    data = new Uint8Array(TILE * TILE * 4 * 4);
  layers.forEach(([a, b, m], i) => {
    const px = q => q.getContext('2d').getImageData(0, 0, TILE, TILE).data,
      A = px(a),
      B = px(b),
      M = px(m),
      o = TILE * TILE * 4 * i * 2;
    for (let q = 0; q < TILE * TILE * 4; q += 4) {
      data[o + q] = A[q];
      data[o + q + 1] = A[q + 1];
      data[o + q + 2] = A[q + 2];
      data[o + q + 3] = M[q]; // очередь листа
      const e = o + TILE * TILE * 4 + q;
      data[e] = B[q];
      data[e + 1] = B[q + 1];
      data[e + 2] = B[q + 2];
      data[e + 3] = 255;
    }
  });
  const car = new THREE.DataArrayTexture(data, TILE, TILE, 4);
  car.wrapS = car.wrapT = THREE.RepeatWrapping;
  car.minFilter = THREE.LinearMipmapLinearFilter;
  car.magFilter = THREE.LinearFilter;
  car.generateMipmaps = true;
  car.anisotropy = aniso;
  car.needsUpdate = true;
  return { leaf: tex(c, true), leafN: tex(n, false), carpet: car };
}

/** Записать растение в список уровня */
function put(q, e, base, deep) {
  const o = q.n++ * 4,
    A = q.a.array,
    B = q.b.array;
  A[o] = e.x;
  A[o + 1] = e.y;
  A[o + 2] = e.s - base;
  A[o + 3] = e.fall ? 2 + e.fall.dir : deep; // задетое дерево: куда клонится, а на сколько — вместо изгиба
  B[o] = e.size;
  B[o + 1] = e.fall ? e.fall.a : e.lean;
  B[o + 2] = e.r;
  B[o + 3] = e.rot;
}

/** Та же сетка, но со своим списком мест */
function share(g) {
  const o = new THREE.InstancedBufferGeometry();
  for (const k of ['position', 'aN', 'aU', 'aW']) o.setAttribute(k, g.attributes[k]);
  o.setIndex(g.index);
  o.userData.tris = g.userData.tris;
  return o;
}

export class Woods {
  /** from — лес другой дороги: деревья уже выращены, берём их же */
  constructor(W, sh, pic, from) {
    this.wake = Array.from({ length: WAKES }, () => new THREE.Vector4());
    this.base = W.base;
    this.sets = {}; // порода → уровни: { m, a, b, n }
    this.mats = {};
    this.tris = {};
    const own = { tLeaf: F(pic.leaf), tLeafN: F(pic.leafN), uWake: F(this.wake) };
    for (const [size, list] of Object.entries(LOD))
      this.mats[size] = list.map((q, i) =>
        wood(
          sh,
          { ...own, uLod: F(new THREE.Vector4(...q)) },
          size === 'low' ? { SOFT: 1 } : i === 2 ? { DIM: 1 } : {},
        ),
      );
    for (const [name, q] of Object.entries(GROW)) {
      const size = q.soft ? 'low' : 'tall';
      for (let i = 0; i < KINDS[name]; i++)
        this.sets[name + i] = LOD[size].map(([, , , end], lod) => {
          const geo = from ? share(from.sets[name + i][lod].m.geometry) : q.make(i, lod).geo(),
            cap = Math.ceil((q.per * (end + (from ? end : AFT) + STEP)) / CELL) + 4,
            a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4),
            b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
          a.setUsage(THREE.DynamicDrawUsage);
          b.setUsage(THREE.DynamicDrawUsage);
          geo.setAttribute('iA', a);
          geo.setAttribute('iB', b);
          geo.instanceCount = 0;
          this.tris[name + i + ':' + lod] = geo.userData.tris;
          return { m: W.add(geo, this.mats[size][lod], 2), a, b, n: 0, cap, from: LOD[size][lod][0], to: end };
        });
      if (!from && !SHY.includes(name))
        for (let i = 0; i < KINDS[name]; i++) this.shadow(W, sh, own, name + i, size, q.per);
    }
  }
  /** Тень от фар: самая простая сетка породы и свой список мест */
  shadow(W, sh, own, kind, size, per) {
    const end = CAST[size],
      geo = share(this.sets[kind][LOD[size].length - 1].m.geometry),
      cap = Math.ceil((per * (end + STEP * 2)) / CELL) + 4,
      [a, b] = ['iA', 'iB'].map(k => {
        const t = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
        t.setUsage(THREE.DynamicDrawUsage);
        geo.setAttribute(k, t);
        return t;
      });
    geo.instanceCount = 0;
    this.dim ??= {};
    this.dim[size] ??= wood(
      sh,
      { ...own, uLod: F(new THREE.Vector4(-2, -1, end - 4, end)) },
      size === 'low' ? { SOFT: 1, CAST: 1 } : { CAST: 1 },
    );
    const m = new THREE.Mesh(geo, this.dim[size]);
    m.frustumCulled = false;
    W.casters.add(m);
    (this.casts ??= {})[kind] = { m, a, b, n: 0, cap, end };
  }
  reset() {
    this.at = NaN;
  }
  /** На лёгком уровне качества простые сетки начинаются ближе */
  thin() {
    const k = 1 / Math.sqrt(Q.lod);
    if (k === this.k) return;
    this.k = k;
    this.at = NaN;
    const near = size => LOD[size].map(q => q.map(v => (v > 0 ? v * k : v)));
    for (const size in LOD) near(size).forEach((q, i) => this.mats[size][i].uniforms.uLod.value.fromArray(q));
    for (const kind in this.sets) {
      const all = near(GROW[kind.replace(/\d+$/, '')].soft ? 'low' : 'tall');
      this.sets[kind].forEach((q, i) => Object.assign(q, { from: all[i][0], to: all[i][3] }));
    }
    this.simple = undefined;
  }
  /** Разложить растения по уровням вокруг метра s. x — где машина поперёк дороги */
  update(t, s, x, base) {
    this.thin();
    if (Math.abs(s - this.at) < STEP && Math.abs(x - this.x) < STEP && base === this.b) return;
    this.x = x;
    this.at = s;
    this.b = base;
    for (const k in this.sets) for (const q of this.sets[k]) q.n = 0;
    for (const k in this.casts) this.casts[k].n = 0;
    const back = Math.abs(x) < 20 ? AFT : 172; // на боковую дорогу смотрим сбоку: лес нужен в обе стороны
    for (let k = Math.floor((s - back) / CELL); k <= Math.floor((s + 172) / CELL); k++)
      for (const e of plants(t, k).all) {
        const ds = e.s - s;
        if (ds < -AFT && Math.abs(x) < 20) continue;
        const d = Math.hypot(ds, e.x - x),
          L = this.sets[e.kind],
          c = this.casts?.[e.kind];
        if (c && ds > -1 && d < c.end + STEP && c.n < c.cap) put(c, e, base, 0);
        for (let i = 0; i < L.length; i++) {
          const q = L[i];
          // подробная сетка — только у ближних рядов; тем, кто в глубине, хватает второй. Во второй записаны все, и
          // ближние тоже: в зеркалах и в отражении на дороге её рисуют вместо первой, а в самом кадре шейдер их прячет
          if (d > q.to + STEP || (d < q.from - STEP && i !== 1) || (i === 0 && e.far) || q.n >= q.cap) continue;
          put(q, e, base, e.far && i === 1 ? 1 : 0);
        }
      }
    for (const q of [...Object.values(this.sets).flat(), ...Object.values(this.casts ?? {})]) {
      q.m.geometry.instanceCount = q.n;
      q.m.visible = q.n > 0;
      q.a.needsUpdate = q.b.needsUpdate = true;
    }
  }
  /** В зеркалах и в отражении подробная сетка не нужна: вторая стоит с самого начала */
  plain(on) {
    if (on === this.simple) return;
    this.simple = on;
    for (const k in this.sets) this.sets[k][0].m.layers.set(on ? 9 : 0);
    for (const size in LOD) {
      const u = this.mats[size][1].uniforms.uLod.value,
        q = LOD[size][1];
      u.x = on ? -2 : q[0] * this.k;
      u.y = on ? -1 : q[1] * this.k;
    }
  }
}
