// Смаз за выдержку. Скорость считаем для каждого пикселя: дорога и дома — по глубине и сдвигу камеры, машины —
// по их собственному движению и повороту. Потом кадр собирается вдоль самой быстрой скорости рядом, с оглядкой
// на глубину: у летящей мимо машины смазан и край, а сосед на той же скорости остаётся резким.
import * as THREE from 'three';
import { setting } from '../../game/settings.js';
import { Q } from '../quality.js';
import { Pass } from './pass.js';

setting({
  id: 'cam.blur',
  label: 'Смаз движения',
  hint: 'Как у камеры с выдержкой 1/60. Выключи, если рябит в глазах',
  kind: 'bool',
  def: true,
  on: (v, { kit }) => {
    kit.pipe.shutter = v ? 1 / 60 : 0;
  },
});

export const MOVERS = 10;
export const TILE = 16; // пикселей половинного буфера в клетке

const velFS = /* glsl */ `
uniform sampler2D tCol,tDepth;
uniform mat4 uInvP,uPrevP;
uniform mat3 uCamR;
uniform vec3 uDisp; // насколько камера сдвинулась за выдержку
uniform float uTau,uCap,uEdge;
uniform vec2 uRes;
uniform int uN;
uniform vec4 uC[${MOVERS}]; // середина машины от камеры; w — полуширина
uniform vec4 uF[${MOVERS}]; // куда смотрит; w — полудлина
uniform vec4 uV[${MOVERS}]; // скорость; w — высота крыши над серединой
uniform vec3 uW[${MOVERS}]; // угловая скорость
void main(){
  ivec2 px=ivec2(gl_FragCoord.xy)*2;
  float a=texelFetch(tCol,px,0).a,z=texelFetch(tDepth,px,0).r;
  if(a>1.){
    o=vec4(0.,0.,0.,-1.); // салон закрывает улицу, хотя бы часть пикселя
    return;
  }
  vec4 h=uInvP*vec4(vQ*2.-1.,z*2.-1.,1.);
  vec3 pv=h.xyz/h.w,R=uCamR*pv,V=vec3(0.,0.,-(a-.5)*200.);
  if(z>.99999)V=vec3(0.);
  else if(abs(a-.5)>.0004)for(int i=0;i<uN;i++){
    vec3 p=R-uC[i].xyz;
    vec3 f=uF[i].xyz;
    float l=dot(p,f);
    if(abs(l)<uF[i].w+.25&&length(p-f*l)<uC[i].w+uV[i].w*.75&&abs(p.y)<uV[i].w+.35){
      V=uV[i].xyz+cross(uW[i],p);
      break;
    }
  }
  vec4 q=uPrevP*vec4(R+uDisp-V*uTau,1.);
  vec2 d=q.w<.05?vec2(0.):vQ-(q.xy/q.w*.5+.5);
  d*=uRes; // в пикселях кадра
  // на скорости края кадра плывут сильнее середины: взгляд держит дорогу впереди, а бока видит только краем глаза
  vec2 r=(vQ*2.-1.)*vec2(uRes.x/uRes.y,1.);
  d*=1.+uEdge*smoothstep(.3,1.35,length(r));
  float L=length(d);
  o=vec4(d*min(1.,uCap/max(L,1e-4)),0.,min(length(pv),2000.));
}`;
const tileFS = /* glsl */ `
uniform sampler2D t;
uniform vec2 uD;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),n=textureSize(t,0)-1,b=uD.x>.5?ivec2(p.x*${TILE},p.y):ivec2(p.x,p.y*${TILE});
  vec2 m=vec2(0.);
  float l=0.;
  for(int i=0;i<${TILE};i++){
    vec2 v=texelFetch(t,min(b+ivec2(uD)*i,n),0).xy;
    float k=dot(v,v);
    if(k>l){
      l=k;
      m=v;
    }
  }
  o=vec4(m,0.,1.);
}`;
const nearFS = /* glsl */ `
uniform sampler2D t;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),n=textureSize(t,0)-1;
  vec2 m=vec2(0.);
  float l=0.;
  for(int y=-2;y<=2;y++)for(int x=-2;x<=2;x++){
    vec2 v=texelFetch(t,clamp(p+ivec2(x,y),ivec2(0),n),0).xy,to=vec2(x,y);
    float k=dot(v,v),r=dot(to,to),along=dot(v,to);
    // соседа по стороне берём всегда, по диагонали — если он движется к нам, через клетку — если ещё и долетает
    bool ok=r<1.5||(r<2.5?along*along>k*.4:along*along>k*r*.8&&k>${TILE * TILE * 4}.*(r-1.));
    if(k>l&&ok){
      l=k;
      m=v;
    }
  }
  o=vec4(m,0.,1.);
}`;
const gatherFS = /* glsl */ `
uniform sampler2D tCol,tDepth,tHalo,tVel,tMax;
uniform mat4 uInvP;
uniform float uFrame;
uniform vec2 uRes;
float dist(vec2 u,float z){
  vec4 h=uInvP*vec4(u*2.-1.,z*2.-1.,1.);
  return length(h.xyz/h.w);
}
void main(){
  vec4 c0=texelFetch(tCol,ivec2(gl_FragCoord.xy),0);
  if(c0.a>1.){
    o=vec4(c0.a>1.6?vec3(0.):c0.rgb,0.);
    return;
  }
  // узор из рядов, а не белый шум: соседние пиксели берут разные пробы, и штрих не рассыпается на песок
  vec2 g0=gl_FragCoord.xy+uFrame*5.588238;
  float jt=fract(52.9829189*fract(dot(g0,vec2(.06711056,.00583715))));
  float zl=dist(vQ,texelFetch(tDepth,ivec2(gl_FragCoord.xy),0).r),run=0.;
  vec3 c=c0.rgb;
  // клетки не должны быть видны: край клетки размыт
  vec2 vn=texelFetch(tMax,clamp(ivec2(gl_FragCoord.xy/(2.*float(${TILE}))+(vec2(jt,fract(jt*7.31+.5))-.5)*.5),ivec2(0),textureSize(tMax,0)-1),0).xy;
  float ln=length(vn);
  if(ln>.8){
    vec2 hz=vec2(textureSize(tVel,0)),e=1./hz;
    ivec2 hm=ivec2(hz)-1;
    vec4 q0=textureLod(tVel,vQ,0.);
    bool edge=abs(q0.w-zl)>zl*.05,mixed=false;
    if(edge||ln>8.){
      vec4 own=q0;
      vec2 near=vec2(0.);
      float fast=16.;
      for(int i=0;i<4;i++){
        vec2 to=i<2?vec2(i*2-1,0):vec2(0,i*2-5);
        vec4 q=textureLod(tVel,vQ+e*to,0.);
        // край предмета: скорости посчитаны в половину размера, берём ту из соседних, что с этой же глубины
        if(edge&&abs(q.w-zl)<abs(own.w-zl))own=q;
        // а вплотную пролетает кто-то ближе — в пикселе уже подмешан его цвет
        if(q.w>0.&&q.w<zl*.9&&dot(q.xy,q.xy)>fast){
          fast=dot(q.xy,q.xy);
          near=to;
        }
      }
      q0=own;
      if(fast>16.){
        vec4 s=textureLod(tCol,vQ-near*3./uRes,0.);
        if(s.a<=1.){
          c=s.rgb;
          mixed=true;
        }
      }
    }
    vec2 v0=q0.xy;
    float l0=length(v0),W=.001,A=0.;
    if(mixed&&l0<4.)l0=0.; // рядом всё такое же смешанное, хватит одной чистой пробы
    vec3 B=c*W,F=vec3(0.);
    int N=ln>45.?PAIRS*3/2:ln>12.?PAIRS:ln>5.?PAIRS*2/3:PAIRS/3;
    for(int i=0;i<N;i++){
      float t=(float(i)+jt)/float(N)-.5;
      // то, что пролетело перед пикселем: закрывало его, пока было не дальше половины своего пути
      vec2 u=vQ+vn*t/uRes;
      ivec2 h=clamp(ivec2(u*hz),ivec2(0),hm); // цвет берём ровно у того пикселя, чья скорость: иначе тонкий столб рябит
      vec4 q=texelFetch(tVel,h,0);
      if(q.w>0.&&q.w<zl){
        float lq=length(q.xy)*.5,k=max(q.w*.06,.25),w=sat((zl-q.w)/k)*(1.-smoothstep(lq*.8,lq*1.2+.6,abs(t)*ln));
        if(w>0.){
          vec4 e=texelFetch(tCol,h*2,0);
          w*=step(e.a,1.);
          F+=min(e.rgb,vec3(220.))*w;
          A+=w;
        }
      }
      // сам пиксель за выдержку проехал по своей поверхности и по тому, что за ней
      if(l0>1.){
        u=vQ+v0*t/uRes;
        q=textureLod(tVel,u,0.);
        if(q.w>0.){
          vec4 e=textureLod(tCol,u,0.);
          float w=sat(1.-(zl-q.w)/max(q.w*.06,.25))*step(e.a,1.);
          B+=min(e.rgb,vec3(220.))*w;
          W+=w;
        }
      }
    }
    A/=float(N);
    c=B/W*(1.-A)+F/float(N);
    run=smoothstep(2.,6.,max(l0,ln*sat(A*4.)));
  }
  // ореол посчитан в четверть размера: поднимаем с оглядкой на глубину, чтобы не было квадратов по краям машин
  // каждая из четырёх проб — среднее по квадрату 2×2, вместе они накрывают 4×4: ровно столько занимает узор проб луча
  vec2 hr=vec2(textureSize(tHalo,0)),g=vQ*hr*.5-.5,b=floor(g),f=g-b;
  vec3 hs=vec3(0.);
  float hw=0.;
  for(int i=0;i<4;i++){
    vec2 q2=vec2(i&1,i>>1),u2=(b+q2+.5)*2./hr;
    vec4 e=textureLod(tHalo,u2,0.); // в альфе — глубина: стоит в квадрат попасть кусочку машины, и он виден по среднему
    float dl=abs(e.a-min(zl,600.));
    float k=(q2.x>.5?f.x:1.-f.x)*(q2.y>.5?f.y:1.-f.y)+.02;
    k/=.02+dl/(zl*.06+.4);
    hs+=e.rgb*k;
    hw+=k;
  }
  c+=hs/hw;
  o=vec4(c,run); // насколько пиксель смазан: по этому числу следующий проход убирает узор проб
}`;
// Узор проб. В квадрате 3×3 у этого узора девять разных сдвигов, и среднее по нему — как вдевятеро больше проб.
// Без него на тонких светлых стволах видна гребёнка. Резкие места не трогаем
const combFS = /* glsl */ `
uniform sampler2D t;
void main(){
  vec2 e=1./vec2(textureSize(t,0));
  vec4 c=texelFetch(t,ivec2(gl_FragCoord.xy),0);
  if(c.a>.01){
    vec4 s=texture(t,vQ+e*vec2(.5,.5))+texture(t,vQ+e*vec2(-.5,.5))+texture(t,vQ+e*vec2(.5,-.5))+texture(t,vQ-e*.5);
    c.rgb=mix(c.rgb,s.rgb*.25,c.a);
  }
  o=vec4(c.rgb,1.);
}`;

