// Блеск мокрого асфальта: улица «снизу», размытая так, как её размывает шершавая вода. Чем дальше предмет от точки на
// дороге, тем сильнее размыт: у самых колёс виден тёмный бампер, а красная дорожка начинается в полутора метрах за ним.
// Лампа светит вперёд, не под себя, поэтому её свет, уходящий круто вниз, до дороги не доходит: там бампер.
import * as THREE from 'three';
import { ROAD } from '../glsl.js';
import { LUMA, Pass } from './pass.js';

// Шаг первый: картинка мельче, в альфе — яркость, делённая на расстояние. Так расстояние у смеси даёт то, что ярче
const farFS = /* glsl */ `
${LUMA}
uniform sampler2D t;
uniform highp sampler2D tD;
uniform vec2 uN; // ближняя и дальняя границы
void main(){
  vec2 px=.5/vec2(textureSize(t,0))*1.8;
  vec4 s=vec4(0.);
  for(int i=0;i<4;i++){
    vec2 u=vQ+px*vec2(i<2?-1.:1.,(i&1)==0?-1.:1.);
    vec3 c=min(textureLod(t,u,0.).rgb,vec3(90.));
    float d=textureLod(tD,u,0.).r;
    s+=vec4(c,(luma(c)+1e-5)*(uN.y-d*(uN.y-uN.x))/(uN.x*uN.y));
  }
  o=s*.25;
}`;
// Дальше уменьшаем только по вертикали: вбок мокрая дорога почти не размывает, дорожки узкие
export const LEVELS = 5;
const thinFS = /* glsl */ `
uniform sampler2D t;
void main(){
  float px=1./float(textureSize(t,0).y);
  o=(texture(t,vQ+vec2(0.,px))+texture(t,vQ-vec2(0.,px)))*.5;
}`;
const SIDE = 9, // проб вверх и столько же вниз
  STEPS = Array.from({ length: SIDE + 1 }, (_, i) => 0.0022 * (1.62 ** i - 1) * 1.6), // края проб, доли высоты кадра
  FROM = [0, 0, 0, 1, 2, 2, 3, 4, 4], // с какого уровня берёт проба: строка картинки не ниже самой пробы, иначе лампа проскочит между ними
  glossFS = /* glsl */ `
${ROAD}
${LUMA}
uniform sampler2D ${Array.from({ length: LEVELS }, (_, i) => 't' + i)};
uniform mat4 uInvP;
uniform mat3 uCamR;
uniform vec3 uCam;
uniform float uRough; // разброс наклонов воды
vec3 ray(float y){
  vec4 h=uInvP*vec4(vQ.x*2.-1.,1.-y*2.,1.,1.);
  return uCamR*(h.xyz/-h.z);
}
float land(vec3 q){ return rd(-q.z,0).y; }
const float E[${SIDE + 1}]=float[${SIDE + 1}](${STEPS.map(v => v.toFixed(5)).join(',')});
vec3 sum;
float all;
vec3 P;
vec2 V,F; // взгляд в вертикальной плоскости: вперёд, вверх; куда «вперёд»
float G; // уклон дороги
float tilt(vec2 l){ // какой наклон воды пошлёт луч l в глаз
  vec2 h=normalize(l)+V;
  float m=(h.x+G*h.y)/max(h.y-G*h.x,1e-3);
  return m/sqrt(uRough*uRough+m*m);
}
void tap(vec4 s,float y0,float y1){
  vec3 c=s.rgb;
  float l=luma(c)+1e-5,z=l/max(s.a,1e-7);
  vec3 a=uCam+ray(y0)*z,b=uCam+ray(y1)*z,q=(a+b)*.5;
  float g=land(q),x=dot(q.xz-P.xz,F);
  if(x<.05)return;
  float ya=2.*g-a.y-P.y,yb=2.*g-b.y-P.y,w=abs(tilt(vec2(x,ya))-tilt(vec2(x,yb))),up=(ya+yb)*.5,k=up/x/.27;
  k*=k;
  c*=mix(1.,1./(1.+k*k),clamp(1.-1.5/l,0.,1.)*smoothstep(3.4,2.4,up));
  sum+=c*w;
  all+=w;
}
void main(){
  vec3 D=ray(vQ.y);
  float t=(uCam.y-land(uCam))/max(-D.y,.003);
  for(int i=0;i<3;i++)t=mix(t,(uCam.y-land(uCam+D*min(t,300.)))/max(-D.y,.003),.8);
  t=clamp(t,.5,300.);
  P=uCam+D*t;
  F=normalize(D.xz);
  P.y=land(P);
  vec2 e=vec2(length(D.xz)*t,uCam.y-P.y);
  V=normalize(vec2(-e.x,max(e.y,.02)));
  G=(land(P+vec3(F.x,0.,F.y)*2.)-land(P-vec3(F.x,0.,F.y)*2.))*.25;
  sum=vec3(0.);
  all=1e-4;
${FROM.map(
  (
    k,
    i,
  ) => `  tap(textureLod(t${k},vec2(vQ.x,vQ.y+${((STEPS[i] + STEPS[i + 1]) / 2).toFixed(5)}),0.),vQ.y+E[${i}],vQ.y+E[${i + 1}]);
  tap(textureLod(t${k},vec2(vQ.x,vQ.y-${((STEPS[i] + STEPS[i + 1]) / 2).toFixed(5)}),0.),vQ.y-E[${i + 1}],vQ.y-E[${i}]);`,
).join('\n')}
  o=vec4(min(sum/all,vec3(40.)),1.);
}`;
export const farPass = () => new Pass(farFS, { t: null, tD: null, uN: new THREE.Vector2() });
export const thinPass = () => new Pass(thinFS, { t: null });
export const glossPass = shared => {
  const p = new Pass(glossFS, {
    ...Object.fromEntries(Array.from({ length: LEVELS }, (_, i) => ['t' + i, null])),
    uInvP: new THREE.Matrix4(),
    uCamR: new THREE.Matrix3(),
    uCam: new THREE.Vector3(),
    uRough: 0.11,
  });
  for (const k of ['tRoad', 'uRd']) p.m.uniforms[k] = p.u[k] = shared[k];
  return p;
};
