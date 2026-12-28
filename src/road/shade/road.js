// Шейдер полотна: асфальт шоссе, старая горная дорога, городская улица и грунтовка; разметка, износ, лужи,
// тени и фары машин, мокрое отражение.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';
import { BEAMS } from '../../draw/beam.js';
import { BAY_W, LOT, ROWS } from '../lot.js';
import { TOP } from '../canvas.js';
import { RING } from '../../water/flow.js';

/** К чему привязана точка полосы по ширине — те же номера, что TO в strip.js */
export const ANCHOR = /* glsl */ `
float anchor(float c,float x,vec4 W,vec4 K,float ox){
  if(c<.5)return x;
  if(c<1.5)return x+W.z;
  if(c<2.5)return x+W.w;
  if(c<3.5)return x+W.x;
  if(c<4.5)return x+W.y;
  if(c<5.5)return mix(W.x,W.y,x);
  if(c<6.5)return x+ox;
  if(c<7.5)return x+K.x;
  return x+K.y;
}
// линии полосы стоят на целых метрах дороги, а не едут вместе с машиной. uFace=-1 — игрок развернулся и едет обратно:
// длинный конец полосы смотрит туда
uniform float uFace;
uniform vec2 uSpan; // откуда и докуда эту дорогу рисовать, метров от машины
uniform vec4 uFork;
float line(float z,float st){
  float d=-z*uFace-mod(uRd.z,st),k=d-uFork.x;
  // у «носа» развилки поперечник меняется скачком: соседние линии встают на его метр и на следующий, иначе полотно
  // двух дорог тянулось бы клином от одной редкой линии до другой
  if(uFork.y>.5&&abs(k)<2.*st)d=uFork.x+(k>0.?1.:0.);
  return clamp(d,uSpan.x,uSpan.y);
}
// то же для земли: её высоты взяты через 4 м, поэтому она стыкуется строкой раньше, под широким асфальтом
float soilLine(float z,float st){
  float d=-z*uFace-mod(uRd.z,st),k=d-uFork.x;
  if(uFork.y>.5&&abs(k)<max(2.*st,4.5))d=uFork.x-(k>0.?0.:4.);
  return clamp(d,uSpan.x-4.,uSpan.y);
}
`;
/** Ковёр: слои 0–1 — листва и её нормали, 2–3 — хвоя. В альфе цвета очередь листа: покажи столько, сколько просят */
export const CARPET = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tCarpet;
const float TILE=1.6; // м в плитке
vec4 leaves(vec2 q,float need,float k,out vec3 n){
  vec2 u=q/TILE;
  vec4 c=texture(tCarpet,vec3(u,k)),m=texture(tCarpet,vec3(u,k+1.));
  float blur=smoothstep(.004,.03,max(fwidth(u.x),fwidth(u.y)));
  float on=smoothstep(1.-need-.015,1.-need+.015,c.a)*step(.01,c.a);
  n=vec3((m.x-.5)*1.9,m.z,-(m.y-.5)*1.9);
  return vec4(c.rgb*c.rgb*(.35+.65*m.z),mix(on,sat(need*.95),blur));
}
vec4 forestFloor(vec2 q,float leaf,float pine,float patch_,out vec3 n){
  vec3 n0,n1,n2;
  vec4 a=leaves(q,1.,0.,n0),b=leaves(q*mat2(.8,.6,-.6,.8)+.7,1.,2.,n1);
  vec4 d=leaves(q*mat2(.6,-.8,.8,.6)+.31,sat(leaf*(.45+1.3*patch_)),0.,n2);
  float k=smoothstep(.35,.65,pine+.5*(patch_-.5));
  vec3 c=mix(a.rgb,b.rgb*1.25,k);
  n=mix(n0,n1,k);
  c=mix(c,d.rgb,d.a*k);
  n=mix(n,n2,d.a*k);
  n=vec3(n.x,0.,n.z)*.8;
  return vec4(c,max(d.a,1.-k));
}`;
const f = x => (Number.isInteger(x) ? x + '.' : String(x));
/** Правый край стартовой площадки: то же, что rim() в lot.js */
const RIM = `float rimAt(float s){ return ${f(LOT.wall)}+${f(LOT.right - LOT.wall)}*smoothstep(${f(LOT.in[0])},${f(LOT.in[1])},s)*(1.-smoothstep(${f(LOT.out[0])},${f(LOT.out[1])},s)); }`;
export const roadVS =
  VERT +
  STAND +
  ANCHOR +
  /* glsl */ `
in vec4 col,aS;
out vec3 vP;
out vec2 vOpp; // встречное ли полотно; близость шпильки
out vec4 vA,vB,vL,vE,vR,vQ,vF;
#ifdef YARD
${RIM}
uniform vec3 uYard; // начало и конец площадки, метров от машины; на каком метре машина
void main(){
  float d=mix(uYard.x,uYard.y,position.z);
  vec3 p=vec3(mix(${LOT.left.toFixed(1)}-2.8,rimAt(d+uYard.z)+2.6,position.x),0.,-d);
  vP=p;
  vOpp=vec2(0.);
  vA=rd(d,3);
  vB=rd(d,4);
  vL=rd(d,9);
  vE=vR=vQ=vF=vec4(0.);
  gl_Position=stand(p);
}
#else
void main(){
  float d=line(position.z,aS.z);
  vec4 W=rd(d,6),S=rd(d,8),K=rd(d,10),A=rd(d,3),E=rd(d,7);
  vec3 p=vec3(anchor(aS.x,position.x,W,K,S.w),position.y+aS.w*K.z,-d);
  if(aS.x>5.5&&aS.x<6.5&&S.w<K.x-55.){
    p.x=K.x; // встречное полотно ушло за деревья: дальше его нет
    p.y-=.4;
  }
  vP=p;
  vOpp=vec2(col.w,K.w);
  vA=A;
  vB=rd(d,4);
  vL=rd(d,9);
  vE=vec4(A.xy,E.xy);
  vR=W;
  vQ=vec4(K.xyz,S.w);
  vF=rd(d,11);
  gl_Position=stand(p);
}
#endif
`;
export const roadFS =
  FRAG +
  CARPET +
  TOP +
  /* glsl */ `
