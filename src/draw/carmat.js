// Материал машины: один убер-шейдер, вид поверхности выбирается по id вершины.
import * as THREE from 'three';
import { VERT, FRAG, CRACK } from './glsl.js';
import { CRUSH, crushUniforms } from './crushtex.js';

const vs =
  VERT +
  CRUSH +
  /* glsl */ `
in vec4 ids;
uniform float uHalfL,uWheelR,uTrack,uAx5,uBuckle;
uniform vec4 uAx;
uniform int uHide;
uniform vec4 uWh[4];
uniform vec2 uWo[4]; // колесо: ход, поворот, развал, вращение; сдвиг после удара
uniform mat4 uPan[8];
uniform int uOpen; // двери 0–3, капот 4, крышка 5, бамперы 6 и 7: как деталь стоит относительно кузова
out vec3 vP,vN,vL,vNl;
out vec2 vUv;
out float vAo,vDmg;
flat out int vMat,vPart;
out vec4 vA,vB;
// мятое железо ложится на колесо снаружи, а не проходит сквозь него
vec3 hug(vec3 p){
  float R=uWheelR+.026;
  for(int k=0;k<4;k++){
    float sd=(k&1)==0?-1.:1.;
    vec3 c=vec3(sd*uTrack+uWo[k].x,uWheelR+uWh[k].x,(k<2?uAx.x:uAx.y)+uWo[k].y),d=p-c;
    if(abs(d.z)>.5||p.x*sd<.3)continue;
    float cs=cos(uWh[k].y),sn=-sin(uWh[k].y),lx=cs*d.x-sn*d.z,lz=sn*d.x+cs*d.z;
    if(lx*sd<-.16)continue;
    float r=length(vec2(d.y,lz));
    if(r>R)continue;
    float T=R+.02*(n3(p*7.)+1.);
    vec2 q=d.y<-.35*uWheelR?vec2(d.y,(lz<0.?-1.:1.)*sqrt(max(T*T-d.y*d.y,0.))):vec2(d.y,lz)*T/max(r,.02);
    p=vec3(c.x+lx*cs+q.y*sn,max(.05,c.y+q.x),c.z-lx*sn+q.y*cs);
  }
  return p;
}
void main(){
  vec3 p=position,n=normal;
  int part=int(ids.y+.5);
  vMat=int(ids.x+.5);
  vPart=part;
  vL=p;
  vNl=n;
  vUv=uv;
  vAo=ids.z/255.;
  vDmg=0.;
  if(part>=7&&part<=10){ // колесо: крутится, поворачивает, ходит вверх-вниз отдельно от кузова
    int k=part-7;
    float z=uAx.x,b=abs(p.z-uAx.x),q;
    q=abs(p.z-uAx.y);
    if(q<b){
      b=q;
      z=uAx.y;
    }
    q=abs(p.z-uAx.z);
    if(q<b){
      b=q;
      z=uAx.z;
    }
    q=abs(p.z-uAx.w);
    if(q<b){
      b=q;
      z=uAx.w;
    }
    q=abs(p.z-uAx5);
    if(q<b){
      b=q;
      z=uAx5;
    }
    vec4 w=uWh[k];
    float c=cos(w.w),s=sin(w.w),sd=(k&1)==0?-1.:1.,cx=sd*uTrack;
    vec3 d=vec3(p.x-cx,p.y-uWheelR,p.z-z);
    d.yz=vec2(d.y*c-d.z*s,d.y*s+d.z*c);
    n.yz=vec2(n.y*c-n.z*s,n.y*s+n.z*c);
    if(w.z!=0.){
      c=cos(w.z*sd);
      s=sin(w.z*sd);
      d.xy=vec2(d.x*c+d.y*s,d.y*c-d.x*s);
      n.xy=vec2(n.x*c+n.y*s,n.y*c-n.x*s);
    }
    if(w.y!=0.){
      c=cos(w.y);
      s=-sin(w.y);
      d.xz=vec2(d.x*c+d.z*s,d.z*c-d.x*s);
      n.xz=vec2(n.x*c+n.z*s,n.z*c-n.x*s);
    }
    p=d+vec3(cx+uWo[k].x,uWheelR+w.x,z+uWo[k].y);
  } else{
    if(uCrush>.5&&part!=14){
      float s;
      if(part==15){
        vec4 c=crushAt(vec3(0.,.55,uAx.x));
        p+=c.xyz*.8+crushAt(p).xyz*.2;
        s=c.w*.5;
      } else{
        wreck(p,n,part==11||part==16||(ids.w>.5&&part==0)?.35:1.,s);
        if(uHalfL<3.2&&s>.02&&part!=11)p=hug(p);
      }
      vDmg=s;
    }
    int k=part>=17&&part<=20?part-17:part==5||part==6?part-5:part>=1&&part<=4?part+3:-1;
    if(part==1&&uBuckle>0.){
      float t=clamp((uAx.x+.95-vL.z)/1.75,0.,1.),h=1.-abs(2.*t-1.);
      p.y+=uBuckle*.26*h*h*(3.-2.*h);
      n=normalize(n+vec3(0.,0.,(t<.5?1.:-1.)*uBuckle*.55*step(.02,h)));
    } // капот складывается домиком
    if(k>=0&&((uOpen>>k)&1)==1){
      p=(uPan[k]*vec4(p,1.)).xyz;
      n=mat3(uPan[k])*n;
    }
  }
  vec4 w=modelMatrix*vec4(p,1.);
  vP=w.xyz;
  vN=mat3(modelMatrix)*n;
  vA=bendRow(-w.z,0);
  vB=bendRow(-w.z,1);
  {
    float zc=modelMatrix[3].z,D=max(uHalfL,2.)*.8;
    vec2 b0=bendRow(D-zc,0).xy,b1=bendRow(-D-zc,0).xy,b=mix(b1,b0,(D+zc-w.z)/(2.*D));
    vec4 c=projectionMatrix*viewMatrix*vec4(w.x+b.x,w.y*uMirror+b.y,w.z,1.);
    c.y*=uMirror;
    gl_Position=c;
  } // кузов жёсткий: дорога гнётся, машина нет
  if(((uHide>>part)&1)==1)gl_Position=vec4(2.,2.,2.,0.);
}`;

const fs =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vL,vNl;
in vec2 vUv;
in float vAo,vDmg;
flat in int vMat,vPart;
in vec4 vA,vB;
uniform vec3 uColor,uColor2;
uniform vec4 uLights;
uniform vec4 uBroken;
uniform vec2 uEmb;
uniform float uPlateY,uTailX,uTailY;
uniform vec4 uBelt;
uniform vec3 uDet;
uniform float uSpeed,uDirt,uStyle,uSpinV,uHeadOn,uSeed,uPlate,uLivery,uLiv,uGlassPass,uHero,uFwdX,uFwdZ,uHalfL;
uniform vec4 uAx;
uniform sampler2D tDecal,tMirL,tMirR;
uniform vec4 uCrk[3];
uniform int uPane;
uniform float uRev;
${CRACK}const vec2 TK=vec2(.357);
float ln(float d,float h,float f){ return smoothstep(h+f,max(h-f,0.),abs(d))*min(1.,
  2.*h/f); } // линия полушириной h, честно бледнеет вдали
