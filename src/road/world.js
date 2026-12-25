// Мир вокруг дороги: полотно, отбойники, фонари, туннели, дома, лес, щиты. Всё в координатах прямой дороги.
import * as THREE from 'three';
import { VERT, FRAG } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/carmat.js';
import { LAMP_P, WALL_L, WALL_R } from './plan.js';
import { hash, Rng, clamp, lerp } from '../rng.js';
import { SIGN } from '../draw/textures.js';
import { Build } from './build.js';
import { bridgeGeo, bannerGeo, overCars } from './bridge.js';

const zLines = (() => {
  const z = [150, 90, 60, 40, 28, 20, 14, 9, 5, 2];
  let q = 0,
    st = 1;
  while (q > -864) {
    z.push(q);
    st = Math.max(1, Math.min(14, -q * 0.045));
    q -= st;
  }
  z.push(-864);
  return z;
})();

function strip(profile, dir = 1) {
  // profile: [x,y,nx,ny,r,g,b,kind]; грани между соседними точками
  const pos = [],
    nrm = [],
    col = [],
    idx = [];
  const n = profile.length;
  for (const z of zLines)
    for (const p of profile) {
      pos.push(p[0], p[1], z);
      nrm.push(p[2], p[3], 0);
      col.push(p[4], p[5], p[6], p[7]);
    }
  for (let a = 0; a < zLines.length - 1; a++)
    for (let k = 0; k < n - 1; k++) {
      if (profile[k][8]) continue;
      const i = a * n + k;
      dir > 0 ? idx.push(i, i + 1, i + n, i + 1, i + n + 1, i + n) : idx.push(i, i + n, i + 1, i + 1, i + n, i + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('col', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
}
const flat = pts => {
  const o = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const a = pts[k],
      b = pts[k + 1],
      dx = b[0] - a[0],
      dy = b[1] - a[1],
      l = Math.hypot(dx, dy) || 1,
      n = [-dy / l, dx / l],
      c = a[2];
    o.push([a[0], a[1], n[0], n[1], ...c], [b[0], b[1], n[0], n[1], ...c, 1]);
  }
  o[o.length - 1][8] = 1;
  return o;
};

const V = (x, y, z) => new THREE.Vector3(x, y, z);
const sst = (a, b, x) => {
  x = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return x * x * (3 - 2 * x);
};
// холм над туннелем: d — метры внутрь от портала, u — метры в сторону от наружной стены
const HILL = (u, d) => (7.9 + 2.4 * sst(0, 16, d) + 5.2 * sst(2, 34, u)) * sst(-44, 1, d) * (1 - sst(70, 210, u));

const propVS =
  VERT +
  /* glsl */ `
in vec4 col;
#ifdef INST
in vec4 iA,iB;
#endif
uniform float uBase,uTime;
uniform vec2 uTun;
uniform float uClipTun;
out vec3 vP,vN;
out vec4 vC,vA,fA,vB,vI;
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
  p=p*vec3(iB.x,iB.y,1.)+vec3(iA.x,iA.y,-(iA.z-uBase));
  vI=vec4(iA.w,iB.z,iB.w,iA.z);
  if(iB.w>.5&&iB.w<1.5)vUv=vec2(iB.z,0.)+uv;
  if(iB.w>2.5)p.x+=(iB.w>3.5?-1.:1.)*(mod(uTime*(12.+4.*iB.z)+iB.z*190.,190.)-95.);

#endif
  if(uClipTun>.5)p.z=clamp(p.z,-uTun.y,-uTun.x);
  vP=p;
  vA=bendRow(-p.z,0);
  fA=vA;
  vB=bendRow(-p.z,1);
  gl_Position=toClip(p);
}`;
const propFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vC,fA,vB,vI;
in vec2 vUv;
uniform sampler2D tSign;
uniform float uHud;
void main(){
  vec4 vA=fA;
  vec3 glow=vec3(0.);
  vec3 n=normalize(vN),v=uCam-vP;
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
    float p=fract(uTime*1.9),q=fract(p*2.),on1=step(q,.20)+step(.34,q)*step(q,.54);
    em=vC.rgb*(on1*(vC.b>vC.r?step(p,.5):step(.5,p))*70.+.06);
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
  } else if(k==4){
    vec3 t=texture(tSign,vUv).rgb;
    em=t*t*2.3*(.9+.2*hash1(vI.y));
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
    rough=.42;
    float cab=smoothstep(.05,.03,abs(abs(y-4.35)-.10));
    alb*=1.-.75*cab;
    tunK=mix(.42,1.75,smoothstep(0.,5.1,y))*(1.+.30*cos(s*1.0472)*smoothstep(1.,4.8,y));
    float ds=abs(fract(s/112.)-.5)*112.;
    float dr=step(ds,.62)*step(y,2.25);
    alb=mix(alb,vec3(.10,.20,.12),dr);
    alb*=1.-.6*dr*(smoothstep(.05,.02,abs(ds-.57))+smoothstep(.05,.02,abs(y-2.2)));
    em=vec3(.04,1.,.36)*1.5*step(ds,.42)*step(abs(y-2.62),.15)*(1.-.7*step(abs(abs(ds-.12)-.05),.02));
    em+=vec3(1.,.72,.4)*.0;
  } else if(k==7){
    float w=smoothstep(.12,.18,abs(fract(s/6.)-.5));
    em=vec3(1.,.72,.40)*14.*(1.-w)+vec3(.1,.07,.04);
  } else if(k==8){ em=vec3(1.,.04,.02)*22.*step(.5,fract(uTime*.55+vI.y)); } else if(k==9){
    vec3 t=texture(tSign,vUv).rgb;
    em=t*3.2;
    alb=vec3(.01);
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
  vec3 E=L.d+ambient(n,vA,vB)*1.7*tunK*(1.-.6*und(vP))+glow;
  vec3 bd=normalize(uBeam.xyz-vP),hb=beamE(vP);
  E+=hb*max(dot(n,bd),0.)+shotE(vP,n);
  vec3 c=alb*(1.-metal*.6)*E/PI+L.s*mix(vec3(.04),alb,metal);
  if(metal>.4||rough<.45)c+=env(vP,reflect(-v,n),rough,vA,vB)*mix(vec3(.04+.3*pow(1.-sat(dot(n,v)),5.)),alb,metal);
  if(retro>0.){
    vec3 sq=normalize(uShot.xyz-vP);
    c+=rc*retro*.4*(hb*step(0.,dot(n,bd))+shotA(vP)*pow(max(dot(sq,v),0.),40.)*step(0.,dot(n,sq)));
  }
  c+=em;
  outC=vec4(safe(fog(c,vP,vA,vB)),.5);
}`;

/** Сколько швов и выбоин рисуем сразу: ближние к камере */
const CRACKS = 8,
  HOLES = 3;
const roadFS =
  FRAG +
  `const int CRACKS=${CRACKS},HOLES=${HOLES};` +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vC,fA,vB,vI;
in vec2 vUv;
uniform sampler2D tRefl,tReflV;
uniform vec4 uCarA[16],uCarB[16];
uniform int uCarN;
uniform float uCheap;
uniform vec2 uProjK;
uniform vec4 uCrk[CRACKS],uHol[HOLES];
float bx(vec2 d,vec2 h,float s){
  vec2 q=abs(d)-h;
  return smoothstep(s,-s,max(q.x,q.y));
}
void main(){
  vec4 vA=fA;
  if(vP.x>11.4||vP.x<-29.2)vA.w=0.;
  vec3 p=vP;
  float s=uS-p.z;
  vec3 v=uCam-p;
  float dist=length(v);
  v/=dist;
  float on=vA.z,led=vB.x,tun=vA.w;
  float X=p.x<-8.95?-17.9-p.x:p.x;
  vec2 q=vec2(p.x,s);
  float aa=max(fwidth(p.x),.004),as=max(fwidth(p.z),.004);
  vec4 nA=texture(tNoise,q/8.),nB=texture(tNoise,q/64.+vec2(.37+s/512.,.37)),nC=texture(tNoise,vec2(p.x,s*.125)/2.),
    nD=texture(tNoise,q*1.);
  float near=exp(-dist*.05);
  float road=smoothstep(10.6+aa,10.6-aa,X+.4*(nA.g-.5));
  vec3 alb;
  float wet=uWet*(1.-tun*.88);
  float pud=0.,rough=.9;
  float mark=0.,wear=0.;
  float xl=mod(X+7.2,3.6)-1.8,lane=floor((X+7.2)/3.6);
  float trk=exp(-sq((abs(xl)-.80)/.27))*step(-7.2,X)*step(X,7.2);
  float ud=uOver.y<.5?0.:smoothstep(5.7,4.7,abs(p.z-uOver.x)+2.2*(nB.r-.5)+1.4*(nA.g-.5));
  wet*=1.-ud*(.90-.42*trk); // под путепроводом сухо, вода только в колеях
  {
    float a=.074+(nA.r-.5)*.030+(nD.a-.5)*.045*near+(nB.r-.5)*.02;
    a*=1.-.20*trk;
    float cell=floor(s/32.);
    float h=hash2(vec2(cell,lane+31.));
    if(h<.13&&X>-7.2&&X<7.2)a*=.70;
    else if(h>.93)a*=1.20;
    {
      float rs=smoothstep(.17+aa,.17-aa,abs(abs(X)-7.46))*smoothstep(.16,.05,as);
      a*=1.-.62*rs*smoothstep(-.1,.5,cos(s*20.944));
    } // шумовая полоса
    a*=1.-.10*trk;
    float seam=smoothstep(.035+aa,.0,abs(abs(xl)-1.62+.10*(nC.g-.5)))*.5*step(.35,nB.b+.3);
    a*=1.-seam;
    float crk=smoothstep(.80,.93,nA.b)*near;
    a*=1.-.5*crk;
    alb=vec3(a,a*.985,a*.96);
    // разметка
    float dash=smoothstep(.165+as/16.,.165-as/16.,abs(fract(s/16.)-.5));
    dash=mix(dash,.33,sat(as/9.));
    float ln=0.,w=.085;
    ln=max(ln,smoothstep(w+aa,w-aa,min(abs(X),min(abs(X-3.6),abs(X+3.6))))*dash);
    ln=max(ln,smoothstep(.11+aa,.11-aa,min(abs(X-7.2),abs(X+7.2))));
    ln*=min(1.,.17/(aa*1.2)+.15);
    wear=smoothstep(.16,.46,nA.g*.7+nD.r*.35+nC.r*.12);
    mark=ln*wear;
    alb=mix(alb,vec3(.46,.45,.41),mark*.92);
    pud=smoothstep(.50,.70,nB.g*.80+(texture(tNoise,vec2(p.x/96.+.13,s/409.6)).g-.5)*.62+trk*.13+(nA.g-.5)*.30
      +smoothstep(6.9,9.6,X)*.12-.12)*wet;
    alb*=mix(1.,.56,wet*(1.-mark*.5));
  }
  // износ: заплатки, битумные «змейки», поперечные швы и выбоины
  float tar=0.;
  if(X>-7.6&&X<7.6){
    float c64=floor(s/64.),ph=hash2(vec2(c64,lane+7.));
    if(ph<.30){
      float hl=1.4+ph*21.,hw=1.05+.65*fract(ph*97.);
      vec2 pd=abs(vec2(xl-(fract(ph*53.)-.5)*.6+.05*(nA.r-.5),s-(c64+.5)*64.+.12*(nA.g-.5)))-vec2(hw,hl);
      float e=max(pd.x,pd.y);
      alb*=mix(1.,.66,smoothstep(.03,-.03,e));
      tar=smoothstep(.055+aa,.025,abs(e))*.9;
    }
    float sn=hash2(vec2(floor(s/128.),lane+19.));
    if(sn<.62){
      float sx=mix(-1.7,1.5,fract(sn*31.))+.55*(texture(tNoise,vec2(sn,s/47.)).g-.5)
        +.09*(texture(tNoise,vec2(sn+.4,s/7.)).r-.5),e=abs(xl-sx),f=abs(fract(s/128.)-.5);
      tar=max(tar,smoothstep(.055+aa,.030,e)*min(1.,.075/aa)*smoothstep(.49,.44,f)*smoothstep(.22,.30,
        texture(tNoise,vec2(sn+.7,s/61.)).g));
    }
    for(int i=0;i<CRACKS;i++){
      vec4 k=uCrk[i];
      float d=p.z+k.x+k.y*p.x;
      if(abs(d)>.8+as)continue;
      float w1=texture(tNoise,vec2(p.x*.11,k.z)).r-.5,w2=texture(tNoise,vec2(p.x*.9,k.z+.3)).g-.5;
      d=abs(d+.5*w1+.07*w2);
      if(k.w>.5)tar=max(tar,smoothstep(.070+as,.030,d+.03*w2)*min(1.,.11/as));
      else alb*=1.-.72*smoothstep(.022+as,.0,d)*min(1.,.045/as)*smoothstep(-.32,-.12,w1+w2*.4);
    }
    for(int i=0;i<HOLES;i++){
      vec4 k=uHol[i];
      vec2 d=vec2(p.x-k.x,p.z+k.y)/k.zw;
      if(dot(d,d)>3.)continue;
      float r=length(d)+.62*(texture(tNoise,vec2(p.x,s)*.41).r-.5)+.16*(nD.r-.5),in_=smoothstep(1.06,.90,r);
      alb*=mix(1.,.50+.5*nD.a,in_);
      alb*=1.-.45*smoothstep(.12,.0,abs(r-1.));
      mark*=1.-in_;
      pud=max(pud,smoothstep(.95,.70,r)*uWet*(1.-tun));
      tar*=1.-in_;
    }
    alb=mix(alb,vec3(.017,.017,.018),tar*(1.-pud));
    mark*=1.-tar*.8;
  }
  float soil=1.-road;
  if(uGas.w>.5){
    float gx=smoothstep(14.6,15.0,p.x)*smoothstep(41.,40.6,p.x)*smoothstep(27.,26.6,abs(p.z-uGas.y));
    vec4 g3=texture(tNoise,q/16.);
    vec3 cc=vec3(.115,.112,.104)*(.62+.55*g3.g+.25*nD.r)*(1.
      -.5*smoothstep(.012,.0,min(abs(fract(p.x/4.)-.5),abs(fract(s/4.)-.5))-.004));
    float cb=smoothstep(.16,.10,abs(p.x-14.9))*step(abs(p.z-uGas.y),27.);
    alb=mix(alb,mix(cc*mix(1.,.6,wet),vec3(.34),cb),gx*soil);
    pud=mix(pud,smoothstep(.50,.62,g3.g)*.8*wet,gx);
    road=max(road,gx);
    soil*=1.-gx;
  }
  if(soil>.01){
    vec4 g1=texture(tNoise,q/4.),g2=texture(tNoise,q/32.);
    vec3 gr=mix(vec3(.030,.034,.017),vec3(.055,.043,.027),g2.g)*(.45+.9*g1.g);
    alb=mix(alb,gr,soil);
    pud*=road;
  }
  // свет фонарей с тенями от машин
  vec3 E=ambient(vec3(0.,1.,0.),vA,vB)*1.7*(1.-.6*und(p));
  vec3 LP4[4];
  vec3 LE[4];
  vec3 lc=lampCol(led)*on*330.;
  int m=0;
  if(on>.01){
    for(int f=0;f<2;f++){
      float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
      for(int j=0;j<2;j++){
        float kk=k+float(j)*sd;
        vec3 l=vec3(f==0?-5.5:8.7,10.4,uS-(kk+off)*LP)-p;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        LP4[m]=l;
        LE[m]=lc*lampOn(kk*2.+float(f))*brg(p,uS-(kk+off)*LP)*(l.y*l.y*(.45+1.1*(1.-l.y))/r2);
        m++;
      }
    }
  }
  float ao=1.;
  vec3 pool=vec3(0.);
  vec4 sh=vec4(1.);
  for(int i=0;i<uCarN;i++){
    vec4 a=uCarA[i],b=uCarB[i];
    vec2 d=p.xz-a.xy;
    if(abs(d.x)>11.||abs(d.y)>a.w+38.)continue;
    float cy=cos(b.x),sy=sin(b.x);
    vec2 dl=vec2(d.x*cy+d.y*sy,-d.x*sy+d.y*cy);
    if(abs(dl.y)<a.w+9.){
      ao*=1.-.93*bx(dl,a.zw-vec2(.04,.10),.34)*mix(1.,.6,bx(dl,a.zw+.2,.4)*0.+0.);
      if(uCheap<.5)for(int j=0;j<m;j++){
        vec2 o=LP4[j].xz/LP4[j].y;
        o=vec2(o.x*cy+o.y*sy,-o.x*sy+o.y*cy);
        float h=b.w;
        sh[j]*=1.-.96*max(bx(dl+o*h*.34,a.zw,.07+h*.05),bx(dl+o*h*.86,a.zw*vec2(.84,.62),.10+h*.09));
      }
    }
    float f=-dl.y-a.w,bk=dl.y-a.w;
    if(f>0.&&f<38.)pool+=vec3(1.,.88,.68)*b.z*46.*exp(-sq(dl.x/(.27*f+.75)))/(f*f+16.)*smoothstep(.1,2.2,f);
    if(bk>.3&&bk<14.){
      float hb=bk*bk+.72;
      pool+=vec3(1.,.035,.015)*(1.1+10.*b.y)*exp(-sq(dl.x/(.42*bk+.75))-2.4/(bk*bk))*.85/(hb*sqrt(hb))*step(.01,b.z
        +b.y);
    }
  }
  for(int j=0;j<m;j++)E+=LE[j]*sh[j];
  {
    float df=max(p.z+uTun.x,-uTun.y-p.z);
    if(df>0.&&df<60.)E+=vec3(.62,.44,.235)*.62*(1.-df/sqrt(df*df+33.))*smoothstep(13.,6.,abs(X-1.))*(1.-tun);
  }
  E*=ao;
  E+=pool*mix(1.,.6,wet);
  vec3 bd=uBeam.xyz-p;
  float bl=length(bd);
  vec3 hb=beamE(p);
  E+=hb*(bd.y/bl+.140*(1.-.35*wet))+shotE(p,vec3(0.,1.,0.))*ao;
  vec3 c=alb*E/PI;
  c+=vec3(1.,.96,.86)*mark*hb*.055*mix(1.,.45,wet); // стеклошарики разметки
  // мокрое отражение: плоское, растянутое по вертикали, как на настоящем асфальте
  vec3 r0=vec3(-v.x,v.y,-v.z);
  float F=.022+.978*pow(1.-sat(v.y),5.);
  float k=mix(mix(.34,.58,trk)*wet,1.,pud)*road*(1.-mark*.35);
  k=mix(k,.72*wet+.12,tar*(1.-pud));
  k=mix(k,.30,tun*(1.-pud));
  float gz=max(v.y,.012);
  vec2 sl=(vec2(nD.r,nC.r)-.5)*mix(.085,.012,pud)*mix(.35,1.,near)+(nA.rg-.5)*mix(.030,.006,pud);
  rough=mix(mix(.30,.21,trk),.055,pud);
  rough=mix(rough,.13,tar*(1.-pud));
  rough=mix(.42,rough,sat(wet*1.4));
  if(uCheap<.5&&road>.01){
    vec2 uv=gl_FragCoord.xy/uRes;
    uv.y=1.-uv.y;
    float jt=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(floor(uTime*60.)*37.,floor(uTime*60.)*17.),256.)),0).a;
    float spread=.016*uProjK.y;
    vec3 rf=vec3(0.);
    float ws=0.;
    for(int i=0;i<5;i++){
      float t=(float(i)+jt)/5.*2.-1.;
      float w=exp(-t*t*2.);
      vec2 o=vec2(sl.x*.30,t*spread+sl.y*uProjK.y*.45);
      vec3 z=textureLod(tRefl,clamp(uv+o,vec2(.002),vec2(.998)),.7).rgb;
      rf+=min(z,vec3(26.))*w;
      ws+=w;
    }
    rf/=ws;
    vec3 rs=textureLod(tReflV,clamp(uv+vec2(sl.x*.22,sl.y*.5),vec2(.004),vec2(.996)),0.).rgb;
    rf=mix(rs,rf,sat(pud*1.15));
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y)*vec3(1.,0.,1.)*.8);
    vec3 le=vec3(0.);
    if(tun>.01)le=env(p,rr,rough,vA,vB)*tun*.8;
    c=mix(c,rf+le,sat(F*k*ao));
    c+=le*F*k*.35*ao;
    vec3 ns=normalize(vec3((nD.r-.5)*.10+(nA.r-.5)*.05,1.,(nD.a-.5)*.09*near+(nC.r-.5)*.07)*vec3(mix(1.,.12,pud),1.,
      mix(1.,.12,pud)));
    float al=mix(mix(.17,.115,nA.g)*(1.-.26*trk)*(1.-.45*tar),.022,pud);
    c+=lampStreaks(p,v,ns,al,on,led)*wet*road*(1.-mark*.25)*mix(.62,1.,pud)*mix(.35,1.,ao);
  } else{
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y));
    c=mix(c,env(p,rr,rough,vA,vB),sat(F*k*ao));
    if(road>.01){
      vec3 ns=normalize(vec3((nA.r-.5)*.06+(nC.g-.5)*.05,1.,(nC.r-.5)*.07)*vec3(mix(1.,.2,pud),1.,mix(1.,.2,pud)));
      c+=lampStreaks(p,v,ns,mix(mix(.145,.095,nA.g),.028,pud),on,led)*wet*road*(1.-mark*.25)*mix(.40,.85,pud)*mix(.35,
        1.,ao);
    }
  }
  outC=vec4(safe(fog(c,vP,vA,vB)),.5);
}`;

const bldVS =
  VERT +
  /* glsl */ `
in vec4 iA,iB;
uniform float uBase;
out vec3 vP,vN,vL,vSz;
out vec4 vA,vB;
flat out float vR;
void main(){
  vec3 p=position*iB.xyz+vec3(iA.x,iA.y,-(iA.z-uBase));
  vL=(position+vec3(.5,0.,.5))*iB.xyz;
  vSz=iB.xyz;
  vP=p;
  vN=normal;
  vR=iB.w;
  vA=bendRow(-p.z,0);
  vA.w=0.;
  vB=bendRow(-p.z,1);
  gl_Position=toClip(p);
}`;
const bldFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vL,vSz;
in vec4 vA,vB;
flat in float vR;
void main(){
  vec3 n=normalize(vN),v=normalize(uCam-vP);
  vec3 wall=mix(vec3(.10,.095,.085),vec3(.16,.15,.14),hash1(vR*91.));
  vec3 E=ambient(n,vA,vB)*.8+lampCol(vB.x)*vA.z*.22*exp(-vP.y*.07)*(.5+.5*abs(n.x));
  vec3 c=wall*E/PI;
  if(n.y<.5){
    float u=abs(n.x)>.5?vL.z:vL.x;
    vec2 g=vec2(u/2.9,vP.y/2.85),id=floor(g),f=fract(g);
    float aa=max(fwidth(g.x),fwidth(g.y));
    vec2 w=smoothstep(vec2(.18,.26)-aa*.5,vec2(.18,.26)+aa*.5,f)*smoothstep(vec2(.82,.86)+aa*.5,vec2(.82,.86)-aa*.5,
      f);
    float in_=w.x*w.y;
    vec2 hid=id+floor(vR*977.)+(abs(n.x)>.5?113.:0.);
    float h=hash2(hid),t=hash2(hid+7.);
    float stair=step(.93,hash1(id.x+floor(vR*313.)+(abs(n.x)>.5?71.:0.)));
    float lit=max(step(h,.17+.10*sin(vR*60.)),stair*step(h,.93));
    vec3 wc=t<.62?vec3(1.,.70,.36):t<.90?vec3(1.,.90,.74):t<.955?vec3(.82,.30,1.)*1.2:vec3(.45,.65,1.);
    float cur=.45+.55*smoothstep(.1,.9,fract(f.x*1.5+t*3.));
    float br=hash2(hid+3.);
    br=.05+.95*br*br*br;
    float bl=step(.55,hash2(hid+9.));
    float shade=mix(1.,smoothstep(.15+.6*hash2(hid+11.),.25+.6*hash2(hid+11.),f.y)*.35+.65,bl);
    vec3 room=wc*br*cur*shade*(.62+.38*smoothstep(1.,.2,f.y));
    room=mix(room,vec3(1.,.93,.78)*.34,stair);
    float fr=smoothstep(.02,.0,abs(f.x-.5)-.004)+smoothstep(.02,.0,abs(f.y-.62)-.004)*step(f.x,.5);
    room*=1.-.7*sat(fr)*step(aa,.25);
    vec3 win=mix(vec3(.0016),room*.50,lit);
    float far=sat(aa*1.3-.35);
    win=mix(win,vec3(.30,.21,.12)*.15,far);
    in_=mix(in_,.42,far);
    c=mix(c,win*1.15,in_*step(1.,vP.y));
    float near=smoothstep(.30,.08,aa);
    float seam=(smoothstep(.030,.0,min(f.x,1.-f.x))+smoothstep(.030,.0,min(f.y,1.-f.y)))*near;
    c*=1.-.45*seam*(1.-in_);
    float bal=step(.72,hash1(id.x*1.7+floor(vR*517.)+(abs(n.x)>.5?31.:0.)))*step(2.85,vP.y);
    float pr=bal*smoothstep(.02,.05,f.y)*smoothstep(.40,.37,f.y)*step(.06,f.x)*step(f.x,.94);
    c=mix(c,wall*(.75+.5*hash2(hid+5.))*E/PI*(.8+.2*cos(u*50.)*near),pr*(1.-far));
    c*=1.-.55*bal*(1.-far)*smoothstep(.10,.0,abs(f.y-.0))*(1.-in_);
    // подъезд: козырёк, тёмная дверь и фонарь над ней
    float eu=(fract(u/23.+vR)-.5)*23.,ey=vP.y;
    if(ey<6.){
      float dl=length(vec2(eu,(ey-2.75)*1.15));
      c+=wall*vec3(1.,.74,.42)*(.85*exp(-dl*1.05)*step(ey,2.86)+.10*exp(-dl*1.6));
      float ax=max(fwidth(eu),fwidth(ey));
      float door=smoothstep(.78+ax,.78-ax,abs(eu))*smoothstep(2.15+ax,2.15-ax,ey);
      c=mix(c,vec3(.010,.008,.006)+vec3(.05,.036,.02)*step(abs(abs(eu)-.36),.24)*step(1.1,ey)*step(ey,1.9),door);
      float cano=smoothstep(1.35+ax,1.35-ax,abs(eu))*smoothstep(.10+ax,.10-ax,abs(ey-2.98));
      c=mix(c,wall*.35*E/PI,cano);
      c+=vec3(1.,.78,.46)*2.2*smoothstep(.17+ax,.17-ax,abs(eu))*smoothstep(.055+ax,.055-ax,abs(ey-2.78))*min(1.,
        .06/ax);
    }
  }
  outC=vec4(safe(fog(c,vP,vA,vB)),.5);
}`;

const treeVS =
  VERT +
  /* glsl */ `
in vec4 iA,iB;
uniform float uBase;
out vec3 vP;
out vec2 vUv;
out vec4 vA,vB;
flat out float vR;
out float vH;
void main(){
#ifdef BACK
  vec3 p=vec3(iA.x,iA.y+position.y*iB.y,-(iA.z-uBase)+position.x*iB.x);
  vP=p;
  vH=.35+.5*position.y;
  vR=.3;
  vUv=vec2(iB.z-position.x*iB.x/64.,uv.y);
#else
  float c=cos(iB.w*6.283),s=sin(iB.w*6.283);
  vec3 q=vec3(position.x*c-position.z*s,position.y,position.x*s+position.z*c)*vec3(iB.x,iB.y,iB.x);
  vec3 p=q+vec3(iA.x,iA.y,-(iA.z-uBase));
  vH=position.y;
  vP=p;
  vR=iB.w;
  float t=iB.z;
  vUv=(uv+vec2(mod(t,2.),1.-floor(t*.5)))*.5;
#endif
  vA=bendRow(-p.z,0);
  vA.w=0.;
  vB=bendRow(-p.z,1);
  gl_Position=toClip(p);
}`;
const treeFS =
  FRAG +
  /* glsl */ `
in vec3 vP;
in vec2 vUv;
in vec4 vA,vB;
flat in float vR;
in float vH;
uniform sampler2D tTree;
void main(){
  vec4 t=texture(tTree,vUv);
  float a=t.a*(1.+max(0.,textureQueryLodC(vUv))*.35),
    cov=clamp((a-.42)/max(fwidth(a),1e-4)+.5,0.,1.); // альфа здесь покрытие пикселя, а не метка скорости
  if(cov<.06)discard;
  vec3 v=normalize(uCam-vP);
  vec3 n=normalize(vec3(-sign(vP.x)*.75,.55,.2));
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,.9,vA.z,vB.x,L);
  vec3 bd=normalize(uBeam.xyz-vP);
  vec3 E=L.d*1.25+ambient(n,vA,vB)*1.5+beamE(vP)*(.35+.65*max(dot(n,bd),0.))+shotA(vP)*.6;
  vec3 c=t.rgb*E/PI*(.55+.65*vH);
  outC=vec4(safe(fog(c,vP,vA,vB)),cov);
}`.replace('textureQueryLodC(vUv)', '(.5*log2(max(dot(dFdx(vUv),dFdx(vUv)),dot(dFdy(vUv),dFdy(vUv)))*1048576.))');

const COVER = {
  alphaToCoverage: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
}; // метку скорости в альфе не трогаем
const skyFS =
  FRAG +
  /* glsl */ `
in vec2 vQ;
uniform mat4 uInvP,uCamW;
void main(){
  vec4 h=uInvP*vec4(vQ.x,vQ.y*uMirror,1.,1.);
  vec3 d=normalize(mat3(uCamW)*(h.xyz/h.w));
  d.y*=uMirror;
  vec4 B=secB(-d.z*300.);
  vec3 c=sky(d,B.z),f=secC(-d.z*420.).rgb;
  c=mix(c,f,exp(-max(d.y,0.)*mix(9.,2.2,sat(B.y*90.)))*.85);
  outC=vec4(safe(c+uFlash*vec3(.5,.6,.8)*.4),.5);
}`;

export class World {
  constructor(scene, shared, tex) {
    this.scene = scene;
    this.shared = shared;
    this.pools = [];
    this.base = { value: 0 };
    const sh = { ...shared, uBase: this.base };
    const clip0 = { value: 0 },
      clip1 = { value: 1 };
    const prop = (inst, clip) =>
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, tSign: { value: tex.sign }, uClipTun: clip ? clip1 : clip0, uHud: { value: 0 } },
        vertexShader: propVS,
        fragmentShader: propFS,
        defines: inst ? { INST: 1 } : {},
        side: THREE.DoubleSide,
      });
    this.mProp = prop(false, false);
    this.mInst = prop(true, false);
    this.mTun = prop(false, true);
    this.mObj = prop(false, false);
    this.mObj.defines = { OBJ: 1 };
    const add = (g, m, order = 0, layer = 0) => {
      const o = new THREE.Mesh(g, m);
      o.frustumCulled = false;
      o.renderOrder = order;
      o.layers.set(layer);
      scene.add(o);
      return o;
    };
    // слой 0 — везде, слой 1 — только прямой вид (полотно, лампы), слой 2 — небо
    // небо
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.invP = { value: new THREE.Matrix4() };
    this.camW = { value: new THREE.Matrix4() };
    this.sky = add(
      sg,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, uInvP: this.invP, uCamW: this.camW },
        vertexShader: 'out vec2 vQ; void main(){vQ=position.xy;gl_Position=vec4(position.xy,.99999,1.);}',
        fragmentShader: skyFS,
        depthWrite: false,
        depthTest: true,
      }),
      50,
    );
    // полотно
    const gx = [
      [-420, -1.4],
      [-70, -1.1],
      [-34, -0.9],
      [-29.5, -0.25],
      [-27.9, 0],
      [-9.3, 0],
      [-8.95, 0],
      [-8.6, 0],
      [-3.6, 0],
      [0, 0],
      [3.6, 0],
      [7.2, 0],
      [10.6, 0],
      [12.2, -0.25],
      [16.5, -0.9],
      [50, -1.1],
      [420, -1.4],
    ].map(([x, y]) => [x, y, 0, 1, 1, 1, 1, 0]);
    this.road = {
      tRefl: { value: null },
      tReflV: { value: null },
      uCarA: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      uCarB: { value: Array.from({ length: 16 }, () => new THREE.Vector4()) },
      uCarN: { value: 0 },
      uCheap: { value: 0 },
      uProjK: { value: new THREE.Vector2(1, 1) },
      uCrk: { value: Array.from({ length: CRACKS }, () => new THREE.Vector4(1e4, 0, 0, 0)) },
      uHol: { value: Array.from({ length: HOLES }, () => new THREE.Vector4(0, 1e4, 1, 1)) },
    };
    add(
      strip(gx),
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...sh, ...this.road, uClipTun: clip0 },
        vertexShader: propVS,
        fragmentShader: roadFS,
        side: THREE.DoubleSide,
      }),
      10,
      1,
    );
    // бетонный отбойник посередине и волна справа
    const C = [0.27, 0.262, 0.245, 0],
      M = [0.42, 0.43, 0.45, 1],
      D = [0.05, 0.05, 0.05, 0];
    const nj = s => [
      [-8.95 + 0.34 * s, 0, C],
      [-8.95 + 0.3 * s, 0.08, C],
      [-8.95 + 0.15 * s, 0.33, C],
      [-8.95 + 0.085 * s, 0.92, C],
      [-8.95 - 0.085 * s, 0.92, C],
    ];
    add(strip(flat(nj(1).reverse())), this.mProp, 1);
    add(strip(flat(nj(-1).slice(0, 4))), this.mProp, 1); // обход справа налево вниз: нормали наружу; верхняя грань одна, две копии в одной плоскости мерцают
    const wbeam = (x, s) => [
      [x, 0.44, M],
      [x - 0.055 * s, 0.49, M],
      [x - 0.055 * s, 0.53, M],
      [x - 0.012 * s, 0.58, M],
      [x - 0.055 * s, 0.63, M],
      [x - 0.055 * s, 0.67, M],
      [x, 0.745, M],
    ];
    add(strip(flat(wbeam(WALL_R + 0.12, 1))), this.mProp, 1);
    add(strip(flat(wbeam(-28.05, -1).reverse())), this.mProp, 1);
    // туннель: стены, потолок, светильники
    const T = [0.52, 0.49, 0.42, 6],
      K = [0.16, 0.15, 0.14, 0],
      S = [1, 1, 1, 7];
    this.tunnel = [
      add(
        strip(
          flat([
            [10.4, 0, [0.3, 0.29, 0.27, 0]],
            [10.4, 0.95, T],
            [10.4, 5.1, K],
            [9.7, 5.7, K],
            [-7.8, 5.7, K],
            [-8.5, 5.1, T],
            [-8.5, 0.95, [0.3, 0.29, 0.27, 0]],
            [-8.5, 0, C],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-3.45, 5.62, S],
            [-3.75, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [5.35, 5.62, S],
            [5.05, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-9.5, 0, [0.3, 0.29, 0.27, 0]],
            [-9.5, 0.95, T],
            [-9.5, 5.1, K],
            [-10.2, 5.7, K],
            [-27.5, 5.7, K],
            [-28.2, 5.1, T],
            [-28.2, 0.95, [0.3, 0.29, 0.27, 0]],
            [-28.2, 0, C],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-14.2, 5.62, S],
            [-14.5, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
      add(
        strip(
          flat([
            [-23.0, 5.62, S],
            [-23.3, 5.62, S],
          ]),
        ),
        this.mTun,
        1,
      ),
    ];
    this.buildPools(sh, tex);
  }
  pool(geo, mat, spacing, ahead, behind, fn, layer = 0, per = 1) {
    const n = (Math.ceil((ahead + behind) / spacing) + 2) * per,
      a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4),
      b = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
    a.setUsage(THREE.DynamicDrawUsage);
    b.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('iA', a);
    geo.setAttribute('iB', b);
    const m = new THREE.Mesh(geo, mat);
    m.frustumCulled = false;
    m.layers.set(layer);
    m.renderOrder = 2;
    this.scene.add(m);
    this.pools.push({ m, a, b, spacing, ahead, behind, fn, per, k0: NaN });
    return m;
  }
  buildPools(sh, tex) {
    const G = [0.33, 0.34, 0.35, 1],
      H = [1, 1, 1, 2];
    const lampA = new Build();
    lampA
      .tube(V(-8.95, 0.9, 0), V(-8.95, 9.9, 0), 0.105, 0.075, G)
      .tube(V(-8.95, 9.85, 0), V(-5.9, 10.45, 0), 0.05, 0.04, G, 6)
      .tube(V(-8.95, 9.85, 0), V(-11.9, 10.45, 0), 0.05, 0.04, G, 6)
      .box(-5.5, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
      .box(-12.3, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
    const lampB = new Build();
    lampB
      .tube(V(11.3, -0.2, 0), V(11.3, 9.9, 0), 0.11, 0.075, G)
      .tube(V(11.3, 9.85, 0), V(9.1, 10.45, 0), 0.05, 0.04, G, 6)
      .box(8.7, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H });
    lampB
      .tube(V(-29.2, -0.2, 0), V(-29.2, 9.9, 0), 0.11, 0.075, G)
      .box(-26.8, 10.46, 0, 0.74, 0.09, 0.26, G, { bottom: H })
      .tube(V(-29.2, 9.85, 0), V(-27.1, 10.45, 0), 0.05, 0.04, G, 6);
    const free = (t, s) => t.at(s, 'lamp') > 0.02 && !t.tunnelAt(s) && !t.tunnelAt(s + 14) && !t.tunnelAt(s - 14);
    this.pool(
      lampA.geo(),
      this.mInst,
      LAMP_P,
      840,
      130,
      (t, k) => free(t, k * LAMP_P) && [0, 0, k * LAMP_P, 0, 1, 1, 0, 0],
    );
    this.pool(
      lampB.geo(),
      this.mInst,
      LAMP_P,
      840,
      130,
      (t, k) => free(t, (k + 0.5) * LAMP_P) && [0, 0, (k + 0.5) * LAMP_P, 1, 1, 1, 0, 0],
    );
    // стойки отбойника с катафотами
    const post = new Build();
    post
      .box(WALL_R + 0.22, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1])
      .box(-28.15, 0.3, 0, 0.1, 0.82, 0.16, [0.36, 0.37, 0.38, 1])
      .box(WALL_R + 0.06, 0.6, 0.0, 0.02, 0.06, 0.12, [1, 0.3, 0.05, 5])
      .box(-8.8, 0.8, 0, 0.03, 0.07, 0.1, [1, 0.85, 0.6, 5]);
    this.pool(post.geo(), this.mInst, 4, 330, 40, (t, k) => !t.tunnelAt(k * 4) && [0, 0, k * 4, 0, 1, 1, 0, 0]);
    // порталы туннеля
    const por = new Build(),
      c = [0.27, 0.262, 0.25, 11],
      G0 = [0.04, 0.04, 0.03, 10],
      xR = 11.4,
      xL = -29.2,
      ds = [-44, -37, -30, -24, -18, -13, -9, -5, -2, 0.3, 2.5, 6, 11, 17, 26, 40, 62],
      us = [0, 2, 5, 9, 14, 21, 30, 42, 60, 85, 120, 165, 215];
    const jig = (x, z) => 0.55 * Math.sin(x * 0.31 + z * 0.17) + 0.4 * Math.sin(x * 0.13 - z * 0.29 + 2);
    for (const [x0, q] of [
      [xR, 1],
      [xL, -1],
    ]) {
      // откосы и подпорные стенки
      por.grid(
        us,
        ds,
        (u, d) => [
          x0 + q * u,
          HILL(u, d) -
            (u > 0 ? 1.0 * sst(0, 9, u) * (1 - sst(-44, -20, d) * 0.75) : 0) +
            jig(u * q, d) * sst(3, 14, u) * sst(-40, -16, d),
          -d,
        ],
        G0,
      );
      const w = ds.filter(d => d <= 0.3);
      for (let i = 0; i < w.length - 1; i++) {
        const a = w[i],
          b = w[i + 1],
          ha = HILL(0, a) + 0.42 * sst(-44, -36, a),
          hb = HILL(0, b) + 0.42 * sst(-44, -36, b),
          xi = x0 - q * 0.02,
          xo = x0 + q * 0.42,
          face = (f, ...v) => por.quad(...(f > 0 ? v.reverse() : v), c);
        /* справа и слева обход разный, иначе стенка вывернута и не ловит свет */ face(
          q,
          [xi, -0.5, -a],
          [xi, -0.5, -b],
          [xi, hb, -b],
          [xi, ha, -a],
        );
        face(q, [xi, ha, -a], [xi, hb, -b], [xo, hb, -b], [xo, ha, -a]);
        face(-q, [xo, ha - 0.6, -a], [xo, hb - 0.6, -b], [xo, hb, -b], [xo, ha, -a]);
        face(
          q,
          [xi - q * 0.07, ha - 0.3, -a],
          [xi - q * 0.07, hb - 0.3, -b],
          [xi - q * 0.07, hb + 0.02, -b],
          [xi - q * 0.07, ha + 0.02, -a],
        );
        face(
          q,
          [xi - q * 0.07, ha + 0.02, -a],
          [xi - q * 0.07, hb + 0.02, -b],
          [xi, hb + 0.02, -b],
          [xi, ha + 0.02, -a],
        );
      }
    }
    por.grid(
      [0, 0.5, 1],
      ds.filter(d => d > 0),
      (u, d) => [xL + (xR - xL) * u, 7.9 + 2.4 * sst(0, 16, d) + jig(u * 40, d) * sst(2, 12, d), -d],
      G0,
    );
    por
      .box((10.43 + xR + 0.4) / 2, 4, -0.6, xR + 0.4 - 10.43, 9, 1.2, c)
      .box(-9, 3.4, -0.6, 0.94, 9, 1.2, c)
      .box((xL - 0.4 - 28.23) / 2, 4, -0.6, 28.83 - xR + xR - 28.23 + 1.37 - 0.4, 9, 1.2, c)
      .box((xL + xR) / 2, 7.12, -0.6, xR - xL + 0.8, 2.76, 1.2, c)
      .box((xL + xR) / 2, 8.42, -0.52, xR - xL + 1.1, 0.22, 1.5, c);
    for (const x of [-5.4, -1.8, 1.8, 5.4])
      por.box(x, 6.35, 0.12, 0.98, 0.98, 0.2, [0.02, 0.02, 0.02, 11], { col: [0, 0, 0, 12] });
    for (const x of [-12.5, -16.1, -19.7, -23.3])
      por.box(x, 6.35, 0.12, 0.98, 0.98, 0.2, [0.02, 0.02, 0.02, 11], { col: [1, 0, 0, 12] });
    this.pool(por.geo(), this.mInst, 1e6, 0, 0, () => null, 0, 4);
    this.portal = this.pools.pop();
    // порталы с указателями
    const gan = (names, vms) => {
      const b = new Build(),
        s = [0.3, 0.31, 0.33, 1];
      b.tube(V(-8.95, 0.8, 0), V(-8.95, 7.6, 0), 0.15, 0.13, s).tube(V(11.4, -0.2, 0), V(11.4, 7.6, 0), 0.16, 0.14, s);
      for (const y of [6.7, 7.5]) b.box(1.2, y, 0, 20.6, 0.13, 0.13, s);
      for (let q = 0; q < 14; q++) b.tube(V(-8.4 + q * 1.42, 6.7, 0), V(-7.7 + q * 1.42, 7.5, 0), 0.03, 0.03, s, 5);
      names.forEach((n, i) => {
        const w = 7.4,
          h = vms && i === 1 ? 1.45 : 2.46,
          x = -3.9 + i * 9.1;
        b.box(x, 7.05, 0.16, w, h, 0.12, [0.1, 0.1, 0.11, 0], { col: [1, 1, 1, vms && i === 1 ? 9 : 3], uv: SIGN[n] });
      });
      return b.geo();
    };
    const at = (t, k, sp, seed, j) => k * sp + (hash(t.seed, seed, k) - 0.5) * sp * j;
    [
      [['g0', 'g1'], 0],
      [['g2', 'v0'], 1],
      [['g3', 'v1'], 1],
    ].forEach(([n, vm], i) =>
      this.pool(gan(n, vm), this.mInst, 2700, 900, 100, (t, k) => {
        const s = (k + i / 3) * 2700 + (hash(t.seed, 31 + i, k) - 0.5) * 300;
        return s > 300 && !t.nearBridge(s, 45) && !t.tunnelAt(s) && !t.tunnelAt(s + 60) && [0, 0, s, 0, 1, 1, 0, 0];
      }),
    );
    // щиты
    for (let i = 0; i < 6; i++) {
      const b = new Build(),
        s = [0.16, 0.16, 0.17, 1];
      b.tube(V(0, -1, -0.4), V(0, 6.2, -0.4), 0.24, 0.2, s, 10).box(
        0,
        8.6,
        -0.15,
        9.8,
        5.1,
        0.35,
        [0.09, 0.09, 0.1, 0],
        { col: [1, 1, 1, 4], uv: SIGN['a' + i] },
      );
      this.pool(b.geo(), this.mInst, 2100, 900, 60, (t, k) => {
        const s = (k + i / 6) * 2100 + (hash(t.seed, 41 + i, k) - 0.5) * 120,
          d = t.at(s, 'town');
        return (
          s > 90 &&
          d > 0.15 &&
          !t.tunnelAt(s) &&
          !t.nearGas(s, 46) &&
          !t.nearBridge(s, 40) && [17.8 + hash(t.seed, 42, k * 6 + i) * 4, 0, s, 0, 1, 1, hash(k, i), 0]
        );
      });
    }
    // знаки и километровые столбики
    const sg = (n, w, h) => {
      const b = new Build();
      b.tube(V(0, -0.3, -0.05), V(0, 2.9, -0.05), 0.035, 0.035, [0.35, 0.36, 0.37, 1], 6).box(
        0,
        2.75,
        0,
        w,
        h,
        0.03,
        [0.2, 0.2, 0.2, 1],
        { col: [1, 1, 1, 3], uv: SIGN[n] },
      );
      return b.geo();
    };
    this.pool(sg('s110', 0.95, 0.95), this.mInst, 1400, 420, 30, (t, k) => {
      const s = at(t, k, 1400, 51, 0.4);
      return s > 60 && !t.tunnelAt(s) && [11.9, 0, s, 0, 1, 1, 0, 0];
    });
    this.pool(
      sg('cam', 1.1, 1.1),
      this.mInst,
      1900,
      420,
      30,
      (t, k) => t.camGate(k) && [11.9, 0, t.camSign(k), 0, 1, 1, 0, 0],
    );
    {
      // рамка с камерами: по корпусу и ИК-прожектору на полосу
      const b = new Build(),
        s = [0.3, 0.31, 0.33, 1],
        w = [0.6, 0.61, 0.6, 0];
      b.tube(V(-8.95, 0.8, 0), V(-8.95, 6.9, 0), 0.13, 0.11, s)
        .tube(V(11.4, -0.2, 0), V(11.4, 6.9, 0), 0.14, 0.12, s)
        .box(1.2, 6.86, 0, 20.5, 0.16, 0.16, s);
      for (const x of [-5.4, -1.8, 1.8, 5.4])
        b.box(x, 6.64, 0.02, 0.05, 0.3, 0.05, s)
          .box(x, 6.42, 0.16, 0.22, 0.24, 0.56, w, { col: [0.012, 0.012, 0.014, 0] })
          .box(x, 6.57, 0.24, 0.27, 0.02, 0.66, w)
          .box(x + 0.36, 6.42, 0.1, 0.26, 0.22, 0.15, [0.05, 0.05, 0.055, 0], { col: [1, 1, 1, 13] })
          .box(x + 0.36, 6.64, 0.02, 0.04, 0.3, 0.04, s);
      b.box(11.4, 1.5, 0.24, 0.42, 0.7, 0.26, w);
      this.pool(b.geo(), this.mInst, 1900, 900, 60, (t, k) => {
        const g = t.camGate(k);
        return g && [0, 0, g, 0, 1, 1, 0, 0];
      });
    }
    {
      // заправка справа: навес со светом, колонки, магазин, стела с ценами
      const b = new Build(),
        y = -1.02,
        W = [0.6, 0.61, 0.6, 0],
        D = [0.1, 0.1, 0.11, 0],
        R = [0.42, 0.03, 0.04, 0],
        LT = [1, 0.97, 0.9, 16],
        uv = SIGN;
      const X = 25.5,
        w = 15,
        L = 25;
      b.box(X, y + 5.55, 0, w, 0.1, L, W, { bottom: LT }); // подшивка
      const f = uv.azs,
        fr = (a, c, p, q) =>
          b.quad(
            [a[0], y + 5.35, a[1]],
            [c[0], y + 5.35, c[1]],
            [c[0], y + 6.45, c[1]],
            [a[0], y + 6.45, a[1]],
            [1, 1, 1, 17],
            [lerp(f[0], f[2], p), f[1], lerp(f[0], f[2], q), f[3]],
          );
      const x0 = X - w / 2 - 0.1,
        x1 = X + w / 2 + 0.1,
        z0 = -L / 2 - 0.1,
        z1 = L / 2 + 0.1;
      fr([x0, z1], [x1, z1], 0, 1);
      fr([x1, z0], [x0, z0], 0, 1);
      fr([x0, z0], [x0, 0], 0, 1);
      fr([x0, 0], [x0, z1], 0, 1);
      b.box(X, y + 6.42, 0, w + 0.1, 0.06, L + 0.1, D);
      for (const x of [X - 4.2, X + 4.2])
        for (const z of [-8, 0, 8]) {
          b.box(x, y + 2.8, z, 0.42, 5.6, 0.42, W);
          b.box(x, y + 0.1, z, 1.3, 0.22, 5.4, [0.34, 0.33, 0.31, 0]);
          for (const dz of [-1.7, 1.7]) {
            b.box(x, y + 1.08, z + dz, 0.62, 1.75, 0.95, W);
            b.quad(
              [x - 0.325, y + 0.25, z + dz - 0.45],
              [x - 0.325, y + 0.25, z + dz + 0.45],
              [x - 0.325, y + 1.9, z + dz + 0.45],
              [x - 0.325, y + 1.9, z + dz - 0.45],
              [1, 1, 1, 17],
              uv.pump,
            );
            b.quad(
              [x + 0.325, y + 0.25, z + dz + 0.45],
              [x + 0.325, y + 0.25, z + dz - 0.45],
              [x + 0.325, y + 1.9, z + dz - 0.45],
              [x + 0.325, y + 1.9, z + dz + 0.45],
              [1, 1, 1, 17],
              uv.pump,
            );
            b.box(x, y + 2.06, z + dz, 0.7, 0.22, 1.02, R);
          }
        }
      const sx = 38.4,
        sw = 7.6,
        sl = 17;
      b.box(sx + sw / 2, y + 2.05, 1, sw, 4.1, sl, [0.4, 0.39, 0.37, 11]).box(
        sx + sw / 2,
        y + 4.2,
        1,
        sw + 0.5,
        0.3,
        sl + 0.5,
        D,
      );
      b.quad(
        [sx - 0.04, y + 0.35, 1 - sl / 2 + 0.5],
        [sx - 0.04, y + 0.35, 1 + sl / 2 - 0.5],
        [sx - 0.04, y + 3.0, 1 + sl / 2 - 0.5],
        [sx - 0.04, y + 3.0, 1 - sl / 2 + 0.5],
        [1, 1, 1, 17],
        uv.shop,
      );
      b.quad(
        [sx - 0.06, y + 3.2, 1 - 4.2],
        [sx - 0.06, y + 3.2, 1 + 4.2],
        [sx - 0.06, y + 4.05, 1 + 4.2],
        [sx - 0.06, y + 4.05, 1 - 4.2],
        [1, 1, 1, 17],
        [f[0], f[1], lerp(f[0], f[2], 0.5), f[3]],
      );
      const px = 14.6,
        pz = 27;
      b.box(px, y + 3.6, pz, 2.5, 7.0, 0.42, [0.12, 0.12, 0.13, 0]).box(
        px,
        y + 0.2,
        pz,
        2.9,
        0.5,
        0.9,
        [0.3, 0.3, 0.29, 0],
      );
      for (const s of [1, -1]) {
        const z = pz + s * 0.23,
          a = px - s * 1.12,
          c = px + s * 1.12;
        b.quad([a, y + 1.6, z], [c, y + 1.6, z], [c, y + 4.6, z], [a, y + 4.6, z], [1, 1, 1, 9], uv.price);
        b.quad(
          [a, y + 4.95, z],
          [c, y + 4.95, z],
          [c, y + 6.75, z],
          [a, y + 6.75, z],
          [1, 1, 1, 17],
          [lerp(f[0], f[2], 0.055), f[1], lerp(f[0], f[2], 0.27), f[3]],
        );
      }
      this.pool(b.geo(), this.mInst, 4700, 900, 90, (t, k) => {
        const g = t.gas(k);
        return g && [0, 0, g, 0, 1, 1, 0, 0];
      });
    }
    // путепроводы
    this.pool(bridgeGeo(), this.mInst, 3100, 880, 90, (t, k) => {
      const s = t.bridge(k);
      return s && [0, 0, s, 0, 1, 1, 0, 0];
    });
    this.pool(bannerGeo(), this.mInst, 3100, 880, 60, (t, k) => {
      const s = t.bridge(k);
      return s && hash(t.seed, 62, k) < 0.6 && [0, 0, s, 0, 1, 1, 0, 0];
    });
    for (const d of [1, -1])
      this.pool(overCars(d), this.mInst, 3100, 880, 60, (t, k) => {
        const s = t.bridge(k);
        return s && [0, 0, s, 0, 1, 1, hash(t.seed, 63 + d, k), d > 0 ? 3 : 4];
      });
    // мачты с красными огнями
    const ma = new Build();
    for (const [x, z] of [
      [-1.2, -1],
      [1.2, -1],
      [0, 1.2],
    ])
      ma.tube(V(x, -1, z), V(0, 72, 0), 0.09, 0.06, [0.2, 0.2, 0.2, 1], 5);
    for (const y of [36, 72]) ma.box(0, y, 0, 0.55, 0.55, 0.55, [1, 0.1, 0.1, 8]);
    this.pool(ma.geo(), this.mInst, 1700, 860, 60, (t, k) => {
      const s = at(t, k, 1700, 71, 0.7),
        side = hash(t.seed, 72, k) < 0.5 ? -1 : 1;
      return [side < 0 ? -95 - hash(t.seed, 73, k) * 90 : 75 + hash(t.seed, 73, k) * 110, 0, s, 0, 1, 1, hash(k, 5), 0];
    });
    // дома
    const bg = new THREE.InstancedBufferGeometry(),
      bx = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0);
    for (const n of ['position', 'normal', 'uv']) bg.setAttribute(n, bx.attributes[n]);
    bg.setIndex(bx.index);
    const mb = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: sh,
      vertexShader: bldVS,
      fragmentShader: bldFS,
    });
    const HT = [15, 26, 26, 27, 48, 48, 63, 74];
    const PER = 4;
    this.pool(
      bg,
      mb,
      46,
      860,
      100,
      (t, k, j) => {
        const h = a => hash(t.seed, 80 + j * 7 + a, k),
          s = (k + h(0) * 0.7) * 46,
          d = t.at(s, 'town');
        if (h(1) > d * (j < 2 ? 0.62 : 0.9) || t.tunnelAt(s) || t.tunnelAt(s + 40) || t.nearBridge(s, 62)) return null;
        const left = j % 2,
          near = j < 2;
        const x = near ? 40 + h(2) * 38 : 95 + h(2) * 190;
        const slab = h(3) < 0.55;
        const H = HT[(h(4) * (near ? 4 : 8)) | 0];
        return [
          left ? -x - 22 : x,
          -1.2,
          s,
          0,
          slab ? 13 : 20 + h(5) * 8,
          H,
          slab ? 44 + h(6) * 60 : 20 + h(5) * 8,
          h(7) * 0.98 + 0.01,
        ];
      },
      0,
      PER,
    );
    // деревья
    const tg = new THREE.InstancedBufferGeometry();
    tg.setAttribute(
      'position',
      new THREE.Float32BufferAttribute(
        [-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0, 0, 0, -0.5, 0, 0, 0.5, 0, 1, 0.5, 0, 1, -0.5],
        3,
      ),
    );
    tg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(24), 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1], 2));
    tg.setIndex([0, 1, 2, 0, 2, 3, 4, 5, 6, 4, 6, 7]);
    const mt = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...sh, tTree: { value: tex.tree } },
      vertexShader: treeVS,
      fragmentShader: treeFS,
      side: THREE.DoubleSide,
      ...COVER,
    });
    this.pool(
      tg,
      mt,
      9,
      620,
      70,
      (t, k, j) => {
        const h = a => hash(t.seed, 180 + j * 11 + a, k),
          s = (k + h(0)) * 9,
          hd = t.inTunnel(s);
        if (hd > 58) return null;
        const d = Math.max(t.at(s, 'wood'), hd > -22 ? 0.72 : 0);
        if (h(1) > d * 1.05) return null;
        const right = j % 2 === 0,
          row = j >> 1;
        if ((right && t.nearGas(s, 33)) || t.nearBridge(s, 8.5)) return null;
        const x = 15.5 + row * (hd > -44 ? 8.5 : 5.2) + h(2) * 6;
        const gy =
          hd > -44 ? HILL(x - 11.4, hd) - 1.2 * sst(0, 9, x - 11.4) * (1 - sst(-44, -20, hd) * 0.75) - 0.35 : 0;
        const ty = h(3) < 0.62 ? (h(3) < 0.31 ? 0 : 1) : h(3) < 0.8 ? 2 : 3;
        const H = 9 + h(4) * 9 + row * 1.6;
        return [right ? x : -x - 18.2, gy > 0.2 ? gy : -1.05 * (1 - Math.min(1, gy * 5)), s, 0, H * 0.92, H, ty, h(5)];
      },
      0,
      8,
    );
    // за ближними рядами — сплошная тёмная стена леса
    const lg = new THREE.InstancedBufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3));
    lg.setAttribute('normal', new THREE.Float32BufferAttribute(new Float32Array(12), 3));
    lg.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 1, 1, 0, 1], 2));
    lg.setIndex([0, 1, 2, 0, 2, 3]);
    const ml = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...sh, tTree: { value: tex.line } },
      vertexShader: treeVS,
      fragmentShader: treeFS,
      defines: { BACK: 1 },
      side: THREE.DoubleSide,
      ...COVER,
    });
    this.pool(
      lg,
      ml,
      24,
      640,
      80,
      (t, k, j) => {
        const s = k * 24;
        if (Math.min(t.at(s - 12, 'wood'), t.at(s + 12, 'wood')) < 0.5 || t.inTunnel(s) > -66 || t.nearBridge(s, 22))
          return null;
        return [j ? -60.5 : 42, -1.3, s, 0, 24.05, 17.5, ((((k * 24 + j * 23) % 64) + 64) % 64) / 64, 0];
      },
      0,
      2,
    );
  }
  /** Швы и выбоины вокруг камеры: те же, что в sim/surface.js трясут машину */
  wear(surface, s) {
    const { cracks, holes } = surface.between(s - 24, s + 130),
      { uCrk, uHol } = this.road,
      near = q => Math.abs(q.s - s - 12);
    cracks.sort((a, b) => near(a) - near(b));
    holes.sort((a, b) => near(a) - near(b));
    uCrk.value.forEach((v, i) => {
      const c = cracks[i];
      if (c) v.set(c.s - s, c.skew, c.id, c.tar);
      else v.set(1e4, 0, 0, 0);
    });
    uHol.value.forEach((v, i) => {
      const o = holes[i];
      if (o) v.set(o.x, o.s - s, o.rx, o.rs);
      else v.set(0, 1e4, 1, 1);
    });
  }
  update(track, s) {
    const base = Math.floor(s / 2048) * 2048;
    const rb = base !== this._b;
    this._b = base;
    this.base.value = s - base;
    for (const p of this.pools) {
      const k0 = Math.floor((s - p.behind) / p.spacing);
      if (!rb && k0 === p.k0) continue;
      p.k0 = k0;
      const A = p.a.array,
        B = p.b.array;
      let n = 0;
      const k1 = Math.ceil((s + p.ahead) / p.spacing);
      for (let k = k0; k <= k1; k++)
        for (let j = 0; j < p.per; j++) {
          const v = p.fn(track, k, j);
          if (!v || n * 4 >= A.length) continue;
          A[n * 4] = v[0];
          A[n * 4 + 1] = v[1];
          A[n * 4 + 2] = v[2] - base;
          A[n * 4 + 3] = v[3];
          B.set(v.slice(4), n * 4);
          n++;
        }
      p.m.geometry.instanceCount = n;
      p.a.needsUpdate = p.b.needsUpdate = true;
      p.m.visible = n > 0;
    }
    const t = track.nextTunnel(s),
      on = t && t[0] - s < 870;
    for (const m of this.tunnel) m.visible = !!on;
    const P = this.portal;
    P.m.visible = !!on;
    if (on) {
      P.a.array.set([0, 0, t[0] - base, 0, 0, 0, t[1] - base, 0]);
      P.b.array.set([1, 1, 0, 0, 1, 1, 0, -1]);
      P.m.geometry.instanceCount = 2;
      P.a.needsUpdate = P.b.needsUpdate = true;
    }
  }
}