const V4 = n => Array.from({ length: n }, () => new THREE.Vector4());
export class Motion {
  constructor() {
    this.vel = new Pass(velFS, {
      tCol: null,
      tDepth: null,
      uInvP: new THREE.Matrix4(),
      uPrevP: new THREE.Matrix4(),
      uCamR: new THREE.Matrix3(),
      uDisp: new THREE.Vector3(),
      uTau: 0,
      uCap: 60,
      uEdge: 0,
      uRes: new THREE.Vector2(),
      uN: 0,
      uC: V4(MOVERS),
      uF: V4(MOVERS),
      uV: V4(MOVERS),
      uW: Array.from({ length: MOVERS }, () => new THREE.Vector3()),
    });
    this.row = new Pass(tileFS, { t: null, uD: new THREE.Vector2(1, 0) });
    this.near = new Pass(nearFS, { t: null });
    this.gather = new Pass('float sat(float x){ return clamp(x,0.,1.); }\n' + gatherFS, {
      tCol: null,
      tDepth: null,
      tHalo: null,
      tVel: null,
      tMax: null,
      uInvP: new THREE.Matrix4(),
      uFrame: 0,
      uRes: new THREE.Vector2(),
    });
    this.gather.m.defines = { PAIRS: Q.defs.PAIRS };
    this.comb = new Pass(combFS, { t: null });
    this.cap = 0.16; // длиннее этой доли высоты кадра штрих не бывает
  }
  passes() {
    return [this.vel, this.row, this.near, this.gather, this.comb];
  }
}
