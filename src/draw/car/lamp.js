// Лампы. У вершин HEAD, TAIL и AMBER развёртка говорит, что это: u — от середины секции (0) к краю (1),
// v — код из LAMP и STOP в blender/fit.py. Грузовик и автобус рисуют фонари по-старому, плоской картинкой.
export const LAMP = /* glsl */ `
#define RED vec3(1.,.028,.012)
#define AMB vec3(1.,.34,.03)
// линза фары ярче дороги в сотни тысяч раз. Вблизи даём ей этот запас, вдали бережём кадр от мерцания точек
float glare(){ return mix(5.,1.,smoothstep(14.,120.,length(vV))); }
void headCell(inout Surf m,vec3 v){
  float side=sign(vL.x),br=side>0.?uBroken.y:uBroken.x,u=vUv.x;
  int code=int(vUv.y+.5);
  float ax=max(dot(v,vec3(uFwdX,0.,uFwdZ)),0.),a4=ax*ax*ax*ax,near=pow(ax,24.);
  float low=uBeams.x,high=uBeams.y,live=1.-br;
  m.alb=vec3(.02);
  m.rough=.08;
  m.coat=1.;
  if(code==0){ // линза проектора: горит вся, но слепит только спереди
    m.alb=vec3(.010,.012,.016);
    m.em=uTone*low*live*(smoothstep(1.,.5,u)*(90.*near*glare()+7.*a4+.5)+.9*smoothstep(.7,1.,u)*ax);
  } else if(code==1||code==6||code==5){ // зеркальная чаша с лампой: 1 — дальний, 6 — ближний старого образца, 5 — без лампы
    float on=code==1?high:code==6?max(low,high):0.,rib=.82+.18*cos(vL.x*420.);
    m.alb=vec3(.82,.83,.85)*rib;
    m.metal=1.;
    m.coat=0.;
    m.rough=.09;
    m.em=uTone*live*(on*(1.15-u)*(75.*near*glare()+8.*a4+.7)*rib+low*.12*(1.-u)*(code==5?.4:1.));
  } else if(code==2){ // габаритное кольцо видно со всех сторон
    m.alb=vec3(.5);
    m.em=uTone*uBeams.w*live*(1.4+4.6*ax);
  } else if(code==3){
    m.alb=vec3(.10,.105,.11);
    m.em=vec3(1.,.80,.46)*uBeams.z*live*(22.*a4*ax+.6)*(1.2-u);
  } else{ // задний ход
    m.alb=vec3(.42);
    m.em=vec3(1.,.95,.88)*uRev*(1.-(side>0.?uBroken.w:uBroken.z))*9.*(1.2-u);
  }
}
void tailCell(inout Surf m){
  float br=vL.x>0.?uBroken.w:uBroken.z,run=uLights.x,stop=uLights.y,u=vUv.x;
  int code=int(vUv.y+.5);
  m.alb=vec3(.17,.006,.005);
  m.rough=.16;
  m.coat=1.;
  // габарит — пять-десять свечей, стоп — под сотню: на площадь стекла это в десятки раз ярче дороги под фонарём
  float dusk=mix(1.7,1.,smoothstep(12.,90.,length(vV)));
  if(code==0)m.em=RED*(run*(3.+26.*(1.-u*u))+stop*(20.+90.*(1.-u)))*dusk;
  else if(code==1)m.em=RED*(run*2.5+stop*(26.+150.*(1.-u)*(1.-u)))*dusk;
  else{ // красный пластик вокруг ламп — это и есть катафот
    vec2 g=abs(fract(vec2(vL.x*.5+vL.y*.866,vL.y)*150.)-.5);
    m.alb*=.75+.5*step(.25,min(g.x,g.y));
    m.em=RED*(run*.35+stop*2.2);
    m.retro=.9;
    m.rcol=vec3(1.,.04,.02);
  }
  m.em*=1.-br;
}
void turnCell(inout Surf m){
  float bl=vL.x>0.?uLights.w:uLights.z,br=vL.z<0.?(vL.x>0.?uBroken.y:uBroken.x):(vL.x>0.?uBroken.w:uBroken.z),u=vUv.x;
  float rib=.70+.30*cos(vL.y*310.);
  m.alb=vec3(.46,.135,.012)*rib;
  m.rough=.16;
  m.coat=.9;
  m.em=AMB*(bl*(12.+80.*(1.-u)*(1.-u))*rib+uLights.x*.25)*(1.-br);
}
// вертикальные секции грузовика и автобуса
void bigTail(inout Surf m){
  vec2 u=vUv;
  float bl=vL.x>0.?uLights.w:uLights.z,br=vL.x>0.?uBroken.w:uBroken.z,run=uLights.x,stop=uLights.y;
  float k=u.x*3.,c=floor(k),r=exp(-sq((fract(k)-.5)/.34)-sq((u.y-.5)/.40)),a=c<.5?run*22.:c<1.5?stop*110.:0.;
  m.alb=vec3(.16,.006,.005);
  m.rough=.2;
  m.coat=1.;
  m.retro=.9;
  m.rcol=vec3(1.,.04,.02);
  m.em=RED*r*a+(c>1.5?AMB*r*bl*70.:vec3(0.))+RED*.3*run;
  if(uRev>.5)m.em+=vec3(1.,.95,.88)*9.*exp(-sq((u.x-.5)/.13)-sq((u.y-.16)/.13));
  m.em*=1.-br;
}
void bigHead(inout Surf m,vec3 v){
  float ax=max(dot(v,vec3(uFwdX,0.,uFwdZ)),0.),gl=pow(ax,22.)*75.*glare()+pow(ax,6.)*2.2+.22;
  float br=vL.x>0.?uBroken.y:uBroken.x,bl=vL.x>0.?uLights.w:uLights.z;
  vec2 a=(vUv-vec2(.62,.5))*vec2(3.3,1.55),b=(vUv-vec2(.28,.5))*vec2(3.3,1.55);
  float l=exp(-dot(a,a)*9.)+.75*exp(-dot(b,b)*10.)+.05*exp(-dot(a,a)*1.6);
  m.alb=vec3(.05);
  m.rough=.12;
  m.coat=1.;
  m.em=(uTone*l*gl*max(uBeams.x,uBeams.y)+AMB*bl*9.*smoothstep(.82,.94,vUv.x))*(1.-br);
}
`;
