// Уличные фонари: у каждого своя судьба — часть не горит, часть мигает. Состояние лежит в таблице на 256 ламп,
// чтобы шейдеры его читали, а не считали заново в каждом пикселе.
import * as THREE from 'three';
import { hash } from '../rng.js';

export const N = 256;
const state = new Float32Array(N);

export function lampTable() {
  const t = new THREE.DataTexture(state, N, 1, THREE.RedFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
}
/** Раз в 1/13 секунды мигающие лампы решают, гореть ли им */
export function flicker(tex, time) {
  const tick = Math.floor(time * 13);
  if (tex.userData.tick === tick) return;
  tex.userData.tick = tick;
  for (let i = 0; i < N; i++) {
    const h = hash(i, 3, 71);
    state[i] = h < 0.055 ? 0 : h < 0.085 ? (hash(i, tick, 72) > 0.35 ? 1 : 0.25) : 0.85 + 0.3 * hash(i, 5, 73);
  }
  tex.needsUpdate = true;
}
/** Номер лампы: столб k, ряд f (0 — слева, 1 — справа) */
export const lampOn = (k, f) => state[(((k * 2 + f) % N) + N) % N];
