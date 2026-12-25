// Стёкла изнутри: капли, ручьи, дворники, плёнка воды и трещины.
import { CRACK, FRAG } from '../draw/glsl.js';
import { WIN } from './inside.js';

// Капли: клетки с круглой линзой; dt — сколько секунд стекло не трогали
const DROPS = /* glsl */ `
vec4 dropLayer(vec2 p,float cell,float dens,float dt,float T,float str,float sd){
  vec2 q=p/cell;
  q.y/=str;
  vec2 id=floor(q);
  vec4 o=vec4(0.);
  for(int y=0;y<=1;y++)for(int x=0;x<=1;x++){
    vec2 g=id+vec2(x,y)-step(fract(q),vec2(.5));
    float h=hash2(g+sd),h2=hash2(g*1.7+sd+9.1),h3=hash2(g*2.3+sd+4.7);
    if(h>dens)continue;
    float life=dt-h2*T;
    if(life<0.)continue;
    vec2 c=g+.5+(vec2(h3,fract(h3*37.3))-.5)*.62;
    float r=(.13+.34*h2*h2*h2+.05*h3)*smoothstep(0.,.16+T*.10,life);
    vec2 d=q-c;
    d.x*=1.+.25*sin(d.y*4.+h*30.);
    float l=length(d);
    if(l<r){
      float k=l/r;
      float z=smoothstep(1.,.72,k);
      vec2 n=d/r;
      if(z>o.z)o=vec4(n*(.35+.65*k*k),z,1.-k*k);
    }
  }
  return o;
}
`;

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
export const glFS =
  FRAG +
  DROPS +
  /* glsl */ `
in vec3 vC,vP,vN;
in vec2 vUv;
uniform sampler2D tScene;
uniform float uRain,uWind,uKind,uWipeT,uWipeP,uWipeOn,uDry;
uniform vec4 uCrack[3];
uniform vec4 uLampA,uLampB;
uniform vec3 uGlowG;
uniform vec2 uGone;
${WIN}${DASH}
const vec4 WA=vec4(-.44,-.050,.615,.115),WB=vec4(.14,-.055,.500,.10);
const float A0=.045,A1=1.83;
float ang(float t){ return mix(A0,A1,.5-.5*cos(6.28318*t)); }
// время с последнего прохода щётки
float since(vec2 p,vec4 W,out float in_){
  vec2 d=p-W.xy;
  float r=length(d),a=atan(d.y,d.x);
  in_=smoothstep(W.w-.01,W.w+.01,r)*smoothstep(W.z+.004,W.z-.006,r)*smoothstep(A0-.02,A0+.02,a)*smoothstep(A1+.02,A1
    -.01,a);
  if(in_<=0.)return 1e3;
  float x=clamp((a-A0)/(A1-A0),0.,1.),t1=acos(1.-2.*x)/6.28318,t2=1.-t1;
  float ph=uWipeT;
  return min(mod(ph-t1,1.),mod(ph-t2,1.))*uWipeP;
}
${CRACK}float blade(vec2 p,vec4 W,out float hl){
  float a=ang(uWipeT);
  vec2 d=vec2(cos(a),sin(a)),n=vec2(-d.y,d.x);
  float w=abs((A1-A0)*.5*6.28318*sin(6.28318*uWipeT)/uWipeP)*uWipeOn;
  vec2 q=p-W.xy;
  float r=dot(q,d),bl=w*max(r,0.)*.008+.0012;
  float s1=seg(p,W.xy+d*W.w+n*.004,W.xy+d*W.z+n*.004)-.0052,s2=seg(p,W.xy,W.xy+d*(W.z*.62)+n*.012)
    -mix(.0095,.0050,clamp(r/(W.z*.6),0.,1.));
  float s=min(s1,s2);
  hl=smoothstep(.004,.0,abs(s2+.004));
  return smoothstep(bl,-bl*.6,s);
}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes;
  vec2 p=vUv;
  vec4 D=vec4(0.);
  float mist=0.,film=0.;
  float hl=0.,bd=0.;
  vec2 off=vec2(0.);
  vec4 K=vec4(0.);
  float caa=max(fwidth(vUv.x),fwidth(vUv.y));
  if(uKind<.5)for(int i=0;i<3;i++)if(uCrack[i].w>0.){
    vec4 q=crack(vUv,uCrack[i],caa);
    K.x=max(K.x,q.x);
    K.yz+=q.yz;
    K.w=max(K.w,q.w);
  }
  off+=K.yz*.028;
  if(uKind>.5&&uKind<1.5&&(vC.x<0.?uGone.x:uGone.y)>.5){
    outC=vec4(textureLod(tScene,uv,0.).rgb,1.);
    return;
  }
  if(uKind<.5){
    float ia,ib;
    float ta=since(p,WA,ia),tb=since(p,WB,ib);
    float tw=mix(1e3,1.,step(.001,uWipeOn));
    float dt=min(ta,tb);
    if(uWipeOn<.5)dt=uDry;
    else if(dt>900.)dt=40.;
    float zone=max(ia,ib);
    float wet=uRain;
    float T=mix(3.2,.75,wet);
    vec2 pw=p+vec2(0.,-.0);
    float str=1.+uWind*1.1;
    vec4 a=dropLayer(pw,.0062,.80*wet+.10,dt,T,str,1.),b=dropLayer(pw+.37,.0125,.62*wet+.05,dt,T*1.6,str*1.15,2.),
      c=dropLayer(pw+.71,.0240,.34*wet,dt,T*3.,str*1.25,3.);
    D=a;
    if(b.z>D.z)D=b;
    if(c.z>D.z)D=c;
    // бегущие вверх ручейки: ветер гонит крупные капли
    {
      float col=.034;
      float ci=floor(p.x/col),h=hash1(ci+3.1),h2=hash1(ci*1.7+8.);
      float spd=mix(-.05,.55,uWind)*(.5+h2);
      float ph=fract(uTime*spd*.8+h*7.);
      float cy=ph*1.05-.05,cx=(ci+.5)*col+.008*sin(p.y*23.+h*40.)+.004*sin(p.y*61.);
      vec2 d=vec2(p.x-cx,(p.y-cy)*.62);
      float r=.0042+.0032*h;
      float l=length(d);
      float actv=step(h2,.62*wet+.05)*step(.35,dt+(1.-zone)*9.);
      if(actv>.5){
        if(l<r){
          float k=l/r;
          D=vec4(d/r,smoothstep(1.,.75,k),1.-k*k);
        } else{
          float tr=(cy-p.y)*sign(spd);
          if(tr>0.&&tr<.26){
            float w=r*.55*(1.-tr/.26);
            float e=abs(p.x-cx)/w;
            if(e<1.){ D=vec4(vec2((p.x-cx)/w,0.)*.55,smoothstep(1.,.6,e)*.65*(1.-tr/.26),.4); }
          }
        }
      }
    }
    mist=(.05+.42*smoothstep(0.,T*2.2,dt))*wet;
    film=exp(-dt*9.)*wet*zone;
    float h1;
    bd=max(blade(p,WA,hl),blade(p,WB,h1));
    hl=max(hl,h1);
    // плёнка воды за щёткой
    off+=(vec2(texture(tNoise,p*vec2(9.,2.)+uTime*.05).g,texture(tNoise,p*vec2(3.,9.)).g)-.5)*film*.020;
  } else{ // боковые и заднее: потёки назад и вниз
    vec2 q=uKind<1.5?vec2(p.x,p.y):vec2(p.y,p.x);
    vec2 f=vec2(q.x+uTime*uWind*.0,q.y);
    vec4 a=dropLayer(f.yx*vec2(1.,1.),.0070,.55*uRain+.12,30.,1.,1.+uWind*2.2,5.),
      b=dropLayer(f.yx+.31,.0150,.40*uRain+.05,30.,1.,1.+uWind*2.,6.);
    D=a.z>b.z?a:b;
    D.xy=D.yx;
    float row=.026;
    float ci=floor(q.y/row),h=hash1(ci+11.),h2=hash1(ci*1.9+2.);
    float x=fract(uTime*(.10+.75*uWind)*(.5+h)+h2*5.)*2.4-1.2;
    float cy=(ci+.5)*row+.006*sin(q.x*19.+h*30.)-.05*(q.x-x)*(1.-uWind);
    vec2 d=vec2((q.x+x)*.45,q.y-cy);
    float l=length(d),r=.0052;
    if(h2<.6*uRain){
      if(l<r){
        float k=l/r;
        D=vec4(-d/r,smoothstep(1.,.7,k),1.-k*k);
      } else{
        float tr=-(q.x+x)*-1.;
        tr=-(q.x+x);
        if(tr>0.&&tr<.35){
          float e=abs(q.y-cy)/(r*.5*(1.-tr/.35));
          if(e<1.)D=vec4(0.,(q.y-cy)/r*.6,smoothstep(1.,.6,e)*.6*(1.-tr/.35),.4);
        }
      }
    }
    mist=.16*uRain;
  }
  vec3 base=textureLod(tScene,uv+off,film*1.2).rgb;
  vec3 bl=textureLod(tScene,uv,4.2).rgb;
  vec3 c=mix(base,bl,mist*.34)+bl*mist*.05;
  if(D.z>0.){
    vec2 r=-D.xy*vec2(.075,.12)*(.4+.6*(1.-D.w));
    vec3 q=textureLod(tScene,clamp(uv+r,vec2(.004),vec2(.996)),1.6).rgb;
    q=mix(q,textureLod(tScene,clamp(uv+r*1.8+vec2(0.,.05),vec2(.01),vec2(.99)),3.2).rgb,.45);
    float ed=smoothstep(.35,.95,length(D.xy));
    q*=1.-.62*ed*ed;
    q+=bl*.10*(1.-ed);
    c=mix(c,q,D.z*.94);
  }
  if(K.x+K.w>0.){
    vec3 lit=textureLod(tScene,vec2(.5,.62),5.).rgb;
    vec3 ln=lit*1.5+textureLod(tScene,clamp(uv+vec2(.03,.06),vec2(0.),vec2(1.)),4.).rgb*.7+.0003;
    c=mix(c,ln,K.x*.50);
    float gr=smoothstep(.35,.8,texture(tNoise,p*31.).b*.6+texture(tNoise,p*90.).r*.5);
    c=mix(c,ln*(.35+.9*gr),K.w*.72);
  }
  vec3 bc=vec3(.0025)+textureLod(tScene,vec2(.5,.75),6.).rgb*(.030+.22*hl);
  c=mix(c,bc,bd);
  vec3 vv=normalize(uCam-vP);
  float F=pow(1.-sat(abs(dot(vv,normalize(vN)))),4.);
  c+=uGlowG*(.00025+.006*F);
  if(uKind<.5){
    vec3 vc=normalize(vv*mat3(uCar)),nc=normalize(vN*mat3(uCar));
    if(dot(nc,vc)<0.)nc=-nc;
    float F2=.04+.96*pow(1.-sat(dot(nc,vc)),5.);
    c+=dashIn(vC,reflect(-vc,nc))*min(F2*2.2,.8)*(1.-bd)*(1.-.5*D.z);
  }
  outC=vec4(c,1.);
}`;
