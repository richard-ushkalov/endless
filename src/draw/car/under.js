// Днище и подкапотная изнанка: рельеф рисует шейдер, видно его, когда машина лежит на боку или на крыше.
export const UNDER = /* glsl */ `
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
`;
