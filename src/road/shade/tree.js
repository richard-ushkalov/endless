// Шейдер растений: деревья, кусты, трава и дальняя стена леса. Плоские карточки со снятыми в Blender нормалями:
// фара лепит из них объём, ветер качает верхушки, вместо прозрачности — покрытие.
import * as THREE from 'three';
import { VERT, STAND, FRAG } from '../../draw/glsl.js';
import { cells, CELLS, PLANT } from '../../draw/flora.js';

export const treeVS =
  VERT +
  STAND +
  `uniform vec4 uCell[${CELLS}];
uniform vec4 uAir;
uniform float uTime;
uniform highp sampler2D tNoise;` +
  /* glsl */ `
in vec4 iA,iB; // место и номер клетки; ширина, высота, случайное, поворот
uniform float uBase;
out vec3 vP;
out vec2 vUv;
out vec4 vA,vB;
flat out vec4 vRect;
flat out vec2 vAx; // куда смотрит правый край карточки
out float vHt;
#ifdef FAR
flat out float vFar;
#endif
void main(){
  vec3 at=vec3(iA.x,iA.y,-(iA.z-uBase));
#ifdef BACK
  vRect=uCell[${PLANT.line.i}];
  vAx=vec2(1.,0.);
  vHt=1.;
  vP=at+vec3(position.x*iB.x,position.y*iB.y,0.);
  vUv=vec2(iB.z+position.x*iB.x/64.,mix(vRect.y,vRect.w-.006,position.y));
#else
#ifdef FAR
  vFar=smoothstep(135.,160.,length(vec2(at.x-uBeam.x,at.z)));
#endif
  float a=iB.w*6.283,c=cos(a),s=sin(a);
  vRect=uCell[int(iA.w+.5)];
  vAx=position.z<.5?vec2(c,s):vec2(-s,c);
  vHt=position.y;
  // порывы идут по лесу волнами, низкое гнётся быстрее и сильнее
  vec2 w=uAir.xy;
  float force=length(w),g=texture(tNoise,(at.xz-w*uTime)*.011).r,low=smoothstep(4.,1.,iB.y),
    sw=sin(uTime*(1.3+iB.z+2.6*low)+iB.z*40.+at.z*.12);
  vec2 lean=w*(.0016+.0100*low)*(.35+1.1*g)+vec2(.7,.5)*sw*(.004+.0011*force)*(1.+2.*low);
  float up=position.y*iB.y;
  vec2 q=vAx*position.x*iB.x+lean*iB.y*position.y*position.y;
  vP=at+vec3(q.x,up,q.y);
  vUv=mix(vRect.xy,vRect.zw,vec2(position.x+.5,position.y));
#endif
  vA=rd(-vP.z,3);
  vA.w=0.;
  vB=rd(-vP.z,4);
  gl_Position=stand(vP);
}`;
export const treeFS =
  FRAG +
  /* glsl */ `
in vec3 vP;
in vec2 vUv;
in vec4 vA,vB;
flat in vec4 vRect;
flat in vec2 vAx;
in float vHt;
#ifdef FAR
flat in float vFar;
#endif
uniform sampler2D tFlora,tFloraN;
void main(){
#ifdef FAR
  if(texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy,256.)),0).a>=vFar)discard;
#endif
  vec2 size=vec2(textureSize(tFlora,0)),dx=dFdx(vUv)*size,dy=dFdy(vUv)*size;
  float lod=max(.5*log2(max(max(dot(dx,dx),dot(dy,dy)),1e-6)),0.);
  vec2 m=.6*exp2(min(lod,6.))/size; // уменьшенные копии не должны захватывать соседние клетки
#ifdef BACK
  vec2 uv=vec2(vUv.x,clamp(vUv.y,vRect.y+m.y,vRect.w-m.y));
#else
  vec2 uv=clamp(vUv,vRect.xy+m,vRect.zw-m);
#endif
  vec4 t=textureGrad(tFloraN,uv,dFdx(vUv),dFdy(vUv));
  vec3 v=vV;
  float dist=length(v);
  v/=dist;
  float front=dot(v.xz,vec2(-vAx.y,vAx.x)),edge=smoothstep(.05,.22,abs(front)); // карточка ребром не видна
#ifdef BACK
  edge=1.;
#endif
  float a=t.g*(1.+min(lod,5.)*.30),cov=clamp((a-.42)/max(fwidth(a),1e-4)+.5,0.,1.)*edge; // альфа здесь покрытие пикселя, а не метка скорости
  if(cov<.06)discard;
  vec3 alb=textureGrad(tFlora,uv,dFdx(vUv),dFdy(vUv)).rgb*mix(.4,1.,smoothstep(0.,.45,vHt)); // у корней темно
  vec2 nq=t.rb*2.-1.;
  float nz=sqrt(max(1.-dot(nq,nq),.04));
  vec2 f=vec2(-vAx.y,vAx.x)*sign(front+1e-5);
  vec3 n=normalize(vec3(vAx.x*nq.x+f.x*nz,nq.y+.12,vAx.y*nq.x+f.y*nz));
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,.55,vA.z,vB.x,L);
  if(uSpotN>0)spots(vW,frameAt(-vP.z),n,v,.55,L);
  vec3 bd=normalize(vH),hb=beamE(vW);
  vec3 E=L.d*1.15+ambient(n,vA,vB)*1.4+hb*(.16+.84*max(dot(n,bd),0.))+shotA(vP)*.6;
  if(uBmN>0)E+=farE(vW,n,frameAt(-vP.z));
  vec3 c=alb*E/PI*mix(1.,.72,uWet);
  c+=(L.s*.05+hb*.05*pow(max(dot(n,normalize(bd+v)),0.),18.))*uWet*(.4+.6*vHt); // мокрый лист блестит
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),cov);
}`;

/** Материал растений: один для леса и кустов */
export const plants = (sh, pic, defines = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, uCell: { value: cells() }, tFlora: { value: pic.flora }, tFloraN: { value: pic['flora-n'] } },
    vertexShader: treeVS,
    fragmentShader: treeFS,
    defines,
    side: THREE.DoubleSide,
    ...COVER,
  });

const COVER = {
  alphaToCoverage: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
}; // метку скорости в альфе не трогаем
