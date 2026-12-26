// Смаз за время выдержки: движение камеры и машин, плюс ореолы поверх.
import * as THREE from 'three';
import { Pass } from './pass.js';

const blurFS = /* glsl */ `
uniform sampler2D tCol,tDepth,tHalo,tNoise;
uniform mat4 uInvP,uPrevP;
uniform mat3 uCamR;
uniform vec3 uDisp;
uniform float uTau,uFrame,uAmt;
uniform vec2 uRes;
void main(){
  vec4 c0=texture(tCol,vQ);
  float z=texture(tDepth,vQ).r;
  if(c0.a>1.6){
    o=vec4(0.,0.,0.,1.);
    return;
  }
  vec4 h=uInvP*vec4(vQ*2.-1.,z*2.-1.,1.);
  vec3 pv=h.xyz/h.w;
  vec3 R=uCamR*pv;
  float vo=(c0.a-.5)*200.;
  if(z>.99999)vo=0.;
  vec3 R0=R+uDisp+vec3(0.,0.,vo*uTau);
  vec4 q=uPrevP*vec4(R0,1.);
  vec2 u0=q.xy/max(q.w,.02)*.5+.5;
  vec2 d=(vQ-u0)*uAmt;
  if(q.w<.05)d=vec2(0.);
  float L=length(d*vec2(uRes.x/uRes.y,1.));
  d*=min(1.,.075/max(L,1e-5));
  L=min(L,.075)*uRes.y;
  vec3 c=c0.rgb;
  if(L>.8){
    float j=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(uFrame*61.,uFrame*23.),256.)),0).a-.5;
    vec3 s=vec3(0.);
    float w=0.;
    for(int i=0;i<11;i++){
      float t=(float(i)+j)/10.-.5;
      vec4 e=textureLod(tCol,vQ+d*t,0.);
      float k=exp(-abs(e.a-c0.a)*34.);
      k=mix(k,1.,step(abs(t),.05));
      s+=min(e.rgb,vec3(40.))*k;
      w+=k;
    }
    c=s/max(w,1e-4);
  }
  // ореол посчитан в четверть размера: поднимаем с оглядкой на глубину, чтобы не было квадратов по краям машин
  vec2 hr=vec2(textureSize(tHalo,0)),g=vQ*hr-.5,b=floor(g),f=g-b;
  float zl=length(pv);
  vec3 hs=vec3(0.);
  float hw=0.;
  for(int i=0;i<4;i++){
    vec2 q2=vec2(i&1,i>>1),u2=(b+q2+.5)/hr;
    float zi=textureLod(tDepth,u2,0.).r; // в цикле без производных: иначе Direct3D предупреждает и может дать мусор
    vec4 hh=uInvP*vec4(u2*2.-1.,zi*2.-1.,1.);
    float dl=abs(min(length(hh.xyz/hh.w),600.)-min(zl,600.));
    float k=(q2.x>.5?f.x:1.-f.x)*(q2.y>.5?f.y:1.-f.y)+.02;
    k/=.02+dl/(zl*.06+.4);
    hs+=textureLod(tHalo,u2,0.).rgb*k;
    hw+=k;
  }
  c+=hs/hw;
  o=vec4(c,1.);
}`;

export const blurPass = noise =>
  new Pass(blurFS, {
    tCol: null,
    tDepth: null,
    tHalo: null,
    tNoise: noise,
    uInvP: new THREE.Matrix4(),
    uPrevP: new THREE.Matrix4(),
    uCamR: new THREE.Matrix3(),
    uDisp: new THREE.Vector3(),
    uTau: 0,
    uFrame: 0,
    uAmt: 1,
    uRes: new THREE.Vector2(),
  });
