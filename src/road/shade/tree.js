// Шейдер деревьев и дальней стены леса: плоские карточки с покрытием вместо прозрачности.
import * as THREE from 'three';
import { VERT, STAND, FRAG } from '../../draw/glsl.js';

export const treeVS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iA,iB;
uniform float uBase;
out vec3 vP;
out vec2 vUv;
out vec4 vA,vB;
flat out float vR;
out float vHt;
void main(){
#ifdef BACK
  vec3 p=vec3(iA.x,iA.y+position.y*iB.y,-(iA.z-uBase)+position.x*iB.x);
  vP=p;
  vHt=.35+.5*position.y;
  vR=.3;
  vUv=vec2(iB.z-position.x*iB.x/64.,uv.y);
#else
  float c=cos(iB.w*6.283),s=sin(iB.w*6.283);
  vec3 q=vec3(position.x*c-position.z*s,position.y,position.x*s+position.z*c)*vec3(iB.x,iB.y,iB.x);
  vec3 p=q+vec3(iA.x,iA.y,-(iA.z-uBase));
  vHt=position.y;
  vP=p;
  vR=iB.w;
  float t=iB.z;
  vUv=(uv+vec2(mod(t,2.),1.-floor(t*.5)))*.5;
#endif
  vA=rd(-p.z,3);
  vA.w=0.;
  vB=rd(-p.z,4);
  gl_Position=stand(p);
}`;
export const treeFS =
  FRAG +
  /* glsl */ `
in vec3 vP;
in vec2 vUv;
in vec4 vA,vB;
flat in float vR;
in float vHt;
uniform sampler2D tTree;
void main(){
  vec4 t=texture(tTree,vUv);
  float a=t.a*(1.+max(0.,textureQueryLodC(vUv))*.35),
    cov=clamp((a-.42)/max(fwidth(a),1e-4)+.5,0.,1.); // альфа здесь покрытие пикселя, а не метка скорости
  if(cov<.06)discard;
  vec3 v=vV;
  float dist=length(v);
  v/=dist;
  vec3 n=normalize(vec3(-sign(vP.x)*.75,.55,.2));
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,.9,vA.z,vB.x,L);
  vec3 bd=normalize(vH);
  vec3 E=L.d*1.25+ambient(n,vA,vB)*1.5+beamE(vW)*(.35+.65*max(dot(n,bd),0.))+shotA(vP)*.6;
  vec3 c=t.rgb*E/PI*(.55+.65*vHt);
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),cov);
}`.replace('textureQueryLodC(vUv)', '(.5*log2(max(dot(dFdx(vUv),dFdx(vUv)),dot(dFdy(vUv),dFdy(vUv)))*1048576.))');

export const COVER = {
  alphaToCoverage: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
}; // метку скорости в альфе не трогаем
