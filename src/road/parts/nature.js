// Земля по сторонам, лес и дома вдали.
import * as THREE from 'three';
import { hash } from '../../rng.js';
import { SIDE } from '../plan.js';
import { LOT, isle, lotNear, rim } from '../lot.js';
import { BANDS } from '../path.js';
import { relief, sst, HILL } from '../strip.js';
import { landVS, landFS } from '../shade/land.js';
import { bldVS, bldFS } from '../shade/building.js';
import { plants } from '../shade/tree.js';
import { card, cross, pick } from '../../draw/flora.js';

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
      if (
        type === 'knot' ||
        type === 'touge' ||
        type === 'field' ||
        type === 'avenue' ||
        type === 'bridge' ||
        (j < 2 && type !== 'hw')
      )
        return null;
      if (h(1) > d * (j < 2 ? 0.62 : 0.9) || t.tunnelAt(s) || t.tunnelAt(s + 40) || t.nearBridge(s, 62)) return null;
      const left = j % 2,
        near = j < 2;
      if (t.avoid?.(j % 2 ? -110 : 110, s, 150)) return null;
      const x = near ? 40 + h(2) * 38 + (!left && t.yard(s, 40) ? 38 : 0) : 95 + h(2) * 190;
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

/** Кто где растёт: доли пород */
const TALL = {
    hw: [
      ['fir', 0.3],
      ['fir2', 0.26],
      ['pine', 0.18],
      ['birch', 0.14],
      ['bare', 0.08],
      ['gold', 0.04],
    ],
    touge: [
      ['fir2', 0.34],
      ['maple', 0.19],
      ['gold', 0.16],
      ['oak', 0.12],
      ['pine', 0.1],
      ['bare', 0.09],
    ],
  },
  LOW = {
    hw: [
      ['turf', 0.56],
      ['reed', 0.16],
      ['bush', 0.13],
      ['hogweed', 0.1],
      ['rowan', 0.05],
    ],
    touge: [
      ['fern', 0.32],
      ['turf', 0.27],
      ['bush', 0.16],
      ['rowan', 0.15],
      ['reed', 0.1],
    ],
  };

