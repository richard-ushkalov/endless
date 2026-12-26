// Земля по сторонам, лес и дома вдали.
import * as THREE from 'three';
import { hash } from '../../rng.js';
import { BANDS } from '../path.js';
import { relief, sst, HILL } from '../strip.js';
import { landVS, landFS } from '../shade/land.js';
import { bldVS, bldFS } from '../shade/building.js';
import { treeVS, treeFS, COVER } from '../shade/tree.js';

/** Земля: высоты приходят текстурой */
export function land(W, sh) {
  const m = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sh,
    vertexShader: landVS,
    fragmentShader: landFS,
    side: THREE.DoubleSide,
  });
  for (const g of relief(BANDS.length)) W.add(g, m, 12);
}

export function houses(W, sh) {
  const bg = new THREE.InstancedBufferGeometry(),
    bx = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
  for (const n of ['position', 'normal', 'uv']) bg.setAttribute(n, bx.attributes[n]);
  bg.setIndex(bx.index);
  const mb = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: sh,
    vertexShader: bldVS,
    fragmentShader: bldFS,
  });
  const HT = [15, 26, 26, 27, 48, 48, 63, 74];
  const PER = 4;
  W.pool(
    bg,
    mb,
    46,
    860,
    100,
    (t, k, j) => {
      const h = a => hash(t.seed, 80 + j * 7 + a, k),
        s = (k + h(0) * 0.7) * 46,
        d = t.at(s, 'town');
      const type = t.on(s).type;
      if (type === 'touge' || type === 'field' || type === 'avenue' || (j < 2 && type !== 'hw')) return null;
      if (h(1) > d * (j < 2 ? 0.62 : 0.9) || t.tunnelAt(s) || t.tunnelAt(s + 40) || t.nearBridge(s, 62)) return null;
      const left = j % 2,
        near = j < 2;
      const x = near ? 40 + h(2) * 38 : 95 + h(2) * 190;
      const slab = h(3) < 0.55;
      const H = HT[(h(4) * (near ? 4 : 8)) | 0];
      return [
        left ? -x - 22 : x,
        -1.2,
        s,
        0,
        slab ? 13 : 20 + h(5) * 8,
        H,
        slab ? 44 + h(6) * 60 : 20 + h(5) * 8,
        h(7) * 0.98 + 0.01,
      ];
    },
    0,
    PER,
  );
}

export function forest(W, sh, tex) {
  const tg = new THREE.InstancedBufferGeometry();
  tg.setAttribute(
    'position',
    new THREE.Float32BufferAttribute(
      [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5],
      3,
    ),
  );
  tg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(24), 3));
  tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
  tg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  const mt = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, tTree: { value: tex.tree } },
    vertexShader: treeVS,
    fragmentShader: treeFS,
    side: THREE.DoubleSide,
    ...COVER,
  });
  W.pool(
    tg,
    mt,
    9,
    620,
    70,
    (t, k, j) => {
      const h = a => hash(t.seed, 180 + j * 11 + a, k),
        s = (k + h(0)) * 9,
        type = t.on(s).type;
      if (type === 'avenue' || type === 'bridge' || type === 'field') return null;
      const right = j % 2 === 0,
        row = j >> 1,
        ty = h(3) < 0.62 ? (h(3) < 0.31 ? 0 : 1) : h(3) < 0.8 ? 2 : 3,
        H = 9 + h(4) * 9 + row * 1.6;
      if (type === 'touge') {
        // на склоне лес подступает к самой дороге, но не заходит на соседнюю ветвь
        const x = (right ? t.val('BR', s) : -t.val('BL', s)) + 2.4 + row * 4.4 + h(2) * 4.5,
          X = right ? x : -x;
        if (h(1) > 0.93 || x > t.room(right ? 1 : -1, s) - 1.5) return null;
        return [X, t.ground(X, s) - 0.3, s, 0, H * 0.92, H, ty, h(5)];
      }
      const hd = t.inTunnel(s);
      if (hd > 58) return null;
      const d = Math.max(t.at(s, 'wood'), hd > -22 ? 0.72 : 0);
      if (h(1) > d * 1.05) return null;
      if ((right && t.nearGas(s, 33)) || t.nearBridge(s, 8.5)) return null;
      const ox = t.val('OX', s),
        side = ox > t.val('BL', s) - 40 ? ox + 9.5 : t.val('BL', s) + 27.9;
      const x = 15.5 + row * (hd > -44 ? 8.5 : 5.2) + h(2) * 6,
        X = right ? x : side - x - 18.2;
      const gy = hd > -44 ? HILL(x - 11.4, hd) - 1.2 * sst(0, 9, x - 11.4) * (1 - sst(-44, -20, hd) * 0.75) - 0.35 : 0;
      return [X, gy > 0.2 ? gy : t.ground(X, s) - 0.25, s, 0, H * 0.92, H, ty, h(5)];
    },
    0,
    8,
  );
  // за ближними рядами — сплошная тёмная стена леса
  const lg = new THREE.InstancedBufferGeometry();
  lg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  lg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
  lg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
  lg.setIndex([0, 1, 2, 0, 2, 3]);
  const ml = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, tTree: { value: tex.line } },
    vertexShader: treeVS,
    fragmentShader: treeFS,
    defines: { BACK: 1 },
    side: THREE.DoubleSide,
    ...COVER,
  });
  W.pool(
    lg,
    ml,
    24,
    640,
    80,
    (t, k, j) => {
      const s = k * 24;
      if (!t.plain(s, s, 30)) return null;
      if (Math.min(t.at(s - 12, 'wood'), t.at(s + 12, 'wood')) < 0.5 || t.inTunnel(s) > -66 || t.nearBridge(s, 22))
        return null;
      return [j ? -60.5 : 42, -1.3, s, 0, 24.05, 17.5, ((((k * 24 + j * 23) % 64) + 64) % 64) / 64, 0];
    },
    0,
    2,
  );
}
