// Стёкла изнутри: вода из карты water/panes.js, полосы от щёток, запотевшие края и трещины.
import { CRACK, FRAG } from '../draw/glsl.js';
import { WIN } from './inside.js';
import { LIVE } from './live.js';
import { A0, A1, WIPERS } from '../water/wipers.js';

export const glVS = /* glsl */ `
precision highp float;
uniform mat4 uCar;
out vec3 vC,vP,vN;
out vec2 vUv;
void main(){
  vC=position;
  vN=mat3(uCar)*normal;
  vUv=uv;
  vec4 w=uCar*vec4(position,1.);
  vP=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;
// Отражение торпедо в лобовом: луч от глаза отскакивает вниз, на накладку, а её освещают проплывающие фонари
const DASH = /* glsl */ `
uniform mat4 uCar;
uniform float uTunE;
uniform vec4 uLs[6];
uniform int uLn;
uniform vec3 uUpC;
vec3 dashIn(vec3 p,vec3 r){
  if(r.y>-.02)return vec3(0.);
  float t=(.905-p.y)/r.y;
  vec3 h=p+r*t;
  float m=smoothstep(.76,.66,abs(h.x))*smoothstep(-.955,-.930,h.z)*smoothstep(-.575,-.605,h.z);
  if(m<=0.)return vec3(0.);
  float hood=smoothstep(.20,.16,abs(h.x+.37))*smoothstep(-.70,-.66,h.z);
  vec3 E=vec3(0.),lc=lampCol(uLampB.x)*uLampA.z*330.;
  if(uLampA.z>.01)for(int i=0;i<uLn;i++){
    vec3 l=uLs[i].xyz-h;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float v=winMask(h,l),dn=max(dot(l,uUpC),0.);
    if(v>0.)E+=lc*uLs[i].w*(v*max(l.y,0.)*dn*(.45+1.1*(1.-dn))/r2)*2.1;
  }
  if(uTunE>.01)E+=vec3(1.,.72,.40)*4.5*uTunE;
  float vent=smoothstep(.022,.016,abs(h.z+.872-.118*sq(h.x/.74)))*step(abs(h.x),.52);
  float gr=.75+.5*texture(tNoise,h.xz*6.).g;
  return E*(.030+.010*hood)*gr*(1.-.75*vent)*m/PI;
}`;
const wiper = w => `vec4(${[w.x, w.y, w.r1, w.r0].map(x => x.toFixed(3)).join(',')})`;
export const glFS =
  FRAG +
  /* glsl */ `
