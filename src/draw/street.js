// Свет проспекта, который нужен всем: кварталы, витрины и экраны. Входит в общий кусок шейдеров glsl.js.
// Что в какой витрине, решает road/city.js; сюда оно приходит маленькой текстурой.
import * as THREE from 'three';
import { SHOPS, shopAt, heart, screens } from '../road/city.js';

const W = 22,
  H = 18; // столбцы: 0–9 витрины слева, 10–19 справа, 20 — экраны; строка — квартал, начиная с −1, последняя — цвета реклам
const data = new Float32Array(W * H * 4);

export function shopTable() {
  const t = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}
/** Чем светит каждая реклама */
export function paint(tex, mean) {
  mean.forEach((c, i) => data.set([...c, 1], ((H - 1) * W + i) * 4));
  tex.needsUpdate = true;
}
/** Заполнить таблицу для участка q */
export function dress(tex, q) {
  data.fill(0, 0, W * (H - 1) * 4);
  for (let i = -1; i < q.cross.length && i < H - 1; i++) {
    for (let m = 0; m < 20; m++) {
      const n = shopAt(q, i, m < 10 ? -1 : 1, m % 10),
        o = ((i + 1) * W + m) * 4;
      if (n < 0) continue;
      const [, c, inside] = SHOPS[n];
      data.set([...c, inside + 1], o);
    }
    // самый большой экран на каждой стороне задаёт свет квартала
    const big = [-1, 1].map(side =>
      screens(q, i).reduce((a, e) => (Math.sign(e.x) === side && e.w * e.h > (a?.w ?? 0) * (a?.h ?? 0) ? e : a), null),
    );
    data.set([heart(q, i), big[0]?.k ?? -1, big[1]?.k ?? -1, 0], ((i + 1) * W + 20) * 4);
  }
  tex.needsUpdate = true;
}