// стекло: кайма, точки, солнцезащитная полоса, дворники, нити обогрева. x — непрозрачность, y — то, что лежит снаружи, z — где дворник смахнул воду
vec3 glassTrim(inout float T){
  float e=vUv.x,ty=floor(vUv.y*.5+.005),w=vUv.y-ty*2.,f=max(fwidth(e),4e-4);
  vec3 o=vec3(0.);
  if(ty<.5){
    float lim=mix(.030,.060,smoothstep(.11,.02,w));
    o.x=smoothstep(lim+f,lim-f,e);
    float t=(e-lim)/.024;
    if(t>0.&&t<1.){
      vec2 g=fract(vec2(vL.x,w+.5*vL.y)/.0085)-.5;
      o.x=max(o.x,mix(smoothstep(.62*(1.-t),.62*(1.-t)-.25,length(g)),.55*(1.-t),sat(f/.0035)));
    }
    T*=1.-.60*smoothstep(.17,.04,e)*smoothstep(uDet.z*.60,uDet.z*.74,w);
    o.x=max(o.x,.92*smoothstep(.006+f,-f,max(abs(vL.x)-.105,abs(w-uDet.z+.155)-.026)));
    float ph=fract(uTime*.74+uSeed*3.),th=(ph<.70?.5-.5*cos(ph/.70*6.2832):0.)*1.70*step(.3,uWet)+.045;
    if(uCrk[0].w>.45)th=.35+.6*fract(uSeed*7.7+uCrk[0].z);
    vec2 d=vec2(cos(th),sin(th));
    for(int i=0;i<2;i++){
      vec2 r=vec2(vL.x,w)-(i==0?vec2(-.52,-.005):vec2(.05,-.030));
      float L=(i==0?.60:.53)*min(1.,uDet.z/.80),a=dot(r,d),b=dot(r,vec2(-d.y,d.x)),l=length(r);
      o.y=max(o.y,ln(b,.0055,f)*step(0.,a)*step(a,L*.62));
      o.y=max(o.y,ln(b+.016,.0075,f)*step(L*.14,a)*step(a,L));
      if(l>L*.14&&l<L&&r.y>0.&&atan(r.y,r.x)<1.76)o.z=1.;
    }
  } else if(ty<1.5){
    o.x=smoothstep(.026+f,.026-f,e);
    float fw=max(fwidth(w),1e-4),y=fract(w/.031)-.5;
    if(e>.040)o.x=max(o.x,.85*ln(y*.031,.0009,fw));
    o.x=max(o.x,ln(e-.041,.0032,f)*step(.40,abs(vL.x)));
    if(uBelt.w==1.||uBelt.w==2.){
      vec2 r=vec2(vL.x,w)-vec2(-.02,.012);
      vec2 d=vec2(.995,.10);
      float a=dot(r,d),b=dot(r,vec2(-d.y,d.x));
      o.y=max(ln(b,.0065,f)*step(-.02,a)*step(a,.24),ln(b+.012,.0065,f)*step(.05,a)*step(a,.39));
      o.y=max(o.y,smoothstep(.024+f,.024-f,length(r)));
    }
  } else{
    o.x=smoothstep(.009+f,.009-f,e);
    o.y=smoothstep(.016+f,.016-f,abs(vL.z-uDet.x));
  }
  return o;
}
float voro(vec2 p,out vec2 id){
  vec2 i=floor(p),f=fract(p);
  float a=9.,b=9.;
  for(int y=-1;y<=1;y++)for(int x=-1;x<=1;x++){
    vec2 g=vec2(x,y),o=vec2(hash2(i+g),hash2(i+g+17.3));
    float d=length(g+o-f);
    if(d<a){
      b=a;
      a=d;
      id=i+g;
    } else if(d<b)b=d;
  }
  return b-a;
}
// капли на кузове: круглые линзы, у каждой свой наклон нормали
vec3 bead1(vec2 p,float dens){
  vec2 i=floor(p),f=fract(p);
  if(hash2(i)>dens)return vec3(0.);
  float h=hash2(i+31.7),r=.12+.27*h*h;
  vec2 c=.5+(vec2(hash2(i+7.3),hash2(i+13.1))-.5)*(.94-2.*r),d=(f-c)/r;
  float l=dot(d,d);
  return l<1.?vec3(d*(.35+.65*l),1.):vec3(0.);
}
vec3 beadN(vec3 n,float wet,out float mask){
  vec3 an=abs(vNl);
  vec2 q;
  vec3 a,b;
  if(an.y>.55){
    q=vL.xz;
    a=vec3(1.,0.,0.);
    b=vec3(0.,0.,1.);
  } else if(an.x>an.z){
    q=vL.zy;
    a=vec3(0.,0.,1.);
    b=vec3(0.,1.,0.);
  } else{
    q=vL.xy;
    a=vec3(1.,0.,0.);
    b=vec3(0.,1.,0.);
  }
  vec3 k=bead1(q*vec2(58.,52.),.62*wet);
  if(k.z<.5)k=bead1(q*131.+7.,.55*wet);
  mask=k.z;
  vec3 t=a*k.x+b*k.y;
  float c=-uFwdZ,s=uFwdX;
  t=vec3(c*t.x-s*t.z,t.y,s*t.x+c*t.z);
  return normalize(n+t*.95);
}
// днище: тоннель, выхлоп, глушитель, рычаги, рёбра пола. Возвращает высоту рельефа, mt — металл
float under(vec2 q,out float mt,out float rust){
  float ax=abs(q.x),h=0.;
  mt=0.;
  rust=0.;
  h-=.05*smoothstep(.21,.14,ax)*smoothstep(-1.15,-.95,q.y);
  float fl=smoothstep(.20,.23,ax)*smoothstep(.71,.69,ax)*smoothstep(-.80,-.76,q.y)*smoothstep(1.02,.97,q.y);
  h+=.012*smoothstep(.34,.14,abs(fract(ax*6.4)-.5))*fl;
  h+=.008*smoothstep(.06,.03,abs(q.y-.15))*fl;
  h+=.030*smoothstep(.70,.73,ax)*smoothstep(-1.05,-1.,q.y)*smoothstep(1.02,.98,q.y);
  if(q.y<-1.02){
    h+=.010*step(.06,ax)*smoothstep(.40,.30,abs(fract(q.x*5.)-.5))*smoothstep(.38,.30,abs(fract(q.y*7.)-.5))*step(ax,
      .55);
    float b=length(vec2(fract(q.x*4.)-.5,fract(q.y*4.)-.5));
    if(b<.07){
      h+=.006;
      mt=.7;
    }
  }
  float px=.03+.05*sin(q.y*1.9);
  if(q.y>-1.25&&q.y<1.80){
    float c=1.-sq((q.x-px)/.034);
    if(c>0.){
      h=max(h,.0+.036*sqrt(c));
      mt=1.;
      rust=.35;
    }
  }
  float a=1.-sq((q.x-px)/.080),b2=1.-sq((q.x-px)/.105);
  if(a>0.&&abs(q.y+.55)<.19){
    h=max(h,.052*sqrt(a));
    mt=1.;
    rust=.7;
  }
  if(b2>0.&&abs(q.y-.52)<.27){
    h=max(h,.056*sqrt(b2));
    mt=1.;
    rust=.45;
  }
  float m=1.-sq((q.y-1.90)/.155);
  if(m>0.&&ax<.52){
    h=max(h,.075*sqrt(m)*smoothstep(.52,.46,ax));
    mt=1.;
    rust=.5;
  }
  for(int i=0;i<2;i++){
    float z=i==0?uAx.x:uAx.y;
    vec2 p=vec2(ax,q.y-z);
    float w1=smoothstep(.055,.045,abs(p.y+(i==0?-.10:.12)))*step(ax,.50);
    vec2 A=vec2(.26,-.20),B=vec2(.72,.0),C=vec2(.26,.20);
    vec2 d=B-A,e=p-A;
    float s1=length(e-d*clamp(dot(e,d)/dot(d,d),0.,1.));
    d=B-C;
    e=p-C;
    float s2=length(e-d*clamp(dot(e,d)/dot(d,d),0.,1.));
    float s=min(s1,s2);
    float k=max(w1,smoothstep(.034,.022,s));
    if(k>0.){
      h=max(h,.045*k);
      mt=max(mt,.35*k);
      rust=max(rust,.8*k);
    }
  }
  float tk=smoothstep(.62,.56,ax)*smoothstep(.72,.78,q.y)*smoothstep(1.16,1.10,q.y)*smoothstep(.14,.20,abs(q.x-px));
  h=max(h,.05*tk);
  return h;
}
vec3 bump(vec3 n,float h){
  vec3 X=dFdx(vP),Y=dFdy(vP),R1=cross(Y,n),R2=cross(n,X);
  float D=dot(X,R1);
  return normalize(abs(D)*n-sign(D)*(dFdx(h)*R1+dFdy(h)*R2));
}
// фонарь: зеркальный отражатель с лампой либо светодиодные полосы
vec3 tailLamp(vec2 u,float side){
  float bl=side>0.?uLights.w:uLights.z,br=side>0.?uBroken.w:uBroken.z,run=uLights.x,stop=uLights.y;
  vec3 e=vec3(0.),red=vec3(1.,.030,.012),amb=vec3(1.,.36,.03);
  int st=int(uStyle+.5);
  if(st==0){ // лампы и рифлёное стекло
    float fl=.72+.28*sin(u.x*95.)*sin(u.y*42.);
    float top=smoothstep(.40,.44,u.y);
    vec2 c1=vec2(.60,.72),c2=vec2(.70,.20),c3=vec2(.22,.20);
    float b1=exp(-sq((u.x-c1.x)/.24)-sq((u.y-c1.y)/.26)),b2=exp(-sq((u.x-c2.x)/.17)-sq((u.y-c2.y)/.15));
    e=red*top*(run*(.55+2.1*b1)+stop*(4.+22.*b1))*fl;
    e+=amb*(1.-top)*step(.46,u.x)*bl*(2.+16.*b2)*fl;
  } else if(st==1){ // светодиодные строки
    float y=fract(u.y*3.4-.1),ln=smoothstep(.30,.42,y)*smoothstep(.74,.62,y);
    float dot_=.55+.45*cos(u.x*150.);
    float m=smoothstep(.03,.07,u.x)*smoothstep(.98,.94,u.x);
    e=red*ln*m*(run*4.6+stop*20.)*mix(1.,dot_,.35)+red*(run*.16+stop*1.1);
    float z=step(u.y,.34);
    e=mix(e,amb*ln*m*18.,z*bl);
  } else if(st==2){ // световод скобой
    vec2 q=abs(u-vec2(.55,.52))-vec2(.33,.26);
    float d=abs(length(max(q,0.))+min(max(q.x,q.y),0.)-.05);
    float g=smoothstep(.060,.025,d);
    float core=exp(-sq((u.x-.55)/.2)-sq((u.y-.52)/.14));
    e=red*(g*(run*6.+stop*7.)+core*(stop*24.+run*.25))+red*run*.10;
    e+=amb*bl*g*12.;
  } else{ // вертикальные секции грузовика и автобуса
    float k=u.x*3.,c=floor(k),r=exp(-sq((fract(k)-.5)/.34)-sq((u.y-.5)/.40));
    float a=c<.5?run*2.4:c<1.5?stop*20.:0.;
    e=red*r*a+(c>1.5?amb*r*bl*17.:vec3(0.))+red*.05*run;
  }
  if(uRev>.5){
    vec2 q=st==0?vec2(.22,.20):st==3?vec2(.50,.16):vec2(.26,.22);
    e+=vec3(1.,.95,.88)*(9.*exp(-sq((u.x-q.x)/.13)-sq((u.y-q.y)/.13))+.35*step(u.y,.42)*step(u.x,.46));
  }
  return e*(1.-br);
}
vec3 headLamp(vec2 u,float side,vec3 v){
  float br=side>0.?uBroken.y:uBroken.x,bl=side>0.?uLights.w:uLights.z;
  vec3 fw=vec3(uFwdX,0.,uFwdZ);
  float ax=max(dot(v,fw),0.),gl=pow(ax,22.)*75.+pow(ax,6.)*2.2+.22;
  vec2 a=(u-vec2(.62,.5))*vec2(3.3,1.55),b=(u-vec2(.28,.5))*vec2(3.3,1.55);
  float da=length(a),db=length(b),l=exp(-da*da*9.)+.75*exp(-db*db*10.)+.05*exp(-dot(a,a)*1.6);
  l+=.10*smoothstep(.10,.0,abs(da-.62))+.08*smoothstep(.10,.0,abs(db-.58));
  vec3 e=mix(vec3(1.,.83,.58),vec3(.82,.92,1.),step(.45,fract(uSeed*7.3)))*l*gl*uHeadOn;
  e+=vec3(1.,.95,.85)*uHeadOn*.7*smoothstep(.10,.03,abs(u.y-.10));
  e+=vec3(1.,.36,.03)*bl*9.*smoothstep(.82,.94,u.x);
  return e*(1.-br);
}
vec3 busInside(vec3 p,vec3 d){ // параллакс салона: пересекаем луч с коробкой и рядами кресел
  vec3 lo=vec3(-1.20,.55,-5.75),hi=vec3(1.20,2.78,5.75),t=max((lo-p)/d,(hi-p)/d);
  float m=min(t.x,min(t.y,t.z));
  vec3 h=p+d*m;
  vec3 c;
  vec3 warm=mix(vec3(1.,.86,.62),vec3(.80,.93,1.),step(.5,uSeed));
  if(m==t.y&&d.y>0.)c=warm*(.30
    +3.0*(smoothstep(.10,.05,abs(abs(h.x)-.62))*smoothstep(.02,.06,abs(fract(h.z*.55)-.5))));
  else if(m==t.y)c=warm*.05;
  else if(m==t.x){
    float w=fract((h.z+uSeed)/1.5);
    c=warm*mix(.36,.030,smoothstep(1.32,1.40,h.y)*smoothstep(2.62,2.55,h.y)*smoothstep(.03,.06,w)*smoothstep(.97,.94,
      w));
  } else c=warm*.22;
  for(int k=0;k<2;k++){
    float sx=k==0?-sign(d.x)*.55*-1.:sign(d.x)*.05;
    float tt=((k==0?(-p.x*0.+sign(d.x)*-.55):sign(d.x)*.60)-p.x)/d.x;
    if(tt>0.&&tt<m){
      vec3 q=p+d*tt;
      float row=floor(q.z/.82),z=(fract(q.z/.82)-.5)*.82;
      float r=hash1(row+uSeed*31.+float(k)*7.);
      float seat=step(q.y,1.62-.5*sq(z/.3)*step(.18,abs(z)))*step(abs(z),.24);
      float hy=q.y-1.84+.05*(r-.7),hz=z+.05*sin(r*77.);
      float hr=length(vec2(hz,hy*.80)),head=smoothstep(.118,.092,hr)*step(.45,r);
      float sh=1.70-.55*sq(abs(z)/.25),
        body=smoothstep(.255,.225,abs(z))*smoothstep(.016,-.016,q.y-sh-.05*(r-.7))*step(.45,r);
      float r2=hash1(r*91.7),r3=hash1(r*53.1);
      vec3 cloth=mix(mix(vec3(.030,.034,.045),vec3(.060,.050,.042),r2),r3>.8?vec3(.16,.030,.026):vec3(.045,.060,.085),
        step(.55,r3));
      vec3 skin=vec3(.21,.13,.095)*(.55+.6*r2),hair=mix(vec3(.018,.014,.012),vec3(.10,.070,.040),r3*r3);
      vec3 hc=mix(skin,hair,smoothstep(-.020,.012,hy+hz*sign(d.z)*.7+.03*(r2-.5)));
      float lit=.42+.75*smoothstep(1.1,1.95,q.y);
      if(seat>0.)c=vec3(.020,.028,.050)*lit*warm*1.4;
      c=mix(c,cloth*lit*warm*1.6*(.7+.6*smoothstep(-.2,.2,z*sign(d.z)+.1)),body);
      c=mix(c,hc*lit*warm*1.5*(.75+.5*smoothstep(-.1,.1,hy))*(.75+.5*smoothstep(-.09,.09,hz*sign(d.z))),head);
      if(r3>.72&&r>.45){
        float ph=length(vec2(z*1.6-.12,(q.y-1.52)*1.));
        c+=vec3(.35,.55,.9)*.55*smoothstep(.05,.03,ph)+vec3(.10,.16,.26)*head*.6*smoothstep(.02,-.08,hy);
      }
    }
  }
  return c*.66;
}
void main(){
  vec3 n=normalize(vN),v=uCam-vP;
  float dist=length(v);
  v/=dist;
  if(!gl_FrontFacing)n=-n;
  if(uMirror<0.)v.y=-v.y;
  if(uMirror<0.)v=normalize(vec3(uCam.x,-uCam.y,uCam.z)-vP);
  float on=vA.z,led=vB.x,dmg=vDmg;
  vec3 alb=vec3(.04);
  float rough=.6,metal=0.,coat=0.;
  vec3 em=vec3(0.);
  float ao=vAo;
  float side=sign(vL.x);
  vec4 nz=texture(tNoise,vL.zy*.55+uSeed*3.1),nf=texture(tNoise,vL.zy*3.3+vL.x*2.7);
  bool back=!gl_FrontFacing;
  float retro=0.,inn=1.;
  vec3 rcol=vec3(1.);
  vec3 dpx=dFdx(vP),dpy=dFdy(vP);
  vec2 dux=dFdx(vUv),duy=dFdy(vUv);
#ifdef GLASSPASS
  float lum=0.;
  vec3 r=reflect(-v,n);
  float F=.04+.96*pow(1.-sat(dot(n,v)),5.);
  vec3 c=env(vP,r,.05,vA,vB)*F*1.25;
  float T=uHalfL>3.2?.035:mix(.42,mix(.30,.10,step(.45,fract(uSeed*6.1))),step(.02,vL.z)*step(.9,vL.y));
  vec3 tr=uBelt.w<8.?glassTrim(T):vec3(0.);
  float gty=uBelt.w<8.?floor(vUv.y*.5+.005):3.;
  {
    vec2 cp=vec2(vL.x,vUv.y);
    float ca=max(length(vec2(dFdx(cp.x),dFdx(cp.y))),length(vec2(dFdy(cp.x),dFdy(cp.y))));
    if(gty<.5&&uCrk[0].w>0.){
      vec4 K=vec4(0.);
      for(int i=0;i<3;i++)if(uCrk[i].w>0.){
        vec4 q=crack(cp,uCrk[i],ca);
        K.x=max(K.x,q.x);
        K.yz+=q.yz;
        K.w=max(K.w,q.w);
      } // триплекс держится на плёнке: осколки на месте, но отражают вразнобой
      vec3 nf=normalize(n+vec3(K.y,K.z*.5,K.z)*.42);
      float ff=.04+.96*pow(1.-sat(dot(nf,v)),5.),in_=step(1e-5,abs(K.y)+abs(K.z)),
        lw=K.x*clamp(.0034/(ca+.0009),.30,1.),wh=sat(K.w*.85+in_*.05);
      c=mix(c,env(vP,reflect(-v,nf),.07,vA,vB)*ff*1.25,in_);
      Lit q;
      q.d=vec3(0.);
      q.s=vec3(0.);
      lamps(vP,nf,v,.5,on,led,q);
      c+=(ambient(n,vA,vB)+q.d*.5+beamE(vP)*.4+shotA(vP)*.4+uFill*20./(dist*dist+14.))*max(lw*.36,wh*.26);
      T*=(1.-.72*lw)*(1.-.75*wh);
    }
  }
  if(uHalfL>3.2&&vL.z<-3.){
    float dr=smoothstep(.17,.11,length(vec2(vL.x+.55,vL.y-2.42)))+smoothstep(.36,.30,abs(vL.x+.55))*step(vL.y,2.28);
    c+=vec3(.010,.013,.015)*(1.-sat(dr))*smoothstep(1.8,2.5,vL.y)
      +vec3(.02,.05,.055)*smoothstep(.5,.0,abs(vL.x+.55))*smoothstep(2.12,2.0,vL.y);
  }
  T*=(1.-tr.x)*(1.-tr.y);
  if(tr.y>.01){
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    lamps(vP,n,v,.5,on,led,q);
    c=mix(c,(q.d*.55+ambient(n,vA,vB)+beamE(vP)*.5+shotA(vP)*.5+uFill*20./(dist*dist+14.))*.022+q.s*.03,tr.y);
  }
  if(dist<16.&&!back&&tr.y<.5){
    float mk;
    vec3 bn=beadN(n,uWet*(1.-.80*tr.z),mk);
    if(mk>.5){
      c=mix(c,env(vP,reflect(-v,bn),.12,vA,vB)*(.10+.6*pow(1.-sat(dot(bn,v)),3.)),smoothstep(16.,5.,dist)*.85);
    }
  }
  int pane=gty<.5?0:gty<1.5?1:vPart>=17?vPart-13:vL.x<0.?2:3;
  bool shed=((uPane>>pane)&1)==1;
  if(shed&&gty<.5&&uBelt.w<8.&&vUv.x>.02+.05*hash2(floor(vL.xy*30.)))discard;
  if(shed||(dmg>.12&&gty>.5)){
    vec2 i2;
    float w=voro(vL.zy*17.+vL.x*17.,i2);
    if(gty<2.5&&(shed?vUv.x>.012+.055*hash2(i2+5.)*hash2(i2+8.):hash2(i2+9.)<smoothstep(.20,.60,dmg)*1.1))discard;
    /* закалённое стекло осыпается, остаются зубцы у рамы */ float w2=voro(vL.zy*47.+vL.x*40.,i2);
    vec2 gq=vL.zy+vL.x;
    float gf=max(length(dFdx(gq)),length(dFdy(gq)));
    float ck=max(mix(smoothstep(.055,.0,w),.20,smoothstep(.008,.035,gf)),
      mix(.7*smoothstep(.07,.0,w2),.26,smoothstep(.002,.009,gf)))*(.72+.56*hash2(i2+3.))*max(smoothstep(.12,.4,dmg),
      shed?.8:0.);
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    lamps(vP,n,v,.5,on,led,q);
    vec3 amb=ambient(n,vA,vB)+q.d*.5+beamE(vP)*.4+shotA(vP)*.4;
    c+=amb*(ck*.55+.10*dmg);
    T*=1.-ck*.8-.35*smoothstep(.3,.9,dmg);
  }
  if(back){
    c*=.3;
    T=.55;
  }
  c=fog(c,vP,vA,vB);
  float ft=exp(-dist*vB.y);
  outC=vec4(safe(mix(vec3(0.),c,ft)),sat(mix(1.,T,ft)));
  return;
#else
  if(vMat==1)discard;
  if(vMat==0||vMat==16){
    alb=vMat==0?uColor:uColor2;
    rough=.42;
    coat=1.;
    metal=.25;
    if(vMat==16){
      coat=0.;
      rough=.52;
      metal=0.;
      if(vPart==2){
        vec4 t=texture(tDecal,vec2(1.-vUv.x,vUv.y)*vec2(1.,.125)+vec2(0.,uLivery*.125));
        alb=mix(alb,t.rgb*t.rgb,t.a);
      }
    }
    if(uLiv>.5&&vMat==0){
      float sd=smoothstep(.40,.60,abs(vNl.x)),fw=length(vec2(dFdx(vL.z),dFdy(vL.z))),rt=step(0.,vL.x);
      vec2 q=vec2(mix(vL.z,-vL.z,rt),vL.y),gx=dFdx(q),gy=dFdy(q); // надписи на бортах: такси и ДПС
      if(uLiv<1.5){
        float b=smoothstep(.687,.693,q.y)*smoothstep(.809,.803,q.y)*sd;
        vec2 g=fract(vec2(q.x,q.y-.690)/.116)-.5;
        float ck=mix(step(0.,g.x*g.y),.42,sat(fw/.040-.35));
        alb=mix(alb,mix(vec3(.010),vec3(.58),ck),b);
        vec2 t=vec2((q.x-mix(-.23,.23,rt))/.70+.5,(q.y-.475)/.175),t2=vec2((q.x-mix(.70,-.70,rt))/.70+.5,t.y);
        if(t.y>0.&&t.y<1.){
          float a=0.;
          if(t.x>0.&&t.x<1.)a=textureGrad(tDecal,vec2(t.x*.25,.75+t.y*.0625),gx*TK,gy*TK).a;
          else if(t2.x>0.&&t2.x<1.)a=textureGrad(tDecal,vec2(.25+t2.x*.25,.75+t.y*.0625),gx*TK,gy*TK).a;
          alb=mix(alb,vec3(.010),a*sd);
        }
      } else{
        float b=smoothstep(.577,.583,q.y)*smoothstep(.843,.837,q.y)*sd;
        alb=mix(alb,vec3(.008,.055,.24),b);
        float ln=smoothstep(.552,.556,q.y)*smoothstep(.570,.566,q.y)*sd;
        alb=mix(alb,vec3(.008,.055,.24),ln);
        vec2 t=vec2((q.x-mix(.24,-.24,rt))/1.60+.5,(q.y-.605)/.20);
        if(t.x>0.&&t.x<1.&&t.y>0.&&t.y<1.)alb=mix(alb,vec3(.72),
          textureGrad(tDecal,vec2(t.x*.5,.8125+t.y*.0625),gx*vec2(.3125),gy*vec2(.3125)).a*sd);
      }
    }
    if(uBelt.w<8.&&vMat==0&&vPart!=15&&vPart!=5&&vPart!=6){
      float sd=smoothstep(.55,.78,abs(vNl.x)),f=max(max(fwidth(vL.z),fwidth(vL.y)),3e-4),
        z=vL.z; // выштамповка, порог, лючок бака
      float dy=vL.y-(uBelt.x+(uBelt.y-.022)*z-.150),
        en=smoothstep(-uHalfL+.50,-uHalfL+1.05,z)*smoothstep(uHalfL-.22,uHalfL-.85,z)*sd;
      n=normalize(n+vec3(0.,sign(dy)*exp(-abs(dy)/.042)*smoothstep(0.,.003+f,abs(dy))*.26*en,0.));
      float dz=vL.y-(uBelt.z+.085);
      n=normalize(n-vec3(0.,sign(dz)*exp(-abs(dz)/.030)*smoothstep(0.,.003+f,abs(dz))*.20*en,0.));
      if(uBelt.w!=3.&&z>uHalfL-.75){
        float rr=smoothstep(.30,.60,vNl.z+.55*sd),yb=uPlateY-(uBelt.w==4.?.10:.215),d1=vL.y-yb;
        n=normalize(n+vec3(0.,sign(d1)*exp(-abs(d1)/.028)*smoothstep(0.,.003+f,abs(d1))*.30*rr,
          0.)); // бампер: ребро, парктроник, нижняя вставка
        float ax=abs(vL.x),ins=smoothstep(f,-f,vL.y-(uBelt.z+.075+.055*smoothstep(.40,.74,ax)-.01*uBelt.w))*rr;
        if(uBelt.w<2.||uBelt.w==5.){
          alb=mix(alb,vec3(.017),ins);
          coat*=1.-.85*ins;
          rough=mix(rough,.6,ins);
        }
        float s1=length(vec2(ax-.21,vL.y-yb+.045)),s2=length(vec2(ax-.60,vL.y-yb+.050)),ps=min(s1,s2),
          r1=ln(ps-.0115,.0012,f)*rr;
        alb=mix(alb,vec3(.006),r1);
      }
      if(uBelt.w==4.&&vNl.z>.5&&fract(uSeed*3.7)<.62){
        vec2 q=abs(vec2(abs(vL.x)-.425,vL.y-1.80))-vec2(.255,.185);
        float d2=length(max(q,0.))+min(max(q.x,q.y),0.)-.045,k=smoothstep(f,-f,d2);
        alb=mix(alb,vec3(.006),k);
        rough=mix(rough,.06,k);
        coat=mix(coat,1.,k);
      } // окна в задних дверях фургона
      float g=ln(vL.y-uBelt.z,.0032,f)*step(uAx.x+.41,z)*step(z,uAx.y-.41)*sd;
      vec2 q=abs(vec2(z-uAx.y-.13,vL.y-uBelt.x+.105))-vec2(.052,.046);
      g=max(g,ln(length(max(q,0.))+min(max(q.x,q.y),0.)-.024,.0026,f)*step(.3,vL.x)*sd);
      alb=mix(alb,vec3(.006),g*.92);
      coat*=1.-g*.9;
    }
    float low=smoothstep(.95,.25,vL.y+.25*(nz.g-.5));
    float d=uDirt*(low*.85+.25*nz.g)+.30*uDirt*smoothstep(uHalfL-.5,uHalfL,vL.z)*(vL.y<1.3?1.:.4);
    d*=.55+.9*nf.g;
    d=sat(d);
    alb=mix(alb,vec3(.052,.047,.041),d*.85);
    coat*=1.-d*.80;
    rough=mix(rough,.75,d);
    if(dmg>.03){
      float sc=smoothstep(1.06-dmg*.62,1.16-dmg*.48,nf.b*.6+nz.r*.55)*.85;
      float ln=smoothstep(.62,.9,texture(tNoise,vec2(vL.z*.35,vL.y*7.+vL.x*5.)).b)*smoothstep(.08,.45,dmg);
      sc=max(sc,ln*.9);
      alb=mix(alb,mix(vec3(.115,.115,.118),vec3(.05,.045,.04),smoothstep(.5,.7,nz.g)),sc);
      coat*=1.-sc*.6;
      metal=mix(metal,.5,sc);
      rough=mix(rough,.48,sc);
      {
        vec2 i1,i2,cq=vL.zy+vL.x;
        float ft=length(fwidth(cq)),w1=voro(cq*6.5,i1),k1=smoothstep(.03,.40,dmg);
        vec3 f1=vec3(hash2(i1),hash2(i1+7.),hash2(i1+13.))-.5,cn=f1*.34*k1;
        float cr=smoothstep(.055,.0,w1)*k1;
        if(ft<.03){
          float w2=voro(cq*17.+f1.xy*3.,i2),k2=smoothstep(.12,.60,dmg)*smoothstep(.03,.010,ft);
          cn+=(vec3(hash2(i2),hash2(i2+7.),hash2(i2+13.))-.5)*.24*k2;
          cr=max(cr,smoothstep(.09,.0,w2)*k2*.5);
        }
        n=normalize(n+cn+(vec3(nf.r,nz.r,nf.g)-.5)*dmg*.40);
        float fk=cr*smoothstep(.55,.85,nf.b*.7+nz.b*.5);
        alb=mix(alb,vec3(.15,.148,.142),fk*.8);
        coat*=1.-fk*.8;
        ao*=1.-.35*cr*(1.-fk);
      }
    } // мятый лист: плоские грани, острые складки, краска лопается по сгибам
  } else if(vMat==2){
    alb=vec3(.018);
    rough=.55;
    coat=.12;
    float zf=-uHalfL+.62;
    if(vPart!=11&&vL.z<zf&&vL.y<1.05&&uHalfL<3.2){
      float up=step(.50,vL.y),far=smoothstep(14.,5.,dist);
      vec2 g;
      if(up>.5){
        int gs=int(floor(fract(uSeed*13.7)*3.));
        if(gs==0){ g=vec2(0.,abs(fract(vL.y*26.)-.5)); } else if(gs==1){ g=vec2(abs(fract(vL.x*21.)-.5),.0); } else{
          vec2 h=vec2(vL.x*24.,vL.y*30.);
          h.x+=.5*step(.5,fract(h.y*.5));
          g=abs(fract(h)-.5);
          g=vec2(max(g.x,g.y));
        }
      } else{
        vec2 h=vec2(vL.x*30.,vL.y*30.);
        h.x+=.5*step(.5,fract(h.y*.5));
        g=abs(fract(h)-.5);
        g=vec2(max(g.x,g.y));
      }
      float bar=smoothstep(.30,.38,max(g.x,g.y));
      alb=mix(vec3(.0035),mix(vec3(.030),vec3(.34),up*step(.62,fract(uSeed*5.1))),mix(.45,bar,far));
      coat=mix(.02,.55,bar)*far;
      rough=mix(.9,.3,bar);
      ao*=mix(.45,1.,bar);
    }
  } else if(vMat==3){
    alb=vec3(.62,.63,.65);
    rough=.16;
    metal=1.;
    if((vPart==5||vPart==6)){
      vec2 mu=vec2(vPart==5?vUv.x:1.-vUv.x,vUv.y);
      vec3 m=vPart==5?texture(tMirL,mu).rgb:texture(tMirR,mu).rgb;
      if(uHero>.5&&dmg<.35){
        outC=vec4(safe(m*.82),.5+uSpeed/200.);
        return;
      }
      rough=.05;
    }
  } else if(vMat==4){
    float br=side>0.?uBroken.y:uBroken.x;
    alb=vec3(.018);
    rough=.12;
    coat=1.-.9*br;
    em=headLamp(vUv,side,v); // фара: под прозрачным пластиком линза, отражатель и корпус
    float det=dux.x*duy.y-duy.x*dux.y;
    if(dist<22.&&abs(det)>1e-12){
      vec3 pu=(dpx*duy.y-dpy*dux.y)/det,pv=(dpy*dux.x-dpx*duy.x)/det,t1=normalize(pu),t2=normalize(pv-t1*dot(pv,t1));
      float nv0=max(dot(n,v),.35);
      vec3 off=-(v-n*dot(n,v))*.045/nv0;
      vec2 q=vUv+vec2(dot(off,pu)/max(dot(pu,pu),1e-6),dot(off,pv)/max(dot(pv,pv),1e-6));
      q=clamp(q,vUv-.35,vUv+.35);
      vec2 a=(q-vec2(.62,.5))*vec2(3.3,1.55),b=(q-vec2(.28,.5))*vec2(3.3,1.55);
      float da=length(a),db=length(b),fa=fwidth(da)+.02;
      vec3 rr=vec3(0.);
      float rib=.55+.45*step(.5,fract(q.y*11.));
      alb*=rib;
      float bz=ln(da-.62,.045,fa)+ln(db-.58,.045,fa);
      vec3 nb1=normalize(n+(t1*a.x+t2*a.y)*(da-.62)*9.);
      rr+=env(vP,reflect(-v,nb1),.12,vA,vB)*.75*sat(bz);
      if(da<.40){
        vec2 h=a/.40;
        vec3 nl=normalize((t1*h.x+t2*h.y)*.9+n*sqrt(max(1.-dot(h,h),.02)));
        float F=.05+.95*pow(1.-sat(dot(nl,v)),4.);
        rr+=env(vP,reflect(-v,nl),.03,vA,vB)*(F*.9+.10)+env(vP,-refract(-v,nl,.66),.3,vA,vB)*.10;
        alb=vec3(.010,.012,.016);
      } else if(da<.57)alb*=.5;
      if(db<.53){
        vec3 nc=normalize(n-(t1*b.x+t2*b.y)*1.5);
        float fl=.75+.25*step(.5,fract(atan(b.y,b.x)*2.2));
        rr+=env(vP,reflect(-v,nc),.10,vA,vB)*.72*fl;
        alb=mix(vec3(.06),vec3(.45,.42,.34),smoothstep(.13,.09,db));
      }
      float dr=smoothstep(.055,.03,abs(q.y-.10));
      alb=mix(alb,vec3(.30),dr);
      alb=mix(alb,vec3(.20,.065,.010),smoothstep(.80,.84,q.x)*(1.-dr));
      rr*=1.-.7*smoothstep(.80,.84,q.x);
      if(br>.5){
        vec2 id;
        float w=voro(vUv*vec2(9.,4.6)+uSeed*7.,id),keep=step(hash2(id+uSeed),.42),fw=fwidth(vUv.x*9.)
          +fwidth(vUv.y*4.6),eg=smoothstep(.045+fw,.0,w)*keep*min(1.,.05/(fw+.012));
        rr*=.55;
        alb=alb*.8+vec3(.20)*eg;
        coat=keep*.8;
        rough=mix(.6,.15,keep);
        n=normalize(n+(t1*(hash2(id+3.)-.5)+t2*(hash2(id+5.)-.5))*.5*keep);
      }
      em+=rr*smoothstep(22.,14.,dist);
    } else if(br>.5){
      alb=vec3(.02);
      coat=.1;
      rough=.7;
    }
  } else if(vMat==5){
    alb=vec3(.16,.006,.005);
    rough=.2;
    coat=1.;
    em=tailLamp(vUv,side);
    if((side>0.?uBroken.w:uBroken.z)>.5){
      vec2 id;
      float w=voro(vUv*vec2(8.,5.)+uSeed*9.,id),keep=step(hash2(id+uSeed),.50),fw=fwidth(vUv.x*8.)+fwidth(vUv.y*5.),
        eg=smoothstep(.045+fw,.0,w)*keep*min(1.,.05/(fw+.012));
      alb=mix(vec3(.075,.070,.066)*(.4+.6*step(.5,fract(vUv.x*5.))),vec3(.15,.006,.005),keep)+vec3(.30,.05,.045)*eg;
      coat=keep*.9;
      rough=mix(.75,.2,keep);
    }
    retro=.9;
    rcol=vec3(1.,.04,.02);
  } else if(vMat==6){
    alb=vec3(.30,.09,.01);
    coat=.6;
    em=vec3(1.,.36,.04)*1.1*uLights.x;
  } else if(vMat==7){
    if(vPart==11){
      vec4 t=texture(tDecal,vec2(vUv.x*.5,vUv.y*.0625+.9375-.0625*step(.5,uSeed)));
      em=vec3(1.,.50,.06)*t.r*3.4;
      alb=vec3(.01);
    } else{
      float pi_=floor(uPlate);
      vec2 q=vec2(mod(pi_,4.),floor(pi_/4.));
      vec4 t=texture(tDecal,(vUv+q)*vec2(.125,.03125)+vec2(.5,.75));
      alb=t.rgb*.72;
      rough=.4;
      retro=5.;
      rcol=t.rgb;
      if(vL.z>0.)em=t.rgb*vec3(1.,.93,.80)*.050*(.55+.9*smoothstep(.0,1.,vUv.y))*uLights.x;
    }
  } else if(vMat==8){
    alb=vec3(.014);
    rough=.72;
    float r=length(vec2(vL.y-.33,0.));
  } else if(vMat==9){
    alb=vec3(.31,.315,.325);
    rough=.32;
    metal=.9;
    alb*=mix(1.,.34,sat(uSpinV));
    alb=mix(alb,vec3(.05,.045,.04),uDirt*.5);
  } else if(vMat==10){
    alb=vec3(.026);
    rough=.85;
  } else if(vMat==11){
    alb=vec3(.0085);
    rough=.9;
    if(abs(vNl.y)>.5&&vL.y<.5&&uHalfL<3.2){
      float mt,rs;
      float h=under(vL.xz,mt,rs);
      n=bump(n,h);
      float dr=.5+nz.g;
      alb=mix(vec3(.020,.018,.016)*dr,mix(vec3(.24,.23,.22),vec3(.085,.045,.026),sat(rs*1.2*nf.g+rs*.25)),mt);
      metal=mt*(1.-rs*.6);
      rough=mix(.70,.42,mt);
      ao=mix(.55,1.,sat(h*22.+.5));
    }
  } else if(vMat==12){
    bool w=vUv.x>.5;
    rcol=w?vec3(1.,.95,.80):vec3(1.,.035,.02);
    alb=rcol*.32;
    retro=9.;
    rough=.3;
  } else if(vMat==13){
    alb=vec3(.20);
    rough=.4;
    metal=.9;
  } else if(vMat==14){
    alb=vec3(.130,.082,.062)*(.7+.6*nz.g);
    rough=.6;
  } else if(vMat==15){
    alb=vec3(.10,.004,.004);
    em=vec3(1.,.035,.015)*uLights.y*20.;
    coat=.5;
  } else if(vMat==18){
    bool dr=vL.x<0.;
    vec2 q=(vL.xy-(dr?vec2(-.370,.770):vec2(.365,.860)))/(dr?vec2(.275,.228):vec2(.306,.176));
    float R=length(q),a=atan(q.y,q.x);
    vec4 w1=textureLod(tNoise,vL.xy*1.3+vL.z*.7,3.5),w2=textureLod(tNoise,vL.yx*2.6+vL.z*1.3,2.5);
    float c1=.5+.5*sin(a*6.+w1.g*3.2+R*1.1),c2=.5+.5*sin(a*13.+w1.b*4.-R*1.7),cr=c1*c1*.65+c2*.35,
      sw=smoothstep(.10,.80,R),seam=smoothstep(.026,.0,abs(R-.83));
    n=bump(n,cr*.034*sw+w2.g*.022-seam*.004);
    alb=vec3(.40,.40,.385)*(.94+.10*w2.g)*(1.-.28*seam)*mix(1.,.80+.26*cr,sw);
    inn=mix(.05,.95,smoothstep(vL.z<-.3?.90:.86,1.10,vL.y+.03*w1.r))*mix(1.,.62,smoothstep(.70,1.0,R));
    ao*=inn;
    rough=.95;
  } // ткань подушки в складках
  else if(vMat==17){
    vec3 fw=vec3(uFwdX,0.,uFwdZ),rt=vec3(-uFwdZ,0.,uFwdX);
    vec3 d=-v;
    vec3 ld=vec3(dot(d,rt),d.y,-dot(d,fw));
    vec3 q=busInside(vL,normalize(ld));
    vec3 r=reflect(-v,n);
    float F=.05+.95*pow(1.-sat(dot(n,v)),5.);
    float gy=sat((vL.y-1.30)/1.35);
    vec4 g1=texture(tNoise,vL.zy*vec2(.16,.30)+vL.x*.2+uSeed*5.),g2=texture(tNoise,vL.zy*vec2(1.9,.55)+uSeed*3.);
    float cd=smoothstep(.30,.95,g1.g*.95+.55*(1.-gy)*(1.-gy)+.10*g2.b-.05);
    cd*=1.-.55*smoothstep(.66,.90,g2.r)*step(.25,cd);
    vec3 wm=mix(vec3(1.,.86,.62),vec3(.80,.93,1.),step(.5,uSeed));
    q=mix(q,wm*(.10+.13*gy),cd*.82); // запотевшие стёкла: силуэты плывут, видны потёки
    em=q*(1.-F)*.85+env(vP,r,.05,vA,vB)*F;
    alb=vec3(0.);
    rough=1.;
  }
  if(uEmb.y>1.2&&vMat==0&&vL.z>uHalfL-.35){
    float w=fwidth(vL.x);
    float gp=smoothstep(.007+w,.004,abs(vL.x))*step(vL.y,2.3);
    float hg=step(.80,abs(vL.x))*step(abs(vL.x),.92)*step(abs(fract((vL.y-.86)/.62)-.5),.045);
    alb=mix(alb,vec3(.012),max(gp,hg*.85));
    coat*=1.-max(gp,hg);
  }
  if(vPart==15){
    em=vec3(0.);
    coat=0.;
    float gr=.55+.9*nz.g;
    if(vMat==2){
      alb=vec3(.020,.020,.021)*gr;
      rough=.52;
      metal=0.;
    } else if(vMat==0){
      alb=uColor*.55*gr+.004;
      rough=.55;
      metal=0.;
    } else if(vMat==9){
      alb=vec3(.17,.17,.165)*gr;
      rough=.50;
      metal=.85;
    } else if(vMat==11){
      float fn=.6+.4*step(.5,fract(vL.y*70.));
      alb=vec3(.055,.056,.058)*gr*fn;
      rough=.6;
      metal=.5;
    } else if(vMat==6){
      alb=vec3(.30,.02,.015);
      rough=.5;
    } else if(vMat==16){
      alb=vec3(.20,.195,.17)*gr;
      rough=.45;
      metal=0.;
    } else{
      alb=vec3(.105);
      rough=.38;
      metal=.9;
    }
  }
  if(uHalfL<3.2&&abs(vL.z)>uHalfL-.42&&vPart!=11&&vPart!=15){
    float ey=vL.z<0.?uEmb.x:uEmb.y;
    float er=length(vec2(vL.x,vL.y-ey));
    if(er<.052){
      float ring=smoothstep(.052,.047,er)*smoothstep(.034,.039,er)
        +smoothstep(.017,.013,abs(vL.x*.8+(vL.y-ey)*.6))*step(er,.036);
      alb=mix(vec3(.02),vec3(.66),ring);
      metal=ring;
      rough=.14;
      coat=.6;
      em=vec3(0.);
    }
  }
  vec2 bdx=dFdx(vL.xy)*vec2(.658),bdy=dFdy(vL.xy)*vec2(.658);
  if(uBelt.w<8.&&vNl.z>.45&&vL.z>uHalfL-.62&&vMat==0&&vPart!=15&&dist<45.){
    float sx=vL.x<0.?-1.:1.;
    vec2 q=vec2((vL.x-sx*(uTailX-.32))/.19+.5,(vL.y-uDet.y)/.0475+.5);
    if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
      float k=uBelt.w;
      vec2 o=vec2(mod(k,4.),floor(k/4.)+(sx>0.?2.:0.));
      float a=textureGrad(tDecal,vec2(.5+(o.x+q.x)*.125,1.-(o.y+1.-q.y)*.03125),bdx,bdy).a;
      alb=mix(alb,vec3(.62,.63,.65),a);
      metal=mix(metal,1.,a);
      rough=mix(rough,.16,a);
      coat*=1.-a;
    }
  } // шильдики
  if(back){
    alb=vec3(.010);
    coat=0.;
    metal=0.;
    em*=0.;
    ao*=.5;
    rough=.9;
  }
  // капли на кузове дают мелкие искры
  vec3 nb=n;
  if(coat>.3&&dist<13.&&!back){
    float mk;
    vec3 bn=beadN(n,uWet,mk);
    nb=normalize(mix(n,bn,mk*smoothstep(13.,3.5,dist)));
  }
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,nb,v,max(rough,.12),on,led,L);
  float aoL=mix(.35,1.,ao);
  vec3 E=L.d*aoL+ambient(n,vA,vB)*PI*.55*ao;
  vec3 hb=beamE(vP);
  vec3 bd=normalize(uBeam.xyz-vP),sd=normalize(uShot.xyz-vP),sa=shotA(vP);
  E+=sa*max(dot(n,sd)*.92+.08,0.)*mix(.4,1.,ao);
  E*=inn;
  float nlb=max(dot(n,bd),0.);
  if(uHero<.5||uFill>0.)E+=hb*nlb;
  if(uFill>0.)E+=uFill*vec3(1.,.96,.88)*max(dot(n,v)*.85+.15,0.)*62./(dist*dist+14.);
  if(uHalfL<3.2&&vL.z>uHalfL-.75&&!back){
    vec2 pd=vec2(max(abs(vL.x)-.24,0.),vL.y-uPlateY);
    E+=vec3(1.,.93,.80)*.085*uLights.x*exp(-dot(pd,pd)*42.)*sat(n.z*1.2);
    float tx=abs(abs(vL.x)-uTailX);
    E+=vec3(1.,.035,.02)*(.10*uLights.x+.75*uLights.y)*exp(-tx*tx*16.-sq(vL.y-uTailY)*15.)*sat(n.z*.9+.25);
  }
  vec3 c=alb*(1.-metal*.7)*E/PI;
  float f0=mix(.04,.6,metal);
  vec3 sp=mix(vec3(f0),alb,metal);
  c+=L.s*sp*aoL*.9;
  vec3 r=reflect(-v,nb);
  float nv=sat(dot(n,v)),fr=pow(1.-nv,5.);
  if(coat>0.){
    vec3 e=env(vP,r,.07+.05*(1.-coat),vA,vB);
    c+=e*(.045+.75*fr)*coat*mix(.25,1.,ao);
  }
  if(metal>.4){ c+=env(vP,r,rough,vA,vB)*alb*metal*ao; } else if(coat<=0.){
    c+=env(vP,r,max(rough,.4),vA,vB)*(.02+.18*fr)*ao;
  }
  if(coat>.02&&(uHero<.5||uFill>0.)){
    float bh=max(dot(nb,normalize(bd+v)),0.);
    c+=(hb+uFill*vec3(1.,.96,.88)*30./(dist*dist+14.))*coat*(.34*pow(bh,190.)+.05*pow(bh,24.));
  }
  if(uShot.w>.001&&coat>.02){
    float bh=max(dot(nb,normalize(sd+v)),0.);
    c+=sa*coat*(.34*pow(bh,190.)+.05*pow(bh,24.));
  } // блик чужих и своих фар на лаке
  if(retro>0.&&(uHero<.5||uFill>0.)){
    float al=pow(max(dot(bd,v),0.),30.);
    c+=rcol*hb*retro*al*.35;
  }
  if(retro>0.&&uShot.w>.001)c+=rcol*sa*retro*pow(max(dot(sd,v),0.),30.)*.35;
  c+=em;
  c=fog(c,vP,vA,vB);
  c=max(c,vec3(0.));
  outC=vec4(safe(c),.5+uSpeed/200.);
