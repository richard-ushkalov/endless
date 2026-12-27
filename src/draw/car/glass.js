// Стёкла и колпаки фар. Их кладут поверх готовой картинки: цвет прибавляется, альфа говорит, сколько света прошло.
export const GLASS = /* glsl */ `
// кайма, точки, солнцезащитная полоса, нити обогрева. x — непрозрачность, y — где дворник смахнул воду
vec2 glassTrim(int kind,inout float T){
  float e=vUv.x,w=vUv.y-float(kind)*2.,f=max(fwidth(e),4e-4);
  vec2 o=vec2(0.);
  if(kind==0){
    float t=(e-.004)/.022;
    o.x=smoothstep(.004+f,.004-f,e);
    if(t>0.&&t<1.){
      vec2 g=fract(vec2(vL.x,w+.5*vL.y)/.0085)-.5;
      o.x=max(o.x,mix(smoothstep(.62*(1.-t),.62*(1.-t)-.25,length(g)),.55*(1.-t),sat(f/.0035)));
    }
    T*=1.-.60*smoothstep(.14,.03,e)*smoothstep(uGlassH*.60,uGlassH*.74,w);
    o.x=max(o.x,.92*smoothstep(.006+f,-f,max(abs(vL.x)-.105,abs(w-uGlassH+.115)-.026)));
    for(int i=0;i<2;i++){
      vec3 q=vL-uWipeP[i];
      vec2 r=vec2(q.x,length(q.yz));
      float l=length(r);
      if(l>.10&&l<.62&&atan(r.y,r.x)<1.62)o.y=1.;
    }
  } else if(kind==1){
    float fw=max(fwidth(w),1e-4),y=fract(w/.031)-.5;
    o.x=smoothstep(.004+f,.004-f,e);
    if(e>.028)o.x=max(o.x,.85*ln(y*.031,.0009,fw));
    o.x=max(o.x,ln(e-.029,.0030,f)*step(.40,abs(vL.x)));
  }
  return o;
}
// колпак фары: прозрачный пластик вровень с кузовом
void lampCover(vec3 n,vec3 v,float dist,float on,float led){
  bool rear=vPart==13||vPart==22;
  float br=vL.x>0.?(rear?uBroken.w:uBroken.y):(rear?uBroken.z:uBroken.x);
  vec2 id;
  float sh=br>.5?voro(vec2(vL.x+vL.z*.7,vL.y)*32.,id):1.;
  if(br>.5&&vUv.x>.006+.030*hash2(id+uSeed))discard;
  vec3 r=reflect(-v,n);
  float F=.04+.96*pow(1.-sat(dot(n,v)),5.),mk=0.,T=.95;
  vec3 c=envC(vP,r,.05,vA,vB)*F*1.25,gl;
  vec3 bn=dist<16.?beadN(n,uWet,mk):n;
  if(mk>.5)c=mix(c,envC(vP,reflect(-v,bn),.12,vA,vB)*(.10+.6*pow(1.-sat(dot(bn,v)),3.)),smoothstep(16.,5.,dist)*.85);
  nearby(vP,n,mk>.5?bn:n,v,900.,gl);
  Lit q;
  q.d=vec3(0.);
  q.s=vec3(0.);
  lamps(vP,n,v,.10,on,led,q);
  if(uSpotN>0)spots(vW,mat3(uFr),n,v,.10,q);
  c+=gl*.05+q.s*.04+vec3(.5)*smoothstep(.10,.0,sh)*br*.02;
  c=fog(c,vP,dist,vA,vB);
  float ft=exp(-dist*vB.y);
  outC=vec4(safe(mix(vec3(0.),c,ft)),sat(mix(1.,T,ft)));
}
void glassPass(vec3 n,vec3 v,float dist,bool back){
  float on=vA.z,led=vB.x,dmg=vDmg;
  if(vPart==12||vPart==13||vPart==21||vPart==22){
    if(uBig<.5){
      lampCover(n,v,dist,on,led);
      return;
    }
  }
  vec3 r=reflect(-v,n);
  float F=.04+.96*pow(1.-sat(dot(n,v)),5.);
  vec3 c=envC(vP,r,.05,vA,vB)*F*1.25;
  float T=uBig>.5?.035:mix(.46,mix(.34,.12,step(.45,fract(uSeed*6.1))),step(.02,vL.z)*step(.9,vL.y));
  int kind=uBig>.5?3:int(floor(vUv.y*.5+.005));
  vec2 tr=uBig>.5?vec2(0.):glassTrim(kind,T);
  if(kind==0&&uCrk[0].w>0.){
    vec2 cp=vec2(vL.x,vUv.y);
    float ca=max(length(vec2(dFdx(cp.x),dFdx(cp.y))),length(vec2(dFdy(cp.x),dFdy(cp.y))));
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
    c=mix(c,envC(vP,reflect(-v,nf),.07,vA,vB)*ff*1.25,in_);
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    lamps(vP,nf,v,.5,on,led,q);
    c+=(ambient(n,vA,vB)+q.d*.5+beamE(vW)*.4+shotA(vP)*.4+uFill*20./(dist*dist+14.))*max(lw*.36,wh*.26);
    T*=(1.-.72*lw)*(1.-.75*wh);
  }
  if(uBig>.5&&vL.z<-3.){ // за стеклом кабины темнеет силуэт водителя
    float dr=smoothstep(.17,.11,length(vec2(vL.x+.55,vL.y-2.42)))+smoothstep(.36,.30,abs(vL.x+.55))*step(vL.y,2.28);
    c+=vec3(.010,.013,.015)*(1.-sat(dr))*smoothstep(1.8,2.5,vL.y)
      +vec3(.02,.05,.055)*smoothstep(.5,.0,abs(vL.x+.55))*smoothstep(2.12,2.0,vL.y);
  }
  T*=1.-tr.x;
  float mk=0.;
  vec3 bn=n;
  if(dist<16.&&!back){
    bn=beadN(n,uWet*(1.-.80*tr.y),mk);
    if(mk>.5)c=mix(c,envC(vP,reflect(-v,bn),.12,vA,vB)*(.10+.6*pow(1.-sat(dot(bn,v)),3.)),smoothstep(16.,5.,dist)*.85);
  }
  vec3 gl;
  vec3 nd=nearby(vP,n,mk>.5?bn:n,v,900.,gl);
  c+=gl*.05;
  int pane=kind==0?0:kind==1?1:vPart>=17?vPart-13:vL.x<0.?2:3;
  bool shed=((uPane>>pane)&1)==1;
  if(shed&&kind==0&&vUv.x>.02+.05*hash2(floor(vL.xy*30.)))discard;
  if(shed||(dmg>.12&&kind>0)){ // закалённое стекло осыпается, остаются зубцы у рамы
    vec2 i2;
    float w=voro(vL.zy*17.+vL.x*17.,i2);
    if(kind<3&&(shed?vUv.x>.012+.055*hash2(i2+5.)*hash2(i2+8.):hash2(i2+9.)<smoothstep(.20,.60,dmg)*1.1))discard;
    float w2=voro(vL.zy*47.+vL.x*40.,i2);
    vec2 gq=vL.zy+vL.x;
    float gf=max(length(dFdx(gq)),length(dFdy(gq)));
    float ck=max(mix(smoothstep(.055,.0,w),.20,smoothstep(.008,.035,gf)),
      mix(.7*smoothstep(.07,.0,w2),.26,smoothstep(.002,.009,gf)))*(.72+.56*hash2(i2+3.))*max(smoothstep(.12,.4,dmg),
      shed?.8:0.);
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    lamps(vP,n,v,.5,on,led,q);
    c+=(ambient(n,vA,vB)+q.d*.5+nd*.3+beamE(vW)*.4+shotA(vP)*.4)*(ck*.55+.10*dmg);
    T*=1.-ck*.8-.35*smoothstep(.3,.9,dmg);
  }
  if(back){
    c*=.3;
    T=.55;
  }
  c=fog(c,vP,dist,vA,vB);
  float ft=exp(-dist*vB.y);
  outC=vec4(safe(mix(vec3(0.),c,ft)),sat(mix(1.,T,ft)));
}
`;
