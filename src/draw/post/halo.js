// Свет в дымке: ореолы фонарей и настоящие лучи фар, своих и чужих. Считается в четверть размера.
import * as THREE from 'three';
import { BEAMS, BEAMS_OF, TABLE } from '../beam.js';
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
uniform sampler2D tNoise;
uniform vec3 uDrift; // куда ветер снёс туман
${TABLE}
${SHADE}
${BEAMS_OF}
// морось и дымка рассеивают вперёд: навстречу свету дымка горит в десятки раз ярче, чем по нему
float phase(float mu){ return .22+.78*.4224/pow(1.5776-1.52*mu,1.5); }
// морось висит неровно
float mist(vec3 g){ return .35+1.3*textureLod(tNoise,vec2(g.x+g.y*2.,g.z)/7.,0.).g; }
// Сколько света одной лампы приходит в глаз из воздуха вдоль взгляда. Из лампы луч взгляда виден прямой линией, и длина на
// ней растёт ровно так, как свет слабеет с расстоянием. Поэтому пробы ставим по этой линии, гуще к яркому пятну фары:
// при шагах по самому лучу половина их пролетала мимо, и дымка рябила сеткой.
// l — лампа от глаза, F — куда она светит, i — номер машины в списке, −1 и −2 — свои левая и правая; side — сдвиг чужой
// лампы от середины машины
float shaft(int i,vec3 l,vec2 F,float side,vec3 d,float T,float jit){
  vec2 p=-vec2(l.z*F.x-l.x*F.y,l.y),q=vec2(d.z*F.x-d.x*F.y,d.y);
  float f0=-dot(l.xz,F),g=dot(d.xz,F);
  if(abs(g)<1e-4)g=1e-4;
  float te=(.05-f0)/g,t0=g>0.?max(0.,te):0.,t1=g>0.?T:min(T,te);
  if(t1<=t0)return 0.;
  vec2 C=q*f0-p*g,H=vec2(0.,(i<0?uBeamI.z:uBmD[i].z)-.012),k0=(p+q*t0)/(f0+g*t0)-H;
  float n=max(length(C),1e-4);
  vec2 D=C/n,B=k0-D*dot(k0,D);
  float s0=max(dot(k0,D),-2.),s1=min(dot((p+q*t1)/(f0+g*t1)-H,D),2.),c=max(length(B),.05);
  if(s1<=s0)return 0.;
  vec2 a=atan(vec2(s0,s1)/c);
  float s=0.,K=i<0?-1.:uBmK[i].w,pd=dot(p,D),qd=dot(q,D),hd=dot(H,D);
  for(int j=0;j<STEPS;j++){
    float x=tan(mix(a.x,a.y,(float(j)+jit)/float(STEPS)))*c,kd=x+hd,t=clamp((pd-kd*f0)/min(kd*g-qd,-1e-5),t0,t1),f=max(f0+g*t,.05);
    vec2 k=B+H+D*x;
    vec3 e=d*t-l;
    float I;
    if(i<0){
      I=headI(-1-i,k-vec2(0.,uBeamI.z),uBeamI.y);
      if(I>1e-4)I*=shadeAt(-1-i,k,f);
    } else{
      I=dot(beamT(k-vec2(0.,uBmD[i].z)),vec4(.5,.5*uBmD[i].w,.5,.5*uBmD[i].w));
      if(K>-.5&&fract(K)<.1)I*=shadeOf(K,k+vec2(side/f,0.),f);
    }
    s+=I*(x*x+c*c)/(1.+dot(k,k))*phase(-dot(e,d)*inversesqrt(dot(e,e)+1e-4))*mist(uCam+d*t+uDrift);
  }
  return s*(a.y-a.x)/(float(STEPS)*c*max(n,.05));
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
    float a0=-atan(b/h1),a1=atan((T-b)/h1),I=(a1-a0)/h1;
    float w=1.;
    if(uL[i].w>.5&&uL[i].w<1.5){
      // светильник светит вниз, и в дымке виден конус. Сила света падает как косинус угла от отвеса и у горизонта
      // обрывается, поэтому сумма вдоль взгляда берётся точно: от глаза и до того, во что он упёрся
      vec2 k=vec2(q.y/h1,-d.y);
      float R=length(k);
      I*=.05;
      if(R>.121){
        float m=acos(.12/R),f=atan(k.y,k.x),u=clamp(a0-f,-m,m),v=clamp(a1-f,-m,m);
        I+=1.15*(R*(sin(v)-sin(u))-.12*(v-u))/h1;
      }
    } else if(uL[i].w>1.5){
      float t=clamp(b,0.,T);
      vec3 e=normalize(uCam+d*t-uL[i].xyz);
      w=pow(max(e.z*(uL[i].w>2.5?-1.:1.),0.),3.)+.12;
    }
    // туман и водяная пыль висят клочьями: конус под лампой рвётся тёмными просветами. Свет далёкой лампы набирается на
    // длинном пути, клочья на нём усредняются
    vec3 g=uCam+d*clamp(b,0.,T),far=g-uL[i].xyz;
    g+=uDrift;
    float lump=textureLod(tNoise,vec2(g.x+g.y*.7,g.z+g.y*1.3)/38.,0.).g*.65+textureLod(tNoise,vec2(g.x-g.y,g.z*.8+g.y)/11.,0.).r*.35;
    c+=uLc[i]*w*I*exp(-length(l)*uSig*1.1)*(1.+1.4*(lump-.5)*exp(-dot(far,far)*.004));
  }
  c*=uAirK;
  // сдвиг проб: шестнадцать разных в квадрате 4×4. При увеличении такой квадрат усредняется, и узора не видно
  ivec2 px=ivec2(gl_FragCoord.xy)&3;
  int bay=((px.x^px.y)&1)*8+(px.y&1)*4+(((px.x^px.y)>>1)&1)*2+(px.y>>1);
  float jit=(float(bay)+uPix)/16.;
  vec2 F=vec2(sin(uBeam.w),-cos(uBeam.w));
  float mine=0.;
  if(uHead[0].w>.001)mine+=shaft(-1,uHead[0].xyz-uCam,F,0.,d,min(T,120.),jit)*uHead[0].w;
  if(uHead[1].w>.001)mine+=shaft(-2,uHead[1].xyz-uCam,F,0.,d,min(T,120.),jit)*uHead[1].w;
  c+=HEAD*mine*.009;
  for(int i=0;i<${BEAMS};i++){
    if(i>=uBmN)break;
    vec4 K=uBmK[i];
    vec2 F=uBmD[i].xy;
    vec3 l=uBmP[i].xyz-uCam,r=vec3(-F.y,0.,F.x)*K.x;
    float away=length(l),e=0.;
    if(i<3){
      if(K.y>.01)e+=shaft(i,l-r,F,-K.x,d,T,jit)*K.y;
      if(K.z>.01)e+=shaft(i,l+r,F,K.x,d,T,jit)*K.z;
    } else e=shaft(i,l,F,0.,d,T,jit)*(K.y+K.z); // издали две лампы — одно пятно
    c+=uBmC[i]*(LAMP*.016*uBmP[i].w*exp(-away*uSig*1.1)*e);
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
    uAirK: 0.012, // сколько света фонаря рассеивает воздух
    uPix: 0, // сдвиг проб, свой у каждого кадра: остаток шума съедает зерно
  });
  for (const k of ['tNoise', 'tBeam', 'tShade', 'uBeam', 'uBeamI', 'uHead', 'uBmP', 'uBmD', 'uBmK', 'uBmC', 'uBmN'])
    p.u[k] = p.m.uniforms[k] = shared[k];
  p.m.defines = { STEPS: 6 };
  return p;
};