in vec3 vP;
in vec2 vOpp;
in vec4 vA,vB,vL,vE,vR,vQ,vF;
uniform sampler2D tRefl,tReflV;
uniform vec4 uCarA[16],uCarB[16];
uniform float uCarV[16]; // скорость: по ней тянется след колёс в воде
uniform int uCarN;
uniform vec2 uJoin;
uniform float uXoff; // uXoff — у ветвей развилки узор асфальта общий, хотя оси разные
uniform vec2 uProjK;
// Щебень в битуме: карты строит texture/asphalt.py, квадрат — два метра. Второй слой повёрнут и чуть крупнее,
// слои сменяют друг друга пятнами, поэтому повтор не читается. На лёгком уровне слой один. Путь берём по модулю
// 400 м: в нём целое число плиток обоих слоёв, а на десятом километре точности уже не хватило бы на камешек
uniform sampler2D tAspN,tAspC;
float aH=.5; // высота: 0 — битум, 1 — верх камня
vec2 aG=vec2(0.); // уклон поверхности: вправо и вперёд по дороге
vec3 aC=vec3(1.); // цвет относительно среднего
void asphalt(vec2 q,float k){
  vec3 n=texture(tAspN,q*.5).rgb,c=texture(tAspC,q*.5).rgb;
  vec2 g=(n.gb-.5)*vec2(1.,-1.)/.45;
#if TAPS>3
  const vec2 R=vec2(.8,.6);
  vec2 u=vec2(dot(q,R),dot(q,vec2(-R.y,R.x)))*.4375+vec2(.31,.17);
  vec3 m=texture(tAspN,u).rgb,d=texture(tAspC,u).rgb;
  vec2 e=(m.gb-.5)*vec2(1.,-1.)/.45;
  k=smoothstep(.40,.60,k+(m.r-n.r)*.35);
  n.r=mix(n.r,m.r,k);
  g=mix(g,vec2(R.x*e.x-R.y*e.y,R.y*e.x+R.x*e.y),k);
  c=mix(c,d,k);
#endif
  aH=n.r;
  aG=g;
  aC=vec3(c.r,(c.r+c.g)*.5,c.g)*4.;
}
const Top BARE=Top(0.,0.,1.,0.,vec4(0.),vec2(0.),0.,0.,1.,vec3(0.));
// сколько краски осталось: колёса стирают её с верхушек камней, между камнями она лежит годами
float worn(float r,float g,float trk,float as){
  return smoothstep(aH*.86-.13-as,aH*.86+.13+as,.99-.62*smoothstep(.34,.72,r*.45+g*.55)-.22*trk);
}
vec3 bead=vec3(1.,.97,.88); // каким светом краска возвращает фары: стеклошарики сидят в ней самой
// краска, нарисованная кистью
void inked(Top t,float grit,float keep,float as,inout vec3 alb,inout float mark){
  if(t.paint.a<.02)return;
  // с верхушек камней краска сходит первой, во впадинах держится
  float e=mix(.10,.5,sat(as*4.+t.far*.3)),k=smoothstep(.5-e,.5+e,t.paint.a+(grit-.5)*.10+(.5-aH)*.5*sat(4.*t.paint.a*(1.-t.paint.a)))*keep;
  vec3 c=t.paint.rgb/t.paint.a;
  alb=mix(alb,c,k*.92);
  float glass=k*smoothstep(.1,.3,c.r); // шариков нет в чёрной замазке и в земле
  bead=mix(bead,c/max(c.r,.05),glass);
  mark=max(mark*(1.-k),glass);
}
// Поля трещин и битума режем порогом вместе с зерном: край выходит рваным и резким, хотя клетка карты — два сантиметра.
// Вернёт x — трещина, y — битум
vec2 broken(Top t,float grit,float aa,float as,inout vec3 alb,inout float mark){
  float e=.06+.4*sat(as*4.)+.2*t.far,grain=(aH-.5)*.12+(grit-.5)*.12,crk=smoothstep(.80-e,.80+e*.5,t.crack+grain)
    *min(1.,.05/max(aa,as*.2)),tar=smoothstep(.74-e,.74+e*.5,t.tar+grain)*min(1.,.11/max(aa,as*.4));
  alb*=1.-.82*crk;
  alb=mix(alb,vec3(.017,.017,.018),tar);
  mark*=1.-max(crk,tar*.9);
  return vec2(crk,tar);
}
float bx(vec2 d,vec2 h,float s){
  vec2 q=abs(d)-h;
  return smoothstep(s,-s,max(q.x,q.y));
}
float ln(float d,float h,float f){ return smoothstep(h+f,h-f,abs(d)); }
#ifdef YARD
uniform vec3 uYard;
${RIM}
#endif
void main(){
#ifndef YARD
  if(uFork.y>.5){
    // метр, на котором полотно двух дорог сужается до одной: косой лоскут рядом с «носом» закрывает асфальт соседней
    float k=-vP.z-uFork.x;
    if(k>.001&&k<1.&&(uFork.z>.5?vP.x<-1.27:vP.x>8.47))discard;
  }
#endif
  vec4 A=vA;
  if(vP.x>11.4||vP.x<-29.2)A.w=0.;
  vec3 p=vP,v=vV;
  float s=uS-p.z,D=-p.z,dist=length(v);
  v/=dist;
  farRow=1.-vL.x;
  float on=A.z,led=vB.x,tun=A.w;
#ifdef YARD
  const bool opp=false;
  const int kd=0;
  const float trk=0.,walk=0.;
  const vec4 vE=vec4(0.),vR=vec4(0.); // рядов здесь нет
  float u=0.,ud=0.,mark=0.,tar=0.,bump=1.,road=1.,pud=0.,rough=.9,wet=uWet;
  vec2 q=vec2(p.x,s);
  float X=p.x,aa=max(fwidth(p.x),.004),as=max(fwidth(p.z),.004);
  vec4 nA=texture(tNoise,q/8.),nB=texture(tNoise,q/64.+vec2(.37+s/512.,.37)),nC=texture(tNoise,vec2(X,s*.125)/2.),
    nD=texture(tNoise,q*1.);
  asphalt(vec2(X,mod(uS,400.)-p.z),nB.r*.6+nA.g*.4);
  float near=exp(-dist*.05),crk=0.;
  vec3 alb;
  Top t=top(p.x,D);
  vec2 G=t.slope;
  {
    // стартовая площадка: старый асфальт кусками, полосы машиномест, пятна масла; s здесь — метры от начала трассы
    s=D+uYard.z;
    float a=.064+(nA.r-.5)*.022+(nB.r-.5)*.026;
    a*=mix(.84,1.08,hash2(floor((q+.35*(nB.rg-.5))/vec2(4.1,17.))+7.))*t.tone; // клали полосами в разные годы
    alb=vec3(a,a*.985,a*.96)*mix(vec3(1.),aC,.9);
    // масло под моторами: пятно ближе к носу каждого места
    vec2 k=vec2((p.x-${f(ROWS[0].x)})/${f(BAY_W)}+.5,s-(${f(ROWS[0].s)})),oc=vec2(fract(k.x)-.5,(k.y-1.25)*.34);
    float oil=smoothstep(.17,.02,length(oc)+.22*(nA.r-.5))*step(-.5,k.x-.5)*step(k.x,${f(ROWS[0].n)});
    alb*=1.-.62*oil*(.5+.5*nD.r);
    inked(t,nD.r,worn(nC.r,nA.g,0.,as),as,alb,mark);
    vec2 z=broken(t,nD.r,aa,as,alb,mark);
    crk=z.x;
    tar=z.y;
    // к бордюрам сбились листья и песок
    float ed=min(p.x-${f(LOT.left)},rimAt(s)-p.x),lf=step(.74,texture(tNoise,q*2.3).r)*smoothstep(1.7,.1,ed+1.2*(nA.g-.5));
    alb=mix(alb,vec3(.060,.052,.040)*(.5+nA.r),smoothstep(1.3,.0,ed+.8*(nA.g-.5))*.6);
    alb=mix(alb,mix(vec3(.115,.045,.012),vec3(.13,.085,.02),nD.a),lf*near*.85);
    road=smoothstep(rimAt(s)+aa,rimAt(s)-aa,p.x)*max(step(${f(LOT.left)},p.x),1.-step(${f(LOT.isle[0])},s)*step(s,${f(LOT.isle[1])}));
  }
  s=uS-p.z;
  alb*=mix(1.,.56,wet*(1.-mark*.5));
  alb=mix(alb,vec3(.017,.017,.018),tar*(1.-pud));
#else
  // поперёк рядов: 0 — левый край нулевого ряда. Встречное полотно — то же самое в зеркале
  bool opp=vOpp.x>.5;
  float lw=opp?3.6:vE.y,u=opp?vQ.w-1.4-p.x:p.x-vE.x,
    e0=opp?0.:vE.z-vE.x,e1=opp?14.4:vE.w-vE.x,a0=opp?-1.4:vR.x-vE.x,a1=opp?17.8:vR.y-vE.x;
  float X=p.x+uXoff;
  vec2 q=vec2(X,s);
  float aa=max(fwidth(p.x),.004),as=max(fwidth(p.z),.004);
  vec4 nA=texture(tNoise,q/8.),nB=texture(tNoise,q/64.+vec2(.37+s/512.,.37)),nC=texture(tNoise,vec2(X,s*.125)/2.),
    nD=texture(tNoise,q*1.);
  asphalt(vec2(X,mod(uS,400.)-p.z),nB.r*.6+nA.g*.4);
#ifdef PLAIN
  Top t=BARE; // у боковой дороги своего полотна нет: по нему ещё не едут
#else
  Top t=top(p.x,D);
#endif
  vec2 G=t.slope; // уклон рельефа: колеи, ямы, края заплаток и краски
  float near=exp(-dist*.05);
  // вид покрытия меняется по рваной границе
  int kd=opp?0:int(rdi(D+(nB.g-.5)*14.+(nA.r-.5)*5.,8).x+.5);
  float ragged=kd==0?.4:kd==2?0.:.9,crumb=kd==1?.26*(nD.g-.5)+.10*(nC.r-.5):0.;
  float inL=u-a0+ragged*(nA.r-.5)+crumb,inR=a1-u-ragged*(nA.g-.5)+crumb,rim=min(inL,inR); // метров от обломанного края внутрь
  float road=smoothstep(-aa,aa,rim);
  if(kd==1)G.x+=(inL<inR?.55:-.55)*exp(-sq((rim-.012)/.022))*smoothstep(.05,.012,aa); // излом: асфальт толще земли на ладонь
  vec3 alb;
  float wet=vF.w*(1.-tun);
  float pud=0.,rough=.9;
  float mark=0.,wear=0.;
  float xl=mod(u,lw)-lw*.5,lane=floor(u/lw)+floor(uXoff/3.6+.5);
  float trk=exp(-sq((abs(xl)-.80)/.27))*step(e0,u)*step(u,e1);
  float ud=uOver.y<.5?0.:smoothstep(5.7,4.7,abs(p.z-uOver.x)+2.2*(nB.r-.5)+1.4*(nA.g-.5));
  wet*=1.-ud*(.90-.42*trk); // под путепроводом сухо, вода только в колеях
  float cz=1e3; // метры вдоль дороги до середины ближайшего перекрёстка
  if(kd==2&&uCross.y>0.){
    float k=clamp(floor((D-uCross.x)/uCross.y+.5),0.,floor((uCross.z-uCross.x)/uCross.y+.5));
    cz=D-uCross.x-k*uCross.y;
  }
  float tar=0.,bump=1.,lfA=0.; // листья поверх всего: сколько, цвет, нормаль
  vec3 lfC=vec3(0.),lfN=vec3(0.,1.,0.);
  if(kd==3){
    // просёлок: две укатанные мокрые колеи с отпечатком протектора, между ними и по краям комья, посередине дёрн
    vec4 g1=texture(tNoise,q/3.),g2=texture(tNoise,q/24.),g3=texture(tNoise,q*.9);
    float w=abs(xl)-.82+.16*(nB.r-.5),rut=exp(-sq(w/.34)),clod=smoothstep(.42,.70,g3.r*.6+nD.r*.4)*(1.-rut);
    vec3 clay=mix(vec3(.105,.074,.046),vec3(.062,.047,.033),g2.g)*(.50+.70*g1.g+.55*(nD.a-.5)*near);
    clay*=mix(1.,1.45,clod)*mix(1.,.50,rut);
    // протектор: ёлочка поперёк хода, местами затёрта
    float tread=smoothstep(.10,.32,abs(fract(s*9.+abs(w)*9.)-.5))*smoothstep(.13,.09,abs(w))*step(.42,g1.r+.2*(nB.g-.5));
    clay*=1.-.45*tread*near;
    // камешки и соломины лежат по одному, каждый под своим углом: повтор шума здесь сразу виден сеткой
    for(int i=0;i<2;i++){
      float cell=i==0?.23:.37;
      vec2 g=q/cell+float(i)*7.3,id=floor(g);
      float r1=hash2(id+float(i)*31.),r2=hash2(id+17.),r3=hash2(id+43.);
      vec2 d=(fract(g)-.5-.55*(vec2(r2,r3)-.5))*cell;
      float a=r1*37.,ca=cos(a),sa=sin(a);
      d=vec2(d.x*ca-d.y*sa,d.x*sa+d.y*ca);
      if(i==0)clay=mix(clay,vec3(.17,.155,.13)*(.6+.8*r2),step(.72,r3)*smoothstep(1.,.6,length(d/vec2(.021,.015)))*(1.-.8*rut)*near);
      else clay=mix(clay,vec3(.25,.19,.095)*(.6+.7*r3),step(.5,r2)*smoothstep(1.,.7,max(abs(d.x)/.09,abs(d.y)/(.004+aa)))*.8*near);
    }
    float grass=smoothstep(.50,.12,abs(xl)+.35*(nA.g-.5))*smoothstep(.30,.55,g2.r+.25*g1.r);
    alb=mix(clay,vec3(.040,.043,.018)*(.3+1.2*g1.r),grass*.85);
    // вода та же, что на асфальте: сколько её натекло в колею, посчитано; плёнка поверх глины неровная
    pud=smoothstep(1.7,3.8,t.pond*1000.*sat(wet*1.5)+wet*(2.6*rut+1.5*(nB.g-.5)+.9*(nA.g-.5)-.6-1.2*tread));
    alb*=mix(1.,.60,wet);
    bump=2.2;
  } else{
    float a=.074+(nA.r-.5)*.022+(nB.r-.5)*.02;
    if(kd==1)a=.088+(nA.r-.5)*.034+(nB.r-.5)*.034; // старый асфальт: крупный камень, светлее
    if(kd==2)a=.060+(nA.r-.5)*.016+(nB.r-.5)*.014;
    a*=1.-.20*trk;
    float cell=floor(s/32.);
    float h=hash2(vec2(cell,lane+31.));
    if(h<.13&&u>e0&&u<e1)a*=.70;
    else if(h>.93)a*=1.20;
    a*=1.-.10*trk;
    float seam=smoothstep(.035+aa,.0,abs(abs(xl)-lw*.45+.10*(nC.g-.5)))*.5*step(.35,nB.b+.3);
    a*=1.-seam;
    a*=t.tone;
    alb=vec3(a,a*.985,a*.96)*mix(vec3(1.),aC,.9);
    if(kd==1){
      // мох и прелые листья сбились к краям
      float ed=smoothstep(1.1,.1,min(u-a0,a1-u)+.9*(nA.g-.5));
      alb=mix(alb,vec3(.036,.044,.018)*(.5+nA.r),ed*.75);
      if(vF.x>.01){
        // листья на асфальте: у края сбились валиком, посередине редкие, из колеи их выдувает
        float e=max(rim,0.);
        // местами листву намело языками до самой краевой линии и дальше
        float side_=inL<inR?.21:.73;
        e=max(e-1.15*smoothstep(.50,.74,textureLod(tNoise,vec2(side_,s/23.),0.).g+.22*(nA.r-.5)),0.);
        float need=vF.x*(1.15*exp(-e/.30)+.34*exp(-e/1.2)+.10+.42*smoothstep(.52,.80,nB.g+.25*(nA.r-.5)))*(1.-.75*trk);
        vec4 F=leaves(q,sat(need),0.,lfN);
        lfA=F.a;
        lfC=F.rgb;
      }
    }
    if(vOpp.y>.01&&u>e0&&u<e1){
      // перед шпилькой: красная шершавая заливка и сужающие полосы по краям ряда
      float ed=min(abs(xl+lw*.5),abs(xl-lw*.5)),k=smoothstep(.30,.62,nA.g*.6+nD.r*.35+nC.r*.25)*vOpp.y;
      alb=mix(alb,vec3(.150,.044,.030)*(.7+.6*nD.a),k*.72);
      float bar=smoothstep(.16+as,.16-as,abs(fract(s/2.)-.5)*2.)*smoothstep(.62+aa,.62-aa,abs(ed-.30-.32))*min(1.,.32/as);
      alb=mix(alb,vec3(.40,.39,.36),bar*.75*vOpp.y*smoothstep(.2,.5,nA.g*.7+nD.r*.35));
    }
    wear=worn(nC.r,nA.g,trk,as);
    inked(t,nD.r,wear,as,alb,mark);
    // Вблизи всю разметку кладёт кисть (road/marking.js). Дальше листа линия тоньше пикселя, и хватает формулы
#ifdef PLAIN
    const bool off_=false;
#else
    bool off_=D>-uSheetOn.z&&D<uSheetOn.w;
#endif
    if(!off_){
      float w=kd==0?.085:.065,per=kd==2?8.:16.,ln_=0.;
      float dash=mix(smoothstep(.165+as/per,.165-as/per,abs(fract(s/per)-.5)),.33,sat(as/(per*.55)));
      float bk=floor(u/lw+.5),bu=bk*lw,db=abs(u-bu),thin=min(1.,.17/(aa*1.2)+.15);
      if(bu>e0+.4&&bu<e1-.4){
        float solid=0.;
        if(!opp){
          ivec2 mk=ivec2(rdi(D,7).zw+.5);
          int i=int(bk);
          solid=float(((mk.y>>(i-1))&1)!=((mk.y>>i)&1));
        }
        if(solid>.5)alb=mix(alb,vec3(.40,.20,.035),smoothstep(.055+aa,.055-aa,abs(db-.105))*wear*thin*.9);
        else ln_=smoothstep(w+aa,w-aa,db)*dash;
      }
      if(kd!=2)ln_=max(ln_,smoothstep(w*1.3+aa,w*1.3-aa,min(abs(u-e0),abs(u-e1))));
      ln_*=thin;
#ifdef PLAIN
      // перекрёсток: на нём линий нет, а на боковой дороге в своём ряду стоп-линия с обеих сторон
      float o=D-uJoin.x;
      if(uJoin.y>.5)ln_*=smoothstep(4.9,5.2,abs(o));
      if(uJoin.y>1.5)ln_=max(ln_,smoothstep(.2+as,.2-as,abs(abs(o)-6.2))*step(sign(o)*p.x,0.)*step(e0,u)*step(u,e1));
#endif
      alb=mix(alb,vec3(.46,.45,.41),ln_*wear*.92);
      mark=max(mark*(1.-ln_),ln_*wear);
    }
    alb*=mix(1.,.56,wet*(1.-mark*.5));
    if(kd==2&&u>e0&&u<e1){
      // люки; из некоторых идёт пар, их места повторяет vents() в road/city.js
      vec2 mc=vec2(xl-.35,mod(s+lane*11.3,41.)-20.);
      float r=length(mc);
      if(r<.42&&hash2(vec2(floor((s+lane*11.3)/41.),lane))<.55){
        float pt=step(.5,fract(mc.x*9.))*step(.5,fract(mc.y*9.));
        alb=mix(alb,vec3(.040,.038,.036)*(.7+.7*pt),smoothstep(.36,.34,r));
        alb*=1.-.7*ln(r-.36,.02,aa);
        pud*=.4;
        mark*=smoothstep(.34,.38,r);
      }
    }
  }
  float crk=0.;
  if(kd!=3&&!opp){
    vec2 z=broken(t,nD.r,aa,as,alb,mark);
    crk=z.x;
    tar=z.y;
  }
  float walk=0.;
#endif
  float stone=kd==3?0.:1.,fill=0.; // на грунтовке камня нет
#ifdef YARD
  const bool layered=true;
#else
  bool layered=kd!=3&&!opp;
#endif
  if(layered){
    // уровень воды над битумом, мм: плёнка дождя, стёкшее в колею и лужа. Камень возвышается на два с половиной
    // там, где воду считает flow.js, плёнка уже входит в глубину
    float skim=mix(.30,.95,uPool.x>.5?t.far:1.);
    float lv=wet*(skim+1.1*(nB.g-.5)+.7*(nA.g-.5)+.9*trk*(1.-.5*nC.r)+.5*crk)+t.pond*1000.*sat(wet*1.5);
    fill=smoothstep(-.35,.45,lv-aH*2.5);
    pud=smoothstep(1.7,3.8,lv);
  } else{
    pud=mix(pud,sat(pud*1.55-aH*.55*(1.-pud)),stone);
    fill=stone*wet*sat(max(pud,smoothstep(aH-.10,aH+.16,.36+.42*(nB.g-.5)+.22*(nA.g-.5)))); // где вода выше камня
  }
  float soil=1.-road;
#ifndef YARD
  if(kd==2&&!opp){
    // тротуар: плитка, гранитный бордюр, заезды на перекрёстках
    float out_=max(a0-u,u-a1);
    walk=step(0.,out_)*smoothstep(6.2,6.8,abs(cz));
    vec2 t=vec2(p.x,s)/vec2(.40,.40),f=abs(fract(t)-.5),id=floor(t);
    float js=smoothstep(.485-.6*aa,.5,max(f.x,f.y))*sat(1.3-aa*7.);
    vec3 tile=mix(vec3(.105,.102,.096),vec3(.135,.128,.118),hash2(id))*(.8+.4*nA.g);
    tile*=1.-.55*js;
    float kb=smoothstep(.20,.17,out_);
    tile=mix(tile,vec3(.19,.18,.17)*(.75+.5*nD.a)*(1.-.5*smoothstep(.485,.5,abs(fract(s/1.0)-.5))),kb);
    alb=mix(alb,tile*mix(1.,.58,wet),walk);
    pud=mix(pud,smoothstep(.56,.72,nB.g*.7+(nA.g-.5)*.4+.12)*wet*.8,walk);
    mark*=1.-walk;
    tar*=1.-walk;
    road=max(road,max(walk,smoothstep(6.8,6.2,abs(cz))));
    soil=1.-road;
  }
#endif
  if(soil>.01){
    vec4 g1=texture(tNoise,q/4.),g2=texture(tNoise,q/32.);
    vec3 gr=mix(vec3(.030,.034,.017),vec3(.055,.043,.027),g2.g)*(.45+.9*g1.g);
    if(kd==1)gr=mix(vec3(.072,.068,.060),vec3(.040,.040,.026),smoothstep(.35,.65,g2.g))*(.5+.8*g1.g); // бетонный лоток
    if(kd==3)gr=mix(vec3(.060,.046,.024),vec3(.040,.034,.016),g2.g)*(.35+.9*g1.g);
    alb=mix(alb,gr,soil);
    pud*=road;
  }
  // свет фонарей с тенями от машин
  vec3 E=ambient(vec3(0.,1.,0.),A,vB)*1.7*(1.-.6*und(p));
  vec3 LP4[4];
  vec3 LE[4];
  vec3 lc=lampCol(led)*on*330.;
  int m=0;
  if(on>.01){
    for(int f=0;f<2;f++){
      float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
      for(int j=0;j<2;j++){
        float kk=k+float(j)*sd;
        float lz=uS-(kk+off)*LP;
        vec2 lx=lampX(f,lz);
        vec3 l=vec3(lx.x,10.4,lz)-p;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        LP4[m]=l;
        LE[m]=lc*(lampOn(kk*2.+float(f))*lx.y*brg(p,lz)*cutoff(lx.x-p.x)*(l.y*l.y*(.45+1.1*(1.-l.y))/r2));
        m++;
      }
    }
  }
  float ao=1.,wake=0.;
#ifdef YARD
  // фонари самой площадки: свет и тени машин от каждого
  vec3 SP[6];
  float ss[6];
  mat3 fr=frameAt(D);
  for(int i=0;i<6;i++){
    SP[i]=normalize((uSpot[i].xyz-vW)*fr);
    ss[i]=1.;
  }
#endif
  vec3 pool=vec3(0.);
  vec4 sh=vec4(1.);
  for(int i=0;i<uCarN;i++){
    vec4 a=uCarA[i],b=uCarB[i];
    vec2 d=p.xz-a.xy;
    if(abs(d.x)>14.||abs(d.y)>a.w+70.)continue;
    float cy=cos(b.x),sy=sin(b.x);
    vec2 dl=vec2(d.x*cy+d.y*sy,-d.x*sy+d.y*cy);
    if(abs(dl.y)<a.w+9.){
      ao*=1.-.93*bx(dl,a.zw-vec2(.04,.10),.34);
      if(uCheap<.5)for(int j=0;j<m;j++){
        vec2 o=LP4[j].xz/LP4[j].y;
        o=vec2(o.x*cy+o.y*sy,-o.x*sy+o.y*cy);
        float h=b.w;
        sh[j]*=1.-.96*max(bx(dl+o*h*.34,a.zw,.07+h*.05),bx(dl+o*h*.86,a.zw*vec2(.84,.62),.10+h*.09));
      }
#ifdef YARD
      if(abs(dl.x)<a.z+7.&&abs(dl.y)<a.w+7.)for(int j=0;j<6;j++){
        if(j>=uSpotN||uSpotC[j].w<.5||SP[j].y<.26)continue; // тень даёт только фонарь на столбе, и не из дальнего угла
        vec2 o=SP[j].xz/max(SP[j].y,.12);
        o=vec2(o.x*cy+o.y*sy,-o.x*sy+o.y*cy);
        float h=b.w;
        ss[j]*=1.-.94*max(bx(dl+o*h*.34,a.zw,.07+h*.05),bx(dl+o*h*.86,a.zw*vec2(.84,.62),.10+h*.09));
      }
#endif
    }
    float bk=dl.y-a.w;
    if(bk>-1.&&uCarV[i]>5.){
      // колесо отжало воду: секунду за ним тянется тусклый след, потом плёнка смыкается
      float far=bk/(uCarV[i]*.55);
      if(far<3.)wake=max(wake,exp(-sq((abs(dl.x)-a.z*.86)/.15))*exp(-max(far,0.)));
    }
    if(bk>.3&&bk<14.){
      float hb=bk*bk+.72;
      pool+=vec3(1.,.035,.015)*(1.1+10.*b.y)*exp(-sq(dl.x/(.42*bk+.75))-2.4/(bk*bk))*.85/(hb*sqrt(hb))*step(.01,b.z
        +b.y);
    }
  }
  for(int j=0;j<m;j++)E+=LE[j]*sh[j]*clamp(1.+(G.y*LP4[j].z-G.x*LP4[j].x)*(1.-pud)/LP4[j].y,0.,2.); // бок линии и край ямы ловят свет фонаря
  {
    float df=max(p.z+uTun.x,-uTun.y-p.z);
    if(df>0.&&df<60.)E+=vec3(.62,.44,.235)*.62*(1.-df/sqrt(df*df+33.))*smoothstep(13.,6.,abs(u-8.2))*(1.-tun);
  }
  if(kd==2)E+=shopE(p,vec3(0.,1.,0.))+crossE(p,vec3(0.,1.,0.));
  E*=ao;
  // две свои лампы, у каждой свой угол: у бугра две тени, у камня два освещённых бока
  vec3 hb=vec3(0.),hd=vec3(0.),sheen=vec3(0.);
  {
    mat3 ax=frameAt(D);
    float fine=stone*smoothstep(.16,.03,as)*(1.-.92*fill);
    vec3 nm=normalize(vec3(-(aG.x*fine+G.x*(1.-pud)),1.,aG.y*fine+G.y*(1.-pud)));
    // вода между камней почти ровная; её дорожку рвут камни, которые торчат наружу
    vec3 nw_=normalize(vec3((-aG.x*stone+(nA.r-.5)*.05)*mix(1.,.10,fill)-G.x*(1.-pud),1.,(aG.y*stone+(nC.r-.5)*.05)*mix(1.,.10,fill)+G.y*(1.-pud)));
    float cut0=mix(mix(1.,.70+.60*aH,near),1.,max(fill,pud));
    for(int i=0;i<${BEAMS};i++){
      // чужие фары: светят издалека и низко, поэтому каждый бугор и камень отбрасывает тень
      if(i>=uBmN)break;
      vec3 l,q=vec3(-uBmD[i].y,0.,uBmD[i].x)*uBmK[i].x*ax; // q — от середины машины к правой лампе
      float e=beamI(i,vW,0.,l);
      if(e<1e-5)continue;
      vec3 d=-l*ax,C=uBmC[i]*(e*LAMP);
      l=normalize(d);
      float nl=max(dot(nm,l),0.);
      pool+=C*mix(max(l.y,0.)+.06,nl*.95+.03,fine*.85+.15*(1.-pud));
      // навстречу свету асфальт блестит, и сухой тоже: по этому блеску и видна тень того, кто едет впереди. Блик у каждой
      // лампы свой. Камень рассеивает широко, вода между камней — узкой дорожкой
      vec2 on2=uBmK[i].yz/max(uBmK[i].y+uBmK[i].z,.01);
      float a1=sq(mix(mix(.46,.34,wet),.10,pud)),a2=sq(mix(mix(.15,.085,fill),.03,pud)),film=wet*mix(.30,.75,fill)*cut0;
      for(int k=0;k<2;k++){
        float part=k==0?on2.x:on2.y;
        if(part<.01)continue;
        l=normalize(k==0?d-q:d+q);
        nl=max(dot(nm,l),0.);
        vec3 h=normalize(l+v);
        float nh=dot(nm,h),z=nh*nh*(a1-1.)+1.,ny=max(l.y,0.),nw=dot(nw_,h),y=nw*nw*(a2-1.)+1.,nv=max(v.y,.02);
        sheen+=C*(part*(.03+.97*pow(1.-max(dot(l,h),0.),5.))*((1.-film)*nl*a1/(PI*z*z)*smithV(nl,nv,a1)
          +film*ny*a2/(PI*y*y)*smithV(ny,nv,a2)));
      }
    }
    E+=pool*mix(1.,.6,wet)*mix(ao,1.,.3);
    for(int i=0;i<2;i++){
      float e=headE(i,vW);
      if(e<=0.)continue;
      vec3 l=normalize((uHead[i].xyz-vW)*ax);
      float up=l.y/max(length(l.xz),.02),sh=mix(1.,smoothstep(-.035,.035,up-t.hor*max(l.z,0.)),1.-pud);
      hb+=HEAD*e;
      hd+=HEAD*e*mix(max(l.y,0.)+mix(.30,.13,wet), // сухой камень возвращает косой свет назад, мокрый уводит вперёд
        max(dot(nm,l),0.)*.95+.035,fine*.85+.15*(1.-pud))*sh*(1.-.35*wet);
    }
  }
  E+=hd+shotE(p,vec3(0.,1.,0.))*ao;
  vec3 c=alb*E/PI+sheen*road*mix(ao,1.,.3);
  c+=bead*mark*hb*mix(.15,.05,wet); // стеклошарики: 150 мкд/м²·лк на сухой разметке, 50 под водой, как в EN 1436
  if(uSpotN>0){
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    vec3 nq=normalize(vec3(-aG.x*stone+(nA.r-.5)*.05,1.,aG.y*stone+(nC.r-.5)*.05)*vec3(mix(1.,.10,fill),1.,mix(1.,.10,fill)));
#ifdef YARD
    float a2=sq(sq(mix(.36,.12,pud)))+1e-4;
    for(int i=0;i<6;i++){
      if(i>=uSpotN)continue;
      vec3 l=(uSpot[i].xyz-vW)*fr;
      float r2=dot(l,l);
      vec3 C=uSpotC[i].rgb/(r2+uSpot[i].w)*ss[i];
      l*=inversesqrt(r2);
      C*=mix(1.,smoothstep(.0,.8,l.y),uSpotC[i].w);
      float nl=max(dot(nq,l),0.);
      q.d+=C*(nl*.93+.07);
      vec3 h=normalize(l+v);
      float nh=max(dot(nq,h),0.),lh=max(dot(l,h),.05),z=nh*nh*(a2-1.)+1.;
      q.s+=C*(nl*a2/(PI*z*z)*.25/(lh*lh));
    }
#else
    spots(vW,frameAt(D),nq,v,mix(.36,.12,pud),q);
#endif
    c+=(alb*q.d/PI+q.s*.045*wet*road)*ao;
  }
  // мокрое отражение: плоское, растянутое по вертикали, как на настоящем асфальте
  vec3 r0=vec3(-v.x,v.y,-v.z);
  float F=.022+.978*pow(1.-sat(v.y),5.);
  float film=kd==3?.10:kd==1?mix(.26,.44,trk):mix(.34,.58,trk);
  if(walk>.5)film=.40;
  float k=mix(film*wet,1.,pud)*road*(1.-mark*.35);
  k=mix(k,.72*wet+.12,tar*(1.-pud));
  vec2 sl=(vec2(nD.r,nC.r)-.5)*mix(.085,.012,pud)*mix(.35,1.,near)*bump+(nA.rg-.5)*mix(.030,.006,pud)*bump;
  rough=mix(mix(.30,.21,trk),.055,pud);
  rough=mix(rough,.13,tar*(1.-pud));
  rough=mix(.42,rough,sat(wet*1.4));
  wake*=wet;
  k*=1.-.22*wake;
  float cut=mix(mix(1.,.70+.60*aH,near),1.,max(fill,pud)); // световую дорожку рвут камни, которые торчат из воды
  sl+=vec2(-aG.x,aG.y)*stone*.22*(1.-.9*fill)*mix(.25,1.,near);
  sl+=vec2(-G.x,G.y)*.8*(1.-pud);
  vec2 rg=vec2(0.);
  sl+=t.wave.xy*vec2(-1.,1.)*.55*pud; // волна от колёс и течение
  if(uCheap<.5&&pud>.02&&uPool.x>.5&&dist<30.){
    vec2 w=textureLod(tRing,vec2(p.x,D)/${RING.toFixed(2)}+vec2(0.,uPool.y),0.).ba*smoothstep(30.,12.,dist);
    sl+=vec2(-w.x,w.y)*.8*pud;
    rg=w*14.*pud;
  }
  if(uCheap<.5&&road>.01){
    vec2 uv=gl_FragCoord.xy/uRes;
    uv.y=1.-uv.y;
    float jt=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(floor(uTime*60.)*37.,floor(uTime*60.)*17.),256.)),0).a;
    float spread=.016*uProjK.y;
    vec3 rf=vec3(0.);
    float ws=0.;
    for(int i=0;i<TAPS;i++){
      float t=(float(i)+jt)/float(TAPS)*2.-1.;
      float w=exp(-t*t*2.);
      vec2 o=vec2(sl.x*.30,t*spread+sl.y*uProjK.y*.45);
      vec3 z=textureLod(tRefl,clamp(uv+o,vec2(.002),vec2(.998)),.7).rgb;
      rf+=min(z,vec3(60.))*w;
      ws+=w;
    }
    rf/=ws;
    vec3 rs=textureLod(tReflV,clamp(uv+vec2(sl.x*.22,sl.y*.5),vec2(.004),vec2(.996)),0.).rgb;
    rf=mix(rs*cut,rf,sat(pud*1.15)*(1.-.6*wake));
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y)*vec3(1.,0.,1.)*.8);
    vec3 le=vec3(0.);
    if(tun>.01)le=env(p,rr,rough,A,vB)*tun*.8*wet;
    c=mix(c,rf+le,sat(F*k*ao));
    c+=le*F*k*.35*ao;
    vec3 ns=normalize(vec3(-aG.x*stone+(nA.r-.5)*.05,1.,aG.y*stone+(nC.r-.5)*.05)*vec3(mix(1.,.10,fill),1.,mix(1.,.10,fill)));
    ns=normalize(ns+vec3(rg.x*.05,0.,rg.y*.05));
    float al=mix(mix(mix(.17,.12,nA.g)*(1.-.26*trk)*(1.-.45*tar),.085,fill),.022,pud)*(1.+1.1*wake);
    c+=lampStreaks(p,v,ns,al,on,led)*wet*road*(1.-mark*.25)*mix(.62,1.,pud)*mix(.35,1.,ao)*cut*(1.-.15*wake);
  } else{
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y));
    c=mix(c,env(p,rr,rough,A,vB),sat(F*k*ao));
    if(road>.01){
      vec3 ns=normalize(vec3((nA.r-.5)*.06+(nC.g-.5)*.05,1.,(nC.r-.5)*.07)*vec3(mix(1.,.2,pud),1.,mix(1.,.2,pud)));
      c+=lampStreaks(p,v,ns,mix(mix(.145,.095,nA.g),.028,pud),on,led)*wet*road*(1.-mark*.25)*mix(.40,.85,pud)*mix(.35,
        1.,ao)*cut;
    }
  }
#ifndef YARD
  if(lfA>.004){
    vec3 ln_=normalize(vec3(lfN.x,.62,lfN.z)),bd=normalize(vH);
    vec3 El=E-hd+hb*(.10+.90*max(dot(ln_,bd),0.));
    vec3 lc_=lfC*mix(1.,.6,wet)*El/PI+hb*.05*wet*pow(max(dot(ln_,normalize(bd+v)),0.),20.);
    c=mix(c,lc_,lfA);
  }
#endif
  outC=vec4(safe(fog(c,p,dist,A,vB)),.5);
}`;
