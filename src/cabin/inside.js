// Шейдеры салона: торпедо, руль, рычаги, приборы — и руки водителя, у которых своя вершинная часть со скелетом.
import { FRAG } from '../draw/glsl.js';
import { LIVE, PANE } from './live.js';

export const BONES = 22;
const VARY = q => `${q} vec3 vC,vP,vN,vCl,vR,vTone,vPc,vPd; ${q} vec2 vUv; ${q} float vAo; flat ${q} int vMat,vPart;\n`;

/** Салон. Часть 1 крутится с рулём, 4 — рычаг передач, 5 — его чехол, 6 — ручник */
export const inVS = /* glsl */ `
precision highp float;
precision highp int;
in vec4 ids;
uniform mat4 uCar,uClInv,uObj,uLev;
uniform float uSt,uIsObj,uHb;
uniform vec3 uWc,uWa,uObjN,uHbAt;
uniform vec2 uBoot;
${PANE}
${VARY('out')}
vec3 rot(vec3 v,vec3 k,float a){
  float c=cos(a),s=sin(a);
  return v*c+cross(k,v)*s+k*dot(k,v)*(1.-c);
}
void main(){
  vec3 p=position,n=normal;
  int part=int(ids.y+.5);
  vMat=int(ids.x+.5);
  vPart=part;
  vCl=(uClInv*vec4(p,1.)).xyz;
  vR=p;
  vTone=vec3(1.,0.,0.);
  if(uIsObj>.5){
    p=(uObj*vec4(p,1.)).xyz;
    n=mat3(uObj)*(n*uObjN);
  } else if(part==1){
    p=rot(p-uWc,uWa,uSt)+uWc;
    n=rot(n,uWa,uSt);
  } else if(part==4){
    p=(uLev*vec4(p,1.)).xyz;
    n=mat3(uLev)*n;
  } else if(part==5){
    float k=smoothstep(uBoot.x,uBoot.y,p.y);
    p=mix(p,(uLev*vec4(p,1.)).xyz,k);
    n=normalize(mix(n,mat3(uLev)*n,k));
  } else if(part==6){
    p=rot(p-uHbAt,vec3(1.,0.,0.),uHb)+uHbAt;
    n=rot(n,vec3(1.,0.,0.),uHb);
  }
  vC=p;
  vN=mat3(uCar)*n;
  paneLight(p,normalize(n),vPc,vPd);
  vUv=uv;
  vAo=ids.z/255.;
  vec4 w=uCar*vec4(p,1.);
  vP=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w;
}`;

/** Рука: четыре кости на вершину. Левая — отражение правой, часы только на ней */
export const armVS = /* glsl */ `
precision highp float;
precision highp int;
in vec4 tone,si,sw;
in float mat;
uniform mat4 uCar;
uniform vec4 uBone[${BONES * 3}];
uniform vec2 uSide;
${PANE}
${VARY('out')}
void main(){
  ivec4 b=ivec4(si+.5)*3;
  vec4 a=uBone[b.x]*sw.x+uBone[b.y]*sw.y+uBone[b.z]*sw.z+uBone[b.w]*sw.w,c=uBone[b.x+1]*sw.x+uBone[b.y+1]*sw.y
    +uBone[b.z+1]*sw.z+uBone[b.w+1]*sw.w,d=uBone[b.x+2]*sw.x+uBone[b.y+2]*sw.y+uBone[b.z+2]*sw.z+uBone[b.w+2]*sw.w;
  vec4 q=vec4(position,1.);
  vec3 p=vec3(dot(a,q),dot(c,q),dot(d,q)),n=normalize(vec3(dot(a.xyz,normal),dot(c.xyz,normal),dot(d.xyz,normal)));
  p.x=uSide.y+uSide.x*p.x;
  n.x*=uSide.x;
  int m=int(mat+.5);
  vMat=m==0?20:m==1?21:m==2?22:m==3?12:m==4?16:23;
  vPart=16;
  vR=position;
  vCl=vec3(0.);
  vTone=tone.xyz;
  vC=p;
  vN=mat3(uCar)*n;
  paneLight(p,normalize(n),vPc,vPd);
  vUv=m==4&&uSide.x<0.?vec2(1.-uv.x,uv.y):uv;
  vAo=tone.w;
  vec4 w=uCar*vec4(p,1.);
  vP=w.xyz;
  gl_Position=projectionMatrix*viewMatrix*w;
  if(m>=3&&uSide.x>0.)gl_Position=vec4(2.,2.,2.,1.);
}`;

