// Шейдер земли по сторонам дороги: обочина и трава, скала над серпантином, поле, вода под мостом, улицы города.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';
import { ANCHOR, CARPET } from './road.js';
import { SIFT } from './crop.js';

export const landVS =
  VERT +
  STAND +
  ANCHOR +
  /* glsl */ `
uniform sampler2D tRel;
uniform vec2 uMe,uDeep;
in vec4 aS;
out vec3 vP,vN;
out vec4 vA,vB,vL,vF;
out float vD; // метры от края полотна
out vec3 vRye; // есть ли рожь на этой стороне; насколько земля поднята до колосьев: вдали за крайними стеблями стоит она; где фары, см. SIFT
vec2 rel(int k,float d){
  float r=clamp((d+uRd.x+uRd.y)*.25,0.,319.99);
  int i=int(r);
  return mix(texelFetch(tRel,ivec2(k,i),0).xy,texelFetch(tRel,ivec2(k,i+1),0).xy,r-float(i));
}
void main(){
  float d=soilLine(position.z,aS.z);
  int k=int(position.x+.5),side=k>=13?1:0,lo=side*13,hi=lo+12;
  vec2 q=rel(k,d),l=rel(max(k-1,lo),d),r=rel(min(k+1,hi),d),a=rel(k,d+3.),b=rel(k,d-3.);
  vec4 K=rd(d,10);
  if(aS.y>.5&&abs(q.x-(side==1?K.y:K.x))<2.)q=vec2(side==1?K.y-.02:K.x+.02,K.z-.02); // первый столбец — ровно край полотна
  vec3 t1=vec3(r-l,0.)*(side==1?1.:-1.),t2=vec3(a-b,-6.);
  t1.x=max(abs(t1.x),1e-3);
  if(side==0)t1.y=-t1.y;
  vN=normalize(cross(vec3(t1.x,side==1?r.y-l.y:l.y-r.y,0.),t2));
  if(vN.y<0.)vN=-vN;
  vec3 p=vec3(q,-d);
  vL=rd(d,9);
  vF=rd(d,11);
  vD=abs(q.x-(side==1?K.y:K.x));
  vRye=side==1?vec3(vF.z,0.,uDeep.y):vec3(vL.y,0.,uDeep.x);
  vRye.y=vRye.x*smoothstep(3.,6.5,vD)*smoothstep(9.,14.,distance(p.xz,uMe));
  p.y+=1.72*vRye.y;
  vP=p;
  vA=rd(d,3);
  vA.w=0.;
  vB=rd(d,4);
  gl_Position=stand(p);
}`;
export const landFS =
  FRAG +
  CARPET +
  SIFT +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vA,vB,vL,vF;
