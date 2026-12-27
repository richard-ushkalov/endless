// Что общего у кузова и стёкол: входы шейдера, поверхность, битое стекло и чужие фары рядом.
export const COMMON = /* glsl */ `
in vec3 vP,vN,vL,vNl;
in vec2 vUv;
in float vAo,vDmg;
flat in int vMat,vPart;
in vec4 vA,vB;
uniform vec3 uColor,uColor2,uTone;
uniform vec4 uLights,uBroken,uBeams,uWipe;
uniform vec3 uWipeP[2];
uniform vec2 uEmb,uFlow;
uniform vec3 uFuel;
uniform float uPlateY,uTailX,uTailY,uBadge;
uniform float uSpeed,uDirt,uSpinV,uSeed,uPlate,uLivery,uLiv,uHero,uFwdX,uFwdZ,uHalfL,uBig,uGlassH,uHot;
uniform vec4 uAx;
uniform mat4 uFr;
uniform sampler2D tDecal,tMirL,tMirR;
uniform vec2 uShiver;
uniform vec4 uCrk[3];
uniform vec3 uNearB; // чьи фары достают до этой машины: номера в общем списке, −1 — ничьи
uniform vec4 uNearP[2]; // чужие красные фонари рядом: место и сила
uniform vec4 uNearD[2]; // куда светят (x, z), полуширина пары
uniform int uPane,uNearN;
uniform float uRev;
uniform samplerCube tCube;
uniform float uCube;
// что отражает лак и стекло: на проспекте — снимок улицы, в остальных местах, в зеркалах и вдали — формула env()
vec3 envC(vec3 p,vec3 r,float rough,vec4 A,vec4 B){
  vec3 w=mat3(uFr)*r;
  float k=uCheap>.5?0.:uCube*smoothstep(45.,18.,length(vV))*smoothstep(-.45,-.10,w.y);
  if(k<.004)return env(p,r,rough,A,B);
  vec3 c=textureLod(tCube,w,log2(1.+rough*rough*200.)).rgb;
  return k>.996?c:mix(env(p,r,rough,A,B),c,k);
}
struct Surf{
  vec3 alb;
  vec3 em;
  vec3 rcol;
  vec3 n;
  float rough;
  float metal;
  float coat;
  float ao;
  float inn;
  float retro;
};
// линия полушириной h, честно бледнеет вдали
float ln(float d,float h,float f){ return smoothstep(h+f,max(h-f,0.),abs(d))*min(1.,2.*h/f); }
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
vec3 bump(vec3 n,float h){
  vec3 X=dFdx(vP),Y=dFdy(vP),R1=cross(Y,n),R2=cross(n,X);
  float D=dot(X,R1);
  return normalize(abs(D)*n-sign(D)*(dFdx(h)*R1+dFdy(h)*R2));
}
/* Свет соседних машин. Возвращает рассеянный свет, gl — блики: на мокром лаке пара фар видна двумя точками.
   k — резкость блика */
vec3 nearby(vec3 p,vec3 n,vec3 nb,vec3 v,float k,out vec3 gl){
  vec3 d=vec3(0.),r=reflect(-v,nb),e;
  gl=vec3(0.);
  mat3 F=mat3(uFr);
  for(int j=0;j<3;j++){
    int i=int(uNearB[j]);
    if(i<0)break;
    float I=beamI(i,vW+F*n*.08,.14,e);
    if(I<1e-5)continue;
    vec3 q=-e*F,u=normalize(q),E=uBmC[i]*(I*LAMP),side=vec3(-uBmD[i].y,0.,uBmD[i].x)*F*uBmK[i].x;
    d+=E*max(dot(n,u)*.95+.05,0.);
    for(int s=0;s<2;s++){
      float a=max(1.-dot(r,normalize(s==0?q+side:q-side)),0.);
      gl+=E*(exp(-a*k*9.)*3.2+.10*exp(-a*k*.6)+.03*exp(-a*k*.05)); // лак зеркален: лампа в нём — точка, вокруг неё слабый ореол грязи
    }
  }
  for(int i=0;i<2;i++){
    if(i>=uNearN)break;
    vec4 P=uNearP[i],D=uNearD[i];
    vec3 q=P.xyz-p;
    float d2=dot(q,q);
    vec3 u=q*inversesqrt(d2),E=vec3(1.,.030,.012)*(P.w*smoothstep(-.1,.6,-dot(u.xz,D.xy))/(d2+3.)),side=vec3(-D.y,0.,D.x)*D.z;
    d+=E*max(dot(n,u)*.9+.1,0.);
    for(int s=0;s<2;s++){
      float a=max(1.-dot(r,normalize(s==0?q+side:q-side)),0.);
      gl+=E*(exp(-a*k*9.)*3.2+.10*exp(-a*k*.6)+.03*exp(-a*k*.05));
    }
  }
  return d;
}
`;
