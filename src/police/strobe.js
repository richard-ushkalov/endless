// Как мигают проблесковые маячки. Одна формула на двоих: лампы рисует шейдер, а свет на дороге считает игра.
const RATE = 1.3; // сколько раз в секунду сине-красная пара проходит полный круг

/** Мягкий свет вокруг машины: [красный, синий], 0…1. Без частых вспышек, они утомляют глаза */
export function glow(t, phase) {
  const p = (t * RATE + phase) % 1,
    bump = x => Math.max(0, Math.sin(Math.PI * Math.min(1, Math.max(0, x)))) ** 0.7;
  return [bump((p - 0.5) * 2), bump(p * 2)];
}
/** Горит ли модуль: red — красная ли сторона, uv.x — номер модуля от середины, uv.y — фаза машины */
export const STROBE = /* glsl */ `
float strobe(float t,vec2 uv,float red){
  float p=fract(t*${RATE.toFixed(2)}+uv.y+red*.5+(uv.x>1.5?.25:0.)),q=p*2.;
  return q<1.?max(step(abs(q-.14),.10),step(abs(q-.46),.10)):0.;
}
`;