in float vD;
in vec3 vRye;
uniform vec2 uJoin;
void main(){
  if(uFork.y>.5){
    // последние метры перед «носом»: со стороны развилки землю уже кладёт другая дорога
    float k=-vP.z-uFork.x;
    if(k>-3.99&&k<-.01&&(uFork.z>.5?vP.x<0.:vP.x>0.))discard;
  }
  if(uJoin.y>.5){
    // у перекрёстка земля поделена: квадрат посередине — у главной, полосы вдоль боковой — у неё
    float a=abs(-vP.z-uJoin.x),b=abs(vP.x);
    if(uJoin.y>1.5?(a<15.||(b>15.&&a<230.)):(a<15.&&b>15.&&b<230.))discard;
  }
  if(uMirror<0.&&vP.y<-.03)discard; // из лужи не видно того, что ниже неё; под площадкой земля лежит чуть глубже асфальта
  vec3 n=normalize(vN),v=vV;
  float dist=length(v),s=uS-vP.z,D=-vP.z;
  v/=dist;
  vec2 q=vec2(vP.x,s);
  vec4 g1=texture(tNoise,q/4.),g2=texture(tNoise,q/32.),g3=texture(tNoise,q/1.3);
  vec3 alb=mix(vec3(.030,.034,.017),vec3(.058,.045,.028),g2.g)*(.40+.7*g1.g+.45*g3.r);
  float rough=.95,wet=0.,steep=smoothstep(.86,.62,n.y)*vL.w;
  vec3 em=vec3(0.),nn=normalize(n+vec3(g1.r-.5,0.,g3.g-.5)*.8);
  if(steep>.01){
    // скала: пласты, трещины, потёки воды и сетка от камнепада
    vec2 w=vec2(s,vP.y*1.6+.25*vP.x);
    vec4 r1=texture(tNoise,w/9.),r2=texture(tNoise,w/2.6+.3),r3=texture(tNoise,vec2(s*.42,vP.y*.05));
    float strata=.5+.5*sin(vP.y*3.4+r1.g*7.+s*.12);
    vec3 rock=mix(vec3(.062,.058,.053),vec3(.105,.096,.085),strata*.6+r2.g*.4)*(.45+.9*r1.g);
    rock*=1.-.6*smoothstep(.72,.92,r2.b);
    rock=mix(rock,vec3(.030,.040,.016)*(.5+r2.r),smoothstep(.50,.72,r1.r)*.8);
    float drip=smoothstep(.50,.85,r3.r);
    rock*=1.-.45*drip;
    float net=max(smoothstep(.46,.49,abs(fract((w.x+w.y)*1.6)-.5)),smoothstep(.46,.49,abs(fract((w.x-w.y)*1.6)-.5)));
    rock=mix(rock,vec3(.10,.10,.105),net*smoothstep(40.,12.,dist)*.6);
    // местами склон держит бетонная решётка, в ячейках — трава
    float zone=smoothstep(.50,.56,texture(tNoise,vec2(s/420.,.71)).g)*smoothstep(.4,.9,vD)*smoothstep(13.5,12.5,vD),aw=.05+dist*.0022;
    vec2 g=abs(fract(vec2(s/2.4,vD/1.9))-.5)*vec2(2.4,1.9);
    float beam=max(smoothstep(.98-aw,.98+aw,g.x),smoothstep(.74-aw,.74+aw,g.y))*zone;
    vec3 conc=vec3(.150,.146,.136)*(.55+.6*r1.g)*(1.-.4*drip),sod=vec3(.026,.036,.013)*(.4+1.1*r2.r);
    rock=mix(mix(rock,sod,zone*.85),conc,beam);
    alb=mix(alb,rock,steep);
    nn=normalize(mix(nn,normalize(n+vec3(r2.r-.5,(r1.r-.5)*.8,r2.g-.5)*mix(1.1,.12,beam)),steep));
    rough=mix(.95,mix(.62,.30,drip),steep);
    wet=steep*uWet;
  }
  float vTop=vRye.y;
  if(vRye.x>.01){
    // земля под рожью: борозды и стерня
    float row=.5+.5*sin(vP.x*8.2+.6*g2.g);
    vec3 so=mix(vec3(.040,.030,.018),vec3(.105,.080,.036),row*.5+.5*g1.r)*(.5+.6*g3.r);
    alb=mix(alb,so,vRye.x*smoothstep(0.,.8,vD));
    if(vTop>.01){
      // верх поля: колосья, тени между рядами и волны от порывов
      vec4 e1=texture(tNoise,q*vec2(.9,.55)),e2=texture(tNoise,q*vec2(.21,.13)),wv=texture(tNoise,(q+uAir.xy*vec2(-1.,1.)*uTime)*.011);
      float ear=smoothstep(.30,.80,e1.g*.65+e1.r*.35),wave=smoothstep(.35,.75,wv.r);
      vec3 top=mix(vec3(.055,.040,.016),vec3(.42,.31,.135),ear)*(.55+.55*e2.g)*(.72+.5*wave);
      alb=mix(alb,top,vTop);
      nn=normalize(mix(nn,normalize(normalize(vH)*.55+vec3((e1.r-.5)*.7,.75,(e1.b-.5)*.7)),vTop));
    }
  }
  if(vB.w>.02&&steep<.99){
    // лесная подстилка: хвоя или листва, поверх — свежие листья, у самой дороги — земля под травой
    float near=1.-smoothstep(.9,2.4,vD+.8*(g1.r-.5));
    vec3 nl;
    vec4 F=forestFloor(q,vF.x,vF.y,g2.g,nl);
    vec3 sod=mix(vec3(.030,.028,.014),vec3(.050,.038,.022),g1.g)*(.6+.7*g3.r);
    float k=vB.w*(1.-steep)*mix(1.,.45+.55*step(.62,g3.r*.6+F.a*.5),near);
    alb=mix(mix(alb,sod,vB.w*near),F.rgb,k);
    nn=normalize(mix(nn,normalize(n+nl),k));
  }
  if(vL.x>.01){
    // двор между домами: асфальт поперечных улиц и плитка
    float k=clamp(floor((D-uCross.x)/max(uCross.y,1.)+.5),0.,floor((uCross.z-uCross.x)/max(uCross.y,1.)+.5)),
      cz=uCross.y>0.?abs(D-uCross.x-k*uCross.y):1e3;
    vec3 as_=vec3(.058)*(.7+.6*g1.g);
    float dash=smoothstep(.10,.06,abs(cz))*step(.5,fract(vP.x/6.))*step(3.,vD);
    as_=mix(as_,vec3(.40),dash);
    vec3 tl=vec3(.095,.092,.086)*(.7+.5*g1.g);
    alb=mix(alb,mix(tl,as_,smoothstep(6.6,6.2,cz)),vL.x);
    nn=normalize(mix(nn,vec3((g1.r-.5)*.05,1.,(g3.g-.5)*.05),vL.x));
    rough=mix(rough,.30,vL.x);
    wet=max(wet,vL.x*uWet);
  }
  float sea=smoothstep(.3,.7,vL.z)*smoothstep(-5.,-9.,vP.y);
  if(sea>.01){
    vec2 w=q+vec2(uTime*.7,uTime*.35);
    vec3 r1=texture(tNoise,w/21.).rgb-.5,r2=texture(tNoise,(q-uTime*vec2(.5,.8))/6.3).rgb-.5;
    nn=normalize(mix(nn,vec3((r1.x+r2.x*.8)*.22,1.,(r1.y+r2.y*.8)*.22),sea));
    alb=mix(alb,vec3(.006,.008,.009),sea);
    rough=mix(rough,.12,sea);
    wet=max(wet,sea);
  }
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,nn,v,max(rough,.2),vA.z,vB.x,L);
  if(uSpotN>0)spots(vW,frameAt(D),nn,v,max(rough,.2),L);
  vec3 bd=normalize(vH),hb=beamE(vW);
  float shut=1.; // сколько неба и чужого света видит земля между стеблями
  if(vRye.x>.01){
    hb*=mix(1.,sift(length(vH),vD,vRye.z,vTop),vRye.x);
    shut=mix(1.,mix(.10,1.,vTop),vRye.x*smoothstep(.2,1.6,vD));
  }
  vec3 E=(L.d+ambient(nn,vA,vB)*1.7)*shut+hb*max(dot(nn,bd)*.9+.1,0.)+shotE(vP,nn)+crossE(vP,nn)*vL.x;
  if(uBmN>0)E+=farE(vW,nn,frameAt(D))*shut;
  vec3 c=alb*E/PI*mix(1.,.62,wet);
  if(wet>.01){
    vec3 r=reflect(-v,nn);
    float F=.02+.98*pow(1.-sat(dot(nn,v)),5.);
    r.y=abs(r.y);
    vec3 e=env(vP,r,rough,vA,vB);
    c+=(e*F+L.s*.05)*wet;
    vec3 h=normalize(bd+v);
    c+=hb*.10*pow(max(dot(nn,h),0.),60.)*wet;
  }
  outC=vec4(safe(fog(c+em,vP,dist,vA,vB)),.5);
}`;
