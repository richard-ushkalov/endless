// Автоэкспозиция: камера меряет улицу за стеклом, а не салон, и не успевает за светом мгновенно.
// На яркое отвечает быстро, к темноте привыкает втрое медленнее; баланс белого ползёт ещё медленнее и только частично.
import * as THREE from 'three';
import { Pass, LUMA } from './pass.js';

/** Размер сетки замера: её уменьшенные копии дают среднее по кадру */
export const GRID = [64, 32];

const meterFS = /* glsl */ `
uniform sampler2D t,tP;
uniform float uKey,uCut;
${LUMA}
void main(){
  // фонарь или вспышка молнии закрывают клетку-другую: всё, что ярче потолка, считается просто ярким
  float e=texture(tP,vec2(.5)).r,cap=e>0.&&uCut<.5?uKey/e*14.:1e3,l=0.,w=1e-5;
  vec2 px=vec2(.25)/vec2(${GRID[0]}.,${GRID[1]}.);
  vec3 s=vec3(0.);
  for(int i=0;i<4;i++){
    vec3 c=textureLod(t,vQ+px*(vec2(i&1,i>>1)*2.-1.),3.).rgb;
    float y=max(luma(c),0.),q=step(1e-5,y); // ровный ноль — это салон поверх улицы, его камера не меряет
    l+=log(min(y,cap)+.0002)*q;
    s+=c*min(1.,cap/max(y,1e-5))*q;
    w+=q;
  }
  l/=w;
  vec2 d=(vQ-vec2(.5,.52))*vec2(1.7,2.3); // важнее всего полоса дороги впереди
  float k=(exp(-dot(d,d)*1.6)+.03)*w;
  o=vec4(l,log((s.r+.002)/(s.g+.002)),log((s.b+.002)/(s.g+.002)),1.)*k;
}`;

const expoFS = /* glsl */ `
uniform sampler2D t,tP;
uniform float uKey,uBase,uNight,uMin,uMax,uWarm;
uniform vec3 uK; // какую долю пути пройти за кадр: к свету, к темноте, баланс белого
void main(){
  vec4 m=textureLod(t,vec2(.5),12.),p=texture(tP,vec2(.5));
  m/=max(m.w,1e-4);
  float e=uBase*pow(uKey/exp(m.r)/uBase,uNight); // вытягивает не всю темноту: лес остаётся темнее города
  e=clamp(e,uMin,uMax);
  vec2 w=clamp(exp(-m.gb*uWarm),vec2(.86,.80),vec2(1.12,1.22));
  if(p.r>0.){
    e=exp(mix(log(p.r),log(e),e<p.r?uK.x:uK.y));
    w=mix(p.gb,w,uK.z);
  }
  o=vec4(e,w,1.);
}`;

export const meterPass = () => new Pass(meterFS, { t: null, tP: null, uKey: 0.05, uCut: 1 });
export const expoPass = () =>
  new Pass(expoFS, {
    t: null,
    tP: null,
    uKey: 0.05,
    uBase: 2.2,
    uNight: 0.8,
    uMin: 0.5,
    uMax: 7,
    uWarm: 0.2,
    uK: new THREE.Vector3(1, 1, 1),
  });