in vec3 vC,vP,vN;
in vec2 vUv;
uniform sampler2D tScene,tSmear,tWater,tTop; // улица; она же, растянутая плёнкой на стекле; карта воды; крупные капли
uniform float uRain,uKind,uWipeT,uWipeP,uIdle;
uniform vec4 uAtlas[6];
uniform vec2 uTexel;
uniform mat4 uLook;
uniform vec4 uLive[${LIVE}];
uniform vec3 uLiveC[${LIVE}];
uniform int uLiveN;
uniform vec4 uCrack[3];
uniform vec4 uLampA,uLampB;
uniform vec3 uGlowG;
uniform vec2 uGone;
${WIN}${DASH}
const vec4 WA=${wiper(WIPERS[0])},WB=${wiper(WIPERS[1])};
const float A0=${A0},A1=${A1};
float ang(float t){ return mix(A0,A1,.5-.5*cos(6.28318*t)); }
// q: x — внутри ли размаха щётки, y — сколько секунд назад она прошла, z — радиус, w — угол
vec4 since(vec2 p,vec4 W){
  vec2 d=p-W.xy;
  float r=length(d),a=atan(d.y,d.x),
    in_=smoothstep(W.w-.01,W.w+.01,r)*smoothstep(W.z+.004,W.z-.006,r)*smoothstep(A0-.02,A0+.02,a)
    *smoothstep(A1+.02,A1-.01,a);
  if(in_<=0.)return vec4(0.,1e3,r,a);
  float x=clamp((a-A0)/(A1-A0),0.,1.),t1=acos(1.-2.*x)/6.28318,t2=1.-t1;
  return vec4(in_,min(mod(uWipeT-t1,1.),mod(uWipeT-t2,1.))*uWipeP+uIdle,r,a);
}
${CRACK}float blade(vec2 p,vec4 W,out float hl){
  float a=ang(uWipeT);
  vec2 d=vec2(cos(a),sin(a)),n=vec2(-d.y,d.x);
  float w=abs((A1-A0)*.5*6.28318*sin(6.28318*uWipeT)/uWipeP)*step(uIdle,0.);
  vec2 q=p-W.xy;
  float r=dot(q,d),bl=w*max(r,0.)*.008+.0012;
  float s1=seg(p,W.xy+d*W.w+n*.004,W.xy+d*W.z+n*.004)-.0052,s2=seg(p,W.xy,W.xy+d*(W.z*.62)+n*.012)
    -mix(.0095,.0050,clamp(r/(W.z*.6),0.,1.));
  float s=min(s1,s2);
  hl=smoothstep(.004,.0,abs(s2+.004));
  return smoothstep(bl,-bl*.6,s);
}
// грязь и плёнка от щётки: x — рассеяние вдоль щётки, y — ровная муть, zw — сдвиг картинки
vec4 track(vec4 q,float seed,float wet){
  float arc=texture(tNoise,vec2(q.z*2.7+seed,q.w*.045)).r,fine=texture(tNoise,vec2(q.z*7.9+seed,q.w*.11+.4)).g;
  float bad=smoothstep(.0055,.0015,abs(q.z-.318-seed*.09+.004*sin(q.w*3.)))+.8*smoothstep(.004,.001,
    abs(q.z-.472+seed*.05)); // здесь резина прилегает плохо
  float fresh=exp(-q.y*5.5)*wet,line=smoothstep(.56,.80,arc);
  float s=.09+.13*arc*fine*2.+fresh*(.30+.5*arc)+line*.34*exp(-q.y*1.1)*wet+bad*(.10+.55*exp(-q.y*.7)*wet);
  float h=(arc-.5)*fresh*.010+(line*.5+bad)*exp(-q.y*1.6)*wet*.006;
  return vec4(s,.03+.10*fresh,cos(q.w)*h,sin(q.w)*h)*q.x;
}
vec3 street(vec2 uv,float lod){ return textureLod(tScene,clamp(uv,vec2(.003),vec2(.997)),lod).rgb; }
// широкая муть: у мелкой копии кадра видны клетки, поэтому четыре пробы вокруг
vec3 veil(vec2 uv){
  vec2 e=vec2(15.)/uRes;
  return street(uv,3.4)*.55+(street(uv+e,4.7)+street(uv-e,4.7)+street(uv+vec2(e.x,-e.y),4.7)+street(uv+vec2(-e.x,e.y),4.7))*.1125;
}
/* Капля — короткофокусная линза: её край показывает улицу на полсотни градусов в сторону, вверх ногами. Лампа в ней — точка,
   и в эту точку капля собирает весь свет, который на неё упал: поэтому рядом с фонарём капли горят ярче асфальта.
   d — взгляд, n — место в капле от −1 до 1, tu, tv — оси стекла, R — радиус капли в точках экрана */
