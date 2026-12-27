// Свет в дымке: ореолы фонарей и встречных фар, луч своих фар. Считается в четверть размера.
import * as THREE from 'three';
import { Pass } from './pass.js';

/** Сколько источников помещается */
export const LIGHTS = 28;
const haloFS = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvP;
uniform mat3 uCamR;
uniform vec3 uCam;
uniform vec4 uL[${LIGHTS}];
uniform vec3 uLc[${LIGHTS}];
uniform int uN;
uniform float uSig,uAirK,uOwn;
uniform vec4 uBm;
uniform vec4 uBi;
uniform sampler2D tNoise;
uniform vec3 uDrift; // куда ветер снёс туман
float beam(vec3 p){
  vec3 d=p-uBm.xyz;
  float c=cos(uBm.w),s=sin(uBm.w),f=d.x*s-d.z*c;
  if(f<.3)return 0.;
  float a=(d.x*c+d.z*s)/f,e=d.y/f-uBi.z;
  float ec=-.011+.085*smoothstep(.0,.30,a)*smoothstep(.75,.35,a);
  float lo=smoothstep(ec+.02,ec-.02,e)*(exp(-(e-ec)*(e-ec)*220.)+.35*exp(-(e-ec)*(e-ec)*25.))*(exp(-a*a*40.)
    +.4*exp(-a*a*4.7));
  float hi=exp(-a*a*34.-e*e*330.)*2.6;
  return (lo+hi*uBi.y)*uBi.x/(dot(d,d)+3.);
}
void main(){
  float z=texture(tDepth,vQ).r;
  vec4 h=uInvP*vec4(vQ*2.-1.,z*2.-1.,1.);
  vec3 pv=h.xyz/h.w;
  float T=min(length(pv),600.);
  vec3 d=uCamR*normalize(pv);
  vec3 c=vec3(0.);
  for(int i=0;i<uN;i++){
    vec3 l=uL[i].xyz-uCam;
    float b=dot(l,d);
    vec3 q=l-d*b;
    float hh=max(dot(q,q),.0016),h1=sqrt(hh);
    float I=(atan((T-b)/h1)+atan(b/h1))/h1;
    float w=1.;
    if(uL[i].w>.5&&uL[i].w<1.5){
      float t=clamp(b,0.,T);
      vec3 e=normalize(uCam+d*t-uL[i].xyz);
      w=smoothstep(.12,.55,-e.y)*(.55+.7*(1.+e.y))+.05; // светильник светит вниз: в дымке виден конус
    } else if(uL[i].w>1.5){
      float t=clamp(b,0.,T);
      vec3 e=normalize(uCam+d*t-uL[i].xyz);
      w=pow(max(e.z*(uL[i].w>2.5?-1.:1.),0.),3.)+.12;
    }
    // туман и водяная пыль висят клочьями: конус под лампой рвётся тёмными просветами
    vec3 g=uCam+d*clamp(b,0.,T)+uDrift;
    float lump=textureLod(tNoise,vec2(g.x+g.y*.7,g.z+g.y*1.3)/38.,0.).g*.65+textureLod(tNoise,vec2(g.x-g.y,g.z*.8+g.y)/11.,0.).r*.35;
    c+=uLc[i]*w*I*exp(-length(l)*uSig*1.1)*(.30+1.4*lump);
  }
  c*=uAirK;
  {
    float s=0.,t0=1.5,Tm=max(min(T,90.),t0); // капот ближе полутора метров: без max свет выходил отрицательным и сбивал экспозицию
    for(int i=0;i<9;i++){
      float k=(float(i)+.5)/9.,t=t0+(Tm-t0)*k*k,dt=(Tm-t0)*2.*k/9.;
      vec3 g=uCam+d*t;
      s+=beam(g)*dt*(.15+1.5*textureLod(tNoise,vec2(g.x+g.y*2.,g.z)/6.+uDrift.xz*.4,0.).g);
    }
    c+=vec3(1.,.90,.74)*s*uOwn;
  }
  o=vec4(c*uSig/(1.+uSig*60.),1.); // в густом тумане свет рассеивается много раз и гаснет, а не заливает кадр
}`;

export const haloPass = noise =>
  new Pass(haloFS, {
    tNoise: noise,
    uDrift: new THREE.Vector3(),
    tDepth: null,
    uInvP: new THREE.Matrix4(),
    uCamR: new THREE.Matrix3(),
    uCam: new THREE.Vector3(),
    uL: Array.from({ length: LIGHTS }, () => new THREE.Vector4()),
    uLc: Array.from({ length: LIGHTS }, () => new THREE.Vector3()),
    uN: 0,
    uSig: 0.003,
    uAirK: 0.032, // сколько света фонаря рассеивает воздух
    uOwn: 9, // и сколько — своих фар: в глаза водителю возвращается малая часть
    uBm: new THREE.Vector4(),
    uBi: new THREE.Vector4(),
  });