#endif
}`;

export const KEEP_ALPHA = {
  transparent: true,
  depthWrite: false,
  blending: THREE.CustomBlending,
  blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.SrcAlphaFactor,
  blendEquationAlpha: THREE.AddEquation,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};

export function makeCarMaterials(shared, tDecal, mir) {
  const V3 = (x, y, z) => ({ value: new THREE.Vector3(x, y, z) }),
    V4 = (x = 0, y = 0, z = 0, w = 0) => ({ value: new THREE.Vector4(x, y, z, w) }),
    F = v => ({ value: v });
  const own = {
    ...crushUniforms(),
    uWheelR: F(0.33),
    uTrack: F(0.77),
    uAx: V4(-1.4, 1.4, 1e3, 1e3),
    uAx5: F(1e3),
    uHide: F(0),
    uBuckle: F(0),
    uOpen: F(0),
    uPan: { value: Array.from({ length: 8 }, () => new THREE.Matrix4()) },
    uWh: { value: [0, 1, 2, 3].map(() => new THREE.Vector4()) },
    uWo: { value: [0, 1, 2, 3].map(() => new THREE.Vector2()) },
    uColor: { value: new THREE.Color(0.3, 0.3, 0.3) },
    uColor2: { value: new THREE.Color(0.3, 0.3, 0.3) },
    uLights: V4(1, 0, 0, 0),
    uBroken: V4(),
    uSpeed: F(0),
    uDirt: F(0.5),
    uStyle: F(0),
    uSpinV: F(0),
    uHeadOn: F(1),
    uSeed: F(0.5),
    uPlate: F(0),
    uLivery: F(0),
    uLiv: F(0),
    uHero: F(0),
    uCrk: { value: [V4(0, 0, 0, 0).value, V4(0, 0, 0, 0).value, V4(0, 0, 0, 0).value] },
    uPane: F(0),
    uRev: F(0),
    uFwdX: F(0),
    uFwdZ: F(-1),
    uHalfL: F(2.3),
    uEmb: { value: new THREE.Vector2(-9, -9) },
    uBelt: V4(0, 0, 0, 9),
    uDet: V3(9, -9, 0.8),
    uPlateY: F(0.8),
    uTailX: F(0.7),
    uTailY: F(0.85),
    tDecal: { value: tDecal },
    tMirL: { value: mir?.l ?? null },
    tMirR: { value: mir?.r ?? null },
  };
  const uniforms = { ...shared, ...own };
  const base = { glslVersion: THREE.GLSL3, uniforms, vertexShader: vs, fragmentShader: fs };
  const solid = new THREE.ShaderMaterial({ ...base, side: THREE.DoubleSide });
  const glass = new THREE.ShaderMaterial({ ...base, ...KEEP_ALPHA, defines: { GLASSPASS: 1 }, side: THREE.FrontSide });
  const inside = new THREE.ShaderMaterial({ ...base, side: THREE.DoubleSide, visible: false }); // моторный отсек, проёмы и изнанка дверей: рисуем, когда их видно
  return { solid, glass, inside, u: own };
}
