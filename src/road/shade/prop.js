// Шейдер придорожных предметов: отбойники, фонари, знаки, порталы, заправка. Вид поверхности задаёт номер в цвете вершины.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';
import { ANCHOR } from './road.js';
import { SIGNAL } from '../signal.js';
import { STROBE } from '../../police/strobe.js';

export const propVS =
  VERT +
  STAND +
  ANCHOR +
  /* glsl */ `
in vec4 col;
#ifdef STRIP
in vec4 aS;
#endif
#ifdef INST
in vec4 iA,iB;
#endif
uniform float uBase,uTime;
uniform vec2 uTun;
uniform float uClipTun;
out vec3 vP,vN;
out vec4 vC,vA,fA,vB;
flat out vec4 vI; // одно на весь предмет: из него берут случайные числа, а сглаживание их портит
out vec2 vUv;
void main(){
  vec3 p=position;
  vC=col;
  vUv=uv;
  vN=normal;
  vI=vec4(0.);
#ifdef OBJ
  p=(modelMatrix*vec4(position,1.)).xyz;
  vN=mat3(modelMatrix)*normal;
#endif
#ifdef INST
  if(iB.w<-.5){
    p.z=-p.z;
    vN.z=-vN.z;
  }
  p*=vec3(iB.x,iB.y,1.);
  if(iB.w>9.5){
    // 10…13 — предмет повёрнут на столько четвертей; 20…23 — ещё и показывает свою клетку атласа вывесок; 30 — угол в iA.w
    float a=iB.w>29.5?iA.w:(iB.w-(iB.w>19.5?20.:10.))*1.5707963,ca=cos(a),sa=sin(a);
    p.xz=vec2(p.x*ca+p.z*sa,p.z*ca-p.x*sa);
    vN.xz=vec2(vN.x*ca+vN.z*sa,vN.z*ca-vN.x*sa);
    if(iB.w>19.5&&iB.w<29.5)vUv=uv+vec2(mod(iB.z,4.)*.25,-floor(iB.z*.25+.01)/16.);
  }
  p+=vec3(iA.x,iA.y,-(iA.z-uBase));
  vI=vec4(iA.w,iB.z,iB.w,iA.z);
  if(iB.w>.5&&iB.w<1.5)vUv=vec2(iB.z,0.)+uv;
  if(iB.w>2.5&&iB.w<9.5)p.x+=(iB.w>3.5?-1.:1.)*(mod(uTime*(12.+4.*iB.z)+iB.z*190.,190.)-95.);
#endif
#ifdef STRIP
  float d=line(p.z,aS.z);
  vec4 K=rd(d,10);
  p=vec3(anchor(aS.x,p.x,rd(d,6),K,rd(d,8).w),p.y+aS.w*K.z,-d);
  // полоса нужна не на всякой стороне: где её нет, она уходит в землю — так кончается и настоящий отбойник
  if(aS.y>.5){
    vec4 S=rdi(d,8);
    bool left=aS.x<1.5||(aS.x>2.5&&aS.x<3.5)||(aS.x>5.5&&aS.x<7.5);
    int side=int((left?S.y:S.z)+.5);
    if(((int(aS.y+.5)>>side)&1)==0||(aS.x>5.5&&aS.x<6.5&&S.w<K.x-55.))p.y=p.y*.1-(aS.x>5.5&&aS.x<6.5?90.:1.5);
  }
#endif
  if(uClipTun>.5)p.z=clamp(p.z,-uTun.y,-uTun.x);
  vP=p;
  vA=tubed(p,rd(-p.z,3));
  fA=vA;
  vB=rd(-p.z,4);
  gl_Position=stand(p);
}`;
export const propFS =
  FRAG +
  SIGNAL +
  STROBE +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vC,fA,vB;
