// Рожь: пучок стеблей на четверть квадратного метра. Сетка хранит не форму, а приметы стебля: где стоит, какого роста,
// куда поник колос, есть ли сухой лист. Сгибает его шейдер road/shade/crop.js — ветром, колесом и бампером.
import * as THREE from 'three';
import { Rng } from '../rng.js';

/** Сторона пучка, м */
export const CLUMP = 0.5;
/** Рост ржи вместе с остями, м: выше крыши легковой машины */
export const TALL = 1.95;
/** Доли стебля, на которых он сгибается; с предпоследнего изгиба начинается колос. Те же числа у шейдера */
export const NODES = [0, 0.34, 0.66, 0.9, 0.95, 1];
export const KIND = { STALK: 0, EAR: 1, LEAF: 2 };
/** Уровни: сколько стеблей в пучке, доли, на которых стоят вершины стебля и колоса, листьев на стебель, частей листа */
const LEVEL = [
  { stems: 26, stalk: NODES.slice(0, 4), ear: NODES.slice(3), leaves: 2, parts: 2 },
  { stems: 13, stalk: [0, 0.45, 0.9], ear: [0.9, 1], leaves: 1, parts: 1 },
  { stems: 5, stalk: [0, 0.9], ear: [0.9, 1], leaves: 0, parts: 1 },
];

/** Пучок уровня level. В простых уровнях — первые из тех же стеблей, поэтому при смене уровня ничего не прыгает */
export function rye(level) {
  const L = LEVEL[level],
    r = new Rng(4177),
    at = [], // место в пучке и доля стебля
    own = [], // рост, куда клонится, очередь, случайное
    how = [], // край ленты, что это, доля вдоль колоса или листа, куда смотрит лист
    idx = [],
    seen = [];
  for (let i = 0; i < LEVEL[0].stems; i++) {
    // стебли не стоят кучей: место выбираем подальше от прежних
    let x = 0,
      z = 0,
      far = -1;
    for (let k = 0; k < 6; k++) {
      const a = (r.next() - 0.5) * CLUMP * 1.1,
        b = (r.next() - 0.5) * CLUMP * 1.1,
        d = Math.min(9, ...seen.map(q => Math.hypot(q[0] - a, q[1] - b)));
      if (d > far) [x, z, far] = [a, b, d];
    }
    seen.push([x, z]);
    const stem = [r.next(), r.next(), (i + 0.5) / LEVEL[0].stems, r.next()],
      leaf = [0, 1].map(() => [0.28 + 0.42 * r.next(), r.next()]);
    if (i >= L.stems) continue;
    const ribbon = (rows, kind, extra) => {
      const o = at.length / 3;
      rows.forEach(([t, q], j) => {
        for (const side of [-1, 1]) {
          at.push(x, t, z);
          own.push(...stem);
          how.push(side, kind, q, extra);
        }
        if (j) idx.push(o + j * 2 - 2, o + j * 2 - 1, o + j * 2, o + j * 2 - 1, o + j * 2 + 1, o + j * 2);
      });
    };
    ribbon(
      L.stalk.map(t => [t, t]),
      KIND.STALK,
      0,
    );
    ribbon(
      L.ear.map((t, j) => [t, j / (L.ear.length - 1)]),
      KIND.EAR,
      0,
    );
    for (const [t, turn] of leaf.slice(0, L.leaves))
      ribbon(
        Array.from({ length: L.parts + 1 }, (_, j) => [t, j / L.parts]),
        KIND.LEAF,
        turn,
      );
  }
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(at, 3));
  g.setAttribute('aS', new THREE.Float32BufferAttribute(own, 4));
  g.setAttribute('aV', new THREE.Float32BufferAttribute(how, 4));
  g.setIndex(idx);
  g.userData.tris = idx.length / 3;
  return g;
}

/** Колос: зёрна ёлочкой в два ряда, от каждого вверх и в стороны тянется ость. Внизу картинки — шейка, вверху — концы остей */
export function ear(aniso = 4) {
  const W = 128,
    H = 384,
    c = document.createElement('canvas'),
    g = c.getContext('2d'),
    r = new Rng(911);
  c.width = W;
  c.height = H;
  g.lineCap = 'round';
  const at = t => [W / 2 + 3 * Math.sin(t * 2.4), H - 6 - t * 236], // ось колоса, t от шейки к верхушке
    ROWS = 15;
  // ости: за зёрнами, веером
  for (let i = 0; i < ROWS * 2; i++) {
    const t = (i + 1) / (ROWS * 2 + 2),
      [x, y] = at(t),
      side = i & 1 ? 1 : -1,
      out = side * (9 + 26 * r.next()),
      up = 70 + 62 * r.next(),
      k = 0.72 + 0.28 * r.next();
    g.strokeStyle = `rgba(${(214 * k) | 0},${(178 * k) | 0},${(106 * k) | 0},.95)`;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x + side * 5, y);
    g.quadraticCurveTo(x + side * 12, y - up * 0.55, x + out, y - up);
    g.stroke();
  }
  // стебель внутри колоса
  g.strokeStyle = 'rgb(150,118,60)';
  g.lineWidth = 6;
  g.beginPath();
  g.moveTo(W / 2, H);
  for (let i = 0; i <= 8; i++) g.lineTo(...at(i / 8));
  g.stroke();
  // зёрна: от верхушки к шейке, нижние накрывают верхние, как черепица
  for (let i = ROWS * 2 - 1; i >= 0; i--) {
    const t = i / (ROWS * 2),
      [x, y] = at(t),
      side = i & 1 ? 1 : -1,
      s = Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.92)) ** 0.5,
      k = 0.75 + 0.25 * r.next();
    g.save();
    g.translate(x + side * 6.5 * s, y);
    g.rotate(side * (0.3 + 0.12 * r.next()));
    const q = g.createLinearGradient(-6, 6, 6, -16);
    q.addColorStop(0, `rgb(${(128 * k) | 0},${(94 * k) | 0},${(42 * k) | 0})`);
    q.addColorStop(0.55, `rgb(${(206 * k) | 0},${(163 * k) | 0},${(88 * k) | 0})`);
    q.addColorStop(1, `rgb(${(232 * k) | 0},${(199 * k) | 0},${(128 * k) | 0})`);
    g.fillStyle = q;
    g.beginPath();
    g.ellipse(0, -6, 5.6 * s + 1, 13 * s + 2, 0, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = 'rgba(70,48,18,.55)';
    g.lineWidth = 1;
    g.stroke();
    g.restore();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.anisotropy = aniso;
  t.premultiplyAlpha = true;
  return t;
}
