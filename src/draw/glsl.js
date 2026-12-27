// Общие куски GLSL: изгиб дороги, фонари, фары, небо, туман.
import { LAMPX } from '../road/fork.js';
import { AIR } from '../road/plan.js';
import { BEAM } from './beam.js';
import { STREET } from './street.js';

const ROAD = /* glsl */ `
uniform sampler2D tRoad;
uniform vec4 uRd; // сдвиг строки, сдвиг земли, путь по модулю 16 м, курс по компасу
uniform float uMirror;
vec4 rd(float d,int r){
  float t=clamp(d+uRd.x,0.,1278.99);
  int i=int(t);
  return mix(texelFetch(tRoad,ivec2(i,r),0),texelFetch(tRoad,ivec2(i+1,r),0),t-float(i));
}
// целые величины между метрами не смешиваются
vec4 rdi(float d,int r){ return texelFetch(tRoad,ivec2(int(clamp(d+uRd.x+.5,0.,1279.)),r),0); }
uniform vec4 uTube; // труба съезда: где её середина поперёк дороги, начало и конец от машины, есть ли она рядом
float tube(vec3 p){
  return uTube.w*step(abs(p.x-uTube.x),4.76)*step(p.y,5.9)*smoothstep(uTube.y-.6,uTube.y+1.6,-p.z)*smoothstep(uTube.z+.6,uTube.z-1.6,-p.z);
}
// в трубе свет тот же, что в туннеле, а уличных фонарей нет
vec4 tubed(vec3 p,vec4 A){
  float t=tube(p);
  return vec4(A.xy,A.z*(1.-t),mix(A.w,1.,t));
}
`;
/**
 * Вершинный пролог. Мир живёт в координатах дороги: x поперёк, y над полотном, z = −путь от машины.
 * stand() ставит точку на настоящее место и готовит всё, что нужно свету: взгляд и свою фару в осях дороги.
 */
