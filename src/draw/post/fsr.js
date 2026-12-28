// Увеличение кадра: FidelityFX Super Resolution 1.0 (EASU и RCAS) от AMD, перенесённый на GLSL ES 3.00.
// Copyright (c) 2021 Advanced Micro Devices, Inc., лицензия MIT; текст лежит в готовом файле игры.
//
// От исходника два отличия. Наш кадр ещё и гнёт линза, поэтому EASU берёт точки сразу в её координатах: картинка
// пересчитывается один раз, а не два. И кадр приходит в HDR, а фильтру нужен цвет «как на экране»: перед ним стоит
// обратимое сжатие pack(), после резкости — unpack(). В textureGather, которого в WebGL2 нет, исходник собирает те же
// двенадцать точек, здесь они читаются по одной.
import * as THREE from 'three';
import { Pass } from './pass.js';
import { LENS } from './lens.js';

/** Обратимое сжатие HDR в 0…1: k — экспозиция кадра */
export const PACK = /* glsl */ `
vec3 pack(vec3 c,float k){
  c=max(c,vec3(0.))*k;
  return sqrt(c/(1.+max(max(c.r,c.g),c.b)));
}
vec3 unpack(vec3 c,float k){
  c*=c;
  return c/(max(1.-max(max(c.r,c.g),c.b),1e-3)*k);
}
`;

const easuFS = /* glsl */ `
uniform sampler2D t,tExp;
uniform vec2 uSrc;
${LENS}
${PACK}
float lum(vec3 c){ return c.b*.5+(c.r*.5+c.g); }
/** Куда идёт край вокруг одной из четырёх ближних точек и насколько он выражен. Соседи крестом: a сверху, e снизу */
void edge(inout vec2 dir,inout float len,float w,float a,float b,float c,float d,float e){
  float dx=d-b;
  float x=clamp(abs(dx)/max(max(abs(d-c),abs(c-b)),1e-5),0.,1.);
  float dy=e-a;
  float y=clamp(abs(dy)/max(max(abs(e-c),abs(c-a)),1e-5),0.,1.);
  dir+=vec2(dx,dy)*w;
  len+=(x*x+y*y)*w;
}
/** Вклад одной точки: ядро Ланцоша, повёрнутое вдоль края и вытянутое */
void tap(inout vec3 sum,inout float all,vec2 off,vec2 dir,vec2 len,float lob,float clp,vec3 c){
  vec2 v=vec2(dot(off,dir),dot(off,vec2(-dir.y,dir.x)))*len;
  float d=min(dot(v,v),clp);
  float b=.4*d-1.;
  float a=lob*d-1.;
  b*=b;
  a*=a;
  float w=(1.5625*b-.5625)*a;
  sum+=c*w;
  all+=w;
}
void main(){
  float k=textureLod(tExp,vec2(.5),0.).r;
  vec2 pp=lens(lensAt(vQ))*uSrc-.5;
  vec2 fp=floor(pp);
  pp-=fp;
  vec2 px=1./uSrc;
  fp=(fp+.5)*px;
  //    b c
  //  e f g h
  //  i j k l
  //    n o
  #define AT(x,y) pack(textureLod(t,fp+vec2(x,y)*px,0.).rgb,k)
  vec3 cb=AT(0.,-1.),cc=AT(1.,-1.),ce=AT(-1.,0.),cf=AT(0.,0.),cg=AT(1.,0.),ch=AT(2.,0.);
  vec3 ci=AT(-1.,1.),cj=AT(0.,1.),ck=AT(1.,1.),cl=AT(2.,1.),cn=AT(0.,2.),co=AT(1.,2.);
  float b=lum(cb),c=lum(cc),e=lum(ce),f=lum(cf),g=lum(cg),h=lum(ch);
  float i=lum(ci),j=lum(cj),q=lum(ck),l=lum(cl),n=lum(cn),m=lum(co);
  vec2 dir=vec2(0.);
  float len=0.;
  edge(dir,len,(1.-pp.x)*(1.-pp.y),b,e,f,g,j);
  edge(dir,len,pp.x*(1.-pp.y),c,f,g,h,q);
  edge(dir,len,(1.-pp.x)*pp.y,f,i,j,q,n);
  edge(dir,len,pp.x*pp.y,g,j,q,l,m);
  float r=dot(dir,dir);
  dir=r<1./32768.?vec2(1.,0.):dir*inversesqrt(r);
  len*=.5;
  len*=len;
  float stretch=dot(dir,dir)/max(abs(dir.x),abs(dir.y));
  vec2 len2=vec2(1.+(stretch-1.)*len,1.-.5*len);
  float lob=.5-.29*len;
  float clp=1./lob;
  vec3 lo=min(min(cf,cg),min(cj,ck)),hi=max(max(cf,cg),max(cj,ck)),sum=vec3(0.);
  float all=0.;
  tap(sum,all,vec2(0.,-1.)-pp,dir,len2,lob,clp,cb);
  tap(sum,all,vec2(1.,-1.)-pp,dir,len2,lob,clp,cc);
  tap(sum,all,vec2(-1.,1.)-pp,dir,len2,lob,clp,ci);
  tap(sum,all,vec2(0.,1.)-pp,dir,len2,lob,clp,cj);
  tap(sum,all,-pp,dir,len2,lob,clp,cf);
  tap(sum,all,vec2(-1.,0.)-pp,dir,len2,lob,clp,ce);
  tap(sum,all,vec2(1.,1.)-pp,dir,len2,lob,clp,ck);
  tap(sum,all,vec2(2.,1.)-pp,dir,len2,lob,clp,cl);
  tap(sum,all,vec2(2.,0.)-pp,dir,len2,lob,clp,ch);
  tap(sum,all,vec2(1.,0.)-pp,dir,len2,lob,clp,cg);
  tap(sum,all,vec2(1.,2.)-pp,dir,len2,lob,clp,co);
  tap(sum,all,vec2(0.,2.)-pp,dir,len2,lob,clp,cn);
  o=vec4(min(hi,max(lo,sum/all)),1.);
}`;

