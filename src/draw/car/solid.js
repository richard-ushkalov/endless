// Непрозрачные поверхности машины: вид поверхности выбирается по номеру материала вершины, свет один на всех.
export const SOLID = /* glsl */ `
void surface(inout Surf m,vec3 v,float dist,vec4 nz,vec4 nf){
  float dmg=vDmg;
  if(vMat==0||vMat==16)paint(m,dmg,nz,nf);
  else if(vMat==2){
    m.alb=vec3(.018);
    m.rough=.55;
    m.coat=.12;
    if(vUv.x>6.){ // сота в проёмах бампера
      vec2 h=vec2(vUv.x*30.,vUv.y*30.);
      h.x+=.5*step(.5,fract(h.y*.5));
      vec2 g=abs(fract(h)-.5);
      float far=smoothstep(14.,5.,dist),bar=smoothstep(.30,.38,max(g.x,g.y));
      m.alb=mix(vec3(.0035),vec3(.030),mix(.45,bar,far));
      m.coat=mix(.02,.55,bar)*far;
      m.rough=mix(.9,.3,bar);
      m.ao*=mix(.45,1.,bar);
    }
  } else if(vMat==3){
    m.alb=vec3(.62,.63,.65);
    m.rough=.14;
    m.metal=1.;
    if(vPart==5||vPart==6)m.rough=.05;
  } else if(vMat==4){
    if(uBig>.5)bigHead(m,v);
    else headCell(m,v);
  } else if(vMat==5){
    if(uBig>.5)bigTail(m);
    else tailCell(m);
  } else if(vMat==6){
    if(uBig>.5){
      m.alb=vec3(.30,.09,.01);
      m.coat=.6;
      m.em=vec3(1.,.36,.04)*7.*uLights.x;
    } else turnCell(m);
  } else if(vMat==7){
    if(vPart==11){
      vec4 t=texture(tDecal,vec2(vUv.x*.5,vUv.y*.0625+.9375-.0625*step(.5,uSeed)));
      m.em=vec3(1.,.50,.06)*t.r*3.4;
      m.alb=vec3(.01);
    } else{
      float pi_=floor(uPlate);
      vec2 q=vec2(mod(pi_,4.),floor(pi_/4.));
      vec4 t=texture(tDecal,(vUv+q)*vec2(.125,.03125)+vec2(.5,.75));
      m.alb=t.rgb*.72;
      m.rough=.4;
      m.retro=5.;
      m.rcol=t.rgb;
      if(vL.z>0.)m.em=t.rgb*vec3(1.,.93,.80)*.050*(.55+.9*smoothstep(.0,1.,vUv.y))*uLights.x;
    }
  } else if(vMat==8){ // шина: блестит мокрый протектор, боковина матовая
    float w=smoothstep(.3,.9,abs(vNl.x));
    m.alb=mix(vec3(.013),vec3(.019,.018,.017),w);
    m.rough=mix(.42,.72,w);
    m.coat=.10*uWet*(1.-w);
    m.alb=mix(m.alb,vec3(.040,.036,.031),uDirt*.35*w);
  } else if(vMat==9){
    m.alb=vec3(.31,.315,.325);
    m.rough=.28;
    m.metal=.9;
    m.alb*=mix(1.,.34,sat(uSpinV));
    m.alb=mix(m.alb,vec3(.05,.045,.04),uDirt*.5);
  } else if(vMat==10){
    m.alb=vec3(.026);
    m.rough=.85;
  } else if(vMat==11){
    m.alb=vec3(.0085);
    m.rough=.9;
    if(abs(vNl.y)>.5&&vL.y<.5&&uBig<.5){
      float mt,rs,h=under(vL.xz,mt,rs),dr=.5+nz.g;
      m.n=bump(m.n,h);
      m.alb=mix(vec3(.020,.018,.016)*dr,mix(vec3(.24,.23,.22),vec3(.085,.045,.026),sat(rs*1.2*nf.g+rs*.25)),mt);
      m.metal=mt*(1.-rs*.6);
      m.rough=mix(.70,.42,mt);
      m.ao=mix(.55,1.,sat(h*22.+.5));
    }
  } else if(vMat==12){
    if(vPart>=26){ // красный суппорт — краска, а не катафот
      m.alb=vec3(.42,.012,.010);
      m.rough=.35;
      m.coat=.5;
    } else{
      bool w=vUv.x>.5;
      m.rcol=w?vec3(1.,.95,.80):vec3(1.,.035,.02);
      m.alb=m.rcol*.32;
      m.retro=9.;
      m.rough=.3;
    }
  } else if(vMat==13){ // тормозной диск: на долгом торможении краснеет
    m.alb=vec3(.20);
    m.rough=.4;
    m.metal=.9;
    m.em=vec3(1.,.16,.02)*uHot*uHot*3.;
  } else if(vMat==14){
    m.alb=vec3(.130,.082,.062)*(.7+.6*nz.g);
    m.rough=.6;
  } else if(vMat==15){
    m.alb=vec3(.10,.004,.004);
    m.em=vec3(1.,.035,.015)*uLights.y*110.;
    m.coat=.5;
  } else if(vMat==18){ // ткань подушки в складках
    bool dr=vL.x<0.;
    vec2 q=(vL.xy-(dr?vec2(-.370,.770):vec2(.365,.860)))/(dr?vec2(.275,.228):vec2(.306,.176));
    float R=length(q),a=atan(q.y,q.x);
    vec4 w1=textureLod(tNoise,vL.xy*1.3+vL.z*.7,3.5),w2=textureLod(tNoise,vL.yx*2.6+vL.z*1.3,2.5);
    float c1=.5+.5*sin(a*6.+w1.g*3.2+R*1.1),c2=.5+.5*sin(a*13.+w1.b*4.-R*1.7),cr=c1*c1*.65+c2*.35,
      sw=smoothstep(.10,.80,R),seam=smoothstep(.026,.0,abs(R-.83));
    m.n=bump(m.n,cr*.034*sw+w2.g*.022-seam*.004);
    m.alb=vec3(.40,.40,.385)*(.94+.10*w2.g)*(1.-.28*seam)*mix(1.,.80+.26*cr,sw);
    m.inn=mix(.05,.95,smoothstep(vL.z<-.3?.90:.86,1.10,vL.y+.03*w1.r))*mix(1.,.62,smoothstep(.70,1.0,R));
    m.ao*=m.inn;
    m.rough=.95;
  } else if(vMat==17){ // освещённые окна автобуса: запотевшие, силуэты плывут, видны потёки
    vec3 fw=vec3(uFwdX,0.,uFwdZ),rt=vec3(-uFwdZ,0.,uFwdX),d=-v,q=busInside(vL,normalize(vec3(dot(d,rt),d.y,-dot(d,fw))));
    float F=.05+.95*pow(1.-sat(dot(m.n,v)),5.),gy=sat((vL.y-1.30)/1.35);
    vec4 g1=texture(tNoise,vL.zy*vec2(.16,.30)+vL.x*.2+uSeed*5.),g2=texture(tNoise,vL.zy*vec2(1.9,.55)+uSeed*3.);
    float cd=smoothstep(.30,.95,g1.g*.95+.55*(1.-gy)*(1.-gy)+.10*g2.b-.05);
    cd*=1.-.55*smoothstep(.66,.90,g2.r)*step(.25,cd);
    vec3 wm=mix(vec3(1.,.86,.62),vec3(.80,.93,1.),step(.5,uSeed));
    q=mix(q,wm*(.10+.13*gy),cd*.82);
    m.em=q*(1.-F)*.85+envC(vP,reflect(-v,m.n),.05,vA,vB)*F;
    m.alb=vec3(0.);
    m.rough=1.;
  }
}
// под капотом свои краски: чугун, пластик, патрубки
void engine(inout Surf m,vec4 nz){
  float gr=.55+.9*nz.g;
  m.em=vec3(0.);
  m.coat=0.;
  m.metal=0.;
  if(vMat==2){
    m.alb=vec3(.020,.020,.021)*gr;
    m.rough=.52;
  } else if(vMat==0){
    m.alb=uColor*.55*gr+.004;
    m.rough=.55;
  } else if(vMat==9){
    m.alb=vec3(.17,.17,.165)*gr;
    m.rough=.50;
    m.metal=.85;
  } else if(vMat==11){
    m.alb=vec3(.055,.056,.058)*gr*(.6+.4*step(.5,fract(vL.y*70.)));
    m.rough=.6;
    m.metal=.5;
  } else if(vMat==6){
    m.alb=vec3(.30,.02,.015);
    m.rough=.5;
  } else if(vMat==16){
    m.alb=vec3(.20,.195,.17)*gr;
    m.rough=.45;
  } else if(vMat==10){
    m.alb=vec3(.022);
    m.rough=.9;
  } else{
    m.alb=vec3(.105);
    m.rough=.38;
    m.metal=.9;
  }
}
// эмблема и шильдики: выдуманная марка, у каждой модели свои буквы
void badges(inout Surf m,float dist){
  if(abs(vL.z)>uHalfL-.42&&vPart!=11&&vPart!=15){
    float ey=vL.z<0.?uEmb.x:uEmb.y,er=length(vec2(vL.x,vL.y-ey));
    if(er<.052){
      float ring=smoothstep(.052,.047,er)*smoothstep(.034,.039,er)
        +smoothstep(.017,.013,abs(vL.x*.8+(vL.y-ey)*.6))*step(er,.036);
      m.alb=mix(vec3(.02),vec3(.66),ring);
      m.metal=ring;
      m.rough=.14;
      m.coat=.6;
      m.em=vec3(0.);
    }
  }
  vec2 dx=dFdx(vL.xy)*vec2(.658),dy=dFdy(vL.xy)*vec2(.658);
  if(uBadge>0.&&vNl.z>.45&&vL.z>uHalfL-.62&&vMat==0&&vPart!=15&&dist<45.){
    float sx=vL.x<0.?-1.:1.,k=uBadge-1.;
    vec2 q=vec2((vL.x-sx*(uTailX-.32))/.19+.5,(vL.y-uTailY-.055)/.0475+.5);
    if(q.x>0.&&q.x<1.&&q.y>0.&&q.y<1.){
      vec2 o=vec2(mod(k,4.),floor(k/4.)+(sx>0.?2.:0.));
      float a=textureGrad(tDecal,vec2(.5+(o.x+q.x)*.125,1.-(o.y+1.-q.y)*.03125),dx,dy).a;
      m.alb=mix(m.alb,vec3(.62,.63,.65),a);
      m.metal=mix(m.metal,1.,a);
      m.rough=mix(m.rough,.16,a);
      m.coat*=1.-a;
    }
  }
}
void solidPass(vec3 n,vec3 v,float dist,bool back){
  if(vMat==1)discard;
  float on=vA.z,led=vB.x;
  if(uHero>.5&&vMat==3&&(vPart==5||vPart==6)&&vDmg<.35&&vNl.z>.6){ // в своих зеркалах настоящее отражение
    vec2 mu=vec2(vPart==5?vUv.x:1.-vUv.x,vUv.y)+uShiver,e=abs(vUv-.5)*2.;
    vec3 q=vPart==5?texture(tMirL,mu).rgb:texture(tMirR,mu).rgb;
    float rim=smoothstep(.70,1.,max(e.x,e.y))*(.4+.8*texture(tNoise,vUv*.7).g);
    q=mix(q,vec3(dot(q,vec3(.3)))*.6+.0006,rim*.55); // по краям присохшая грязь
    outC=vec4(safe(q*.82),.5+uSpeed/200.);
    return;
  }
  // шум ложится на панель спереди, сбоку или сверху — смотря куда она повёрнута, иначе на бамперах он тянется полосами
  vec3 an=abs(vNl),gx=dFdx(vL),gy=dFdy(vL);
  bool end=an.z>.72,top=!end&&an.y>.72;
  vec2 pj=end?vL.xy:top?vL.zx:vL.zy,px=end?gx.xy:top?gx.zx:gx.zy,py=end?gy.xy:top?gy.zx:gy.zy;
  vec4 nz=textureGrad(tNoise,pj*.55+uSeed*3.1,px*.55,py*.55),nf=textureGrad(tNoise,pj*3.3+.37,px*3.3,py*3.3);
  Surf m;
  m.alb=vec3(.04);
  m.em=vec3(0.);
  m.rcol=vec3(1.);
  m.n=n;
  m.rough=.6;
  m.metal=0.;
  m.coat=0.;
  m.ao=vAo;
  m.inn=1.;
  m.retro=0.;
  surface(m,v,dist,nz,nf);
  if(uBig>.5&&vMat==0&&vL.z>uHalfL-.35){ // створки ворот прицепа и петли
    float w=fwidth(vL.x),gp=smoothstep(.007+w,.004,abs(vL.x))*step(vL.y,2.3);
    float hg=step(.80,abs(vL.x))*step(abs(vL.x),.92)*step(abs(fract((vL.y-.86)/.62)-.5),.045);
    m.alb=mix(m.alb,vec3(.012),max(gp,hg*.85));
    m.coat*=1.-max(gp,hg);
  }
  if(vPart==15)engine(m,nz);
  else if(uBig<.5)badges(m,dist);
  if(back){
    m.alb=vec3(.010);
    m.coat=0.;
    m.metal=0.;
    m.em=vec3(0.);
    m.retro=0.;
    m.ao*=.5;
    m.rough=.9;
  }
  n=m.n;
  // мокрый лак чуть рябит. Сами капли на своей машине живут отдельно, в src/water
  vec3 nb=m.coat>.3&&!back?normalize(n+(nz.rgb-.5)*.012*uWet):n;
#ifdef BACK
  vec3 r0=reflect(-v,nb);
  float foot=max(length(dFdx(r0)),length(dFdy(r0)));
#endif
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,nb,v,max(m.rough,.12),on,led,L);
  if(uSpotN>0)spots(vW,mat3(uFr),nb,v,max(m.rough,.12),L);
  float aoL=mix(.35,1.,m.ao);
  vec3 E=L.d*aoL+ambient(n,vA,vB)*PI*.55*m.ao;
  vec3 hb=beamE(vW),bd=normalize(vH),sd=normalize(uShot.xyz-vP),sa=shotA(vP),gl;
  E+=nearby(vP,n,nb,v,mix(60.,1500.,m.coat),gl)*mix(.4,1.,m.ao);
  E+=sa*max(dot(n,sd)*.92+.08,0.)*mix(.4,1.,m.ao);
  E*=m.inn;
  bool own=uHero<.5||uFill>0.;
  if(own)E+=hb*max(dot(n,bd),0.);
  if(uFill>0.)E+=uFill*vec3(1.,.96,.88)*max(dot(n,v)*.85+.15,0.)*62./(dist*dist+14.);
  if(uBig<.5&&vL.z>uHalfL-.75&&!back){ // подсветка номера и отсвет своих фонарей на корме
    vec2 pd=vec2(max(abs(vL.x)-.24,0.),vL.y-uPlateY);
    float tx=abs(abs(vL.x)-uTailX);
    E+=vec3(1.,.93,.80)*.085*uLights.x*exp(-dot(pd,pd)*42.)*sat(n.z*1.2);
    E+=vec3(1.,.035,.02)*(.10*uLights.x+.75*uLights.y)*exp(-tx*tx*16.-sq(vL.y-uTailY)*15.)*sat(n.z*.9+.25);
  }
  vec3 c=m.alb*(1.-m.metal*.7)*E/PI,sp=mix(vec3(.04),m.alb,m.metal),r=reflect(-v,nb);
  c+=L.s*sp*aoL*.9;
  if(vMat==0&&m.coat>.5&&dist<9.){ // блёстки металлика под фонарём
    vec2 id=floor((abs(vNl.y)>.6?vL.xz:vL.zy+vL.x)*950.);
    c+=L.s*uColor*step(.93,hash2(id))*3.*smoothstep(9.,3.,dist);
  }
  float fr=pow(1.-sat(dot(n,v)),5.);
  float seen=0.;
  if(m.coat>0.){
    vec3 e=envC(vP,r,.07+.05*(1.-m.coat),vA,vB);
#ifdef BACK
    vec4 b=behold(r,foot);
    e=mix(e,b.rgb+envLamps(vP,r,.07,on,led),b.a);
    seen=b.a;
#endif
    c+=e*(.045+.75*fr)*m.coat*mix(.25,1.,m.ao);
  }
  if(m.metal>.4)c+=envC(vP,r,m.rough,vA,vB)*m.alb*m.metal*m.ao;
  else if(m.coat<=0.)c+=envC(vP,r,max(m.rough,.4),vA,vB)*(.02+.18*fr)*m.ao;
  // блики чужих и своих фар на лаке
  float shine=max(m.coat,m.metal*.8);
  c+=gl*(.045+.55*fr)*shine*(1.-seen); // на своём лаке лампы соседей уже есть в отражении улицы
  if(m.coat>.02&&own){
    float bh=max(dot(nb,normalize(bd+v)),0.);
    c+=(hb+uFill*vec3(1.,.96,.88)*30./(dist*dist+14.))*m.coat*(.24*pow(bh,520.)+.03*pow(bh,40.)); // иначе вся корма впереди идущей белеет, и стопов не видно
  }
  if(uShot.w>.001&&m.coat>.02){
    float bh=max(dot(nb,normalize(sd+v)),0.);
    c+=sa*m.coat*(.34*pow(bh,190.)+.05*pow(bh,24.));
  }
  if(m.retro>0.&&own)c+=m.rcol*hb*m.retro*retroK(bd,v)*.5;
  if(m.retro>0.&&uShot.w>.001)c+=m.rcol*sa*m.retro*pow(max(dot(sd,v),0.),30.)*.35;
  c=fog(c+m.em,vP,dist,vA,vB);
  outC=vec4(safe(max(c,vec3(0.))),.5+uSpeed/200.);
}
`;
