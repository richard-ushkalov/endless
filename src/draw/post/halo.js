// Свет в дымке: ореолы фонарей и настоящие лучи фар, своих и чужих. Считается в четверть размера.
import * as THREE from 'three';
import { LAMPS_FAR, TABLE } from '../beam.js';
import { SHADE } from '../shade.js';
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
uniform float uSig,uAirK,uPix;
uniform vec4 uBeam; // свои фары: середина и курс
uniform vec4 uBeamI;
uniform vec4 uHead[2];
uniform vec4 uFarP[${LAMPS_FAR}]; // чужие лампы: место и сила
uniform vec4 uFarD[${LAMPS_FAR}]; // x и z курса, наклон, дальний (+8 — правая)
uniform vec3 uFarC[${LAMPS_FAR}];
uniform int uFarN;
uniform sampler2D tNoise;
uniform vec3 uDrift; // куда ветер снёс туман
${TABLE}
${SHADE}
// морось и дымка рассеивают вперёд: навстречу свету дымка горит в десятки раз ярче, чем по нему
float phase(float mu){ return .22+.78*.4224/pow(1.5776-1.52*mu,1.5); }
// сколько света одной лампы приходит в глаз из воздуха вдоль взгляда. Шаги равны по углу, под которым луч взгляда виден
// из лампы: деление на квадрат расстояния при этом сокращается, и сияние у самой лампы не проскакивает между шагами
float shaft(vec3 L,vec2 F,float tilt,float high,int side,vec3 d,float T,float jit,bool own){
  vec3 l=L-uCam;
  float b=dot(l,d);
  vec3 q=l-d*b;
  // лампа светит только вперёд: берём ту часть взгляда, которая лежит перед ней, иначе половина шагов пропадёт
  float w=dot(d.xz,F),c=dot(l.xz,F)/(abs(w)<1e-4?1e-4:w),t0=w>0.?max(c,0.):0.,t1=w>0.?T:min(T,c);
  if(t1<=t0)return 0.;
  float h=sqrt(max(dot(q,q),.0025)),a0=atan((t0-b)/h),a1=atan((t1-b)/h),s=0.;
  for(int i=0;i<STEPS;i++){
    vec3 e=d*(b+h*tan(mix(a0,a1,(float(i)+jit)/float(STEPS))))-l;
    float f=dot(e.xz,F);
    if(f<.02)continue;
    vec3 g=uCam+l+e+uDrift;
    vec2 k=vec2(e.z*F.x-e.x*F.y,e.y)/f;
    s+=headI(side,k-vec2(0.,tilt),high)*(own?shadeAt(side,k,f):1.)*phase(-dot(e,d)*inversesqrt(dot(e,e)))
      *(.35+1.3*textureLod(tNoise,vec2(g.x+g.y*2.,g.z)/7.,0.).g);
  }
  return s*(a1-a0)/(float(STEPS)*h);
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
  // сдвиг проб: шестнадцать разных в квадрате 4×4. При увеличении такой квадрат усредняется, и узора не видно
  ivec2 px=ivec2(gl_FragCoord.xy)&3;
  int bay=((px.x^px.y)&1)*8+(px.y&1)*4+(((px.x^px.y)>>1)&1)*2+(px.y>>1);
  float jit=(float(bay)+uPix)/16.;
  vec2 F=vec2(sin(uBeam.w),-cos(uBeam.w));
  float own=0.;
  for(int i=0;i<2;i++)if(uHead[i].w>.001)own+=shaft(uHead[i].xyz,F,uBeamI.z,uBeamI.y,i,d,min(T,120.),jit,true)*uHead[i].w;
  c+=HEAD*own*.024;
  for(int i=0;i<${LAMPS_FAR};i++){
    if(i>=uFarN)break;
    float r=step(4.,uFarD[i].w),away=length(uFarP[i].xyz-uCam);
    c+=uFarC[i]*(250.*.04*uFarP[i].w*exp(-away*uSig*1.1))*shaft(uFarP[i].xyz,uFarD[i].xy,uFarD[i].z,uFarD[i].w-r*8.,int(r),d,T,jit,false);
  }
  // в густом тумане свет рассеивается много раз и гаснет, а не заливает кадр. В альфе — до чего долетел взгляд:
  // по ней увеличение отличает дымку за машиной от дымки перед ней
  o=vec4(c*uSig/(1.+uSig*60.),T);
}`;

export const haloPass = shared => {
  const p = new Pass(haloFS, {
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
    uPix: 0, // сдвиг проб, свой у каждого кадра: остаток шума съедает зерно
    uFarP: Array.from({ length: LAMPS_FAR }, () => new THREE.Vector4()),
    uFarD: Array.from({ length: LAMPS_FAR }, () => new THREE.Vector4()),
    uFarC: Array.from({ length: LAMPS_FAR }, () => new THREE.Vector3()),
    uFarN: 0,
  });
  for (const k of ['tNoise', 'tBeam', 'tShade', 'uBeam', 'uBeamI', 'uHead']) p.u[k] = p.m.uniforms[k] = shared[k];
  p.m.defines = { STEPS: 6 };
  return p;
};
