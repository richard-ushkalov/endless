// Шейдер домов проспекта: кирпич, камень, стекло. За каждым окном и витриной — настоящая комната: луч взгляда
// пересекается с её стенами, поэтому при движении она поворачивается, как живая.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';

export const facadeVS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iA,iB;
uniform float uBase;
out vec3 vP,vN,vL,vSz;
out vec4 vA,vB;
flat out vec2 vR;
void main(){
  vec3 p=position*iB.xyz+vec3(iA.x,iA.y,-(iA.z-uBase));
  vL=(position+vec3(.5,0.,.5))*iB.xyz;
  vSz=iB.xyz;
  vP=p;
  vN=normal;
  vR=vec2(iA.w,iB.w);
  vA=rd(-p.z,3);
  vA.w=0.;
  vB=rd(-p.z,4);
  gl_Position=stand(p);
}`;

export const facadeFS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vL,vSz;
in vec4 vA,vB;
flat in vec2 vR; // вид: 0–3 дом с витринами, 10–13 то же без витрин, 20 камень, 21 крыша; случайное число дома
float box(vec2 f,vec4 r,vec2 s){
  vec2 a=smoothstep(r.xy-s,r.xy+s,f)*smoothstep(r.zw+s,r.zw-s,f);
  return a.x*a.y;
}
// луч внутри комнаты размером s: o — откуда, e — куда; вернёт точку на дальней стене и её нормаль
vec3 room(vec3 o,vec3 e,vec3 s,out vec3 nr){
  vec3 q=vec3(abs(e.x)<1e-4?1e-4:e.x,abs(e.y)<1e-4?1e-4:e.y,max(e.z,1e-3)),t=(step(0.,q)*s-o)/q;
  float k=min(t.x,min(t.y,t.z));
  nr=k==t.z?vec3(0.,0.,1.):k==t.x?vec3(sign(q.x),0.,0.):vec3(0.,sign(q.y),0.);
  return o+q*k;
}
// витрина: o — место на стекле, id — номер, c — цвет света, kind — что внутри
vec3 shopIn(vec3 o,vec3 e,float id,vec3 c,float kind){
  vec3 s=vec3(7.5,3.7,6.5),nr,p=room(o,e,s,nr);
  float lm=.55+.45*exp(-sq((p.z-2.6)/3.2));
  vec3 w;
  if(nr.y>.5){
    vec2 q=vec2(p.x/2.5,p.z/2.2),f=abs(fract(q)-.5);
    w=vec3(.34)+vec3(3.2)*smoothstep(.36,.30,f.x)*smoothstep(.12,.08,f.y); // светильники на потолке
  } else if(nr.y<-.5)w=vec3(.16)*(.7+.3*step(.5,fract((floor(p.x*2.)+floor(p.z*2.))*.5)));
  else{
    vec2 u=vec2(nr.x!=0.?p.z:p.x,p.y);
    if(kind>.5&&kind<1.5){ // полки: пачки разной ширины и цвета, над ними полоса ценников
      float row=floor(u.y/.42),sy=fract(u.y/.42),wd=.13+.10*hash1(row+id);
      vec2 gi=vec2(floor(u.x/wd),row);
      float h=hash2(gi+id*13.+(nr.x!=0.?7.:0.)),h2=hash2(gi+id*3.+5.),gx=fract(u.x/wd);
      vec3 pal=mix(vec3(.62,.57,.50),.5+.5*cos(6.283*(floor(hash2(vec2(floor(gi.x*.25),row+id))*9.)/9.+vec3(0.,.33,.67))),.42)
        *(.25+.75*h2);
      w=mix(vec3(.05),pal*.8,step(sy,.52+.36*h)*step(.07,gx)*step(gx,.95));
      w=mix(w,vec3(.62),step(.93,sy));
      w=u.y<2.52?w:vec3(.40);
    } else if(kind>1.5&&kind<2.5){ // барабаны стиральных машин
      vec2 q=vec2(fract(u.x/.95)-.5,(u.y-.75)/.95);
      float r=length(q);
      w=mix(vec3(.55),mix(vec3(.05,.07,.09),vec3(.35),step(r,.34)*.4),step(r,.38))*step(u.y,1.5)+vec3(.45)*step(1.5,u.y);
    } else{ // стена: панель внизу, рамы с картинами или бутылки на свету
      float bar=step(2.5,kind);
      w=mix(vec3(.46,.41,.35),vec3(.13),bar);
      w=mix(w,vec3(.17,.095,.05)*(.8+.4*step(.5,fract(u.x*3.3))),step(u.y,1.08));
      vec2 g=vec2(fract(u.x/2.1)-.5,u.y-1.78);
      float ph=hash1(floor(u.x/2.1)+id*3.);
      if(bar<.5){
        float fr=step(abs(g.x),.27)*step(abs(g.y),.40),in_=step(abs(g.x),.245)*step(abs(g.y),.355);
        vec3 pic=mix(vec3(.62,.58,.5),.5+.5*cos(6.283*(ph+vec3(0.,.33,.67))),.35)*(.25+.6*texture(tNoise,g*.35+ph).r);
        w=mix(w,mix(vec3(.03),pic,in_),fr*step(.3,ph));
      } else{
        vec2 b=vec2(u.x/.11,(u.y-1.25)/.42),bi=floor(b),bf=fract(b);
        float bh=hash2(bi+id*7.),bt=step(abs(bf.x-.5),mix(.34,.12,smoothstep(.45,.62,bf.y)))*step(bf.y,.86*(.75+.25*bh));
        vec3 lq=mix(vec3(1.,.42,.10),bh<.4?vec3(.15,.8,.35):vec3(.9,.85,.75),step(.55,bh));
        w=mix(w,mix(vec3(1.3,.95,.6)*.9,lq*.75,bt),step(1.25,u.y)*step(u.y,2.51)*step(.6,p.z));
      }
    }
  }
  if(kind<.5||kind>2.5){ // лампы на проводах
    float t2=(3.1-o.z)/e.z;
    vec3 l=o+e*t2;
    vec2 g=vec2((fract(l.x/1.5)-.5)*1.5,l.y-2.42);
    if(t2>0.&&t2<length(p-o)){
      w=mix(w,vec3(.05),step(abs(g.x),.008)*step(0.,g.y));
      w+=vec3(7.)*smoothstep(.13,.10,length(g))+vec3(.5)*exp(-dot(g,g)*18.);
    }
  }
  // тёмные силуэты: прилавок и человек за ним
  float t1=(2.4-o.z)/max(e.z,1e-3);
  vec3 q=o+e*t1;
  if(t1>0.&&t1<length(p-o)){
    float a=smoothstep(1.04,1.0,q.y)*step(1.6,q.x)*step(q.x,5.6),h=hash1(id+9.);
    vec2 b=q.xy-vec2(hash1(id+3.)*4.2+1.6,1.);
    float hd=length((b-vec2(.02,.62))/vec2(.095,.125))-1.,nk=max(abs(b.x)-.05,abs(b.y-.46)-.12)*8.,
      sh=length((b-vec2(0.,.10))/vec2(.235,.34))-1.;
    a=max(a,smoothstep(.10,-.02,min(min(hd,nk),max(sh,-(b.y+.6))))*step(.35,h));
    w=mix(w,vec3(.035),a);
  }
  return w*c*lm;
}
void main(){
  vec3 n=normalize(vN),v=vV;
  float dist=length(v);
  v/=dist;
  int st=int(vR.x+.5),mat=st<20?st%10:st;
  bool ave=abs(n.x)>.5,wall=abs(n.y)<.5;
  float on=vA.z,led=vB.x,sd=vR.y,side=vP.x>0.?1.:-1.;
  float u=ave?vL.z:vL.x,y=vP.y;
  vec2 q=vec2(u+sd*61.,y);
  float aa=max(max(fwidth(u),fwidth(y)),1e-4);
  vec4 n1=texture(tNoise,q/11.),n2=texture(tNoise,q/3.1+.3);
  vec3 alb;
  float h=fract(sd*17.3),rough=.85,spec=.03;
  if(mat==0)alb=h<.3?vec3(.120,.046,.033):h<.55?vec3(.088,.036,.027):h<.75?vec3(.135,.088,.056):h<.9?vec3(.074,.052,.043):vec3(.17,.155,.13);
  else if(mat==1||mat==20)alb=mix(vec3(.20,.178,.145),vec3(.155,.142,.125),h);
  else if(mat==2)alb=vec3(.030,.032,.036);
  else if(mat==21)alb=vec3(.050,.048,.046);
  else alb=mix(vec3(.125,.122,.115),vec3(.165,.155,.14),h);
  if(!wall)alb=vec3(.042)*(.6+.8*n1.g);
  else if(mat!=2)alb*=(.62+.62*n1.g)*(.86+.28*n2.r)*(1.-.38*smoothstep(.45,.9,texture(tNoise,vec2(q.x*.31,q.y*.03)).r)); // потёки
  if(wall&&mat==0){
    vec2 b=vec2(q.x/.24+.5*floor(y/.078),y/.078),f=abs(fract(b)-.5);
    float m=max(smoothstep(.42,.5,f.y),smoothstep(.46,.5,f.x))*smoothstep(.055,.012,aa);
    alb=mix(alb*(1.+.35*(hash2(floor(b))-.5)*smoothstep(.12,.03,aa)),vec3(.13,.12,.105),m*.55);
  }
  if(wall&&mat==20)alb*=1.-.35*smoothstep(.16,.0,abs(fract(y*2.6)-.5)*.5);
  vec3 em=vec3(0.),nn=n,gl=vec3(0.);
  float glass=0.;
  vec3 e=vec3(ave?-v.z:-v.x,-v.y,max(dot(v,n),.02)); // луч взгляда в осях стены: вдоль, вверх, внутрь
  float D=-vP.z+(ave?0.:n.z);
  bool shops=wall&&st<10&&y<4.6;
  if(wall&&mat<4&&!shops&&y>4.6){
    // окна
    vec2 P=mat==0?vec2(2.5,3.3):mat==1?vec2(2.5,3.5):mat==2?vec2(1.5,3.7):vec2(3.75,3.3);
    vec4 R=mat==0?vec4(.27,.25,.73,.84):mat==1?vec4(.24,.15,.76,.86):mat==2?vec4(.03,.02,.97,.80):vec4(.07,.28,.93,.88);
    vec2 g=vec2(u,y-4.6)/P,id=floor(g),f=g-id,s=vec2(aa)/P*.6;
    float deep=mat==2?.05:mat==3?.45:.22,far=sat(aa/P.x*2.6-.55);
    vec2 g1=f+e.xy/e.z*deep/P; // то же место на стекле, утопленном в стену
    float hole=box(f,R,s),pane=box(g1,R+vec4(.02,.012,-.02,-.012),s);
    vec2 hid=id+floor(sd*977.)+(ave?0.:113.);
    float a=hash2(hid),t=hash2(hid+7.),fl=hash1(id.y+floor(sd*331.));
    float lit=mat==2?max(step(fl,.20)*step(a,.85),step(a,.07)):mat==3?step(a,.20):step(a,.24);
    vec3 wc=mat==2?mix(vec3(.80,.92,1.),vec3(1.,.90,.74),step(.5,fl*5.-floor(fl*5.))):t<.60?vec3(1.,.66,.33):t<.86?vec3(1.,.84,.62):t<.93?vec3(1.,.42,.30):vec3(.42,.62,1.);
    float br=mat==2?.55:.10+.9*sq(hash2(hid+3.));
    vec3 room_=vec3(0.);
    if(uCheap>.5)far=1.;
    if(lit>.5&&far<.98){
      vec3 sz=vec3(mat==2?P.x*4.:P.x*1.5,P.y,4.6),nr,o=vec3(mat==2?mod(u,P.x*4.):(g1.x+.25)*P.x,clamp(g1.y,.0,1.)*P.y,0.);
      vec3 p=room(o,e,sz,nr);
      float dl=length(p-vec3(sz.x*.5,sz.y-.25,1.9));
      room_=nr.y>.5?vec3(.75)+vec3(4.)*smoothstep(.34,.22,length(p.xz-vec2(sz.x*.5,1.9))):nr.y<-.5?vec3(.18):vec3(.46,.42,.36)*(.7+.6*step(.72,hash2(floor(vec2(p.x+p.z,p.y)*1.7)+hid)));
      room_*=1.6/(1.+dl*dl*.55);
      if(t>.93)room_*=.35+.65*texture(tNoise,vec2(uTime*.9+a,.3)).r; // телевизор
      float cur=mat==2?0.:smoothstep(.20,.12,min(g1.x-R.x,R.z-g1.x)+.10*sin(g1.x*70.)*.1)*step(.35,hash2(hid+9.));
      room_=mix(room_,vec3(.40)*(.6+.4*sin(g1.x*90.)),cur*.8);
      if(hash2(hid+11.)>.7)room_*=mix(.30,1.,smoothstep(.0,.03,.62-g1.y)); // приспущенная штора
    }
    vec3 win=wc*br*room_*lit*.62;
    float fr=mat==2?0.:max(smoothstep(.022+s.x,.012,abs(g1.x-.5)),smoothstep(.02+s.y,.01,abs(g1.y-.55)));
    win*=1.-.85*fr;
    win=mix(win,wc*br*lit*.20,far);
    float re=hole*(1.-pane)*(1.-far);
    alb=mix(alb,alb*.45,re); // откос
    if(mat<2){
      float sill=box(f,vec4(R.x-.04,R.y-.035,R.z+.04,R.y),s)+box(f,vec4(R.x-.02,R.w,R.z+.02,R.w+.06),s);
      alb=mix(alb,vec3(.19,.175,.15),sat(sill)*(1.-far));
    }
    if(mat==1){
      float pr=abs(fract(u/7.5)-.5);
      alb*=1.+.35*smoothstep(.40,.43,pr)-.55*smoothstep(.012,.0,abs(pr-.40));
    }
    if(mat==3)alb*=1.-.4*box(f,vec4(.0,.0,1.,.22),s)*step(.5,hash1(sd*5.));
    glass=mix(hole*pane,.42*step(.0,1.-far),far);
    em=win*glass;
    alb*=1.-glass;
  }
  if(shops){
    vec4 b=block(D);
    float m=b.z,f=b.w,xw=abs(vP.x)-14.15;
    if(!ave){ // боковая стена углового дома: первая витрина та же, дальше глухая стена
      m=xw<7.5?(b.y<48.?0.:9.):-1.;
      f=fract(xw/7.5);
    }
    e.x=ave?v.z:-v.x*side; // витрины считаются вперёд по дороге и прочь от неё
    vec4 S=shop(b.x,m,side);
    float o_=f*7.5,s=aa*.7;
    float pier=1.-smoothstep(.30-s,.30+s,min(o_,7.5-o_)); // простенок между витринами
    vec3 pc=mix(vec3(.040,.036,.034),vec3(.10,.03,.02),step(.7,hash1(m+b.x*3.+sd)));
    if(m<0.)pc=alb*.8;
    else alb=mix(pc,alb,pier*.8);
    float gy=box(vec2(o_,y),vec4(.30,.42,7.2,3.22),vec2(s));
    if(m>=0.&&S.a>.5){
      float dr=step(2.55,o_)*step(o_,4.05); // дверь посередине
      gy=max(gy,box(vec2(o_,y),vec4(2.6,.05,4.0,3.22),vec2(s)));
      float mul=max(smoothstep(.055+s,.055-s,abs(abs(o_-3.3)-.75)),max(smoothstep(.05+s,.05-s,abs(abs(o_-3.3)-2.6)),smoothstep(.05+s,.05-s,abs(y-2.55))));
      gy*=1.-mul;
      vec3 in_=uCheap>.5?S.rgb*.55:shopIn(vec3(o_,y,0.),e,m+b.x*10.+side*50.,S.rgb,S.a-1.);
      em=in_*gy*.95;
      em+=S.rgb*1.7*box(vec2(o_,y),vec4(.9,.75,2.2,1.25),vec2(s))*step(.62,hash1(m*3.+b.x+side))*(.6+.4*step(.5,fract(y*9.))); // плакат в окне
      glass=gy;
      alb*=1.-gy;
    } else if(m>=0.){
      // железная штора с рисунком
      vec4 g=texture(tNoise,vec2(o_,y)*.16+hash1(m+b.x)*7.);
      vec3 pt=.5+.5*cos(6.283*(g.g*1.6+hash1(m*5.+b.x)+vec3(0.,.33,.67)));
      vec3 sh=mix(vec3(.085,.088,.092),pt*.16,smoothstep(.52,.56,g.r)*step(y,2.4));
      sh*=.55+.45*abs(sin(y*21.))*smoothstep(.09,.03,aa)+.2*smoothstep(.03,.09,aa);
      alb=mix(alb,sh,gy);
      rough=.45;
    }
    if(!ave&&m<0.&&y>1.2){
      vec2 w=vec2(fract(xw/3.75),(y-1.2)/3.2);
      float g=box(w,vec4(.3,.15,.7,.75),vec2(aa*.3));
      em=vec3(1.,.70,.36)*g*step(hash1(floor(xw/3.75)+b.x*7.+side),.25)*.35;
      alb*=1.-g;
    }
  }
  if(vP.y>vSz.y+vP.y-vL.y-.02&&wall&&st<20)alb*=.6;
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  if(glass<.98||wall)lamps(vP,nn,v,mix(rough,.3,uWet*.3),on,led,L);
  if(uSpotN>0)spots(vW,frameAt(-vP.z),nn,v,.4,L);
  vec3 bd=normalize(vH),hb=beamE(vW);
  vec3 E=L.d+ambient(nn,vA,vB)*1.4+hb*max(dot(nn,bd),0.)+shotE(vP,nn)+crossE(vP,nn);
  if(wall&&ave){ // свет вывески и витрин на своей же стене
    vec4 b=block(D),S=shop(b.x,b.z,side);
    E+=S.rgb*step(.5,S.a)*(.55*exp(-sq((y-4.9)/1.5))+.10*exp(-max(y-4.,0.)*.18));
    E+=screenCol(b.x,side,uTime)*.30*exp(-sq((y-11.)/9.));
  }
  vec3 c=alb*E/PI+em+L.s*spec;
  if(glass>.02&&uCheap<.5){
    vec3 r=reflect(-v,nn);
    float F=.035+.965*pow(1.-sat(dot(nn,v)),5.);
    vec3 en=sky(vec3(r.x,abs(r.y),r.z),vB.z)*1.5+envLamps(vP,r,.12,on,led);
    vec4 op=cityEnv(vP,r,.12);
    c+=mix(en,op.rgb,op.a)*F*glass;
  }
  outC=vec4(safe(fog(c,vP,dist,vA,vB)),.5);
}`;
