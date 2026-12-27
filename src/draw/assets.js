// Распаковка моделей: gzip -> общий буфер -> BufferGeometry с атрибутами position/normal/uv/ids(mat,part,ao).
import * as THREE from 'three';
import { expand } from './pack.js';

export const MAT = {
  PAINT: 0,
  GLASS: 1,
  BLACK: 2,
  CHROME: 3,
  HEAD: 4,
  TAIL: 5,
  AMBER: 6,
  PLATE: 7,
  TIRE: 8,
  RIM: 9,
  INNER: 10,
  UNDER: 11,
  RETRO: 12,
  DISC: 13,
  SKIN: 14,
  STOP3: 15,
  CARGO: 16,
  LITWIN: 17,
};
export const PART = {
  BODY: 0,
  HOOD: 1,
  TRUNK: 2,
  FBUMP: 3,
  RBUMP: 4,
  MIRL: 5,
  MIRR: 6,
  WFL: 7,
  WFR: 8,
  WRL: 9,
  WRR: 10,
  CABIN: 11,
  LAMPF: 12,
  LAMPR: 13,
  BAG: 14,
  ENG: 15,
  ARMS: 16,
  DOOR: 17,
  LAMPF2: 21,
  LAMPR2: 22,
  REAR: 25,
};

export async function loadModels() {
  const manifest = JSON.parse(document.getElementById('manifest').textContent);
  const box = document.getElementById('models');
  const bin = Uint8Array.from(atob(box.textContent.trim()), c => c.charCodeAt(0));
  box.remove(); // текст в десять мегабайт больше не нужен
  const buf = await new Response(new Blob([bin]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
  const out = {};
  for (const [name, j] of Object.entries(manifest)) {
    out[name] = { meta: j.meta };
    for (const m of j.meshes) {
      expand(buf, m);
      out[name][m.name === name ? 'geo' : m.name.replace(name + '_', '')] = m.skin ? skinned(buf, m) : decode(buf, m);
    }
    if (out[name].lod && !/truck|bus/.test(name))
      out[name].meta.ws = Math.max(...['geo', 'lod', 'far'].map(k => glassEdges(out[name][k])));
    if (out[name].lod) Object.assign(out[name].meta, lampSpot(out[name].lod));
    if (out[name].far) out[name].tiny = clump(out[name].far, 0.17);
    if (out[name].geo) {
      const g = out[name].geo,
        P = g.attributes.position,
        I = g.attributes.ids,
        q = [0, 0, 0, 0, 0];
      for (let i = 0; i < P.count; i++)
        if (P.getZ(i) > 0.5) {
          const m = I.getX(i);
          if (m === MAT.PLATE) {
            q[0] += P.getY(i);
            q[1]++;
          } else if (m === MAT.TAIL) {
            q[2] += Math.abs(P.getX(i));
            q[3] += P.getY(i);
            q[4]++;
          }
        }
      Object.assign(out[name].meta, {
        plateY: q[1] ? q[0] / q[1] : -9,
        tailX: q[4] ? q[2] / q[4] : 9,
        tailY: q[4] ? q[3] / q[4] : -9,
      });
    } // где номер и фонари: от них свет на кузов
  }
  out.hero.nose = subset(out.hero.geo, (P, I, a, b, c) => {
    const p = I.getY(a);
    if (p === PART.MIRL || p === PART.MIRR || p === PART.HOOD) return true;
    if (p === PART.FBUMP || p === PART.CABIN || (p >= PART.WFL && p <= PART.WRR) || p >= 26) return false;
    return Math.min(P.getZ(a), P.getZ(b), P.getZ(c)) < -0.62 && Math.max(P.getY(a), P.getY(b), P.getY(c)) > 0.55;
  }); // то, что от своей машины видно из-за руля
  // то же у мятой: вся машина, но без моторного щита. Из кресла его закрывает торпедо, а он торчал серой полкой под стеклом
  out.hero.torn = subset(
    out.hero.geo,
    (P, I, a, b, c) => I.getY(a) !== PART.ENG || Math.min(P.getZ(a), P.getZ(b), P.getZ(c)) < -1.2,
  );
  out.cockpit.mask = subset(out.cockpit.geo, (P, I, a, b, c) => area(P, a, b, c) > 9e-5);
  return out;
}
/** Где стоят фары: сколько от оси и от земли. По ним ложатся блики на соседях и лучи в дожде */
function lampSpot(g) {
  const P = g.attributes.position,
    I = g.attributes.ids;
  let x = 0,
    y = 0,
    n = 0;
  for (let i = 0; i < P.count; i++)
    if (I.getX(i) === MAT.HEAD && P.getZ(i) < 0) {
      x += Math.abs(P.getX(i));
      y += P.getY(i);
      n++;
    }
  return n ? { lampX: x / n, lampY: y / n } : {};
}
/** Та же сетка, но только нужные треугольники: атрибуты общие, свой лишь индекс */
function subset(g, want) {
  const P = g.attributes.position,
    D = g.attributes.ids,
    I = g.index.array,
    r = new THREE.BufferGeometry(),
    idx = [],
    start = [];
  for (const q of g.groups) {
    start.push(idx.length);
    for (let i = q.start; i < q.start + q.count; i += 3)
      if (want(P, D, I[i], I[i + 1], I[i + 2])) idx.push(I[i], I[i + 1], I[i + 2]);
  }
  for (const k in g.attributes) r.setAttribute(k, g.attributes[k]);
  r.setIndex(new THREE.BufferAttribute(new I.constructor(idx), 1));
  g.groups.forEach((q, i) => r.addGroup(start[i], (start[i + 1] ?? idx.length) - start[i], q.materialIndex));
  r.boundingSphere = g.boundingSphere;
  r.userData = g.userData;
  return r;
}
const FINE = new Set([MAT.HEAD, MAT.TAIL, MAT.AMBER, MAT.PLATE, MAT.STOP3]);
/** Машина в два десятка пикселей: соседние точки сетки слипаются в одну, если они ближе cell метров. Огни держатся
 *  мельче, их видно дальше всего. Атрибуты те же, что у модели g, свой только индекс */
function clump(g, cell) {
  const P = g.attributes.position,
    D = g.attributes.ids,
    I = g.index.array,
    head = new Map(),
    to = new Uint32Array(P.count);
  for (let i = 0; i < P.count; i++) {
    const mat = D.getX(i),
      part = D.getY(i),
      s = FINE.has(mat) ? cell / 2.4 : cell,
      wheel = part >= PART.WFL && part <= PART.WRR ? part : 0,
      key = [mat, wheel, Math.round(P.getX(i) / s), Math.round(P.getY(i) / s), Math.round(P.getZ(i) / s)].join();
    if (!head.has(key)) head.set(key, i);
    to[i] = head.get(key);
  }
  const r = new THREE.BufferGeometry(),
    idx = [],
    seen = new Set();
  for (const q of g.groups) {
    const start = idx.length;
    if (q.materialIndex < 2)
      for (let i = q.start; i < q.start + q.count; i += 3) {
        const a = to[I[i]],
          b = to[I[i + 1]],
          c = to[I[i + 2]],
          key = [a, b, c].sort((x, y) => x - y).join();
        if (a === b || b === c || a === c || seen.has(key)) continue;
        seen.add(key);
        idx.push(a, b, c);
      }
    r.addGroup(start, idx.length - start, q.materialIndex);
  }
  for (const k in g.attributes) r.setAttribute(k, g.attributes[k]);
  r.setIndex(new THREE.BufferAttribute(new I.constructor(idx), 1));
  r.boundingSphere = g.boundingSphere;
  r.userData = g.userData;
  return r;
}
const A = new THREE.Vector3(),
  B = new THREE.Vector3(),
  C = new THREE.Vector3();
const area = (P, a, b, c) => {
  A.fromBufferAttribute(P, a);
  B.fromBufferAttribute(P, b).sub(A);
  C.fromBufferAttribute(P, c).sub(A);
  return B.cross(C).length() / 2;
};

const LAMPS = new Set([PART.LAMPF, PART.LAMPR, PART.LAMPF2, PART.LAMPR2]);
/* Стёкла: uv.x — расстояние до края, uv.y — код (0 лобовое, 2 заднее, 4 боковое, 6 колпак фары) + высота по стеклу.
   По ним шейдер рисует кайму, нити обогрева и осколки у рамы. */
function glassEdges(g) {
  const gr = g.groups[1];
  if (!gr) return 0;
  const P = g.attributes.position.array,
    N = g.attributes.normal.array,
    U = g.attributes.uv.array,
    I = g.index.array,
    D = g.attributes.ids.array,
    a0 = gr.start,
    a1 = gr.start + gr.count,
    ids = new Map(),
    rep = new Map(),
    up = new Map();
  const W = i => {
    let k = rep.get(i);
    if (k === undefined) {
      const s =
        Math.round(P[i * 3] * 2e3) + '_' + Math.round(P[i * 3 + 1] * 2e3) + '_' + Math.round(P[i * 3 + 2] * 2e3);
      k = ids.get(s);
      if (k === undefined) {
        ids.set(s, (k = i));
        up.set(k, k);
      }
      rep.set(i, k);
    }
    return k;
  };
  const root = k => {
      while (up.get(k) !== k) {
        up.set(k, up.get(up.get(k)));
        k = up.get(k);
      }
      return k;
    },
    E = new Map();
  for (let t = a0; t < a1; t += 3) {
    const v = [W(I[t]), W(I[t + 1]), W(I[t + 2])];
    for (let j = 0; j < 3; j++) {
      const a = v[j],
        b = v[(j + 1) % 3];
      if (a === b) continue;
      const k = Math.min(a, b) * 1e6 + Math.max(a, b);
      E.set(k, (E.get(k) || 0) + 1);
      const x = root(a),
        y = root(b);
      if (x !== y) up.set(x, y);
    }
  }
  const C = new Map(),
    of = k => {
      const r = root(k);
      let c = C.get(r);
      if (!c) C.set(r, (c = { v: [], e: [], nx: 0, z: 0, y0: 1e9, z0: 0, lamp: LAMPS.has(D[k * 4 + 1]) }));
      return c;
    };
  for (const [i, k] of rep) {
    const c = of(k);
    c.v.push(i);
    c.nx += Math.abs(N[i * 3]);
    c.z += P[i * 3 + 2];
    if (Math.abs(P[i * 3]) < 0.12 && P[i * 3 + 1] < c.y0) {
      c.y0 = P[i * 3 + 1];
      c.z0 = P[i * 3 + 2];
    }
  }
  for (const [k, n] of E)
    if (n === 1) {
      const a = Math.floor(k / 1e6),
        b = k % 1e6;
      of(a).e.push(
        P[a * 3],
        P[a * 3 + 1],
        P[a * 3 + 2],
        P[b * 3] - P[a * 3],
        P[b * 3 + 1] - P[a * 3 + 1],
        P[b * 3 + 2] - P[a * 3 + 2],
      );
    }
  let ws = 0;
  for (const c of C.values()) {
    const code = c.lamp ? 6 : c.nx / c.v.length > 0.6 ? 4 : c.z / c.v.length < 0.3 ? 0 : 2,
      e = c.e;
    for (const i of c.v) {
      const x = P[i * 3],
        y = P[i * 3 + 1],
        z = P[i * 3 + 2];
      let m = 1;
      for (let j = 0; j < e.length; j += 6) {
        const dx = x - e[j],
          dy = y - e[j + 1],
          dz = z - e[j + 2],
          ex = e[j + 3],
          ey = e[j + 4],
          ez = e[j + 5],
          t = Math.min(1, Math.max(0, (dx * ex + dy * ey + dz * ez) / (ex * ex + ey * ey + ez * ez + 1e-12))),
          q = (dx - ex * t) ** 2 + (dy - ey * t) ** 2 + (dz - ez * t) ** 2;
        if (q < m) m = q;
      }
      const w = code > 2 ? 0 : Math.min(1.9, Math.hypot(y - c.y0, z - c.z0));
      U[i * 2] = Math.sqrt(m);
      U[i * 2 + 1] = code + w;
      if (code === 0) ws = Math.max(ws, w);
    }
  }
  return ws;
}

function decode(buf, m) {
  const n = m.v,
    at = k => m.base + m.off[k];
  const p = new Int16Array(buf, at('pos'), n * 3),
    u = new Uint16Array(buf, at('uv'), n * 2);
  const idx = m.wide ? new Uint32Array(buf, at('idx'), m.i) : new Uint16Array(buf, at('idx'), m.i);
  const q = new Int8Array(buf, at('nrm'), n * 3),
    id = new Uint8Array(buf, at('ids'), n * 3);
  const pos = new Float32Array(n * 3),
    nrm = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    ids = new Uint8Array(n * 4);
  for (let i = 0; i < n * 3; i++) {
    pos[i] = (p[i] / 32767) * m.scale;
    nrm[i] = q[i] / 127;
  }
  for (let i = 0; i < n; i++) {
    uv[i * 2] = m.uv0[0] + (u[i * 2] / 65535) * m.uvs[0];
    uv[i * 2 + 1] = m.uv0[1] + (u[i * 2 + 1] / 65535) * m.uvs[1];
    ids[i * 4] = id[i * 3];
    ids[i * 4 + 1] = id[i * 3 + 1] & 127;
    ids[i * 4 + 2] = id[i * 3 + 2];
    ids[i * 4 + 3] = id[i * 3 + 1] >> 7;
  }
  // три группы одного индекса: непрозрачное, стекло и внутренности, которые видны только у открытой или разбитой машины
  const op = [],
    gl = [],
    inside = [],
    car = !/^glass|cockpit|piece/.test(m.name);
  for (let i = 0; i < m.i; i += 3) {
    const a = idx[i] * 4;
    (car && ids[a + 3] ? inside : car && ids[a] === MAT.GLASS ? gl : op).push(idx[i], idx[i + 1], idx[i + 2]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setAttribute('ids', new THREE.BufferAttribute(ids, 4));
  g.setIndex(new THREE.BufferAttribute(new (n > 65535 ? Uint32Array : Uint16Array)(op.concat(gl, inside)), 1));
  g.addGroup(0, op.length, 0);
  if (gl.length) g.addGroup(op.length, gl.length, 1);
  if (inside.length) g.addGroup(op.length + gl.length, inside.length, 2);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e4);
  g.userData = { min: m.min, max: m.max };
  return g;
}

/** Рука и люди: к координатам и развёртке добавлены краски и четыре кости с весами */
function skinned(buf, m) {
  const n = m.v,
    at = k => m.base + m.off[k],
    P = new Int16Array(buf, at('pos'), n * 3),
    Q = new Int8Array(buf, at('nrm'), n * 3),
    U = new Uint16Array(buf, at('uv'), n * 2),
    nrm = new Float32Array(n * 3),
    pos = new Float32Array(n * 3),
    uv = new Float32Array(n * 2),
    g = new THREE.BufferGeometry(),
    put = (k, a, size, norm) => g.setAttribute(k, new THREE.BufferAttribute(a, size, norm));
  for (let i = 0; i < n * 3; i++) {
    pos[i] = (P[i] / 32767) * m.scale;
    nrm[i] = Q[i] / 127;
  }
  for (let i = 0; i < n * 2; i++) uv[i] = m.uv0[i & 1] + (U[i] / 65535) * m.uvs[i & 1];
  put('position', pos, 3);
  put('normal', nrm, 3);
  put('uv', uv, 2);
  put('tone', new Uint8Array(buf, at('tone'), n * 4), 4, true);
  put('si', new Uint8Array(buf, at('si'), n * 4), 4);
  put('sw', new Uint8Array(buf, at('sw'), n * 4), 4, true);
  if (m.off.mat !== undefined) put('mat', new Uint8Array(buf, at('mat'), n), 1);
  g.setIndex(new THREE.BufferAttribute(new Uint16Array(buf, at('idx'), m.i), 1));
  return g;
}
