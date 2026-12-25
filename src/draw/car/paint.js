// Краска: цвет, металлик, надписи, грязь из-под колёс и раны после ударов.
export const PAINT = /* glsl */ `
const vec2 TK=vec2(.357);
// надписи на бортах: такси и ДПС
void livery(inout Surf m){
  float sd=smoothstep(.40,.60,abs(vNl.x)),fw=length(vec2(dFdx(vL.z),dFdy(vL.z))),rt=step(0.,vL.x);
  vec2 q=vec2(mix(vL.z,-vL.z,rt),vL.y),gx=dFdx(q),gy=dFdy(q);
  if(uLiv<1.5){
    float b=smoothstep(.687,.693,q.y)*smoothstep(.809,.803,q.y)*sd;
    vec2 g=fract(vec2(q.x,q.y-.690)/.116)-.5;
    float ck=mix(step(0.,g.x*g.y),.42,sat(fw/.040-.35));
    m.alb=mix(m.alb,mix(vec3(.010),vec3(.58),ck),b);
    vec2 t=vec2((q.x-mix(-.23,.23,rt))/.70+.5,(q.y-.475)/.175),t2=vec2((q.x-mix(.70,-.70,rt))/.70+.5,t.y);
    if(t.y>0.&&t.y<1.){
      float a=0.;
      if(t.x>0.&&t.x<1.)a=textureGrad(tDecal,vec2(t.x*.25,.75+t.y*.0625),gx*TK,gy*TK).a;
      else if(t2.x>0.&&t2.x<1.)a=textureGrad(tDecal,vec2(.25+t2.x*.25,.75+t.y*.0625),gx*TK,gy*TK).a;
      m.alb=mix(m.alb,vec3(.010),a*sd);
    }
  } else{
    float b=smoothstep(.577,.583,q.y)*smoothstep(.843,.837,q.y)*sd;
    m.alb=mix(m.alb,vec3(.008,.055,.24),b);
    m.alb=mix(m.alb,vec3(.008,.055,.24),smoothstep(.552,.556,q.y)*smoothstep(.570,.566,q.y)*sd);
    vec2 t=vec2((q.x-mix(.24,-.24,rt))/1.60+.5,(q.y-.605)/.20);
    if(t.x>0.&&t.x<1.&&t.y>0.&&t.y<1.)m.alb=mix(m.alb,vec3(.72),
      textureGrad(tDecal,vec2(t.x*.5,.8125+t.y*.0625),gx*vec2(.3125),gy*vec2(.3125)).a*sd);
  }
}
// грязь: снизу, веером за колёсами и на корме, куда её затягивает вихрь
float muck(vec4 nz,vec4 nf){
  float low=smoothstep(.95,.25,vL.y+.25*(nz.g-.5)),fan=0.;
  for(int i=0;i<2;i++){
    float a=i==0?uAx.x:uAx.y,d=vL.z-a-.30;
    fan=max(fan,smoothstep(.75,.0,d)*step(0.,d)*smoothstep(.95,.35,vL.y+d*.35));
  }
  float d=uDirt*(low*.75+.25*nz.g+.55*fan*step(.3,abs(vNl.x)));
  d+=.45*uDirt*smoothstep(uHalfL-.5,uHalfL,vL.z)*(vL.y<1.3?1.:.4);
  return sat(d*(.55+.9*nf.g));
}
// мятый лист: плоские грани, острые складки, краска лопается по сгибам
void wounds(inout Surf m,float dmg,vec4 nz,vec4 nf){
  float sc=smoothstep(1.06-dmg*.62,1.16-dmg*.48,nf.b*.6+nz.r*.55)*.85;
  float l=smoothstep(.62,.9,texture(tNoise,vec2(vL.z*.35,vL.y*7.+vL.x*5.)).b)*smoothstep(.08,.45,dmg);
  sc=max(sc,l*.9);
  m.alb=mix(m.alb,mix(vec3(.115,.115,.118),vec3(.05,.045,.04),smoothstep(.5,.7,nz.g)),sc);
  m.coat*=1.-sc*.6;
  m.metal=mix(m.metal,.5,sc);
  m.rough=mix(m.rough,.48,sc);
  vec2 i1,i2,cq=vL.zy+vL.x;
  float ft=length(fwidth(cq)),w1=voro(cq*6.5,i1),k1=smoothstep(.03,.40,dmg);
  vec3 f1=vec3(hash2(i1),hash2(i1+7.),hash2(i1+13.))-.5,cn=f1*.34*k1;
  float cr=smoothstep(.055,.0,w1)*k1;
  if(ft<.03){
    float w2=voro(cq*17.+f1.xy*3.,i2),k2=smoothstep(.12,.60,dmg)*smoothstep(.03,.010,ft);
    cn+=(vec3(hash2(i2),hash2(i2+7.),hash2(i2+13.))-.5)*.24*k2;
    cr=max(cr,smoothstep(.09,.0,w2)*k2*.5);
  }
  m.n=normalize(m.n+cn+(vec3(nf.r,nz.r,nf.g)-.5)*dmg*.40);
  float fk=cr*smoothstep(.55,.85,nf.b*.7+nz.b*.5);
  m.alb=mix(m.alb,vec3(.15,.148,.142),fk*.8);
  m.coat*=1.-fk*.8;
  m.ao*=1.-.35*cr*(1.-fk);
}
void paint(inout Surf m,float dmg,vec4 nz,vec4 nf){
  m.alb=vMat==0?uColor:uColor2;
  m.rough=.40;
  m.coat=1.;
  m.metal=.25;
  if(vMat==16){
    m.coat=0.;
    m.rough=.52;
    m.metal=0.;
    if(vPart==2){
      vec4 t=texture(tDecal,vec2(1.-vUv.x,vUv.y)*vec2(1.,.125)+vec2(0.,uLivery*.125));
      m.alb=mix(m.alb,t.rgb*t.rgb,t.a);
    }
  }
  if(uLiv>.5&&vMat==0)livery(m);
  if(uFuel.z>0.&&vMat==0&&vL.x>.5){ // лючок бака
    float f=max(max(fwidth(vL.z),fwidth(vL.y)),3e-4);
    vec2 q=abs(vL.zy-uFuel.xy)-vec2(uFuel.z-.024);
    float g=ln(length(max(q,0.))+min(max(q.x,q.y),0.)-.024,.0020,f);
    m.alb=mix(m.alb,vec3(.006),g*.92);
    m.coat*=1.-g*.9;
  }
  float d=muck(nz,nf);
  m.alb=mix(m.alb,vec3(.052,.047,.041),d*.85);
  m.coat*=1.-d*.80;
  m.rough=mix(m.rough,.75,d);
  if(dmg>.03)wounds(m,dmg,nz,nf);
}
// вода бежит по кузову: вниз на стоянке, назад на ходу
vec3 rills(){
  bool top=abs(vNl.y)>.6;
  vec2 q=top?vec2(vL.x*5.,vL.z*.45-uFlow.y):vec2(vL.z*4.6-uFlow.y*.35,vL.y*.4+uFlow.x+vL.z*.12);
  float a=texture(tNoise,q).r,b=texture(tNoise,q+vec2(.012,0.)).r;
  return (top?vec3(1.,0.,0.):vec3(0.,0.,1.))*(a-b)*3.*smoothstep(.60,.78,a)*uWet;
}
`;