// окна: сквозь какое отверстие свет попал в салон
export const WIN = /* glsl */ `
float winMask(vec3 p,vec3 l){ // p,l в осях машины
  float m=0.;
  {
    vec3 N=vec3(0.,.899,-.438),B=vec3(0.,.925,-.955);
    float dn=dot(l,N);
    if(dn>.02){
      float t=dot(B-p,N)/dn;
      if(t>0.){
        vec3 h=p+l*t-B;
        float v=dot(h,vec3(0.,.438,.899))/.88,sf=.012+t*.035;
        float w=mix(.70,.55,v);
        m=smoothstep(-sf,sf,v)*smoothstep(1.+sf,1.-sf,v)*smoothstep(w+sf,w-sf,abs(h.x));
        m*=smoothstep(.0,.02+t*.02,length(h.xy-vec2(.02,.60*.438)));
      }
    }
  }
  float ax=abs(l.x);
  if(ax>.05){
    float t=(sign(l.x)*.775-p.x)/l.x;
    if(t>0.){
      vec3 h=p+l*t;
      float sf=.012+t*.03,v=(h.y-.90)/.36;
      float zf=mix(-.76,-.20,clamp(v,0.,1.)),zb=mix(1.08,.80,clamp(v,0.,1.));
      float w=smoothstep(-sf,sf,v)*smoothstep(1.+sf,1.-sf,v)*smoothstep(zf-sf,zf+sf,h.z)*smoothstep(zb+sf,zb-sf,
        h.z)*(1.-smoothstep(.07+sf,.07-sf,abs(h.z-.30)));
      m=max(m,w);
    }
  }
  return m;
}`;

// руки и обод затеняют всё вокруг: капсулы кистей и предплечий и тор руля
const SHADE = /* glsl */ `
uniform vec4 uCapA[4],uCapB[4]; // кисть и предплечье каждой руки
uniform vec3 uWc,uWa;
uniform float uRim;
// циклов нет нарочно: с переменными границами видеокарта их не разворачивает, и салон считался вдвое дольше
float ao1(vec3 p,vec3 n,vec4 A,vec4 B){
  vec3 d=B.xyz-A.xyz,v=A.xyz-p;
  v+=d*clamp(-dot(v,d)/dot(d,d),0.,1.);
  float q=dot(v,v),R=A.w*A.w;
  return 1.-B.w*min(R/q,1.)*max(dot(n,v)*inversesqrt(q)*.75+.25,0.)*smoothstep(R*30.,R*9.,q);
}
float capAo(vec3 p,vec3 n){
  return ao1(p,n,uCapA[0],uCapB[0])*ao1(p,n,uCapA[1],uCapB[1])*ao1(p,n,uCapA[2],uCapB[2])*ao1(p,n,uCapA[3],uCapB[3]);
}
float sh1(vec3 p,vec3 l,vec4 A,vec4 B){
  vec3 ba=B.xyz-A.xyz,oa=p-A.xyz;
  float bd=dot(ba,l),bb=dot(ba,ba),oad=dot(oa,l),oab=dot(oa,ba),th=clamp((oab-oad*bd)/max(bb-bd*bd,1e-6),0.,1.);
  vec3 q=oa-ba*th;
  float t=-dot(q,l),d=length(q+l*t)-A.w*.92;
  return t<.012?1.:mix(1.-B.w,1.,smoothstep(-.006-.05*t,.006+.05*t,d));
}
float capSh(vec3 p,vec3 l){
  return sh1(p,l,uCapA[0],uCapB[0])*sh1(p,l,uCapA[1],uCapB[1])*sh1(p,l,uCapA[2],uCapB[2])*sh1(p,l,uCapA[3],uCapB[3]);
}
float rimAo(vec3 p,vec3 n){
  vec3 q=p-uWc;
  float h=dot(q,uWa);
  vec3 f=q-uWa*h;
  float fl=max(length(f),1e-4);
  vec3 c=uWc+f/fl*uRim-p;
  float d=length(c);
  return 1.-.80*smoothstep(.040,.014,d)*max(dot(n,c/d)*.8+.2,0.);
}`;