/** Второй шаг, RCAS: резкость, которая сама останавливается перед ореолом. Работает по уже сжатому pack() цвету */
export const RCAS = /* glsl */ `
vec3 rcas(sampler2D t,vec2 p,vec2 px,vec3 e,float force){
  vec3 b=textureLod(t,p+vec2(0.,-px.y),0.).rgb,d=textureLod(t,p+vec2(-px.x,0.),0.).rgb;
  vec3 f=textureLod(t,p+vec2(px.x,0.),0.).rgb,h=textureLod(t,p+vec2(0.,px.y),0.).rgb;
  vec3 W=vec3(.5,1.,.5),mn=min(min(b,d),min(f,h)),mx=max(max(b,d),max(f,h));
  float bl=dot(b,W),dl=dot(d,W),el=dot(e,W),fl=dot(f,W),hl=dot(h,W);
  float nz=.25*(bl+dl+fl+hl)-el; // одинокая точка — скорее шум, чем деталь
  nz=clamp(abs(nz)/max(max(max(bl,dl),max(fl,max(hl,el)))-min(min(bl,dl),min(fl,min(hl,el))),1e-4),0.,1.);
  vec3 lo=-min(mn,e)/max(4.*mx,1e-4),hi=(1.-max(mx,e))/min(4.*mn-4.,-1e-4),l=max(lo,hi);
  float lobe=max(-.1875,min(max(max(l.r,l.g),l.b),0.))*force*(1.-.5*nz);
  return (lobe*(b+d+f+h)+e)/(4.*lobe+1.);
}
`;

/** u — uniforms последнего прохода: линза и тряска у них общие */
export function easuPass(u) {
  const p = new Pass(easuFS, { t: null, uSrc: new THREE.Vector2() });
  for (const n of ['tExp', 'uAsp', 'uA', 'uShake', 'uHit', 'uTime', 'uDead']) p.u[n] = u[n];
  return p;
}