export const STREET = /* glsl */ `
uniform vec4 uCross; // проспект: метров до первого перекрёстка, шаг (0 — проспекта рядом нет), до последнего, номер
uniform sampler2D tShop; // цвет витрины; a — что внутри, 0 — закрыто
// место в квартале: номер квартала, метры от середины перекрёстка, номер витрины (−1 — угол), доля витрины
vec4 block(float D){
  float t=D-uCross.x,k=floor(t/96.),r=t-k*96.,q=(r-10.5)/7.5,m=floor(q);
  return vec4(k,r,m<0.||m>9.?-1.:m,q-m);
}
vec4 shop(float k,float m,float side){
  if(m<0.||m>9.||k<-1.||k>15.)return vec4(0.);
  return texelFetch(tShop,ivec2(int(m+.5)+(side>0.?10:0),int(k+1.5)),0);
}
// что идёт на экране h в секунду t: нынешняя реклама, прошлая и насколько нынешняя её сменила
vec3 showing(float h,float t){
  float per=7.+5.*hash1(h*7.),tt=t/per+h*37.,i=floor(tt),n=floor(hash1(h*3.+1.)*12.);
  return vec3(mod(n+i*5.,12.),mod(n+(i-1.)*5.,12.),smoothstep(.0,.09,fract(tt)));
}
// свет экрана квартала k на сторону side: цвет рекламы, которая на нём идёт
vec3 screenCol(float k,float side,float t){
  if(k<-1.||k>15.)return vec3(0.);
  vec4 q=texelFetch(tShop,ivec2(20,int(k+1.5)),0);
  float h=side<0.?q.g:q.b;
  if(h<0.)return vec3(0.);
  vec3 s=showing(h,t);
  return mix(texelFetch(tShop,ivec2(int(s.y+.5),17),0).rgb,texelFetch(tShop,ivec2(int(s.x+.5),17),0).rgb,s.z);
}
// свет от витрин, вывесок и экранов: p — место, n — нормаль
vec3 shopE(vec3 p,vec3 n){
  if(uCross.y<.5)return vec3(0.);
  float side=p.x>0.?1.:-1.,d=14.1-abs(p.x);
  if(d<.0)return vec3(0.);
  vec4 b=block(-p.z);
  vec3 E=vec3(0.);
  float q=(b.y-10.5)/7.5,m0=floor(q),m1=q-m0>.5?m0+1.:m0-1.;
  for(int i=0;i<2;i++){
    float m=i==0?m0:m1;
    vec4 a=shop(b.x,m,side);
    if(a.a<.5)continue;
    vec3 l=vec3(side*(d+.4),2.3-p.y,(q-m-.5)*7.5);
    float r2=dot(l,l);
    E+=a.rgb*max(dot(n,l)*inversesqrt(r2),0.)*(d+.4)*inversesqrt(r2)/(r2+5.);
  }
  vec3 sc=screenCol(b.x,side,uTime)*max(dot(n,normalize(vec3(side*(d+1.),10.-p.y,2.))),0.)*24./(d*d+110.);
  return E*34.+sc*smoothstep(6.,16.,b.y);
}
// фонари поперечных улиц: по два с каждой стороны, наискосок
vec3 crossE(vec3 p,vec3 n){
  if(uCross.y<.5)return vec3(0.);
  float D=-p.z,k=clamp(floor((D-uCross.x)/96.+.5),0.,floor((uCross.z-uCross.x)/96.+.5)),c=uCross.x+k*96.,
    side=p.x>0.?1.:-1.;
  if(abs(D-c)>46.)return vec3(0.);
  vec3 E=vec3(0.);
  for(int i=0;i<2;i++){
    vec3 l=vec3(side*(i==0?27.:57.),8.2,-(c+(i==0?5.6:-5.6)))-p;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float dn=max(l.y,0.);
    E+=max(dot(n,l),0.)*dn*(.45+1.1*(1.-dn))/r2;
  }
  return vec3(1.,.60,.27)*250.*E;
}
// отражение улицы в кузове и стекле: стена домов с витринами, вывесками и окнами
vec4 cityEnv(vec3 p,vec3 r,float rough){
  float side=r.x>0.?1.:-1.,t=(side*14.15-p.x)/(abs(r.x)<1e-3?1e-3*side:r.x);
  float y=p.y+r.y*t,D=-(p.z+r.z*t);
  if(uCross.y<.5||y<.1||t<0.||t>260.)return vec4(0.);
  vec4 b=block(D);
  if(b.y<10.5||b.y>85.5||b.x<-1.||D>uCross.z+86.)return vec4(0.);
  float w=rough*t*.5+.12,q=(b.y-10.5)/7.5;
  vec4 a=shop(b.x,b.z,side);
  float in_=smoothstep(.4-w,.4+w,y)*smoothstep(3.3+w,3.3-w,y),sg=smoothstep(3.3-w,3.5+w,y)*smoothstep(4.5+w,4.2-w,y);
  float gap=mix(smoothstep(.0,.05,.5-abs(b.w-.5)),.85,sat(w));
  vec3 c=vec3(.020,.015,.011);
  c+=a.rgb*step(.5,a.a)*(in_*.8*gap+sg*1.5);
  vec2 g=vec2(b.y/2.5,(y-4.6)/3.4),id=floor(g),f=fract(g);
  float lit=step(hash2(id+side*31.+b.x*7.),.24)*step(4.8,y)*smoothstep(26.,18.,y);
  float win=smoothstep(.2-w*.2,.3+w*.2,f.x)*smoothstep(.8+w*.2,.7-w*.2,f.x)*smoothstep(.2,.3,f.y)*smoothstep(.9,.8,f.y);
  c+=vec3(1.,.72,.42)*mix(lit*win,.05*step(4.8,y)*step(y,26.),sat(w*.7))*.55;
  c+=screenCol(b.x,side,uTime)*smoothstep(6.,7.5,y)*smoothstep(18.,14.,y)*step(.35,hash2(vec2(b.z,b.x+side)))*2.;
  return vec4(c*exp(-t*.010),smoothstep(34.,24.,y));
}
`;