flat in vec4 vI;
in vec2 vUv;
uniform sampler2D tSign,tNeon,tAd,tPlate;
uniform float uHud,uOnc,uAlive; // uOnc — сколько метров до ближайшей встречной; uAlive — горят ли маячки
// реклама на светодиодном экране: u — место, sz — размер в метрах, h — свой порядок показа. Широкий экран поделён на части
vec3 advert(vec2 u,vec2 sz,float h){
  float n=max(1.,floor(sz.x/sz.y/1.15+.5)),x=u.x*n,part=floor(x),pa=sz.x/n/sz.y;
  vec2 dx=dFdx(u)*vec2(n,1.),dy=dFdy(u)*vec2(n,1.),q=vec2(x-part,u.y)-.5,cr=pa>1.?vec2(1.,1./pa):vec2(pa,1.);
  vec3 S=showing(h+part*.0137,uTime);
  float wipe=step(q.x+.5,S.z*1.02);
  float id=mix(S.y,S.x,wipe);
  q=q*cr*(1.-.05*S.z)+.5;
  vec2 c=vec2(mod(id,4.),floor(id*.25)),k=cr*vec2(.25,1./3.);
  vec3 a=textureGrad(tAd,vec2((c.x+q.x)*.25,1.-(c.y+1.-q.y)/3.),dx*k,dy*k).rgb;
  return a*(1.-.8*smoothstep(.006,.0,abs(q.x-.5-S.z*1.02+.5))*step(S.z,.97));
}
void main(){
  if(uShade>.5){
    outC=vec4(1.);
    return;
  }
  vec4 vA=fA;
  vec3 glow=vec3(0.);
  vec3 n=normalize(vN),v=vV;
  float dist=length(v);
  v/=dist;
  float s=uS-vP.z;
  int k=int(vC.a+.5);
  vec3 alb=vC.rgb,em=vec3(0.);
  float rough=.8,metal=0.,retro=0.;
  vec3 rc=vec3(1.);
  float on=vA.z,led=vB.x,tunK=1.;
  if(k>=10){
    vA.w=0.;
    float df=max(vP.z+uTun.x,-uTun.y-vP.z);
    vec2 q1=vec2(max(abs(vP.x-.95)-9.4,0.),max(vP.y-5.7,0.)),q2=vec2(max(abs(vP.x+18.85)-9.3,0.),max(vP.y-5.7,0.));
    float w1=min(length(q1),length(q2));
    glow=vec3(.62,.44,.235)*(abs(n.x)*.62*exp(-max(df,0.)/8.)*smoothstep(8.5,2.,vP.y)*step(-31.,vP.x)*step(vP.x,13.)
      +.16*exp(-w1/1.6)*step(abs(df),1.5));
    if(uTube.w>.5){
      float w2=length(vec2(max(abs(vP.x-uTube.x)-4.7,0.),max(vP.y-5.7,0.)));
      glow+=vec3(.62,.44,.235)*.20*exp(-w2/1.6)*step(min(abs(vP.z+uTube.y),abs(vP.z+uTube.z)),1.5);
    }
  }
  if(k==10){
    vec2 q=vec2(vP.x,s);
    vec4 g1=texture(tNoise,q/4.),g2=texture(tNoise,q/32.),g3=texture(tNoise,q/1.3);
    alb=mix(vec3(.030,.034,.017),vec3(.060,.047,.029),g2.g)*(.40+.7*g1.g+.45*g3.r);
    n=normalize(n+vec3(g1.r-.5,0.,g3.g-.5)*.8);
    rough=.95;
  } else if(k==11){
    vec2 q=abs(n.x)>.7?vec2(s,vP.y):vec2(vP.x,vP.y);
    vec4 a=texture(tNoise,q/9.),b=texture(tNoise,q/2.3+.3);
    alb*=.62+.5*a.g+.16*(b.r-.5);
    alb*=1.-.16*step(.5,fract(q.y*2.6+.03*a.r));
    float pj=min(abs(fract(q.x/2.4)-.5),abs(fract(q.y/1.45)-.5)*.6);
    alb*=1.-.55*smoothstep(.016,.004,pj)*step(dist,110.);
    float drip=smoothstep(.42,.9,texture(tNoise,vec2(q.x*.45,q.y*.05)).r);
    alb*=1.-.55*drip;
    alb=mix(alb,vec3(.030,.030,.022),smoothstep(1.1,.1,vP.y+a.r)*.7);
    rough=.75;
  } else if(k==12){
    vec2 u=vUv;
    float red=step(.5,vC.r),x=abs(u.x-.5);
    float ar=max(step(x,.085)*step(.32,u.y)*step(u.y,.88),step(abs(u.y-.12-x),.12)*step(x,.33)*step(u.y,.52)),
      cr=step(abs(x-abs(u.y-.5)),.085)*step(x,.36);
    float dots=mix(smoothstep(.46,.30,length(fract(u*18.)-.5))*1.5,.62,sat(dist/26.));
    em=mix(vec3(.02,1.,.42)*ar*7.,vec3(1.,.03,.02)*cr*9.,red)*dots;
    alb=vec3(.012);
    rough=.5;
    if(vC.r>1.5){
      float t=(1.-u.x)*2.7+abs(u.y-.5)*1.25,id=floor(t);
      em=vec3(1.,.50,.05)*11.*step(fract(t),.44)*step(id/3.,
        fract(uTime*1.25)*1.34)*mix(smoothstep(.46,.28,length(fract(u*vec2(24.,14.))-.5))*1.6,.66,sat(dist/22.));
    }
  } else if(k==14){ em=vC.rgb*(26.+10.*n.y*n.y); } // световой шар дорожников
  else if(k==15){
    em=vC.rgb*mix(.10,34.,step(fract(uTime*1.25-vI.y),.17));
    alb=vec3(.3,.12,.02);
  } // бегущие огни на конусах
  else if(k==18){
    em=vC.rgb*(strobe(uTime,vUv,step(vC.b,vC.r))*42.+.06)*uAlive;
    alb=vC.rgb*.35;
    rough=.25;
  } // проблесковые маячки
  else if(k==19){
    vec3 t=texture(tSign,vUv).rgb;
    em=t*t*3.4;
    alb=t*.3;
    rough=.3;
  } // светящийся короб такси
  else if(k==16){
    vec2 q=vec2(vP.x/3.1,s/3.4),f=abs(fract(q)-.5);
    float pn=smoothstep(.30,.27,f.x)*smoothstep(.17,.14,f.y);
    em=vC.rgb*mix(.55,17.,mix(pn,.17,sat(dist/160.-.5)));
    alb=vec3(.6);
  } // подшивка навеса: световые панели
  else if(k==17){
    vec3 t=texture(tSign,vUv).rgb;
    em=t*t*mix(1.5,3.2,step(vUv.y,.985)*step(.49,vUv.x));
    alb=t*.1;
    rough=.2;
  } // светящиеся витрина и фриз
  else if(k==20){
    vec3 t=texture(tSign,vUv).rgb;
    alb=t*t*.62*(.86+.14*sin(vP.x*3.1+vP.y*2.));
    n=normalize(n+vec3(.16*cos(vP.x*2.3+vP.y),.05,0.));
    rough=.7;
  } // баннер
  else if(k==0){
    float up=step(.6,n.y);
    vec4 a=texture(tNoise,vec2(s*mix(1.,.45,up),vP.y*4.+vP.x*mix(1.,9.,up))/16.),
      b=texture(tNoise,vec2(s*.25,vP.y)/2.+.3);
    alb*=.62+.55*a.g;
    float strk=smoothstep(.35,.9,texture(tNoise,vec2(s*.5,vP.y*.06)).r);
    alb*=1.-.45*strk*step(.1,1.-n.y);
    float j=abs(fract(s/4.)-.5);
    alb*=1.-.75*smoothstep(.497-.02,.4995,j)*step(dist,120.);
    rough=mix(.8,.35,uWet*step(.6,n.y));
    if(up<.5&&vP.y<1.3){
      float lo=smoothstep(.62,.02,vP.y+(b.g-.5)*.35);
      alb=mix(alb,vec3(.040,.037,.032),lo*.72);
      vec4 r1=texture(tNoise,vec2(s*.021,vP.y*.85+.13)),r2=texture(tNoise,vec2(s*.11+.4,vP.y*2.3));
      float rb=smoothstep(.60,.80,r1.b*.75+r2.g*.35)*smoothstep(.10,.22,vP.y)*smoothstep(.80,.50,vP.y);
      alb*=1.-.72*rb;
      alb*=1.-.30*uWet;
    }
  } else if(k==1){
    alb*=.7+.5*texture(tNoise,vec2(s,vP.y*2.)/8.).g;
    rough=.42;
    metal=.7;
  } else if(k==2){
    float kk=floor(s/LP-vI.x*.5+.5);
    em=lampCol(led)*on*lampOn(kk*2.+vI.x)*mix(26.,60.,step(n.y,-.5))*step(0.,uMirror);
    alb=vec3(.05);
  } else if(k==3){
    vec3 t=texture(tSign,vUv).rgb;
    alb=t*.55;
    retro=4.;
    rc=t;
    em=t*.05;
    rough=.4;
  } else if(k==4){ // короб с трубками внутри: напротив трубки светлее. Ярче нельзя — жёлтый выгорит в зелень, и слов не прочесть
    vec3 t=texture(tSign,vUv).rgb;
    em=t*t*.85*(.9+.2*hash1(vI.y))*(.87+.13*cos(vP.y*5.03));
    alb=vec3(.03);
  } else if(k==5){
    rc=alb;
    retro=26.;
    alb*=.3;
  } else if(k==6){
    float y=vP.y;
    float tl=smoothstep(.0,.02,abs(fract(s*.5)-.5)-.485)+smoothstep(.0,.02,abs(fract(y*1.)-.5)-.485);
    vec4 a=texture(tNoise,vec2(s,y*3.)/32.);
    alb*=(.75+.4*a.g)*(1.-.4*sat(tl)*step(dist,90.));
    alb=mix(alb,vec3(.045,.04,.034),smoothstep(1.7,.2,y+a.r*.9));
    float str2=smoothstep(.45,.95,texture(tNoise,vec2(s*.35,y*.05)).r);
    alb*=1.-.40*str2;
    // местами из стыка под потолком сочится вода: бетон под ней тёмный и блестит
    float lk=smoothstep(.56,.72,texture(tNoise,vec2(s*.0117,.37)).b)
      *smoothstep(.38,.62,texture(tNoise,vec2(s*.31+.09*a.g,y*.030+.2)).g+.16*(1.-y*.2));
    alb*=1.-.66*lk;
    rough=mix(.42,.15,lk);
    float cab=smoothstep(.05,.03,abs(abs(y-4.35)-.10));
    alb*=1.-.75*cab;
    tunK=mix(.42,1.75,smoothstep(0.,5.1,y))*(1.+.30*cos(s*1.0472)*smoothstep(1.,4.8,y));
    float ds=abs(fract(s/112.)-.5)*112.;
    float dr=step(ds,.62)*step(y,2.25);
    alb=mix(alb,vec3(.10,.20,.12),dr);
    alb*=1.-.6*dr*(smoothstep(.05,.02,abs(ds-.57))+smoothstep(.05,.02,abs(y-2.2)));
    em=vec3(.04,1.,.36)*1.5*step(ds,.42)*step(abs(y-2.62),.15)*(1.-.7*step(abs(abs(ds-.12)-.05),.02));
  } else if(k==7){
    float w=smoothstep(.12,.18,abs(fract(s/6.)-.5));
    float to=tubeOn(s,vP);
    em=mix(vec3(1.,.60,.27),vec3(1.,.72,.40),smoothstep(.2,.9,to))*14.*to*(1.-w)+vec3(.1,.07,.04);
  } else if(k==8){ em=vec3(1.,.04,.02)*22.*step(.5,fract(uTime*.55+vI.y)); } else if(k==9){
    vec3 t=texture(tSign,vUv).rgb;
    em=t*3.2;
    alb=vec3(.01);
  } else if(k==21){ // линза светофора
    vec2 sg=signal(vI.y),q=vUv-.5;
    int i=int(vC.r*8.+.5);
    float want=float(2-i%3),on1=1.-step(.5,abs((i<3?sg.x:sg.y)-want)),r=length(q);
    vec3 col=want<.5?vec3(1.,.035,.012):want<1.5?vec3(1.,.42,.03):vec3(.03,1.,.42);
    float dots=mix(smoothstep(.5,.25,length(fract(vUv*11.)-.5))*1.5,.62,sat(dist/14.));
    em=col*step(r,.48)*(on1*(want<1.?34.:26.)*dots+.02);
    alb=vec3(.02);
    rough=.3;
  } else if(k==22){ // светодиодный экран; vI.x — его размеры, у киосков и остановок их нет
    vec2 sz=vI.x>1.?vec2(floor(vI.x)*.1,fract(vI.x)*100.):vec2(1.,1.9);
    float px=mix(smoothstep(.5,.2,length(fract(vUv*sz*22.)-.5))*1.7,.62,sat(dist/22.));
    vec3 a=advert(vUv,sz,vI.y);
    em=a*a*(vI.x>1.?px*6.5:2.2);
    if(vI.x>1.&&vI.y<.45){ // внизу бежит строка новостей
      float tk=smoothstep(.02,.0,vUv.y*sz.y-.62)*step(.05,vUv.y*sz.y);
      vec2 tu=vec2(fract(vUv.x*sz.x/19.+uTime*.05),1.-(1792.+64.*(floor(vI.y*8.)+1.-vUv.y*sz.y/.62))/2048.);
      em=mix(em,vec3(1.,.62,.14)*textureLod(tNeon,tu,0.).r*4.*px,tk);
    }
    alb=vec3(.012);
    rough=.35;
  } else if(k==23){ // неон и короба вывесок; редкая трубка доживает свой век
    vec3 t=texture(tNeon,vUv).rgb;
    float h=hash1(vI.w*.731+vI.y*3.7),fl=h>.93?step(.35,hash1(floor(uTime*13.)+h*50.))*.85+.15:1.;
    em=t*t*4.2*fl;
    alb=vec3(.02);
    rough=.3;
  } else if(k==24){ // маркиза: полосатая ткань, снизу её греет свет витрины
    float h=floor(vI.y*7.),st=step(.5,fract(vUv.x*1.6));
    vec3 a=h<1.?vec3(.20,.018,.014):h<2.?vec3(.016,.06,.03):h<3.?vec3(.018,.028,.09):h<4.?vec3(.22,.13,.02):vec3(.05);
    alb=mix(a,mix(a,vec3(.26,.24,.20),step(h,4.5)),st)*(.75+.4*texture(tNoise,vUv*.7).g);
    em=alb*vec3(1.,.78,.5)*.8*(1.-abs(n.y)*.3);
    rough=.6;
  } else if(k==25)em=vC.rgb*13.; // ровный свет: плафон, шар над входом в метро
  else if(k==26){ // мокрый полиэтилен мешков
    n=normalize(n+(texture(tNoise,vP.xy*1.7+vP.z*.9).rgb-.5)*1.3);
    alb=vC.rgb;
    rough=.22;
  } else if(k==27)em=vC.rgb*mix(5.,75.,smoothstep(-.2,-.7,n.y)); // светильник, который светит вниз
  else if(k==28){ // выпуклое зеркало на шпильке: в нём видны фары встречной раньше, чем она сама
    vec2 q=vUv-.5;
    n=normalize(n+vec3(q.x*1.1,q.y*1.1,0.));
    alb=vec3(.86,.88,.9);
    metal=1.;
    rough=.06;
    float rest=uOnc+vP.z,on1=smoothstep(110.,45.,rest)*step(-4.,rest);
    vec2 e=q-vec2(.10,-.06);
    em=vec3(1.,.93,.8)*on1*(exp(-dot(e,e)*900.)+exp(-dot(e-vec2(.05,.0),e-vec2(.05,.0))*900.)+.06*exp(-dot(e,e)*30.))*60.;
  } else if(k==29){ // табличка со стеклошариками
    vec3 t=texture(tPlate,vUv).rgb;
    alb=t*.6;
    retro=2.6;
    rc=t;
    rough=.4;
  } else if(k==30){ // светится изнутри: автомат, бумажный фонарь, окно
    vec3 t=texture(tPlate,vUv).rgb;
    em=t*vC.r;
    alb=t*.12;
    rough=.25;
  } else if(k==31){ // дерево: волокна вдоль, на торцах темнее
    vec4 a=texture(tNoise,vec2((abs(n.x)>.6?s:vP.x)*2.2,vP.y*.16)),b=texture(tNoise,vec2((abs(n.x)>.6?s:vP.x)*9.,vP.y*.5+.4));
    alb*=.45+.7*a.g+.35*(b.r-.5);
    rough=mix(.8,.4,uWet);
  } else if(k==34){ // пилон: прожекторы бьют снизу вверх по бетону
    vec4 a=texture(tNoise,vec2(vP.x+s,vP.y)*.06);
    alb*=.7+.5*a.g;
    float y=max(vP.y,0.),w=exp(-y/24.)*1.5+.55*exp(-abs(y-35.)/9.)+.75*exp(-abs(y-68.)/8.)+.5*exp(-abs(y-88.)/6.);
    em=alb*mix(vec3(.62,.80,1.),vec3(1.,.74,.46),step(.5,vI.y))*w*1.1*step(-1.,vP.y);
    rough=.6;
  } else if(k==35){ // ванта: светодиоды гонят по ней волну
    float w=.42+.58*pow(.5+.5*sin(vP.y*.075-uTime*.9+vP.z*.012),3.);
    em=mix(vec3(.30,.62,1.),vec3(1.,.55,.24),step(.5,vI.y))*w*exp(-max(vP.y,0.)/70.)*.85;
    alb=vec3(.30);
    rough=.35;
  } else if(k==36)em=vC.rgb*3.2; // светодиодная нить
  else if(k==37){ // тонированное стекло, за ним чуть светятся приборы
    alb=vC.rgb;
    rough=.07;
    em=vec3(.010,.017,.014)*smoothstep(.2,-.6,n.y);
  } else if(k==38)rough=.24; // крашеный борт
  else if(k==39){ // комната за стеклом: свет уже посчитан в вершинах, на полу плитка в шашку
    float ch=vUv.x>50.?step(.4,fract((floor(vUv.x)+floor(vUv.y))*.5)):0.;
    vec2 q=abs(n.x)>.6?vec2(s,vP.y):abs(n.y)>.6?vec2(vP.x,s):vP.xy;
    em=vC.rgb*mix(1.,.08,ch)*(.93+.14*texture(tNoise,q*.09).g)*1.5;
    alb=vec3(.02);
  } else if(k==40){ // бетон под побелкой: подтёки, понизу грязь
    vec2 q=vec2(vP.x+s,vP.y);
    vec4 a=texture(tNoise,q/7.),b=texture(tNoise,q/1.9+.3);
    alb*=(.62+.55*a.g+.24*(b.r-.5))*(.84+.32*vI.y);
    alb*=1.-.5*smoothstep(.45,.9,texture(tNoise,vec2(q.x*.6,q.y*.06)).r);
    alb=mix(alb,vec3(.040,.040,.028),smoothstep(.9,.05,vP.y+(a.r-.5)*.5)*.75);
  } else if(k==32){ // солома: спираль намотки и торчащие стебли
    vec4 a=texture(tNoise,vec2(s*.9+vP.y*.4,vP.y*1.7)),b=texture(tNoise,vec2(s*4.,vP.y*5.+vP.x*3.));
    alb*=.35+.8*a.g+.5*(b.r-.4);
    n=normalize(n+vec3(b.r-.5,b.g-.5,a.b-.5)*.7);
    rough=.9;
  } else if(k==33){ // сруб: круглые венцы один на другом
    float y=fract(vP.y/.24)*2.-1.;
    vec4 a=texture(tNoise,vec2((abs(n.x)>.6?s:vP.x)*.5,floor(vP.y/.24)*.37));
    n=normalize(n+vec3(0.,y*.9,0.));
    alb*=(.4+.8*a.g)*(1.-.75*pow(abs(y),6.));
    rough=mix(.85,.45,uWet);
  } else if(k==13){
    float d=mix(smoothstep(.46,.20,length(fract(vUv*vec2(6.,5.))-.5)),.42,sat(dist/16.));
    em=vec3(1.,.045,.012)*1.5*d+vec3(.86,.93,1.)*uShot.w*d*step(abs(vP.x-uShot.x),1.7)*3.;
    alb=vec3(.02);
    rough=.3;
  }
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,rough,on,led,L);
  if(uSpotN>0)spots(vW,frameAt(-vP.z),n,v,rough,L);
  vec3 E=L.d+ambient(n,vA,vB)*1.7*tunK*(1.-.6*und(vP))+glow;
  vec3 bd=normalize(vH),hb=beamE(vW);
  E+=hb*max(dot(n,bd),0.)+shotE(vP,n)+shopE(vP,n)+crossE(vP,n);
  vec3 c=alb*(1.-metal*mix(1.,.6,smoothstep(.08,.3,rough)))*E/PI+L.s*mix(vec3(.04),alb,metal); // зеркало само не светлеет
  if(metal>.4||rough<.45)c+=env(vP,reflect(-v,n),rough,vA,vB)*mix(vec3(.04+.3*pow(1.-sat(dot(n,v)),5.)),alb,metal);
  if(retro>0.){
    vec3 sq=normalize(uShot.xyz-vP);
    c+=rc*retro*.4*(hb*retroK(bd,v)*1.3*step(0.,dot(n,bd))+shotA(vP)*pow(max(dot(sq,v),0.),40.)*step(0.,dot(n,sq)));
  }
  c+=em;
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),.5);
}`;
