// Растения атласа: где чья клетка и какого она размера в метрах. Сами картинки снимает blender/flora.py.
import * as THREE from 'three';
import META from '../../assets/img/flora.json';

const NAMES = Object.keys(META);
/** имя → номер клетки, ширина и высота в метрах */
export const PLANT = Object.fromEntries(NAMES.map((n, i) => [n, { i, w: META[n][4], h: META[n][5] }]));
export const CELLS = NAMES.length;
/** Углы клеток в атласе — uniform-массив для шейдера */
export const cells = () => NAMES.map(n => new THREE.Vector4(...META[n].slice(0, 4)));

/** Выбор растения по случайному числу: [[имя, доля], …] */
export function pick(list, r) {
  for (const [n, share] of list) {
    if (r < share) return PLANT[n];
    r -= share;
  }
  return PLANT[list[0][0]];
}

/** Крест из двух карточек: x — вдоль карточки, y — высота, z — которая из двух */
export function cross() {
  const g = new THREE.InstancedBufferGeometry(),
    p = [];
  for (const z of [0, 1]) p.push(-0.5, 0, z, 0.5, 0, z, 0.5, 1, z, -0.5, 1, z);
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
  return g;
}
/** Одна карточка */
export function card() {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}
