// Светофоры проспекта. По одной формуле горят лампы в шейдере и ездят машины.
import { hash } from '../rng.js';

/** Цикл, с: проспекту зелёный до GREEN, жёлтый до STOP, дальше красный; поперечной улице зелёный от SIDE0 до SIDE1 */
export const CYCLE = 25,
  GREEN = 13,
  STOP = 15.5,
  SIDE0 = 16.8,
  SIDE1 = 22.6;

/** Сдвиг цикла перекрёстка c = { q, i } */
export const phase = c => hash(c.q.seed, 4100, c.i) * CYCLE;
/** Секунда цикла на перекрёстке c в момент t */
export const beat = (c, t) => (t + phase(c)) % CYCLE;
/** Огонь проспекта: 2 — зелёный, 1 — жёлтый, 0 — красный */
export const main = u => (u < GREEN ? 2 : u < STOP ? 1 : 0);
/** Огонь поперечной улицы */
export const side = u => (u > SIDE0 && u < SIDE1 ? 2 : u >= SIDE1 && u < SIDE1 + 1.2 ? 1 : 0);
/** Сколько секунд осталось гореть нынешнему огню проспекта */
export const left = u => (u < GREEN ? GREEN : u < STOP ? STOP : CYCLE) - u;

/** Та же формула для шейдера: огонь проспекта и огонь улицы по секунде цикла u */
export const SIGNAL = /* glsl */ `
vec2 signal(float ph){
  float u=mod(uTime+ph,${CYCLE.toFixed(1)});
  return vec2(u<${GREEN.toFixed(1)}?2.:u<${STOP.toFixed(1)}?1.:0.,
    u>${SIDE0.toFixed(1)}&&u<${SIDE1.toFixed(1)}?2.:u>=${SIDE1.toFixed(1)}&&u<${(SIDE1 + 1.2).toFixed(1)}?1.:0.);
}
`;
