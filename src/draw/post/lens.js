// Линза и матрица камеры: какую точку сцены видит точка экрана. Общий кусок для увеличения кадра и последнего прохода.
import { HASH } from './pass.js';

export const LENS = /* glsl */ `
uniform float uAsp,uA,uTime,uDead;
uniform vec4 uShake;
uniform vec3 uHit;
${HASH}
/** Бочка широкого объектива: из точки экрана (−1…1 по высоте) в координаты кадра */
vec2 fish(vec2 q){
  float R=length(vec2(uAsp,1.));
  float r=length(q)/R;
  float f=tan(min(r,1.5)*uA)/max(r*tan(uA),1e-4);
  return .5+.5*q*f/vec2(uAsp,1.);
}
/** Помехи идут с той стороны, куда ударили: 1 — у этого края кадра, 0 — у противоположного */
float hitAt(vec2 u){
  return uHit.z*smoothstep(-.45,.95,dot(u*2.-1.,uHit.xy));
}
/** Матрица читает кадр строка за строкой: пока дошла до низа, камера уже сдвинулась */
vec2 lensAt(vec2 u){
  float ln=1.-u.y;
  u.x+=uShake.x*(ln-.5)+uShake.z*sin(ln*21.+uTime*55.)*.0045;
  u.y+=uShake.y*(ln-.5)*.6+uShake.z*sin(ln*13.+uTime*41.)*.003;
  if(uHit.z>0.){
    // строки рвутся и уезжают вбок, у места удара — чаще и дальше
    float w=hitAt(u),t=floor(uTime*26.),b=floor(u.y*46.+hash(vec2(t,3.))*5.);
    u.x+=(hash(vec2(b,t))-.5)*.16*w*step(1.-.62*w,hash(vec2(b*1.7,t+9.)));
  }
  if(uDead>0.){
    float b=floor(u.y*36.),n=hash(vec2(b,floor(uTime*17.)));
    u.x+=(n-.5)*.09*step(1.-uDead*.55,hash(vec2(b*1.7,floor(uTime*11.))));
  }
  return u;
}
vec2 lens(vec2 u){ return fish((u*2.-1.)*vec2(uAsp,1.)); }
`;
