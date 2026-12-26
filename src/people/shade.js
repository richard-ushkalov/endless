// Шейдер людей: кости из картинки, одежда из атласа, свет тот же, что у машин и придорожных предметов.
import { VERT, STAND, FRAG } from '../draw/glsl.js';
import { BONES } from './pose.js';

/** Строка картинки костей: по два числа-четвёрки на кость и пять с приметами человека */
export const WIDTH = BONES * 2 + 5;
const LOOK = BONES * 2;

export const peopleVS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 tone,si,sw;
in float row;
uniform sampler2D tBones;
out vec3 vP,vN,vO;
out vec2 vUv;
out float vAo;
out vec4 vA,vB;
flat out int vZone;
flat out vec4 vTop,vLow,vHair,vCap,vWho;
vec4 cell(int x){ return texelFetch(tBones,ivec2(x,int(row+.5)),0); }
void main(){
  vWho=cell(${LOOK}); // путь от машины, рост, что надето, лицо
  vTop=cell(${LOOK + 1}); // верх; w — сколько света доходит: в салоне мало
  vLow=cell(${LOOK + 2}); // низ; w — скорость вдоль дороги
  vHair=cell(${LOOK + 3}); // волосы; w — загар
  vCap=cell(${LOOK + 4}); // шапка или зонт; w — светит ли телефон
  int kit=int(tone.y*255.+.5),mask=int(vWho.z+.5);
  vZone=int(tone.x*255.+.5);
  vAo=tone.z;
  vUv=uv;
  vO=position;
  // четыре кости смешиваем двойными кватернионами
  vec4 r=vec4(0.),t=vec4(0.),r0=cell(int(si.x)*2),q;
  float w;
  q=r0; r+=q*sw.x; t+=cell(int(si.x)*2+1)*sw.x;
  q=cell(int(si.y)*2); w=sw.y*(dot(q,r0)<0.?-1.:1.); r+=q*w; t+=cell(int(si.y)*2+1)*w;
  q=cell(int(si.z)*2); w=sw.z*(dot(q,r0)<0.?-1.:1.); r+=q*w; t+=cell(int(si.z)*2+1)*w;
  q=cell(int(si.w)*2); w=sw.w*(dot(q,r0)<0.?-1.:1.); r+=q*w; t+=cell(int(si.w)*2+1)*w;
  w=1./max(length(r),1e-5);
  r*=w;
  t*=w;
  vec3 p=position*vWho.y;
  p+=2.*cross(r.xyz,cross(r.xyz,p)+r.w*p)+2.*(r.w*t.xyz-t.w*r.xyz+cross(r.xyz,t.xyz));
  vN=normal+2.*cross(r.xyz,cross(r.xyz,normal)+r.w*normal);
  float d=vWho.x;
  vec3 R=rd(d,1).xyz,U=rd(d,2).xyz;
  gl_Position=standIn(vec3(p.xy,0.),rd(d,0).xyz+cross(R,U)*p.z,R,U);
  vP=vec3(p.xy,p.z-d);
  vA=tubed(vP,rd(d,3));
  vB=rd(d,4);
  if(kit>0&&((mask>>kit)&1)==0||((mask>>14)&1)==1&&(vZone==0||vZone==2))gl_Position=vec4(2.,2.,2.,0.);
}`;

export const peopleFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vO;
in vec2 vUv;
in float vAo;
in vec4 vA,vB;
flat in int vZone;
flat in vec4 vTop,vLow,vHair,vCap,vWho;
uniform sampler2D tPeople;
void main(){
  vec3 n=normalize(vN),v=vV,em=vec3(0.);
  float dist=length(v),rough=.8,retro=0.,thin=0.;
  v/=dist;
  if(!gl_FrontFacing)n=-n;
  vec2 uv=vUv;
  if(vZone==0)uv.x+=mod(vWho.w,4.)*.25; // чьё лицо
  if(vZone==7)uv.x+=step(3.5,vWho.w)*.125; // жилет дорожника
  vec3 t=texture(tPeople,uv).rgb,alb=t;
  if(vZone==0||vZone==1){
    alb*=vHair.w;
    rough=.52;
  } else if(vZone==2)rough=.12;
  else if(vZone==3){
    if(pow(t.g,.4545)<.42)discard;
    alb=vHair.rgb*(.25+3.6*t.r);
    rough=.45;
  } else if(vZone==4){
    alb*=vTop.rgb;
    rough=.62;
  } else if(vZone==5){
    alb*=vLow.rgb;
    rough=.75;
  } else if(vZone==6)rough=.4;
  else if(vZone==7){
    retro=16.*step(abs(t.r-t.b),.09)*step(.25,t.g);
    rough=.6;
  } else if(vZone==8){
    alb*=vCap.rgb;
    rough=.6;
  } else if(vZone==9){
    alb=vCap.rgb;
    rough=.34;
    thin=1.;
  } else if(vZone==10){
    alb=vec3(.02);
    rough=.3;
  } else if(vZone==11){
    vec2 q=vUv*vec2(4.,3.)-vec2(3.,0.); // экран: лента сообщений
    float line=step(.35,fract(q.y*9.))*step(fract(q.x*1.3+.21*floor(q.y*9.)),.8);
    em=mix(vec3(.55,.72,1.),vec3(.9,.95,1.),line)*2.4;
    alb=vec3(.02);
  } else if(vZone==12){ // жезл инспектора светится изнутри
    float q=vUv.x*4.-3.;
    alb=vec3(.03);
    em=vec3(1.,.05,.03)*9.*step(.075,q);
  }
  // собственный рукав в полуметре от камеры: складки поперёк руки и плетение ткани
  float near1=(vZone==4||vZone==5)?smoothstep(1.7,.8,dist):0.;
  if(near1>0.){
    vec3 q=vO*vec3(3.4,3.4,2.1);
    vec4 f=texture(tNoise,q.xy+q.z*.7),g=texture(tNoise,q.zy*2.3+q.x*1.9);
    n=normalize(n+((f.rgb-.5)*1.1+(g.gbr-.5)*.45)*near1);
    float weave=sin(dot(vO,vec3(1250.,420.,300.)))*sin(dot(vO,vec3(-420.,1250.,900.)));
    alb*=mix(1.,(.62+.75*f.g)*(1.+.30*weave),near1);
    rough=mix(rough,.95,near1);
  }
  // ткань темнеет и блестит там, куда падает дождь
  float wet=uWet*(1.-vA.w)*step(.99,vTop.w)*(vZone==9?1.:.35+.65*sat(n.y*1.4+.2))*(1.-.75*near1);
  if(vZone!=11&&vZone!=2)alb*=1.-.38*wet;
  rough=mix(rough,min(rough,.36),wet*.8);
  float in1=vTop.w,ao=mix(.3,1.,vAo),aoL=mix(.55,1.,vAo);
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,rough,vA.z,vB.x,L);
  if(uSpotN>0)spots(vW,frameAt(vWho.x),n,v,rough,L);
  vec3 bd=normalize(vH),hb=beamE(vW),sd=normalize(uShot.xyz-vP),sa=shotA(vP);
  vec3 E=L.d*aoL+ambient(n,vA,vB)*1.7*ao*(1.-.6*und(vP))+shopE(vP,n)+crossE(vP,n);
  E+=hb*max(dot(n,bd),0.)*aoL+sa*max(dot(n,sd)*.92+.08,0.)*aoL;
  if(thin>0.&&!gl_FrontFacing){ // свет фонаря проходит сквозь купол
    Lit B;
    B.d=vec3(0.);
    B.s=vec3(0.);
    lamps(vP,-n,v,1.,vA.z,vB.x,B);
    E+=B.d*.35;
  }
  E*=in1;
  if(vCap.w>0.&&vZone<4)E+=vec3(.45,.62,1.)*vCap.w*sat(.6-n.y*.5); // лицо над экраном телефона
  vec3 c=alb*E/PI+L.s*.045*aoL*in1;
  float fr=pow(1.-sat(dot(n,v)),5.);
  c+=env(vP,reflect(-v,n),max(rough,.4),vA,vB)*(.02+.12*fr)*(.25+.75*wet)*ao*in1;
  if(retro>0.)c+=t*retro*(hb*pow(max(dot(bd,v),0.),24.)+sa*pow(max(dot(sd,v),0.),24.))*.4;
  c+=em;
  outC=vec4(safe(fog(max(c,vec3(0.)),vP,dist,vA,vB)),.5+vLow.w/200.);
}`;