export const inFS =
  FRAG +
  WIN +
  SHADE +
  /* glsl */ `
uniform int uLiveN;
uniform vec4 uLive[${LIVE}];
uniform vec3 uLiveC[${LIVE}]; // чужие фары, стопы, маячки и вывески: место в осях машины, w — размер; цвет с силой
// любое окно, в том числе заднее: подголовники и голова водителя отбрасывают тень
float inMask(vec3 p,vec3 l){
  float m=0.;
  if(l.z>.05){
    float t=(1.02-p.z)/l.z,t2=(1.58-p.z)/l.z;
    if(t>0.){
      vec2 q=p.xy+l.xy*t,w=p.xy+l.xy*t2;
      float sf=.012+t*.022;
      m=smoothstep(.60+sf,.60-sf,abs(q.x))*smoothstep(1.30+sf,1.30-sf,q.y)*smoothstep(.95-sf,.95+sf,w.y);
      t=(.47-p.z)/l.z;
      if(t>0.){
        q=p.xy+l.xy*t;
        sf=.010+t*.022;
        m*=smoothstep(-sf,sf,max(abs(abs(q.x)-.37)-.125,q.y-1.085));
        if(q.x<0.)m*=smoothstep(.75,1.25,length((q-vec2(-.37,1.15))/vec2(.10,.13)));
      }
    }
  }
  return max(m,winMask(p,l));
}
${VARY('in')}
uniform mat4 uCar,uCarInv;
uniform sampler2D tScene,tMirror,tFace,tLcd,tRadio;
uniform vec4 uGauge,uClock;
uniform vec2 uLensK; // из направления взгляда в место на экране
uniform float uCabinAmbient;
uniform vec3 uDome,uStart; // плафон и кнопка запуска
uniform vec2 uShiver; // дрожь зеркала от мотора и дороги
uniform vec2 uChalf;
uniform float uGx,uGlow,uHi,uDead,uTunE,uDial;
uniform vec4 uLampA,uLampB;
uniform vec4 uLs[6];
uniform int uLn;
uniform vec3 uUpC; // фонари, которые светят в окна, и верх мира — в осях машины
uniform float uFold;
vec3 bump(vec3 n,float h){
  vec3 X=dFdx(vP),Y=dFdy(vP),R1=cross(Y,n),R2=cross(n,X);
  float D=dot(X,R1);
  return normalize(abs(D)*n-sign(D)*(dFdx(h)*R1+dFdy(h)*R2));
}
float seg(vec2 p,vec2 a,vec2 b){
  vec2 q=p-a,d=b-a;
  return length(q-d*clamp(dot(q,d)/dot(d,d),0.,1.));
}
float gates(vec2 p){
  float w=.045,d=1e3;
  for(int i=-1;i<2;i++)d=min(d,seg(p,vec2(float(i)*.36,-.34),vec2(float(i)*.36,.34)));
  d=min(d,seg(p,vec2(-.36,0.),vec2(.36,0.)));
  d=min(d,seg(p,vec2(-.66,-.34),vec2(-.66,0.)));
  d=min(d,seg(p,vec2(-.66,0.),vec2(-.36,0.)));
  return smoothstep(w,w*.4,d);
}
void main(){
  bool arm=vPart==16;
  vec3 n=normalize(vN),v=uCam-vP;
  float dist=length(v);
  v/=dist;
  if(!arm&&!gl_FrontFacing)n=-n;
  vec3 vc=mat3(uCarInv)*v;
  vec4 nz=texture(tNoise,vR.xz*2.3+vR.y*1.7),nf=texture(tNoise,vR.xy*9.+vR.z*7.);
  vec3 alb=vec3(.03),em=vec3(0.),wrap=vec3(0.);
  float rough=.6,spec=.04,metal=0.,sheen=0.;
  if(vMat==0){
    alb=vec3(.0145,.0145,.0155)*(.85+.3*nf.a*.5+.15*nz.g);
    // козырёк приборов — гладкий пластик: по его изгибу бежит блик фонаря, остальная торпедо матовая
    float hd=smoothstep(.235,.195,abs(vR.x+.37))*smoothstep(-.735,-.69,vR.z)*smoothstep(-.40,-.44,vR.z)*smoothstep(.90,.918,vR.y);
    rough=mix(.69,.53,hd)+(nz.g-.5)*.10+(nf.g-.5)*.05;
    spec=.040;
  } else if(vMat==1){
    alb=vec3(.0135,.0135,.015)*(.85+.3*nz.g);
    rough=.64+(nz.g-.5)*.12;
  } else if(vMat==2){
    alb=vec3(.024,.022,.021)*(.8+.4*nz.g);
    rough=.44;
    spec=.045;
    if(vPart==1){
      // кожа обода залощена там, где её держат
      vec3 q=vR-uWc;
      float a=abs(atan(q.x,dot(q,cross(vec3(1.,0.,0.),uWa))));
      float gr=exp(-sq((a-1.2)/.5))*(.55+.9*nf.g);
      rough=mix(.46,.31,sat(gr));
      alb*=1.-.25*sat(gr);
    }
  } else if(vMat==3){
    alb=vec3(.42,.42,.43);
    rough=.22+.10*nz.g;
    metal=.85;
  } else if(vMat==4){
    alb=vec3(.150,.143,.132)*(.85+.3*nz.g);
    rough=.95;
  } else if(vMat==20){ // кожа: румянец у суставов, складки, ногти, поры
    float nail=smoothstep(.56,.44,vTone.x),px=length(fwidth(vR))*.7;
    vec4 m1=texture(tNoise,vR.xy*3.1+vR.z*2.3),m2=texture(tNoise,vR.xy*17.+vR.z*13.);
    float ln=0.;
    for(int k=0;k<4;k++){
      float y=(float(k)-1.5)*.0027+.0016*(texture(tNoise,vec2(vUv.x*24.+float(k)*.31,float(k)*.17)).r-.5);
      ln+=exp(-sq((vUv.y-y)/(.00034+px*.35)))*(.00034/(.00034+px*.35));
    }
    ln*=vTone.z;
    float pore=smoothstep(.0010,.0003,px);
    alb=mix(vec3(.235,.150,.112),vec3(.262,.118,.086),clamp(vTone.y*.75+.35*(m1.g-.5),0.,1.))*(.90+.22*(m2.g-.5)
      +.10*(m1.a-.5));
    alb*=1.-.42*min(ln,1.);
    n=bump(n,-ln*.00030+pore*.00009*texture(tNoise,vR.xy*62.+vR.z*47.).r);
    float moon=smoothstep(-.0022,-.0042,vUv.y)*nail;
    alb=mix(alb,vec3(.300,.190,.155)+vec3(.06,.07,.065)*moon,nail*.85);
    alb*=1.-.35*smoothstep(.10,.0,abs(vTone.x-.52));
    rough=mix(.50+.10*m2.a,.24,nail);
    spec=mix(.030,.045,nail);
    wrap=vec3(.21,.15,.125);
  } else if(vMat==21){
    alb=vec3(.026,.029,.037)*(.72+.55*nf.r)*(.9+.2*nz.g);
    rough=.95;
    sheen=.55;
  } else if(vMat==22){
    float rb=sin(vUv.x*6.28318*44.),px=fwidth(vUv.x)*44.;
    alb=vec3(.020,.022,.028)*(.8+.4*nf.r)*(1.-.35*smoothstep(.2,-1.,rb)*smoothstep(.7,.3,px));
    n=bump(n,.0009*rb*smoothstep(.7,.3,px));
    rough=.95;
    sheen=.5;
  } else if(vMat==23){
    alb=vec3(.020,.017,.015)*(.7+.6*nf.g);
    rough=.5;
    spec=.045;
  } else if(vMat==19){
    float tw=texture(tNoise,vec2(vR.x*2.+vR.z*40.,vR.y*40.)).r;
    alb=vec3(.026,.036,.060)*(.55+.9*nz.g)*(.75+.5*tw);
    rough=.92;
    sheen=.35;
  } else if(vMat==7){
    alb=vec3(.008);
    rough=.12+.22*smoothstep(.50,.85,nf.g)*smoothstep(.35,.65,nz.g);
    spec=.05;
  } else if(vMat==11){
    alb=vec3(.012);
    rough=.8;
  } else if(vMat==12){
    alb=vec3(.40,.40,.41);
    rough=.17;
    metal=.9;
  } else if(vMat==13){
    alb=vec3(.28,.012,.010);
    rough=.35;
    spec=.05;
  } else if(vMat==14){
    alb=vec3(.34,.022,.016)*(.8+.35*nz.g);
    rough=.30;
    spec=.05;
  } else if(vMat==15){
    alb=vec3(.040,.041,.045)*(.7+.6*nf.r);
    rough=.95;
    sheen=.5;
  } else if(vMat==18){
    alb=mix(vec3(.010),vec3(.55),gates(vUv*2.-1.));
    rough=.22;
    spec=.05;
  } else if(vMat==17){
    float a=vUv.x*6.28318,r=sin(vUv.y*3.14159),k=smoothstep(.52,1.,r),w1=texture(tNoise,vec2(vUv.x*3.,.31)).g,
      w2=texture(tNoise,vec2(vUv.x*5.,.77)).g;
    float q1=vPart==0?1.:.32;
    float h=q1*k*k*(1.+1.8*uFold)*(.0017*sin(a*11.+w1*14.)*(.4+1.2*w2)+.0008*sin(a*23.+w2*17.))
      +.020*(texture(tNoise,vC.xy*.55+vC.z*.4).g-.5)*(.3+uFold)+.006*uFold*(texture(tNoise,vC.xy*1.7+vC.z).b-.4);
    float sm=q1*exp(-sq((r-(vPart==0?.52:.80))/.014)),s2=exp(-sq((r-.985)/.016));
    h-=.0035*sm+.005*s2;
    n=bump(n,h);
    alb=vec3(.36,.36,.345)*(.93+.1*nz.g)*(1.-.30*sm-.35*s2);
    rough=.95;
    sheen=.22;
  } else if(vMat==24){ // шов: канавка и две строчки, развёртка в метрах; вдали стежки сливаются в ровную линию
    bool rim=vPart==1;
    float st=rim?.0078:.0092,sh=rim?.0026:.0050,hw=rim?.00055:.00065;
    vec2 px=fwidth(vUv)+1e-6;
    float y=abs(vUv.y),a=clamp((hw-abs(y-sh))/px.y+.5,0.,1.)*min(1.,2.*hw/px.y),q=.34*st-abs(fract(vUv.x/st)-.5)*st,
      b=mix(clamp(q/px.x+.5,0.,1.),.68,smoothstep(.25,.7,px.x/st));
    float th=a*b,gr=clamp((.0010-y)/px.y+.5,0.,1.)*min(1.,.0020/px.y),k=smoothstep(.0006,.0002,px.y);
    alb=mix(rim?vec3(.024,.022,.021):vec3(.021,.021,.022),vec3(.33,.30,.26),th)*(1.-.75*gr)*(1.-.35*a*(1.-b));
    rough=mix(rim?.46:.68,.85,th);
    n=bump(n,(th*.0005-gr*.0009)*k);
  } else if(vMat==25){
    alb=vec3(.26,.26,.25);
    rough=.22;
    spec=.05;
  } else if(vMat==26){
    alb=vec3(.010);
    rough=.28;
    spec=.05;
  } else if(vMat==9||vMat==16){
    rough=.10+.16*smoothstep(.45,.80,texture(tNoise,vR.xy*4.7+.21).g); // отпечатки на стекле видно, когда по нему идёт свет
    spec=.045;
  }
  // фактура: зерно пластика и кожи, ворс потолка и сидений. Дальше метра она сливается в ровный цвет
  if(vMat<=2||vMat==4||vMat==15){
    float px=max(length(dFdx(vR)),length(dFdy(vR))),fade=smoothstep(.0030,.0008,px);
    if(fade>0.){
      vec3 an=abs(mat3(uCarInv)*normalize(vN));
      vec2 gv=vPart==1?vec2(vR.x*.92+vR.y*.55,vR.z*.92-vR.y*.62+vR.x*.12):an.y>max(an.x,an.z)?vR.xz:an.x>an.z
        ?vR.zy:vR.xy;
      float cl=vMat==4||vMat==15?1.:0.;
      float gr=texture(tNoise,gv*mix(17.,34.,cl)).r*.62+texture(tNoise,gv*mix(41.,77.,cl)+.37).b*.48;
      n=bump(n,gr*fade*mix(vMat==0?.00030:vMat==2?.00020:.00022,.00034,cl));
      alb*=1.+(gr-.55)*fade*mix(.5,.9,cl);
      rough=clamp(rough+(gr-.55)*.30*fade,.2,1.);
    }
    if(vMat==0&&vPart==0)alb+=vec3(.012,.011,.009)*smoothstep(.62,.95,
      texture(tNoise,vR.xz*5.3).b)*max((mat3(uCarInv)*n).y,0.);
  } // пыль на торпедо
  if(vMat!=20)wrap=vec3(sheen*.4);
  vec3 nc=mat3(uCarInv)*n;
  float occ=arm?rimAo(vC,nc):capAo(vC,nc),ao=vAo*occ;
  vec3 E=vec3(0.),S=vec3(0.);
  float on=uLampA.z,led=uLampB.x;
  vec3 lc=lampCol(led)*on*330.;
  float s=uS-vP.z;
  float a2=sq(rough*rough)+1e-4;
  if(on>.01)for(int i=0;i<uLn;i++){
    vec3 l=uLs[i].xyz-vC;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float nl=dot(nc,l);
    vec3 wr=max((nl+wrap)/(1.+wrap),0.);
    if(wr.r<=0.)continue;
    float w=winMask(vC,l);
    if(w<=0.)continue;
    if(!arm)w*=capSh(vC,l);
    float dn=max(dot(l,uUpC),0.);
    vec3 e=lc*uLs[i].w*(w*dn*(.45+1.1*(1.-dn))/r2)*1.5*mix(occ,1.,.35);
    E+=e*wr;
    vec3 h=normalize(l+vc);
    float nh=max(dot(nc,h),0.),lh=max(dot(l,h),.05),q=nh*nh*(a2-1.)+1.;
    S+=e*max(nl,0.)*(a2/(PI*q*q))*.25/(lh*lh);
  }
  if(uTunE>.01){
    for(int j=0;j<4;j++){
      float zz=floor(s/6.+.2)*6.+float(j)*6.;
      for(int q=0;q<2;q++){
        vec3 l=vec3(q==0?-3.6:5.2,5.6,uS-zz)-vP;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        float w=winMask(vC,mat3(uCarInv)*l);
        E+=vec3(1.,.72,.40)*95.*uTunE*max((dot(n,l)+wrap)/(1.+wrap),0.)*w*l.y/r2;
      }
    }
  }
  for(int i=0;i<uLiveN;i++){
    vec3 l=uLive[i].xyz-vC;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    vec3 e=uLiveC[i]/(r2+uLive[i].w);
    float nl=dot(nc,l);
    vec3 wr=max((nl+wrap)/(1.+wrap),0.);
    E+=e*.022*ao; // остаток гуляет по обшивке
    if(wr.r<=0.)continue; // отвёрнуто от света: окно можно не искать
    float w=inMask(vC,l);
    if(w<=0.)continue;
    if(!arm)w*=capSh(vC,l);
    E+=e*w*wr;
    vec3 h=normalize(l+vc);
    float nh=max(dot(nc,h),0.),q=nh*nh*(a2-1.)+1.;
    S+=e*w*max(nl,0.)*(a2/(PI*q*q))*.25;
  }
  // мягкий свет окон посчитан в вершинах, здесь его подправляет только фактура
  vec3 P=vPc*uCabinAmbient*max((dot(nc,vPd)+wrap+.12)/(max(dot(normalize(vN*mat3(uCar)),vPd),0.)+.12),0.);
  E+=P*ao;
  // подсветка приборов и магнитолы заливает руки и руль
  vec3 gp=vec3(-.37,.815,-.505),gl=gp-vC;
  float g2=dot(gl,gl);
  vec3 gd=gl*inversesqrt(g2);
  // щиток смотрит на водителя и утоплен под козырёк: стойкам и потолку от него почти ничего не достаётся
  float gf=smoothstep(.15,.95,dot(-gd,vec3(0.,.196,.981)));
  E+=vec3(.62,.90,.95)*uGlow*.016*gf*max(dot(nc,gd)*.8+.2,0.)/(g2+.010)*ao;
  vec3 rl=vec3(.0,.705,-.44)-vC;
  float rr=dot(rl,rl);
  E+=vec3(.30,.75,1.)*uGlow*.007*max(dot(nc,rl*inversesqrt(rr)),0.)/(rr+.008);
  if(uDome.r>.001){
    // плафон у зеркала: пока дверь открыта, салон видно целиком
    vec3 dl=vec3(0.,1.27,-.13)-vC;
    float dq=dot(dl,dl);
    dl*=inversesqrt(dq);
    float dw=arm?1.:capSh(vC,dl);
    E+=uDome*(max(dot(nc,dl),0.)*dw*.9+.14)/(dq+.04);
    vec3 h=normalize(dl+vc);
    float nh=max(dot(nc,h),0.),q=nh*nh*(a2-1.)+1.;
    S+=uDome*max(dot(nc,dl),0.)*dw*(a2/(PI*q*q))*.25/(dq+.04);
  }
  E*=mix(.45,1.,ao);
  vec3 c=alb*(1.-metal*.7)*E/PI+S*mix(vec3(spec),alb,metal)*mix(.3,1.,ao);
  {
    vec3 r=reflect(-v,n),rc=mat3(uCarInv)*r;
    float w=winMask(vC,rc);
    float F=spec+(1.-spec)*pow(1.-sat(dot(n,v)),5.)*(1.-rough*.75);
    // блеск — это та же улица в сторону отражённого луча: чем глаже, тем резче
    vec3 rv=mat3(viewMatrix)*r;
    vec2 ru=clamp(.5+rv.xy/max(-rv.z,.12)*uLensK,vec2(.03),vec2(.97));
    vec3 e=textureLod(tScene,ru,.65+7.9*rough).rgb*smoothstep(-.10,.25,-rv.z);
    c+=e*w*F*mix(vec3(1.),alb*2.2,metal)*(metal>.5?1.3:1.)*occ;
    if(metal>.5)c+=P*alb*.16*ao;
  }
  if(vMat==9){ // приборы: шкалы на текстуре, стрелки считаем здесь
    vec2 q=vCl.xy;
    vec3 t=texture(tFace,q/(2.*uChalf)+.5).rgb;
    c=vec3(.0004)+E*.004+S*.04;
    vec3 cool=vec3(.62,.96,1.);
    c+=(t.r*cool*.50+t.g*vec3(1.,.10,.05)*.62+t.b*vec3(.05,.12,.13)*uDial)*uGlow;
    for(int k=0;k<2;k++){
      vec2 o=q-vec2(k==0?-uGx:uGx,0.);
      float val=k==0?uGauge.y:uGauge.x,a=radians(225.-270.*clamp(val,0.,1.02));
      vec2 d=vec2(cos(a),sin(a));
      float r=length(o);
      float w=seg(o,-d*.008,d*.0405);
      float th=mix(.00125,.00055,clamp(dot(o,d)/.04,0.,1.));
      float aa=fwidth(w);
      c=mix(c,vec3(1.,.13,.05)*1.15*uGlow,smoothstep(th+aa,th-aa*.5,w));
      c+=vec3(1.,.10,.04)*.05*exp(-w*420.)*uGlow;
      c=mix(c,vec3(.010)+E*.01,smoothstep(.0068+aa,.0068-aa,r));
    }
    vec2 l=(q-vec2(0.,-.004))/vec2(.036,.050)+.5;
    if(l.x>0.&&l.x<1.&&l.y>0.&&l.y<1.){
      vec3 z=texture(tLcd,l).rgb;
      c=mix(c,vec3(.0006,.0008,.0010)+z*uGlow*.75,.92);
    }
    c+=P*.02; // стекло приборов слегка мутит всё, что под ним
  } else if(vMat==10){
    vec2 u=vec2(1.-vUv.x,vUv.y)+uShiver,e=abs(vUv-.5)*2.;
    float rim=smoothstep(.72,1.02,max(e.x*.97,e.y))*(.45+.8*nz.g);
    c=textureLod(tMirror,u,0.).rgb*.80;
    c=mix(c,textureLod(tMirror,u,3.).rgb*.55,clamp(rim+.16*smoothstep(.50,.80,nf.g),0.,1.)*.8)+vec3(.0008); // края и отпечатки пальцев мутнее
  } else if(vMat==16){
    if(vPart==0){
      vec3 t=texture(tRadio,vUv).rgb;
      c=vec3(.0006)+E*.004+t*uGlow*.62;
    } else{
      vec2 q=vUv*2.-1.;
      float r=length(q);
      c=vec3(.0035)+E*.030;
      float a=atan(q.x,q.y);
      float tk=smoothstep(.10,.04,abs(fract(a/6.28318*12.+.5)-.5)*r)*smoothstep(.74,.78,r)*smoothstep(.94,.90,r);
      c=mix(c,vec3(.6,.62,.6)*(E*.3+.02),tk);
      for(int k=0;k<2;k++){
        float h=k==0?uClock.x:uClock.y,L=k==0?.48:.74;
        vec2 d=vec2(sin(h),cos(h));
        c=mix(c,vec3(.75)*(E*.3+.02),smoothstep(.075,.045,seg(q,vec2(0.),d*L)));
      }
      vec2 d=vec2(sin(uClock.z),cos(uClock.z));
      c=mix(c,vec3(.8,.05,.03)*(E*.3+.03),smoothstep(.04,.015,seg(q,-d*.2,d*.82)));
      c+=P*.02;
    }
  } else if(vMat==26){ // кнопка запуска: кольцо и значок светятся сквозь чёрный пластик
    vec2 q=vUv*2.-1.;
    float r=length(q),aa=max(fwidth(r),.015),l=smoothstep(aa,-aa,abs(r-.84)-.045);
    float g=length(q-vec2(0.,-.05)),a=smoothstep(.12,.30,abs(atan(q.x,q.y+.05))/PI*1.6);
    l=max(l,smoothstep(aa,-aa,abs(g-.38)-.055)*a);
    vec2 b=abs(q-vec2(0.,.27))-vec2(.0,.17);
    l=max(l,smoothstep(aa,-aa,length(max(b,0.))-.055));
    c=c*.35+uStart*(l*.85+.035*smoothstep(1.,.2,r));
  } else if(vMat==8){
    vec2 q=abs(vUv-.5);
    float b=smoothstep(.40,.30,max(q.x,q.y));
    float g=step(.42,fract(vUv.x*2.+.25))*step(.35,fract(vUv.y*2.+.3));
    c+=vec3(.50,.90,.95)*uGlow*.13*b*g;
  }
  // что едет вместе с рулём: сам руль и кисти у обода
  float held=vPart==1?1.:0.;
  if(vPart==16){
    vec3 q=vC-uWc,f=q-uWa*dot(q,uWa);
    held=smoothstep(.095,.055,length(q-f*uRim/max(length(f),1e-4)));
  }
  outC=vec4(min(max(c,vec3(0.)),vec3(220.)),1.+held);
}`;
