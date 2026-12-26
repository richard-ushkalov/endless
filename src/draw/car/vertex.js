// Вершины машины: колёса, открытые панели, дворники и мятый металл.
import { VERT, STAND } from '../glsl.js';
import { CRUSH } from '../crushtex.js';

export const VS =
  VERT +
  STAND +
  CRUSH +
  /* glsl */ `
in vec4 ids;
uniform float uHalfL,uWheelR,uTrack,uAx5,uBuckle;
uniform vec4 uAx;
uniform int uHide;
uniform vec4 uWh[4];
uniform vec2 uWo[4]; // колесо: ход, поворот, развал, вращение; сдвиг после удара
uniform mat4 uPan[8];
uniform mat4 uFr; // из координат дороги в пространство: кузов жёсткий, с дорогой не гнётся
uniform int uOpen; // двери 0–3, капот 4, крышка 5, бамперы 6 и 7: как деталь стоит относительно кузова
uniform vec4 uWipe; // угол дворников и ось их вращения
uniform vec3 uWipeP[2];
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
void turn(inout vec2 a,float w){
  float c=cos(w),s=sin(w);
  a=vec2(a.x*c-a.y*s,a.x*s+a.y*c);
}
vec3 about(vec3 v,vec3 k,float a){
  float c=cos(a);
  return v*c+cross(k,v)*sin(a)+k*dot(k,v)*(1.-c);
}
// какой оси принадлежит точка: у тягача их пять
float axle(float z){
  float q=uAx.x;
  if(abs(z-uAx.y)<abs(z-q))q=uAx.y;
  if(abs(z-uAx.z)<abs(z-q))q=uAx.z;
  if(abs(z-uAx.w)<abs(z-q))q=uAx.w;
  if(abs(z-uAx5)<abs(z-q))q=uAx5;
  return q;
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
  bool wheel=part>=7&&part<=10,cal=part>=26&&part<=29;
  if(wheel||cal){ // колесо крутится, поворачивает и ходит вверх-вниз отдельно от кузова; суппорт только поворачивает
    int k=part-(wheel?7:26);
    vec4 w=uWh[k];
    float z=axle(p.z),sd=(k&1)==0?-1.:1.,cx=sd*uTrack;
    vec3 d=vec3(p.x-cx,p.y-uWheelR,p.z-z);
    if(wheel){
      turn(d.yz,w.w);
      turn(n.yz,w.w);
    }
    turn(d.xy,-w.z*sd);
    turn(n.xy,-w.z*sd);
    turn(d.xz,w.y);
    turn(n.xz,w.y);
    p=d+vec3(cx+uWo[k].x,uWheelR+w.x,z+uWo[k].y);
  } else{
    if(part==23||part==24){ // щётка идёт по стеклу и на середине дуги чуть приподнята: стекло выпуклое
      vec3 c=uWipeP[part-23];
      p=c+about(p-c,uWipe.yzw,uWipe.x)+uWipe.yzw*.010*sin(min(uWipe.x,1.57)*2.);
      n=about(n,uWipe.yzw,uWipe.x);
    }
    if(uCrush>.5&&part!=14){
      float s;
      if(part==15){
        vec4 c=crushAt(vec3(0.,.55,uAx.x));
        p+=c.xyz*.8+crushAt(p).xyz*.2;
        s=c.w*.5;
      } else{
        wreck(p,n,part,part==11||part==16||(ids.w>.5&&part==0)?.35:1.,s);
        if(uHalfL<3.2&&s>.02&&part!=11)p=hug(p);
      }
      vDmg=s;
    }
    int k=part>=17&&part<=20?part-17:part==5||part==6?part-5:part>=1&&part<=4?part+3:-1;
    if(part==1&&uBuckle>0.){ // капот складывается домиком
      float t=clamp((uAx.x+.95-vL.z)/1.75,0.,1.),h=1.-abs(2.*t-1.);
      p.y+=uBuckle*.26*h*h*(3.-2.*h);
      n=normalize(n+vec3(0.,0.,(t<.5?1.:-1.)*uBuckle*.55*step(.02,h)));
    }
    if(k>=0&&((uOpen>>k)&1)==1){
      p=(uPan[k]*vec4(p,1.)).xyz;
      n=mat3(uPan[k])*n;
    }
  }
  vec4 w=modelMatrix*vec4(p,1.);
  vP=w.xyz;
  vN=mat3(modelMatrix)*n;
  vA=tubed(w.xyz,rd(-w.z,3));
  vB=rd(-w.z,4);
  {
    // начало координат uFr — место на дороге под машиной, дальше по его осям
    vec3 R=uFr[0].xyz,U=uFr[1].xyz;
    gl_Position=standIn(vec3(w.xy,0.),uFr[3].xyz+uFr[2].xyz*w.z,R,U);
  }
  if(((uHide>>part)&1)==1)gl_Position=vec4(2.,2.,2.,0.);
}`;