export const VERT = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D;
${ROAD}
uniform vec3 uCam;
uniform vec4 uBeam;
vec3 place(vec3 w){ return rd(-w.z,0).xyz+rd(-w.z,1).xyz*w.x+rd(-w.z,2).xyz*w.y; }
vec4 screen(vec3 q){ return projectionMatrix*viewMatrix*vec4(q,1.); }
// uMirror=-1 рисует отражение в плоскости дороги
vec4 toClip(vec3 w){
  vec4 c=screen(place(vec3(w.x,w.y*uMirror,w.z)));
  c.y*=uMirror;
  return c;
}
`;
export const STAND = /* glsl */ `
out vec3 vW,vV,vH; // место в пространстве; к камере и к своей фаре — в осях дороги
vec4 standIn(vec3 w,vec3 P,vec3 R,vec3 U){
  vec3 B=cross(R,U),q=P+R*w.x+U*w.y,m=P+R*w.x+U*(w.y*uMirror),e=uCam-m,h=uBeam.xyz-q;
  vW=q;
  vV=vec3(dot(e,R),dot(e,U)*uMirror,dot(e,B));
  vH=vec3(dot(h,R),dot(h,U),dot(h,B));
  vec4 c=screen(m);
  c.y*=uMirror;
  return c;
}
vec4 stand(vec3 w){ return standIn(w,rd(-w.z,0).xyz,rd(-w.z,1).xyz,rd(-w.z,2).xyz); }
`;

/** Свет, небо и туман — без выходов, чтобы годилось и вершинным шейдерам */
export const LIGHT = /* glsl */ `
uniform sampler2D tNoise, tLamp;
uniform float uS, uTime, uWet;
uniform vec2 uRes, uTun;
uniform vec4 uBeamI; // горят ли, дальний, наклон, обе ли лампы целы
uniform float uFlash,uFill;
uniform float uShade; // 1 — рисуем карту теней: нужна только глубина
uniform float uCheap; // 1 — вид для зеркала или мокрой дороги: он мелкий и размытый, подробности там не видны
uniform vec4 uShot;
uniform vec4 uShotC;
uniform vec2 uOver;
uniform vec4 uAir; // ветер: вправо и назад по дороге, м/с; порыв 0…1; сила дождя
const float LP=32., PI=3.14159265;
#define sq(x) ((x)*(x))
float sat(float x){ return clamp(x,0.,1.); }
float hash1(float n){ return fract(sin(n*12.9898)*43758.5453); }
float hash2(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec3 lampCol(float led){ return mix(vec3(1.,.55,.205),vec3(.74,.90,1.)*.92,led); }
// каждый фонарь живёт своей жизнью: часть не горит, часть мигает
float lampOn(float k){ return texelFetch(tLamp,ivec2(int(mod(k+.5,256.)),0),0).r; }
${LAMPX}

${STREET}
// путепровод: uOver — где его середина и есть ли он рядом. und — точка под плитой, brg — доходит ли до точки свет фонаря
float und(vec3 p){ return uOver.y<.5?0.:smoothstep(6.4,3.8,abs(p.z-uOver.x))*step(p.y,6.3)*step(abs(p.x+9.),35.); }
float brg(vec3 p,float lz){
  if(uOver.y<.5||p.y>6.1||abs(p.x+9.)>35.)return 1.;
  float i=1./(10.4-p.y),a=mix(p.z,lz,(6.3-p.y)*i)-uOver.x,b=mix(p.z,lz,(8.5-p.y)*i)-uOver.x;
  return smoothstep(-.18,.30,max(min(a,b)-5.5,-max(a,b)-5.5));
}

vec3 sky(vec3 d,float town){
  float h=max(d.y,0.);
  vec3 hor=mix(vec3(.00007,.00008,.00011),vec3(.0011,.0008,.0006),town),
    zen=mix(vec3(.00004,.00005,.00007),vec3(.00013,.00012,.00013),town);
  vec3 c=mix(zen,hor,exp(-h*7.));
  float ch=cos(uRd.w),sh=sin(uRd.w);
  vec2 q=vec2(d.x*ch-d.z*sh,d.x*sh+d.z*ch)/(d.y+.16);
  float n=texture(tNoise,q*.035+uTime*.0004).g*.65+texture(tNoise,q*.11-uTime*.0006).g*.35;
  return c*(.45+1.15*n);
}

#ifndef LAMPS
#define LAMPS 4
#endif
// Светильник бросает свет вдоль дороги и на неё. Дальше пятнадцати метров вбок его отсекает рефлектор: за обочиной темно
float cutoff(float side){ float q=side/13.; q*=q; return 1./(1.+q*q*q); }
float smithV(float nl,float nv,float a2){ return .5/(nl*sqrt(nv*nv*(1.-a2)+a2)+nv*sqrt(nl*nl*(1.-a2)+a2)+1e-4); }
float farRow=1.; // есть ли третий ряд светильников, над встречным полотном
vec3 lampStreaks(vec3 p,vec3 v,vec3 n,float al,float on,float led){
  if(on<.01)return vec3(0.);
  float s=uS-p.z,a2=al*al,nv=max(dot(n,v),.004),k0=floor(s/LP),dir=v.z>=0.?1.:-1.,side=smoothstep(.88,.45,abs(v.z));
  vec3 c=vec3(0.); // при взгляде поперёк дороги нужен и фонарь за точкой, иначе блик обрезан посередине кадра
  // дальше четвёртого фонаря на блик приходится меньше двух процентов света, третий ряд виден только вблизи
  for(int j=-1;j<LAMPS;j++)for(int f=0;f<3;f++){
    if((j<0&&side<.01)||(f==2&&(farRow<.5||j>1)))continue;
    float off=f==1?.5:0.,k=k0+(dir>0.?float(j)+(f==1?0.:1.):-float(j));
    if(f==1&&j==0&&(s-(k+.5)*LP)*dir>LP*.5)continue;
    float lz=uS-(k+off)*LP;
    vec2 lx=lampX(f,lz);
    vec3 l=vec3(lx.x,10.4,lz)-p;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float nl=max(dot(n,l),0.);
    vec3 h=normalize(l+v);
    float nh=dot(n,h),lh=max(dot(l,h),0.),q=nh*nh*(a2-1.)+1.,dn=max(l.y,0.);
    float F=.02+.98*pow(1.-lh,5.);
    c+=vec3(dn*(.45+1.1*(1.-dn))/r2*nl*a2/(PI*q*q)*smithV(nl,nv,a2)*F*lampOn(k*2.
      +(f==1?1.:0.))*lx.y*exp(-sqrt(r2)*.0045)*(j<0?side:1.))*cutoff(lx.x-p.x)*brg(p,lz);
  }
  return c*lampCol(led)*on*330.;
}

struct Lit{
  vec3 d;
  vec3 s;
};
void light(vec3 L,vec3 col,vec3 p,vec3 n,vec3 v,float a2,inout Lit o){
  vec3 l=L-p;
  float r2=dot(l,l);
  l*=inversesqrt(r2);
  float nl=max(dot(n,l),0.);
  if(nl<=0.)return;
  float dn=max(l.y,0.);
  vec3 E=col*(nl*dn*(.45+1.1*(1.-dn))/r2);
  o.d+=E;
  vec3 h=normalize(l+v);
  float nh=max(dot(n,h),0.),lh=max(dot(l,h),.05),q=nh*nh*(a2-1.)+1.;
  o.s+=E*(a2/(PI*q*q))*.25/(lh*lh);
}
// ближайшие фонари двух рядов
void lamps(vec3 p,vec3 n,vec3 v,float rough,float on,float led,inout Lit o){
  if(on<.01)return;
  float s=uS-p.z,a2=sq(rough*rough)+1e-5;
  vec3 col=lampCol(led)*on*330.;
  for(int f=0;f<2;f++){
    float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
    for(int j=0;j<2;j++){
      float kk=k+float(j)*sd;
      {
        float lz=uS-(kk+off)*LP;
        vec2 lx=lampX(f,lz);
        light(vec3(lx.x,10.4,lz),col*(lampOn(kk*2.+float(f))*lx.y*cutoff(lx.x-p.x)*brg(p,lz)),p,n,v,a2,o);
      }
    }
  }
}
// отражение ряда фонарей в глянце: пересечение луча с плоскостью светильников
vec3 envLamps(vec3 p,vec3 r,float rough,float on,float led){
  if(r.y<.03||on<.01)return vec3(0.);
  float t=(10.4-p.y)/r.y;
  if(t>220.)return vec3(0.);
  vec3 h=p+r*t;
  float s=uS-h.z,w=rough*rough*t*1.15+.02;
  float ka=floor(s/LP+.5),kb=floor(s/LP);
  float za=s-ka*LP,zb=s-(kb+.5)*LP,sx=w+.16,sz=w+.42;
  vec2 xa=lampX(0,h.z),xb=lampX(1,h.z),xc=lampX(2,h.z);
  float a=exp(-sq((h.x-xa.x)/sx)-sq(za/sz))*lampOn(ka*2.),b=exp(-sq((h.x-xb.x)/sx)-sq(zb/sz))*lampOn(kb*2.+1.)*xb.y,
    c=farRow*exp(-sq((h.x-xc.x)/sx)-sq(za/sz));
  return lampCol(led)*on*(a+b+c)*240.*(.16*.42)/(sx*sz)*exp(-t*.006);
}
// трубка на потолке туннеля: шесть метров — одна. Какая-то перегорела, какие-то закоптились
float tubeOn(float s,vec3 p){
  float h=hash1(floor(s/6.)*1.7+step(tube(p)>.5?uTube.x:.8,p.x)*31.);
  return h<.05?.015:h<.18?.42:.85+.3*fract(h*17.);
}
// окружение для отражений: небо, фонари, тёмный край с огнями, мокрая дорога снизу, потолок туннеля
vec3 env(vec3 p,vec3 r,float rough,vec4 A,vec4 B){
  vec3 c;
  float on=A.z,tn=A.w;
  if(r.y>0.){
    c=sky(r,B.z)*1.3;
    float az=atan(r.x,-r.z)+uRd.w;
    float ridge=.035+.10*texture(tNoise,vec2(az*.7,.13)).g+.03*texture(tNoise,vec2(az*4.,.4)).r;
    float blk=smoothstep(ridge+.03+rough*.4,ridge-.02-rough*.4,r.y);
    vec3 w=mix(vec3(.0002),vec3(.045,.028,.014)*step(.62,texture(tNoise,vec2(az*9.,r.y*22.)).r),B.z*(1.-rough));
    c=mix(c,w,blk);
  } else{
    float k=1.-exp(r.y*7.);
    c=mix(vec3(.010,.009,.008),lampCol(B.x)*.050,k)*mix(.18,1.,max(on,tn));
  }
  c+=envLamps(p,r,rough,on,B.x);
  if(uCross.y>.5){
    vec4 st=cityEnv(p,r,rough);
    c=mix(c,st.rgb,st.a);
  }
  if(uOver.y>.5&&r.y>0.){
    float zz=p.z+r.z*(6.3-p.y)/max(r.y,.02)-uOver.x;
    c=mix(c,vec3(.010,.009,.008)*(1.+on),smoothstep(6.2,5.0,abs(zz))*step(p.y,6.2));
  }
  if(tn>.01){
    vec4 T=vec4(-8.5,10.4,-3.6,5.2); // стены и два ряда ламп
    if(tube(p)>.5)T=uTube.x+vec4(-4.7,4.7,-1.8,1.8);
    float tx=(r.x>0.?T.y-p.x:T.x-p.x)/(abs(r.x)<1e-3?1e-3:r.x),ty=r.y>1e-3?(5.7-p.y)/r.y:1e3;
    vec3 w;
    if(ty<tx){
      float x=p.x+r.x*ty,z=uS-(p.z+r.z*ty);
      float ws=rough*rough*max(ty,0.)+.10;
      w=vec3(.05,.036,.02)+vec3(1.,.72,.40)*9.8*(exp(-sq((x-T.z)/ws))
        +exp(-sq((x-T.w)/ws)))*(.10/ws)*mix(smoothstep(.18,.12,abs(fract(z/6.)-.5)),.3,sat(rough*2.))
        *tubeOn(z,vec3(x,p.yz));
    } else{
      float y=p.y+r.y*tx;
      w=vec3(.16,.115,.062)*smoothstep(-.2,2.8,y);
    }
    c=mix(c,w,tn*step(-.02,r.y));
  }
  return c;
}
// сглаживание тянет данные за край грани: режем минус и NaN. Проверка по битам: от isnan() Metal отключает быструю математику во всём шейдере, кадр дорожает вдвое
vec3 safe(vec3 c){
  uvec3 b=floatBitsToUint(c)&0x7fffffffu;
  return clamp(mix(c,vec3(0.),greaterThan(b,uvec3(0x7f800000u))),vec3(0.),vec3(420.));
}
${BEAM}
// катафот шлёт свет туда, откуда он пришёл, в конус около градуса. Издали глаз почти там же, где фара, а в семи метрах
// уже в стороне: поэтому знаки горят одинаково со ста метров и с двадцати, а корма вплотную не слепит. l — к фаре, v — к глазу
float retroK(vec3 l,vec3 v){
  return .04+.96/(1.+(1.-dot(l,v))*4000.);
}
// один яркий местный источник: вспышка камеры, фары свидетеля, шар дорожников или навес заправки
vec3 shotE(vec3 p,vec3 n){
  if(uShot.w<.001)return vec3(0.);
  vec3 q=uShot.xyz-p;
  float r2=dot(q,q);
  return uShotC.rgb*(uShot.w*46./(r2+uShotC.w)*max(dot(n,q)*inversesqrt(r2)*.92+.08,0.));
}
vec3 shotA(vec3 p){
  if(uShot.w<.001)return vec3(0.);
  vec3 q=uShot.xyz-p;
  return uShotC.rgb*(uShot.w*46./(dot(q,q)+uShotC.w));
}
// местный свет: лампа на шпильке, навес заправки, маячки. Место — в пространстве: ветви серпантина рядом, а по дороге далеко
const int SPOTS=6;
uniform int uSpotN;
uniform vec4 uSpot[SPOTS]; // место; w — размер светильника
uniform vec4 uSpotC[SPOTS]; // цвет с силой; w=1 — светит только вниз, 2 — узким лучом вниз
// оси дороги в d метрах от машины
mat3 frameAt(float d){
  vec3 R=rd(d,1).xyz,U=rd(d,2).xyz;
  return mat3(R,U,cross(R,U));
}
// сколько света приходит в точку со всех сторон: для дыма, капель и листвы
vec3 spotA(vec3 w){
  vec3 c=vec3(0.);
  for(int i=0;i<uSpotN;i++){
    vec3 l=uSpot[i].xyz-w;
    float r2=dot(l,l);
    c+=uSpotC[i].rgb/(r2+uSpot[i].w)*(uSpotC[i].w>1.5?smoothstep(.950,.985,l.y*inversesqrt(r2)):1.);
  }
  return c;
}
void spots(vec3 w,mat3 F,vec3 n,vec3 v,float rough,inout Lit o){
  float a2=sq(rough*rough)+1e-4;
  for(int i=0;i<uSpotN;i++){
    vec3 l=(uSpot[i].xyz-w)*F;
    float r2=dot(l,l);
    vec3 C=uSpotC[i].rgb/(r2+uSpot[i].w);
    l*=inversesqrt(r2);
    C*=uSpotC[i].w>1.5?smoothstep(.950,.985,l.y):mix(1.,smoothstep(.0,.8,l.y),uSpotC[i].w);
    float nl=dot(n,l);
    o.d+=C*(max(nl,0.)*.93+.07);
    vec3 h=normalize(l+v);
    float nh=max(dot(n,h),0.),lh=max(dot(l,h),.05),q=nh*nh*(a2-1.)+1.;
    o.s+=C*(max(nl,0.)*a2/(PI*q*q)*.25/(lh*lh));
  }
}
vec3 ambient(vec3 n,vec4 A,vec4 B){
  vec3 up=mix(vec3(.0002,.00024,.00034),vec3(.0016,.0012,.0010),B.z),dn=lampCol(B.x)*.105*A.z+vec3(.0002);
  vec3 a=mix(dn,up,n.y*.5+.5);
  return a+vec3(.62,.44,.235)*A.w*(.75+.35*n.y);
}
vec3 fogCol(vec4 A,vec4 B){
  return mix(vec3(${AIR.dark}),vec3(${AIR.town}),B.z)+lampCol(B.x)*${AIR.lamp}*A.z*(1.+B.y*60.);
}
// d — расстояние до камеры; цвет и плотность дымки накоплены вдоль дороги от камеры до места
vec3 fog(vec3 c,vec3 p,float d,vec4 A,vec4 B){
  vec4 C=rd(-p.z,5);
  // дымка лежит неровно и ползёт по ветру
  float w=texture(tNoise,vec2(p.x+uAir.x*uTime*.35,uS-p.z-uAir.y*uTime*.2)/210.).g;
  float t=exp(-d*C.a*(1.-A.w*.6)*mix(1.,.55+.9*w,(1.-A.w)*sat(d*.02)));
  vec3 f=C.rgb;
  f=mix(f,vec3(.11,.080,.044),A.w*.8);
  return mix(f,c,t)+uFlash*vec3(.20,.24,.32)*(1.-t);
}
`;
/**
 * Свет по вершинам. Фонари, местные лампы, чужие фары и вспышка складываются в одну среднюю лампу: C — сколько света пришло,
 * D — откуда (длина 1 — весь с одной стороны, 0 — поровну со всех). Деревьям и мелочи у дороги этого хватает, а тот же счёт
 * на каждой точке экрана занимал четверть кадра. p — место на дороге, w — в пространстве
 */
export const GATHER = /* glsl */ `
void pour(vec3 l,vec3 E,inout vec3 C,inout vec3 D){
  C+=E;
  D+=l*dot(E,vec3(.3,.6,.1));
}
void gather(vec3 p,vec3 w,float on,float led,out vec3 C,out vec3 D){
  C=D=vec3(0.);
  if(on>.01){
    float s=uS-p.z;
    vec3 col=lampCol(led)*on*330.;
    for(int f=0;f<2;f++){
      float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
      for(int j=0;j<2;j++){
        float kk=k+float(j)*sd,lz=uS-(kk+off)*LP;
        vec2 x=lampX(f,lz);
        vec3 l=vec3(x.x,10.4,lz)-p;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        float dn=max(l.y,0.);
        pour(l,col*(dn*(.45+1.1*(1.-dn))/r2*lampOn(kk*2.+float(f))*x.y*cutoff(x.x-p.x)*brg(p,lz)),C,D);
      }
    }
  }
  if(uSpotN+uBmN>0){
    mat3 F=frameAt(-p.z);
    for(int i=0;i<uSpotN;i++){
      vec3 l=(uSpot[i].xyz-w)*F;
      float r2=dot(l,l);
      l*=inversesqrt(r2);
      pour(l,uSpotC[i].rgb/(r2+uSpot[i].w)*(uSpotC[i].w>1.5?smoothstep(.950,.985,l.y):mix(1.,smoothstep(.0,.8,l.y),uSpotC[i].w)),C,D);
    }
    for(int i=0;i<uBmN;i++){
      vec3 d;
      float e=beamI(i,w,-1.,d);
      if(e>1e-6)pour(-d*F*inversesqrt(dot(d,d)),uBmC[i]*(e*LAMP),C,D);
    }
  }
  if(uShot.w>.001)pour(normalize(uShot.xyz-p),shotA(p),C,D);
  D/=max(dot(C,vec3(.3,.6,.1)),1e-6);
}
`;
/** Свет средней лампы на поверхность с нормалью n */
export const GATHERED = /* glsl */ `
vec3 gathered(vec3 n,vec3 C,vec3 D){ return C*(max(dot(n,D),0.)+.22*(1.-min(length(D),1.))+.05); }
`;
// то, что дымка добавляет и сколько оставляет от цвета: для тех, кто считает её по вершинам
export const VEIL = /* glsl */ `
vec4 veil(vec3 p,float d,vec4 A,vec4 B){
  vec3 a=fog(vec3(0.),p,d,A,B);
  return vec4(a,fog(vec3(1.),p,d,A,B).g-a.g);
}
`;
export const FRAG = `
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location=0) out vec4 outC;
in vec3 vW,vV,vH;
uniform vec3 uCam;
uniform vec4 uBeam;
${ROAD}
${LIGHT}`;

// шум, который без шва повторяется: R — ценностный, G — fbm, B — гребни, A — белый
export function makeNoise(THREE) {
  const N = 256,
    d = new Uint8Array(N * N * 4);
  let s = 1337;
  const rnd = () => (
    (s = Math.imul(s ^ (s >>> 15), s | 1)),
    (s ^= s + Math.imul(s ^ (s >>> 7), s | 61)),
    ((s ^ (s >>> 14)) >>> 0) / 4294967296
  );
  const grid = n => {
    const g = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) g[i] = rnd();
    return (x, y) => {
      const X = (x * n) / N,
        Y = (y * n) / N,
        i = Math.floor(X),
        j = Math.floor(Y);
      let u = X - i,
        v = Y - j;
      u = u * u * (3 - 2 * u);
      v = v * v * (3 - 2 * v);
      const a = g[(j % n) * n + (i % n)],
        b = g[(j % n) * n + ((i + 1) % n)],
        c = g[((j + 1) % n) * n + (i % n)],
        e = g[((j + 1) % n) * n + ((i + 1) % n)];
      return a + (b - a) * u + (c - a) * v + (a - b - c + e) * u * v;
    };
  };
  const o = [4, 8, 16, 32, 64, 128].map(grid),
    r = [6, 12, 24, 48].map(grid),
    v = grid(64),
    v2 = grid(128);
  for (let y = 0; y < N; y++)
    for (let x = 0; x < N; x++) {
      let f = 0,
        a = 0.5,
        t = 0;
      for (const g of o) {
        f += g(x, y) * a;
        t += a;
        a *= 0.55;
      }
      f /= t;
      let b = 0;
      a = 0.5;
      t = 0;
      for (const g of r) {
        b += (1 - Math.abs(g(x, y) * 2 - 1)) * a;
        t += a;
        a *= 0.5;
      }
      b /= t;
      const i = (y * N + x) * 4;
      d[i] = (v(x, y) * 0.6 + v2(x, y) * 0.4) * 255;
      d[i + 1] = Math.min(255, Math.max(0, (f - 0.5) * 1.9 + 0.5) * 255);
      d[i + 2] = b * b * 255;
      d[i + 3] = rnd() * 255;
    }
  const tx = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
  tx.wrapS = tx.wrapT = THREE.RepeatWrapping;
  tx.minFilter = THREE.LinearMipmapLinearFilter;
  tx.magFilter = THREE.LinearFilter;
  tx.generateMipmaps = true;
  tx.anisotropy = 8;
  tx.needsUpdate = true;
  return tx;
}

// паутина трещин на триплексе: одна и та же из салона и снаружи. k — центр, номер узора, размер; aa — размер пикселя в метрах
export const CRACK = /* glsl */ `float seg(vec2 p,vec2 a,vec2 b){
  vec2 q=p-a,d=b-a;
  return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.));
}
// вернёт: яркость трещины, сдвиг картинки в осколке, белизну смятого центра
vec4 crack(vec2 p,vec4 k,float aa){
  vec2 d=p-k.xy;
  float r=length(d),S=k.w;
  if(r>S*1.5)return vec4(0.);
  float sd=k.z,n=13.+floor(hash1(sd)*7.),a=atan(d.y,d.x)+3.14159265,fi=a/6.2831853*n,i=floor(fi);
#define AN(q) (((q)+.62*(hash1(mod((q),n)*3.7+sd)-.5))/n*6.2831853)
  if(a<AN(i))i-=1.;
  else if(a>AN(i+1.))i+=1.;
  float a0=AN(i),a1=AN(i+1.);
  float h0=hash1(mod(i,n)*5.1+sd*1.3),h1=hash1(mod(i+1.,n)*5.1+sd*1.3);
  float L0=S*(.35+1.05*h0*h0),L1=S*(.35+1.05*h1*h1);
  float bend0=.0011*sin(r*47.+h0*40.)+.03*(h0-.5)*r,bend1=.0011*sin(r*47.+h1*40.)+.03*(h1-.5)*r;
  float d0=abs(r*sin(a-a0)-bend0),d1=abs(r*sin(a1-a)+bend1);
  float w=max(smoothstep(.0007+aa*1.1,0.,d0)*step(r,L0),smoothstep(.0007+aa*1.1,0.,d1)*step(r,L1));
  vec2 e0=-vec2(cos(a0),sin(a0)),e1=-vec2(cos(a1),sin(a1));
  float ring=0.;
  for(int j=0;j<6;j++){
    float fj=float(j),R=S*(.055+.075*fj+.022*fj*fj);
    float r0=R*(1.+.30*(hash1(mod(i,n)*1.9+fj*7.3+sd)-.5)),r1=R*(1.+.30*(hash1(mod(i+1.,n)*1.9+fj*7.3+sd)-.5));
    float rm=mix(r0,r1,clamp((a-a0)/(a1-a0),0.,1.));
    if(r>rm)ring=fj+1.;
    if(hash1(mod(i,n)*2.3+fj*3.1+sd)<(.46+.10*fj)*(S>.45?.62:1.)||R>max(L0,L1))continue;
    w=max(w,smoothstep(.0006+aa,0.,seg(d,e0*r0,e1*r1))*.85);
  }
  vec2 of=(vec2(hash2(vec2(mod(i,n)+sd,ring)),hash2(vec2(ring*3.1,mod(i,n)-sd)))-.5)*smoothstep(S*1.05,0.,r);
  float cr=smoothstep(S*.16,0.,r);
  return vec4(w,of,cr);
}
`;