vec3 lens(vec3 d,vec2 n,vec3 tu,vec3 tv,float R){
  vec3 w=normalize(d-(tu*n.x+tv*n.y)*.85);
  vec4 q=uLook*vec4(w,0.);
  vec3 c=street(q.xy/max(q.w,.08)*.5+.5,clamp(log2(uRes.y*.5/R),3.,7.));
  float K=clamp(R*R*5.5,5.,260.);
  vec3 s=vec3(0.),lc=lampCol(uLampB.x)*(uLampA.z*330.);
  if(uLampA.z>.01)for(int i=0;i<6;i++){
    if(i>=uLn)break;
    vec3 l=uLs[i].xyz-vC;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float dn=max(dot(l,uUpC),0.);
    s+=lc*(uLs[i].w*dn*(.45+1.1*(1.-dn))/r2*exp(-K*(1.-dot(l,w))));
  }
  for(int i=0;i<${LIVE};i++){
    if(i>=uLiveN)break;
    vec3 l=uLive[i].xyz-vC;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    s+=uLiveC[i]*(exp(-K*(1.-dot(l,w)))/(r2+uLive[i].w));
  }
  return (c+s*K*.159)*(1.-.6*smoothstep(.62,1.,length(n)));
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes,p=vUv;
  if(uKind>.5&&uKind<1.5&&(vC.x<0.?uGone.x:uGone.y)>.5){
    outC=vec4(textureLod(tScene,uv,0.).rgb,0.);
    return;
  }
  float hl=0.,bd=0.,cov=0.,size=.0009,smear=.10,haze=0.,film=0.,dirt=0.;
  vec2 off=vec2(0.),n=vec2(0.);
  vec4 K=vec4(0.);
  float caa=max(fwidth(vUv.x),fwidth(vUv.y));
  if(uKind<.5)for(int i=0;i<3;i++)if(uCrack[i].w>0.){
    vec4 q=crack(vUv,uCrack[i],caa);
    K.x=max(K.x,q.x);
    K.yz+=q.yz;
    K.w=max(K.w,q.w);
  }
  off+=K.yz*.028;
  {
    // своя часть карты: лобовое, четыре двери, заднее стекло
    int id=uKind<.5?0:uKind>1.5?5:(vC.x<0.?1:2)+(p.x<-.165?2:0);
    vec2 a=uAtlas[id].xy+(id==5?vC.xz:p)*uAtlas[id].zw,e=uTexel;
    vec4 w=texture(tWater,a);
    const vec2 H=vec2(1.,.62); // высота воды: мелкие капли и следы бегущих
    n=vec2(dot(texture(tWater,a+vec2(e.x,0.)).ra-texture(tWater,a-vec2(e.x,0.)).ra,H),
      dot(texture(tWater,a+vec2(0.,e.y)).ra-texture(tWater,a-vec2(0.,e.y)).ra,H))*(id>1?-2.1:-4.5);
    n/=max(1.,length(n));
    cov=max(smoothstep(.020,.085,w.r),.8*smoothstep(.10,.34,w.a));
    film=w.g;
    dirt=w.b;
    vec4 t=texture(tTop,a);
    if(t.b>.01){
      n=mix(n,t.rg*2.-1.,t.b);
      cov=max(cov,t.b);
      size=mix(size,t.a*.0064,t.b);
    }
  }
  if(uKind<.5){
    vec4 qa=since(p,WA),qb=since(p,WB);
    float wet=sat(uRain*1.4);
    vec4 k=qa.y<qb.y?track(qa,.0,wet):track(qb,1.,wet);
    if(k.x<=0.)k=vec4(.16+.10*texture(tNoise,p*3.1).g,.05,0.,0.); // куда щётка не достаёт
    smear=k.x;
    haze=k.y+(.02+.10*smoothstep(0.,1.6,min(qa.y,qb.y)))*wet;
    // изнутри стекло чуть запотело вдоль нижнего края и в углах: щётка этого не убирает
    float in_=exp(-max(p.y-.012,0.)*17.)+.8*exp(-(.66-abs(p.x)+max(p.y-.25,0.)*.35)*19.);
    haze+=.30*min(in_,1.)*(.6+.8*texture(tNoise,p*2.3).b);
    off+=k.zw;
    float h1;
    bd=max(blade(p,WA,hl),blade(p,WB,h1));
    hl=max(hl,h1);
  } else if(uKind<1.5){
    haze=.05+.10*uRain+.35*exp(-max(p.y-.94,0.)*22.)*(.5+texture(tNoise,p*2.1).b);
    smear=.05;
  } else haze=.14*uRain;
  // лист воды от брызг: улица под ним плывёт
  off+=(vec2(texture(tNoise,p*5.3+uTime*.11).g,texture(tNoise,p*4.1-uTime*.16).r)-.5)*film*.085;
  smear=sat(smear+film*.45+dirt*.35);
  haze=sat(haze+dirt*.42+film*.22);
  vec3 soft=veil(uv);
  vec3 c=mix(street(uv+off,film*2.6),texture(tSmear,uv+off*.5).rgb,uKind<1.5?smear*.38:0.);
  c=mix(c,soft,haze*(.12+.42*sat(haze*1.6)))*(1.-.22*dirt); // чистое стекло рассеивает один-два процента света, мокрое и грязное — четверть
  vec3 vv=normalize(uCam-vP),vc=normalize(vv*mat3(uCar));
  if(cov>0.){
    vec3 tu=uKind>.5&&uKind<1.5?vec3(0.,0.,-1.):vec3(1.,0.,0.),
      tv=uKind<.5?vec3(0.,.514,.858):uKind<1.5?vec3(0.,1.,0.):vec3(0.,-.40,.916);
    c=mix(c,lens(-vc,n,tu,tv,max(size/caa,.7)),cov*.92);
  }
  if(K.x+K.w>0.){
    vec3 lit=street(vec2(.5,.62),5.);
    vec3 ln=lit*1.5+street(uv+vec2(.03,.06),4.)*.7+.0003;
    c=mix(c,ln,K.x*.50);
    float gr=smoothstep(.35,.8,texture(tNoise,p*31.).b*.6+texture(tNoise,p*90.).r*.5);
    c=mix(c,ln*(.35+.9*gr),K.w*.72);
  }
  vec3 bc=vec3(.0004)+street(vec2(.5,.75),6.)*(.018+.16*hl);
  c=mix(c,bc,bd);
  float F=pow(1.-sat(abs(dot(vv,normalize(vN)))),4.);
  c+=uGlowG*(.00012+.004*F);
  if(uKind<.5){
    vec3 nc=normalize(vN*mat3(uCar));
    if(dot(nc,vc)<0.)nc=-nc;
    float F2=.04+.96*pow(1.-sat(dot(nc,vc)),5.);
    c+=dashIn(vC,reflect(-vc,nc))*min(F2*2.2,.8)*(1.-bd)*(1.-.5*cov);
  }
  outC=vec4(c,bd); // щётка — часть салона, улица за стеклом уже смазана
}`;
