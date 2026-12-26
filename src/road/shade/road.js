// Шейдер полотна: асфальт шоссе, старая горная дорога, городская улица и грунтовка; разметка, износ, лужи,
// тени и фары машин, мокрое отражение.
import { VERT, STAND, FRAG } from '../../draw/glsl.js';

/** Сколько швов и выбоин рисуем сразу: ближние к камере */
export const CRACKS = 8,
  HOLES = 3;
/** К чему привязана точка полосы по ширине — те же номера, что TO в strip.js */
export const ANCHOR = /* glsl */ `
float anchor(float c,float x,vec4 W,vec4 K,float ox){
  if(c<.5)return x;
  if(c<1.5)return x+W.z;
  if(c<2.5)return x+W.w;
  if(c<3.5)return x+W.x;
  if(c<4.5)return x+W.y;
  if(c<5.5)return mix(W.x,W.y,x);
  if(c<6.5)return x+ox;
  if(c<7.5)return x+K.x;
  return x+K.y;
}
// линии полосы стоят на целых метрах дороги, а не едут вместе с машиной. uFace=-1 — игрок развернулся и едет обратно:
// длинный конец полосы смотрит туда
uniform float uFace;
float line(float z,float st){ return -z*uFace-mod(uRd.z,st); }
`;
export const roadVS =
  VERT +
  STAND +
  ANCHOR +
  /* glsl */ `
in vec4 col,aS;
out vec3 vP;
out vec2 vOpp; // встречное ли полотно; близость шпильки
out vec4 vA,vB,vL,vE,vR,vQ;
void main(){
  float d=line(position.z,aS.z);
  vec4 W=rd(d,6),S=rd(d,8),K=rd(d,10),A=rd(d,3),E=rd(d,7);
  vec3 p=vec3(anchor(aS.x,position.x,W,K,S.w),position.y+aS.w*K.z,-d);
  if(aS.x>5.5&&aS.x<6.5&&S.w<K.x-55.){
    p.x=K.x; // встречное полотно ушло за деревья: дальше его нет
    p.y-=.4;
  }
  vP=p;
  vOpp=vec2(col.w,K.w);
  vA=A;
  vB=rd(d,4);
  vL=rd(d,9);
  vE=vec4(A.xy,E.xy);
  vR=W;
  vQ=vec4(K.xyz,S.w);
  gl_Position=stand(p);
}`;
export const roadFS =
  FRAG +
  `const int CRACKS=${CRACKS},HOLES=${HOLES};` +
  /* glsl */ `
in vec3 vP;
in vec2 vOpp;
in vec4 vA,vB,vL,vE,vR,vQ;
uniform sampler2D tRefl,tReflV;
uniform vec4 uCarA[16],uCarB[16];
uniform float uCarV[16]; // скорость: по ней тянется след колёс в воде
uniform int uCarN;
uniform float uCheap,uXoff; // uXoff — у ветвей развилки узор асфальта общий, хотя оси разные
uniform vec2 uProjK;
uniform vec4 uCrk[CRACKS],uHol[HOLES];
float bx(vec2 d,vec2 h,float s){
  vec2 q=abs(d)-h;
  return smoothstep(s,-s,max(q.x,q.y));
}
float ln(float d,float h,float f){ return smoothstep(h+f,h-f,abs(d)); }
// Асфальт неровен на любом масштабе. Поперечные волны рвут световую дорожку на куски; берём ту октаву, что видна
// с этого расстояния: вблизи волны по десять сантиметров, вдали по нескольку метров
float waves(vec2 q,float as){
  float l=log2(max(as*7.,.11)/.11),i=floor(l),w=.11*exp2(i);
  float a=texture(tNoise,vec2(q.x/(150.*w)+i*.37,q.y/(30.*w))).r,b=texture(tNoise,vec2(q.x/(300.*w)+(i+1.)*.37,q.y/(60.*w))).r;
  return mix(a,b,l-i);
}
// круги от капель в луже: у каждой клетки своя капля и свой такт
vec2 rings(vec2 q,float t){
  vec2 g=vec2(0.);
  for(int k=0;k<2;k++){
    vec2 c=q*(k==0?4.2:6.1)+float(k)*17.3,i=floor(c);
    float h=hash2(i+3.),ph=t*(1.5+.7*h)+h*7.,n=floor(ph);
    ph-=n;
    vec2 d=fract(c)-.5-(vec2(hash2(i+n*1.7+5.),hash2(i*1.3+n*2.3+9.))-.5)*.36;
    float r=length(d);
    g+=d/max(r,.02)*sin((r-ph*.34)*46.)*exp(-sq((r-ph*.34)*13.))*(1.-ph)*smoothstep(.5,.38,r);
  }
  return g;
}
void main(){
  vec4 A=vA;
  if(vP.x>11.4||vP.x<-29.2)A.w=0.;
  A=tubed(vP,A);
  vec3 p=vP,v=vV;
  float s=uS-p.z,D=-p.z,dist=length(v);
  v/=dist;
  farRow=1.-vL.x;
  float on=A.z,led=vB.x,tun=A.w;
  // поперёк рядов: 0 — левый край нулевого ряда. Встречное полотно — то же самое в зеркале
  bool opp=vOpp.x>.5;
  float lw=opp?3.6:vE.y,u=opp?vQ.w-1.4-p.x:p.x-vE.x,
    e0=opp?0.:vE.z-vE.x,e1=opp?14.4:vE.w-vE.x,a0=opp?-1.4:vR.x-vE.x,a1=opp?17.8:vR.y-vE.x;
  float X=p.x+uXoff;
  vec2 q=vec2(X,s);
  float aa=max(fwidth(p.x),.004),as=max(fwidth(p.z),.004);
  vec4 nA=texture(tNoise,q/8.),nB=texture(tNoise,q/64.+vec2(.37+s/512.,.37)),nC=texture(tNoise,vec2(X,s*.125)/2.),
    nD=texture(tNoise,q*1.);
  float near=exp(-dist*.05);
  // вид покрытия меняется по рваной границе
  int kd=opp?0:int(rdi(D+(nB.g-.5)*14.+(nA.r-.5)*5.,8).x+.5);
  float ragged=kd==0?.4:kd==2?0.:.9;
  float road=smoothstep(a1+aa,a1-aa,u+ragged*(nA.g-.5))*smoothstep(a0-aa,a0+aa,u+ragged*(nA.r-.5));
  vec3 alb;
  float wet=uWet*(1.-tun*.88);
  float pud=0.,rough=.9;
  float mark=0.,wear=0.;
  float xl=mod(u,lw)-lw*.5,lane=floor(u/lw)+floor(uXoff/3.6+.5);
  float trk=exp(-sq((abs(xl)-.80)/.27))*step(e0,u)*step(u,e1);
  float ud=uOver.y<.5?0.:smoothstep(5.7,4.7,abs(p.z-uOver.x)+2.2*(nB.r-.5)+1.4*(nA.g-.5));
  wet*=1.-ud*(.90-.42*trk); // под путепроводом сухо, вода только в колеях
  float cz=1e3; // метры вдоль дороги до середины ближайшего перекрёстка
  if(kd==2&&uCross.y>0.){
    float k=clamp(floor((D-uCross.x)/uCross.y+.5),0.,floor((uCross.z-uCross.x)/uCross.y+.5));
    cz=D-uCross.x-k*uCross.y;
  }
  float tar=0.,bump=1.;
  if(kd==3){
    // грунтовка: две колеи с водой, грива травы посередине, глина и камешки
    vec4 g1=texture(tNoise,q/3.),g2=texture(tNoise,q/24.);
    float rut=exp(-sq((abs(xl)-.82+.16*(nB.r-.5))/.36));
    vec3 clay=mix(vec3(.085,.058,.036),vec3(.050,.036,.024),g2.g)*(.55+.75*g1.g+.35*(nD.a-.5)*near);
    float st=smoothstep(.62,.80,texture(tNoise,q*1.7).r)*near;
    clay=mix(clay,vec3(.14,.13,.115),st*.6*(1.-rut));
    float grass=smoothstep(.50,.12,abs(xl)+.35*(nA.g-.5))*smoothstep(.30,.55,g2.r+.25*g1.r);
    alb=mix(clay*mix(1.,.62,rut),vec3(.046,.052,.020)*(.4+1.1*g1.r),grass*.85);
    pud=smoothstep(.50,.66,rut*.42+nB.g*.62+(nA.g-.5)*.30)*wet*(1.-grass);
    alb*=mix(1.,.60,wet);
    bump=2.2;
  } else{
    float a=.074+(nA.r-.5)*.030+(nD.a-.5)*.045*near+(nB.r-.5)*.02;
    if(kd==1)a=.088+(nA.r-.5)*.034+(nD.a-.5)*.075*near+(nB.r-.5)*.034; // старый асфальт: крупный камень, светлее
    if(kd==2)a=.060+(nA.r-.5)*.020+(nD.a-.5)*.030*near+(nB.r-.5)*.014;
    a*=1.-.20*trk;
    float cell=floor(s/32.);
    float h=hash2(vec2(cell,lane+31.));
    if(h<.13&&u>e0&&u<e1)a*=.70;
    else if(h>.93)a*=1.20;
    if(kd==0){
      float rs=smoothstep(.17+aa,.17-aa,min(abs(u-e0+.26),abs(u-e1-.26)))*smoothstep(.16,.05,as);
      a*=1.-.62*rs*smoothstep(-.1,.5,cos(s*20.944));
    } // шумовая полоса
    a*=1.-.10*trk;
    float seam=smoothstep(.035+aa,.0,abs(abs(xl)-lw*.45+.10*(nC.g-.5)))*.5*step(.35,nB.b+.3);
    a*=1.-seam;
    float crk=smoothstep(kd==1?.70:.80,kd==1?.86:.93,nA.b)*near;
    a*=1.-.5*crk;
    alb=vec3(a,a*.985,a*.96);
    if(kd==1){
      // мох и прелые листья сбились к краям
      float ed=smoothstep(1.1,.1,min(u-a0,a1-u)+.9*(nA.g-.5));
      alb=mix(alb,vec3(.036,.044,.018)*(.5+nA.r),ed*.75);
      float lf=step(.78,texture(tNoise,q*vec2(2.3,2.3)).r)*step(.52,texture(tNoise,q/11.).g+ed*.4);
      alb=mix(alb,mix(vec3(.115,.045,.012),vec3(.13,.085,.02),nD.a),lf*near*.85);
    }
    if(vOpp.y>.01&&u>e0&&u<e1){
      // перед шпилькой: красная шершавая заливка и сужающие полосы по краям ряда
      float ed=min(abs(xl+lw*.5),abs(xl-lw*.5)),k=smoothstep(.30,.62,nA.g*.6+nD.r*.35+nC.r*.25)*vOpp.y;
      alb=mix(alb,vec3(.150,.044,.030)*(.7+.6*nD.a),k*.72);
      float bar=smoothstep(.16+as,.16-as,abs(fract(s/2.)-.5)*2.)*smoothstep(.62+aa,.62-aa,abs(ed-.30-.32))*min(1.,.32/as);
      alb=mix(alb,vec3(.40,.39,.36),bar*.75*vOpp.y*smoothstep(.2,.5,nA.g*.7+nD.r*.35));
    }
    // разметка
    float ln_=0.,w=kd==0?.085:.065,per=kd==2?8.:16.;
    float dash=smoothstep(.165+as/per,.165-as/per,abs(fract(s/per)-.5));
    dash=mix(dash,.33,sat(as/(per*.55)));
    float bk=floor(u/lw+.5),bu=bk*lw,db=abs(u-bu);
    if(bu>e0+.4&&bu<e1-.4){
      float solid=0.;
      if(!opp){
        ivec2 mk=ivec2(rdi(D,7).zw+.5);
        int i=int(bk);
        solid=float(((mk.y>>(i-1))&1)!=((mk.y>>i)&1));
      }
      if(solid>.5){
        ln_=smoothstep(.055+aa,.055-aa,abs(db-.105));
        alb=mix(alb,vec3(.40,.20,.035),ln_*smoothstep(.14,.42,nA.g*.7+nD.r*.35+nC.r*.12)*.9);
        ln_=0.;
      } else ln_=smoothstep(w+aa,w-aa,db)*(kd==2&&abs(cz)<34.?1.:dash);
    }
    if(kd!=2)ln_=max(ln_,smoothstep(w*1.3+aa,w*1.3-aa,min(abs(u-e0),abs(u-e1))));
    if(uFork.y>.5&&!opp){
      // остров развилки: клин из полос углом навстречу, по краям сплошные; дальше линии идут вдоль стен
      float gd=D-uFork.x,gx=abs(p.x-9.+uFork.z),h=1.8*sat((gd+100.)/55.);
      if(gd>-100.&&gd<(uFork.z>0.?0.:300.)&&gx<2.6){
        float z=smoothstep(.17+as*.35,.17-as*.35,abs(fract((s-gx*1.1)/3.)-.5));
        z=mix(z,.34,sat(as*.5))*smoothstep(h-.25+aa,h-.25-aa,gx)*step(gd,0.);
        ln_=max(ln_,max(z,smoothstep(w*1.3+aa,w*1.3-aa,abs(gx-h))));
      }
    }
    ln_*=min(1.,.17/(aa*1.2)+.15);
    if(kd==2&&abs(cz)<20.){
      // перекрёсток: ни рядов, ни швов; зебра и стоп-линия
      float ac=abs(cz);
      ln_*=step(13.4,ac);
      float in_=step(a0+.15,u)*step(u,a1-.15);
      ln_=max(ln_,smoothstep(1.7+as,1.7-as,abs(ac-9.6))*smoothstep(.25+aa,.25-aa,abs(fract(u/1.0)-.5))*in_);
      ln_=max(ln_,smoothstep(.22+as,.22-as,abs(cz+13.1))*in_);
    }
    wear=smoothstep(.16,.46,nA.g*.7+nD.r*.35+nC.r*.12);
    mark=ln_*wear;
    alb=mix(alb,vec3(.46,.45,.41),mark*.92);
    float gut=smoothstep(e1-.3,e1+2.4,u)*.12+(kd==1?.10*smoothstep(1.4,.4,min(u-a0,a1-u)):0.)
      +(kd==2?.13*smoothstep(1.3,.2,min(u-a0,a1-u)):0.);
    pud=smoothstep(.50,.70,nB.g*.80+(texture(tNoise,vec2(X/96.+.13,s/409.6)).g-.5)*.62+trk*.13+(nA.g-.5)*.30
      +gut-.12)*wet;
    alb*=mix(1.,.56,wet*(1.-mark*.5));
    if(kd==2&&u>e0&&u<e1){
      // люки; из некоторых идёт пар, их места повторяет vents() в road/city.js
      vec2 mc=vec2(xl-.35,mod(s+lane*11.3,41.)-20.);
      float r=length(mc);
      if(r<.42&&hash2(vec2(floor((s+lane*11.3)/41.),lane))<.55){
        float pt=step(.5,fract(mc.x*9.))*step(.5,fract(mc.y*9.));
        alb=mix(alb,vec3(.040,.038,.036)*(.7+.7*pt),smoothstep(.36,.34,r));
        alb*=1.-.7*ln(r-.36,.02,aa);
        pud*=.4;
        mark*=smoothstep(.34,.38,r);
      }
    }
  }
  // износ: заплатки, битумные «змейки», поперечные швы и выбоины
  if(kd!=3&&u>e0-.4&&u<e1+.4){
    float c64=floor(s/64.),ph=hash2(vec2(c64,lane+7.));
    if(ph<(kd==1?.5:.30)){
      float hl=1.4+ph*21.,hw=1.05+.65*fract(ph*97.);
      vec2 pd=abs(vec2(xl-(fract(ph*53.)-.5)*.6+.05*(nA.r-.5),s-(c64+.5)*64.+.12*(nA.g-.5)))-vec2(hw,hl);
      float e=max(pd.x,pd.y);
      alb*=mix(1.,.66,smoothstep(.03,-.03,e));
      tar=smoothstep(.055+aa,.025,abs(e))*.9;
    }
    float sn=hash2(vec2(floor(s/128.),lane+19.));
    if(sn<.62){
      float sx=mix(-1.7,1.5,fract(sn*31.))+.55*(texture(tNoise,vec2(sn,s/47.)).g-.5)
        +.09*(texture(tNoise,vec2(sn+.4,s/7.)).r-.5),e=abs(xl-sx),f=abs(fract(s/128.)-.5);
      tar=max(tar,smoothstep(.055+aa,.030,e)*min(1.,.075/aa)*smoothstep(.49,.44,f)*smoothstep(.22,.30,
        texture(tNoise,vec2(sn+.7,s/61.)).g));
    }
    for(int i=0;i<CRACKS;i++){
      vec4 k=uCrk[i];
      float d=p.z+k.x+k.y*X;
      if(abs(d)>.8+as)continue;
      float w1=texture(tNoise,vec2(X*.11,k.z)).r-.5,w2=texture(tNoise,vec2(X*.9,k.z+.3)).g-.5;
      d=abs(d+.5*w1+.07*w2);
      if(k.w>.5)tar=max(tar,smoothstep(.070+as,.030,d+.03*w2)*min(1.,.11/as));
      else alb*=1.-.72*smoothstep(.022+as,.0,d)*min(1.,.045/as)*smoothstep(-.32,-.12,w1+w2*.4);
    }
    for(int i=0;i<HOLES;i++){
      vec4 k=uHol[i];
      vec2 d=vec2(p.x-k.x,p.z+k.y)/k.zw;
      if(dot(d,d)>3.)continue;
      float r=length(d)+.62*(texture(tNoise,vec2(p.x,s)*.41).r-.5)+.16*(nD.r-.5),in_=smoothstep(1.06,.90,r);
      alb*=mix(1.,.50+.5*nD.a,in_);
      alb*=1.-.45*smoothstep(.12,.0,abs(r-1.));
      mark*=1.-in_;
      pud=max(pud,smoothstep(.95,.70,r)*uWet*(1.-tun));
      tar*=1.-in_;
    }
    alb=mix(alb,vec3(.017,.017,.018),tar*(1.-pud));
    mark*=1.-tar*.8;
  }
  float soil=1.-road,walk=0.;
  if(kd==2&&!opp){
    // тротуар: плитка, гранитный бордюр, заезды на перекрёстках
    float out_=max(a0-u,u-a1);
    walk=step(0.,out_)*smoothstep(6.2,6.8,abs(cz));
    vec2 t=vec2(p.x,s)/vec2(.40,.40),f=abs(fract(t)-.5),id=floor(t);
    float js=smoothstep(.485-.6*aa,.5,max(f.x,f.y))*sat(1.3-aa*7.);
    vec3 tile=mix(vec3(.105,.102,.096),vec3(.135,.128,.118),hash2(id))*(.8+.4*nA.g);
    tile*=1.-.55*js;
    float kb=smoothstep(.20,.17,out_);
    tile=mix(tile,vec3(.19,.18,.17)*(.75+.5*nD.a)*(1.-.5*smoothstep(.485,.5,abs(fract(s/1.0)-.5))),kb);
    alb=mix(alb,tile*mix(1.,.58,wet),walk);
    pud=mix(pud,smoothstep(.56,.72,nB.g*.7+(nA.g-.5)*.4+.12)*wet*.8,walk);
    mark*=1.-walk;
    tar*=1.-walk;
    road=max(road,max(walk,smoothstep(6.8,6.2,abs(cz))));
    soil=1.-road;
  }
  if(uGas.w>.5){
    float gx=smoothstep(14.6,15.0,p.x)*smoothstep(41.,40.6,p.x)*smoothstep(27.,26.6,abs(p.z-uGas.y));
    vec4 g3=texture(tNoise,q/16.);
    vec3 cc=vec3(.115,.112,.104)*(.62+.55*g3.g+.25*nD.r)*(1.
      -.5*smoothstep(.012,.0,min(abs(fract(p.x/4.)-.5),abs(fract(s/4.)-.5))-.004));
    float cb=smoothstep(.16,.10,abs(p.x-14.9))*step(abs(p.z-uGas.y),27.);
    alb=mix(alb,mix(cc*mix(1.,.6,wet),vec3(.34),cb),gx*soil);
    pud=mix(pud,smoothstep(.50,.62,g3.g)*.8*wet,gx);
    road=max(road,gx);
    soil*=1.-gx;
  }
  if(soil>.01){
    vec4 g1=texture(tNoise,q/4.),g2=texture(tNoise,q/32.);
    vec3 gr=mix(vec3(.030,.034,.017),vec3(.055,.043,.027),g2.g)*(.45+.9*g1.g);
    if(kd==1)gr=mix(vec3(.072,.068,.060),vec3(.040,.040,.026),smoothstep(.35,.65,g2.g))*(.5+.8*g1.g); // бетонный лоток
    if(kd==3)gr=mix(vec3(.060,.046,.024),vec3(.040,.034,.016),g2.g)*(.35+.9*g1.g);
    alb=mix(alb,gr,soil);
    pud*=road;
  }
  // свет фонарей с тенями от машин
  vec3 E=ambient(vec3(0.,1.,0.),A,vB)*1.7*(1.-.6*und(p));
  vec3 LP4[4];
  vec3 LE[4];
  vec3 lc=lampCol(led)*on*330.;
  int m=0;
  if(on>.01){
    for(int f=0;f<2;f++){
      float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
      for(int j=0;j<2;j++){
        float kk=k+float(j)*sd;
        float lz=uS-(kk+off)*LP;
        vec2 lx=lampX(f,lz);
        vec3 l=vec3(lx.x,10.4,lz)-p;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        LP4[m]=l;
        LE[m]=lc*lampOn(kk*2.+float(f))*lx.y*brg(p,lz)*(l.y*l.y*(.45+1.1*(1.-l.y))/r2);
        m++;
      }
    }
  }
  float ao=1.,wake=0.;
  vec3 pool=vec3(0.);
  vec4 sh=vec4(1.);
  for(int i=0;i<uCarN;i++){
    vec4 a=uCarA[i],b=uCarB[i];
    vec2 d=p.xz-a.xy;
    if(abs(d.x)>11.||abs(d.y)>a.w+38.)continue;
    float cy=cos(b.x),sy=sin(b.x);
    vec2 dl=vec2(d.x*cy+d.y*sy,-d.x*sy+d.y*cy);
    if(abs(dl.y)<a.w+9.){
      ao*=1.-.93*bx(dl,a.zw-vec2(.04,.10),.34);
      if(uCheap<.5)for(int j=0;j<m;j++){
        vec2 o=LP4[j].xz/LP4[j].y;
        o=vec2(o.x*cy+o.y*sy,-o.x*sy+o.y*cy);
        float h=b.w;
        sh[j]*=1.-.96*max(bx(dl+o*h*.34,a.zw,.07+h*.05),bx(dl+o*h*.86,a.zw*vec2(.84,.62),.10+h*.09));
      }
    }
    float f=-dl.y-a.w,bk=dl.y-a.w;
    if(f>0.&&f<38.)pool+=vec3(1.,.88,.68)*b.z*46.*exp(-sq(dl.x/(.27*f+.75)))/(f*f+16.)*smoothstep(.1,2.2,f);
    if(bk>-1.&&uCarV[i]>5.){
      // колесо отжало воду: секунду за ним тянется матовая рябь, потом плёнка смыкается
      float far=bk/(uCarV[i]*.55);
      if(far<3.)wake=max(wake,exp(-sq((abs(dl.x)-a.z*.86)/.15))*exp(-max(far,0.)));
    }
    if(bk>.3&&bk<14.){
      float hb=bk*bk+.72;
      pool+=vec3(1.,.035,.015)*(1.1+10.*b.y)*exp(-sq(dl.x/(.42*bk+.75))-2.4/(bk*bk))*.85/(hb*sqrt(hb))*step(.01,b.z
        +b.y);
    }
  }
  for(int j=0;j<m;j++)E+=LE[j]*sh[j];
  {
    float df=max(p.z+uTun.x,-uTun.y-p.z);
    if(df>0.&&df<60.)E+=vec3(.62,.44,.235)*.62*(1.-df/sqrt(df*df+33.))*smoothstep(13.,6.,abs(u-8.2))*(1.-tun);
    df=max(p.z+uTube.y,-uTube.z-p.z);
    if(uTube.w>.5&&df>0.&&df<60.)E+=vec3(.62,.44,.235)*.62*(1.-df/sqrt(df*df+33.))*smoothstep(8.,3.,abs(p.x-uTube.x))*(1.-tun);
  }
  if(kd==2)E+=shopE(p,vec3(0.,1.,0.))+crossE(p,vec3(0.,1.,0.));
  E*=ao;
  E+=pool*mix(1.,.6,wet);
  float bl=length(vH);
  vec3 hb=beamE(vW);
  E+=hb*(max(vH.y,0.)/bl+.140*(1.-.35*wet))+shotE(p,vec3(0.,1.,0.))*ao;
  vec3 c=alb*E/PI;
  c+=vec3(1.,.96,.86)*mark*hb*.055*mix(1.,.45,wet); // стеклошарики разметки
  if(uSpotN>0){
    Lit q;
    q.d=vec3(0.);
    q.s=vec3(0.);
    vec3 nq=normalize(vec3((nD.r-.5)*.10+(nA.r-.5)*.05,1.,(nD.a-.5)*.09*near+(nC.r-.5)*.07)*vec3(mix(1.,.15,pud),1.,mix(1.,.15,pud)));
    spots(vW,frameAt(D),nq,v,mix(.36,.12,pud),q);
    c+=(alb*q.d/PI+q.s*.045*wet*road)*ao;
  }
  // мокрое отражение: плоское, растянутое по вертикали, как на настоящем асфальте
  vec3 r0=vec3(-v.x,v.y,-v.z);
  float F=.022+.978*pow(1.-sat(v.y),5.);
  float film=kd==3?.10:kd==1?mix(.26,.44,trk):mix(.34,.58,trk);
  if(walk>.5)film=.40;
  float k=mix(film*wet,1.,pud)*road*(1.-mark*.35);
  k=mix(k,.72*wet+.12,tar*(1.-pud));
  k=mix(k,.30,tun*(1.-pud));
  vec2 sl=(vec2(nD.r,nC.r)-.5)*mix(.085,.012,pud)*mix(.35,1.,near)*bump+(nA.rg-.5)*mix(.030,.006,pud)*bump;
  rough=mix(mix(.30,.21,trk),.055,pud);
  rough=mix(rough,.13,tar*(1.-pud));
  rough=mix(.42,rough,sat(wet*1.4));
  wake*=wet;
  k*=1.-.22*wake;
  float wv=waves(q,as),cut=mix(mix(.10,1.9,smoothstep(.34,.66,wv)),1.,.8*pud*(1.-wake)); // тёмные просветы и яркие гребни
  sl.y+=(wv-.5)*mix(.20,.02,pud)*(1.+wake);
  vec2 rg=vec2(0.);
  if(uCheap<.5&&wet>.05&&dist<34.){
    rg=rings(q,uTime)*sat(uAir.w*1.3)*smoothstep(34.,12.,dist)*(.25+.75*pud)*(1.-tun);
    sl+=rg*.045;
  }
  if(uCheap<.5&&road>.01){
    vec2 uv=gl_FragCoord.xy/uRes;
    uv.y=1.-uv.y;
    float jt=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(floor(uTime*60.)*37.,floor(uTime*60.)*17.),256.)),0).a;
    float spread=.016*uProjK.y;
    vec3 rf=vec3(0.);
    float ws=0.;
    for(int i=0;i<5;i++){
      float t=(float(i)+jt)/5.*2.-1.;
      float w=exp(-t*t*2.);
      vec2 o=vec2(sl.x*.30,t*spread+sl.y*uProjK.y*.45);
      vec3 z=textureLod(tRefl,clamp(uv+o,vec2(.002),vec2(.998)),.7).rgb;
      rf+=min(z,vec3(26.))*w;
      ws+=w;
    }
    rf/=ws;
    vec3 rs=textureLod(tReflV,clamp(uv+vec2(sl.x*.22,sl.y*.5),vec2(.004),vec2(.996)),0.).rgb;
    rf=mix(rs*cut,rf,sat(pud*1.15)*(1.-.6*wake));
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y)*vec3(1.,0.,1.)*.8);
    vec3 le=vec3(0.);
    if(tun>.01)le=env(p,rr,rough,A,vB)*tun*.8;
    c=mix(c,rf+le,sat(F*k*ao));
    c+=le*F*k*.35*ao;
    vec3 ns=normalize(vec3((nD.r-.5)*.10+(nA.r-.5)*.05,1.,(nD.a-.5)*.09*near+(nC.r-.5)*.07)*vec3(mix(1.,.12,pud),1.,
      mix(1.,.12,pud)));
    ns=normalize(ns+vec3(rg.x*.05,0.,rg.y*.05+(wv-.5)*mix(.13,.012,pud)));
    float al=mix(mix(.155,.10,nA.g)*(1.-.26*trk)*(1.-.45*tar),.022,pud)*(1.+1.1*wake);
    c+=lampStreaks(p,v,ns,al,on,led)*wet*road*(1.-mark*.25)*mix(.62,1.,pud)*mix(.35,1.,ao)*cut*(1.-.15*wake);
  } else{
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y));
    c=mix(c,env(p,rr,rough,A,vB),sat(F*k*ao));
    if(road>.01){
      vec3 ns=normalize(vec3((nA.r-.5)*.06+(nC.g-.5)*.05,1.,(nC.r-.5)*.07)*vec3(mix(1.,.2,pud),1.,mix(1.,.2,pud)));
      ns=normalize(ns+vec3(0.,0.,(wv-.5)*mix(.11,.012,pud)));
      c+=lampStreaks(p,v,ns,mix(mix(.145,.095,nA.g),.028,pud),on,led)*wet*road*(1.-mark*.25)*mix(.40,.85,pud)*mix(.35,
        1.,ao)*cut;
    }
  }
  outC=vec4(safe(fog(c,p,dist,A,vB)),.5);
}`;
