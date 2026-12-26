// Копии машин у тротуара: та же модель, но без капель, огней и вмятин — только краска, стекло и отражения улицы.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';

const PLACE = /* glsl */ `
in vec4 iA,iC; // x, s, рыскание; цвет краски и своё случайное
uniform float uBase;
vec3 spot(vec3 p){
  float c=cos(iA.z),s=sin(iA.z);
  return vec3(p.x*c-p.z*s+iA.x,p.y,p.x*s+p.z*c-(iA.y-uBase));
}
`;
export const parkedVS =
  VERT +
  STAND +
  PLACE +
  /* glsl */ `
in vec4 ids;
out vec3 vP,vN;
out vec4 vC,vA,vB;
out float vAo;
flat out int vMat;
void main(){
  vP=spot(position);
  float c=cos(iA.z),s=sin(iA.z);
  vN=vec3(normal.x*c-normal.z*s,normal.y,normal.x*s+normal.z*c);
  vC=iC;
  vMat=int(ids.x+.5);
  vAo=ids.z/255.;
  vA=rd(-vP.z,3);
  vB=rd(-vP.z,4);
  gl_Position=stand(vP);
}`;

export const parkedFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vC,vA,vB;
in float vAo;
flat in int vMat;
void main(){
  vec3 n=normalize(vN),v=vV;
  float dist=length(v);
  v/=dist;
  if(!gl_FrontFacing)n=-n;
  vec3 alb=vec3(.016),rc=vec3(0.);
  float rough=.55,coat=.1,metal=0.;
  if(vMat==0||vMat==16){
    alb=mix(vC.rgb,vec3(.055,.05,.044),.16+.2*vC.a);
    coat=.9;
    rough=.35;
  } else if(vMat==1){
    alb=vec3(.003);
    coat=1.25;
    rough=.1;
  } else if(vMat==3||vMat==9){
    alb=vec3(.36);
    metal=.9;
    rough=.28;
    coat=0.;
  } else if(vMat==4){
    alb=vec3(.20);
    coat=.9;
    rough=.15;
  } else if(vMat==5||vMat==15||vMat==12){
    alb=vec3(.15,.007,.005);
    rc=vec3(1.,.03,.015)*3.;
    coat=.8;
  } else if(vMat==7){
    alb=vec3(.20);
    rc=vec3(.35);
  }
  float on=vA.z,led=vB.x;
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,max(rough,.22),on,led,L);
  if(uSpotN>0)spots(vW,frameAt(-vP.z),n,v,max(rough,.22),L);
  vec3 bd=normalize(vH),hb=beamE(vW);
  vec3 E=L.d*mix(.35,1.,vAo)+ambient(n,vA,vB)*PI*.55*vAo+hb*max(dot(n,bd),0.)+(shotE(vP,n)+shopE(vP,n)+crossE(vP,n))*mix(.5,1.,vAo);
  float fr=pow(1.-sat(dot(n,v)),5.);
  vec3 c=alb*(1.-metal*.7)*E/PI+L.s*mix(vec3(.04+.05*coat),alb,metal);
  if(coat+metal>.3)c+=env(vP,reflect(-v,n),mix(.10,rough,metal),vA,vB)*mix(vec3((.045+.75*fr)*coat),alb,metal)*mix(.3,1.,vAo);
  c+=rc*hb*pow(max(dot(bd,v),0.),30.)*.8;
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),.5);
}`;

/** Тень под копией: мягкое пятно на асфальте. iC.xy — половины габаритов */
export const shadeVS =
  VERT +
  STAND +
  PLACE +
  /* glsl */ `
out vec2 vQ,vH2;
void main(){
  vH2=iC.xy;
  vQ=position.xz*(iC.xy+.45);
  gl_Position=stand(spot(vec3(vQ.x,.012,vQ.y)));
}`;
export const shadeFS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
in vec2 vQ,vH2;
void main(){
  vec2 d=abs(vQ)-vH2+.12;
  float k=1.-smoothstep(-.18,.46,length(max(d,0.))+min(max(d.x,d.y),0.));
  outC=vec4(0.,0.,0.,1.-.82*k);
}`;
