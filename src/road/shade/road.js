// Шейдер полотна: асфальт, разметка, износ, лужи, тени машин и мокрое отражение.
import { FRAG } from '../../draw/glsl.js';

/** Сколько швов и выбоин рисуем сразу: ближние к камере */
export const CRACKS = 8,
  HOLES = 3;
export const roadFS =
  FRAG +
  `const int CRACKS=${CRACKS},HOLES=${HOLES};` +
  /* glsl */ `
in vec3 vP,vN;
in vec4 vC,fA,vB,vI;
in vec2 vUv;
uniform sampler2D tRefl,tReflV;
uniform vec4 uCarA[16],uCarB[16];
uniform int uCarN;
uniform float uCheap;
uniform vec2 uProjK;
uniform vec4 uCrk[CRACKS],uHol[HOLES];
float bx(vec2 d,vec2 h,float s){
  vec2 q=abs(d)-h;
  return smoothstep(s,-s,max(q.x,q.y));
}
void main(){
  vec4 vA=fA;
  if(vP.x>11.4||vP.x<-29.2)vA.w=0.;
  vec3 p=vP;
  float s=uS-p.z;
  vec3 v=uCam-p;
  float dist=length(v);
  v/=dist;
  float on=vA.z,led=vB.x,tun=vA.w;
  float X=p.x<-8.95?-17.9-p.x:p.x;
  vec2 q=vec2(p.x,s);
  float aa=max(fwidth(p.x),.004),as=max(fwidth(p.z),.004);
  vec4 nA=texture(tNoise,q/8.),nB=texture(tNoise,q/64.+vec2(.37+s/512.,.37)),nC=texture(tNoise,vec2(p.x,s*.125)/2.),
    nD=texture(tNoise,q*1.);
  float near=exp(-dist*.05);
  float road=smoothstep(10.6+aa,10.6-aa,X+.4*(nA.g-.5));
  vec3 alb;
  float wet=uWet*(1.-tun*.88);
  float pud=0.,rough=.9;
  float mark=0.,wear=0.;
  float xl=mod(X+7.2,3.6)-1.8,lane=floor((X+7.2)/3.6);
  float trk=exp(-sq((abs(xl)-.80)/.27))*step(-7.2,X)*step(X,7.2);
  float ud=uOver.y<.5?0.:smoothstep(5.7,4.7,abs(p.z-uOver.x)+2.2*(nB.r-.5)+1.4*(nA.g-.5));
  wet*=1.-ud*(.90-.42*trk); // под путепроводом сухо, вода только в колеях
  {
    float a=.074+(nA.r-.5)*.030+(nD.a-.5)*.045*near+(nB.r-.5)*.02;
    a*=1.-.20*trk;
    float cell=floor(s/32.);
    float h=hash2(vec2(cell,lane+31.));
    if(h<.13&&X>-7.2&&X<7.2)a*=.70;
    else if(h>.93)a*=1.20;
    {
      float rs=smoothstep(.17+aa,.17-aa,abs(abs(X)-7.46))*smoothstep(.16,.05,as);
      a*=1.-.62*rs*smoothstep(-.1,.5,cos(s*20.944));
    } // шумовая полоса
    a*=1.-.10*trk;
    float seam=smoothstep(.035+aa,.0,abs(abs(xl)-1.62+.10*(nC.g-.5)))*.5*step(.35,nB.b+.3);
    a*=1.-seam;
    float crk=smoothstep(.80,.93,nA.b)*near;
    a*=1.-.5*crk;
    alb=vec3(a,a*.985,a*.96);
    // разметка
    float dash=smoothstep(.165+as/16.,.165-as/16.,abs(fract(s/16.)-.5));
    dash=mix(dash,.33,sat(as/9.));
    float ln=0.,w=.085;
    ln=max(ln,smoothstep(w+aa,w-aa,min(abs(X),min(abs(X-3.6),abs(X+3.6))))*dash);
    ln=max(ln,smoothstep(.11+aa,.11-aa,min(abs(X-7.2),abs(X+7.2))));
    ln*=min(1.,.17/(aa*1.2)+.15);
    wear=smoothstep(.16,.46,nA.g*.7+nD.r*.35+nC.r*.12);
    mark=ln*wear;
    alb=mix(alb,vec3(.46,.45,.41),mark*.92);
    pud=smoothstep(.50,.70,nB.g*.80+(texture(tNoise,vec2(p.x/96.+.13,s/409.6)).g-.5)*.62+trk*.13+(nA.g-.5)*.30
      +smoothstep(6.9,9.6,X)*.12-.12)*wet;
    alb*=mix(1.,.56,wet*(1.-mark*.5));
  }
  // износ: заплатки, битумные «змейки», поперечные швы и выбоины
  float tar=0.;
  if(X>-7.6&&X<7.6){
    float c64=floor(s/64.),ph=hash2(vec2(c64,lane+7.));
    if(ph<.30){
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
      float d=p.z+k.x+k.y*p.x;
      if(abs(d)>.8+as)continue;
      float w1=texture(tNoise,vec2(p.x*.11,k.z)).r-.5,w2=texture(tNoise,vec2(p.x*.9,k.z+.3)).g-.5;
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
  float soil=1.-road;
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
    alb=mix(alb,gr,soil);
    pud*=road;
  }
  // свет фонарей с тенями от машин
  vec3 E=ambient(vec3(0.,1.,0.),vA,vB)*1.7*(1.-.6*und(p));
  vec3 LP4[4];
  vec3 LE[4];
  vec3 lc=lampCol(led)*on*330.;
  int m=0;
  if(on>.01){
    for(int f=0;f<2;f++){
      float off=f==0?0.:.5,g=s/LP-off,k=floor(g+.5),sd=g>k?1.:-1.;
      for(int j=0;j<2;j++){
        float kk=k+float(j)*sd;
        vec3 l=vec3(f==0?-5.5:8.7,10.4,uS-(kk+off)*LP)-p;
        float r2=dot(l,l);
        l*=inversesqrt(r2);
        LP4[m]=l;
        LE[m]=lc*lampOn(kk*2.+float(f))*brg(p,uS-(kk+off)*LP)*(l.y*l.y*(.45+1.1*(1.-l.y))/r2);
        m++;
      }
    }
  }
  float ao=1.;
  vec3 pool=vec3(0.);
  vec4 sh=vec4(1.);
  for(int i=0;i<uCarN;i++){
    vec4 a=uCarA[i],b=uCarB[i];
    vec2 d=p.xz-a.xy;
    if(abs(d.x)>11.||abs(d.y)>a.w+38.)continue;
    float cy=cos(b.x),sy=sin(b.x);
    vec2 dl=vec2(d.x*cy+d.y*sy,-d.x*sy+d.y*cy);
    if(abs(dl.y)<a.w+9.){
      ao*=1.-.93*bx(dl,a.zw-vec2(.04,.10),.34)*mix(1.,.6,bx(dl,a.zw+.2,.4)*0.+0.);
      if(uCheap<.5)for(int j=0;j<m;j++){
        vec2 o=LP4[j].xz/LP4[j].y;
        o=vec2(o.x*cy+o.y*sy,-o.x*sy+o.y*cy);
        float h=b.w;
        sh[j]*=1.-.96*max(bx(dl+o*h*.34,a.zw,.07+h*.05),bx(dl+o*h*.86,a.zw*vec2(.84,.62),.10+h*.09));
      }
    }
    float f=-dl.y-a.w,bk=dl.y-a.w;
    if(f>0.&&f<38.)pool+=vec3(1.,.88,.68)*b.z*46.*exp(-sq(dl.x/(.27*f+.75)))/(f*f+16.)*smoothstep(.1,2.2,f);
    if(bk>.3&&bk<14.){
      float hb=bk*bk+.72;
      pool+=vec3(1.,.035,.015)*(1.1+10.*b.y)*exp(-sq(dl.x/(.42*bk+.75))-2.4/(bk*bk))*.85/(hb*sqrt(hb))*step(.01,b.z
        +b.y);
    }
  }
  for(int j=0;j<m;j++)E+=LE[j]*sh[j];
  {
    float df=max(p.z+uTun.x,-uTun.y-p.z);
    if(df>0.&&df<60.)E+=vec3(.62,.44,.235)*.62*(1.-df/sqrt(df*df+33.))*smoothstep(13.,6.,abs(X-1.))*(1.-tun);
  }
  E*=ao;
  E+=pool*mix(1.,.6,wet);
  vec3 bd=uBeam.xyz-p;
  float bl=length(bd);
  vec3 hb=beamE(p);
  E+=hb*(bd.y/bl+.140*(1.-.35*wet))+shotE(p,vec3(0.,1.,0.))*ao;
  vec3 c=alb*E/PI;
  c+=vec3(1.,.96,.86)*mark*hb*.055*mix(1.,.45,wet); // стеклошарики разметки
  // мокрое отражение: плоское, растянутое по вертикали, как на настоящем асфальте
  vec3 r0=vec3(-v.x,v.y,-v.z);
  float F=.022+.978*pow(1.-sat(v.y),5.);
  float k=mix(mix(.34,.58,trk)*wet,1.,pud)*road*(1.-mark*.35);
  k=mix(k,.72*wet+.12,tar*(1.-pud));
  k=mix(k,.30,tun*(1.-pud));
  float gz=max(v.y,.012);
  vec2 sl=(vec2(nD.r,nC.r)-.5)*mix(.085,.012,pud)*mix(.35,1.,near)+(nA.rg-.5)*mix(.030,.006,pud);
  rough=mix(mix(.30,.21,trk),.055,pud);
  rough=mix(rough,.13,tar*(1.-pud));
  rough=mix(.42,rough,sat(wet*1.4));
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
    rf=mix(rs,rf,sat(pud*1.15));
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y)*vec3(1.,0.,1.)*.8);
    vec3 le=vec3(0.);
    if(tun>.01)le=env(p,rr,rough,vA,vB)*tun*.8;
    c=mix(c,rf+le,sat(F*k*ao));
    c+=le*F*k*.35*ao;
    vec3 ns=normalize(vec3((nD.r-.5)*.10+(nA.r-.5)*.05,1.,(nD.a-.5)*.09*near+(nC.r-.5)*.07)*vec3(mix(1.,.12,pud),1.,
      mix(1.,.12,pud)));
    float al=mix(mix(.17,.115,nA.g)*(1.-.26*trk)*(1.-.45*tar),.022,pud);
    c+=lampStreaks(p,v,ns,al,on,led)*wet*road*(1.-mark*.25)*mix(.62,1.,pud)*mix(.35,1.,ao);
  } else{
    vec3 rr=normalize(r0+vec3(sl.x,0.,sl.y));
    c=mix(c,env(p,rr,rough,vA,vB),sat(F*k*ao));
    if(road>.01){
      vec3 ns=normalize(vec3((nA.r-.5)*.06+(nC.g-.5)*.05,1.,(nC.r-.5)*.07)*vec3(mix(1.,.2,pud),1.,mix(1.,.2,pud)));
      c+=lampStreaks(p,v,ns,mix(mix(.145,.095,nA.g),.028,pud),on,led)*wet*road*(1.-mark*.25)*mix(.40,.85,pud)*mix(.35,
        1.,ao);
    }
  }
  outC=vec4(safe(fog(c,vP,vA,vB)),.5);
}`;