export function forest(W, sh, tex) {
  const mt = plants(sh, tex.pic),
    mf = plants(sh, tex.pic, { FAR: 1 });
  /** Край полотна со стороны side, за которым начинается земля */
  const brim = (t, side, s) => (side > 0 ? t.val('BR', s) : -t.val('BL', s)),
    grow = (gap, ahead, aft, fn, layer, per) => {
      // у шоссе вблизи стоят настоящие деревья, карточки начинаются там, где те кончаются
      W.near(
        W.pool(
          cross(),
          mt,
          gap,
          ahead,
          aft,
          (t, k, j) => t.on((k + 0.5) * gap).type !== 'hw' && fn(t, k, j),
          layer,
          per,
        ),
      );
      if (gap > 5)
        W.near(
          W.pool(
            cross(),
            mf,
            gap,
            ahead,
            aft,
            (t, k, j) => t.on((k + 0.5) * gap).type === 'hw' && fn(t, k, j),
            layer,
            per,
          ),
        );
    };
  grow(
    9,
    620,
    70,
    (t, k, j) => {
      const h = a => hash(t.seed, 180 + j * 11 + a, k),
        s = (k + h(0)) * 9,
        type = t.on(s).type;
      if (type === 'avenue' || type === 'bridge' || type === 'field' || type === 'grove' || type === 'alley')
        return null;
      const right = j % 2 === 0,
        side = right ? 1 : -1,
        row = j >> 1,
        o = pick(TALL[type === 'touge' ? 'touge' : 'hw'], h(3)),
        z = 0.74 + h(4) * 0.5 + row * 0.05;
      if (type === 'touge') {
        // на склоне лес подступает к самой дороге, но не заходит на соседнюю ветвь
        const x = brim(t, side, s) + 2.6 + row * 4.4 + h(2) * 4.5;
        if (h(1) > 0.93 || x > t.room(side, s) - 1.5) return null;
        if (t.int(right ? 'TR' : 'TL', s) === SIDE.VALLEY && h(7) < t.vista(s) * 1.1) return null;
        return [side * x, t.ground(side * x, s) - 0.25, s, o.i, o.w * z, o.h * z, h(6), h(5)];
      }
      const hd = t.inTunnel(s);
      if (hd > 58) return null;
      const d = Math.max(t.at(s, 'wood'), hd > -22 ? 0.72 : 0);
      if (h(1) > d * 1.05) return null;
      if (t.nearBridge(s, 8.5)) return null;
      const ox = t.val('OX', s),
        far = ox > t.val('BL', s) - 40 ? ox + 9.5 : t.val('BL', s) + 27.9;
      const x = 15.5 + row * (hd > -44 ? 8.5 : 5.2) + h(2) * 6,
        X = right ? x + t.val('BR', s) - 10.2 : far - x - 18.2; // 10,2 м — край обычного шоссе
      if (right && t.inYard(X, s) > -2.5) return null;
      const F = t.on(s);
      if (F.fig && !F.fig.free(Math.round(s - F.s0), X, 13)) return null;
      if (t.avoid?.(X, s, 13)) return null;
      const gy = hd > -44 ? HILL(x - 11.4, hd) - 1.2 * sst(0, 9, x - 11.4) * (1 - sst(-44, -20, hd) * 0.75) - 0.35 : 0;
      return [X, gy > 0.2 ? gy : t.ground(X, s) - 0.25, s, o.i, o.w * z, o.h * z, h(6), h(5)];
    },
    0,
    8,
  );
  // трава, папоротник и кусты у обочины
  const PER = 14;
  grow(
    3,
    170,
    40,
    (t, k, j) => {
      const h = a => hash(t.seed, 420 + j * 9 + a, k),
        s = (k + h(0)) * 3,
        type = t.on(s).type;
      if (
        type === 'avenue' ||
        type === 'bridge' ||
        type === 'grove' ||
        type === 'alley' ||
        t.val('RYE', s) > 0.5 ||
        t.val('WATER', s) > 0.2
      )
        return null;
      const side = j % 2 ? 1 : -1,
        steep = type === 'touge',
        r = h(3),
        o = pick(LOW[steep ? 'touge' : 'hw'], r),
        z = 0.7 + h(4) * 0.6;
      let x;
      if (steep) {
        x = brim(t, side, s) + 0.35 + (h(2) * (o.h > 1.5 ? 4 : 2.6) + (o.h > 1.5 ? 1.0 : 0));
        if (x > t.room(side, s) - 0.4) return null;
      } else {
        if (t.inTunnel(s) > -8 || t.nearBridge(s, 7)) return null;
        x = brim(t, side, s) + 0.5 + h(2) * 6 + (o.h > 1.5 ? 1.4 : 0);
        if (side > 0 && t.inYard(x, s) > -0.4) {
          // на островке у площадки растёт только трава, а за её дальним краем — что угодно
          if (o.h > 1.2) return null;
          if (isle(s)) x = LOT.back + 0.35 + h(2) * (LOT.left - LOT.back - 0.7);
          else if (lotNear(s) && rim(s) > 16) x = rim(s) + 3 + h(2) * 4;
          else return null;
          if (t.inYard(x, s) > 6) return null;
        }
        // слева за своей стеной сначала встречное полотно
        const ox = t.val('OX', s);
        if (side < 0 && ox > t.val('BL', s) - 40) x += t.val('BL', s) - ox + 19.8;
        const F = t.on(s);
        if (F.fig && !F.fig.free(Math.round(s - F.s0), side * x, 11)) return null;
        if (t.avoid?.(side * x, s, 10)) return null;
      }
      return [side * x, t.ground(side * x, s) - 0.06, s, o.i, o.w * z, o.h * z, h(6), h(5)];
    },
    0,
    PER,
  );
  // за ближними рядами — сплошная тёмная стена леса
  W.pool(
    card(),
    plants(sh, tex.pic, { BACK: 1 }),
    24,
    640,
    80,
    (t, k, j) => {
      const s = k * 24;
      if (!t.plain(s, s, 30) || t.avoid?.(j ? -60.5 : 42, s, 26)) return null;
      if (Math.min(t.at(s - 12, 'wood'), t.at(s + 12, 'wood')) < 0.5 || t.inTunnel(s) > -66 || t.nearBridge(s, 22))
        return null;
      return [j ? -60.5 : 42, -1.3, s, 0, 24.05, 17.5, ((((k * 24 + j * 23) % 64) + 64) % 64) / 64, 0];
    },
    0,
    2,
  );
}
