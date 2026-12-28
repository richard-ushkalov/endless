// Шейдер ржи. У каждого стебля своя дуга: её гнут ветер, воздух от машин и собственный колос. Крайние клонятся на дорогу.
// Перед бампером стебель упирается в него, верхушка по инерции падает на капот, а корень уже уходит под машину и стягивает
// её за собой. Где проехали колёса, рожь лежит: это помнит карта view/trample.js.
import * as THREE from 'three';
import { FRAG, GATHER, GATHERED, LIGHT, STAND, VEIL, VERT } from '../../draw/glsl.js';
import { KIND, TALL } from '../../grow/rye.js';
import { COVER } from './wood.js';

/** Сторона карты примятости, м */
export const SPAN = 64;
/** Сколько света своих фар доходит до точки в поле. e — сколько метров от края ржи до неё, up — доля роста */
export const SIFT = /* glsl */ `
uniform vec2 uDeep; // на сколько метров фары заехали в рожь: слева и справа; меньше нуля — столько до неё осталось
float sift(float far,float e,float deep,float up){
  float part=deep>=0.?1.:clamp(e/max(e-deep,1e-3),0.,1.);
  return exp(-mix(.62,.20,up*up)*far*part);
}
`;
const OUT = way => /* glsl */ `
${way} vec3 vP,vN,vU; // vU: поперёк стебля, вдоль него, что это
${way} vec3 vC,vD,vAm,vOwn;
${way} vec4 vFog;
flat ${way} float vRnd;
`;
const cropVS =
  VERT +
  STAND +
  LIGHT +
  GATHER +
  VEIL +
  SIFT +
  OUT('out') +
  /* glsl */ `
in vec4 aS,aV; // рост, куда клонится, очередь, случайное; край ленты, что это, доля вдоль, куда смотрит лист
in vec4 iA,iB,iC; // место и случайное; поворот, размер, метры от края поля, сторона дороги; место в мире, курс дороги
uniform float uBase;
uniform vec2 uMe;
uniform sampler2D tTramp;
uniform vec4 uNose; // своя машина: поперёк дороги, высота земли под ней, курс, разогналась ли
uniform vec4 uHalf; // половина длины и ширины; мнёт ли бампер; рожь ли рядом
uniform vec4 uWake[6];
const float TALL=${TALL.toFixed(3)},LIP=.46; // рост; на какой высоте бампер встречает стебель
// верх кузова в z метрах за носом
float hood(float z){ return .72+.10*smoothstep(0.,.29,z)+.156*smoothstep(.25,1.75,z)+.41*smoothstep(1.7,2.45,z); }
// дуга стебля: вбок, вверх, угол; всё в долях длины. С девяти десятых начинается колос, он клонится сильнее
vec3 bow(float t,float a,float nod){
  float k=min(t,.9)*a,q=max(t-.9,0.)*10.,m=k+nod*q*.5;
  vec2 p=a>.02?vec2(1.-cos(k),sin(k))/a:vec2(.5*k,1.)*min(t,.9);
  return vec3(p+.1*q*vec2(sin(m),cos(m)),k+nod*q);
}
vec3 fell(vec3 p,vec2 d,float a){ // повалить вокруг корня в сторону d
  vec3 x=vec3(d.y,0.,-d.x);
  float c=cos(a),s=sin(a);
  return p*c+cross(x,p)*s+x*dot(x,p)*(1.-c);
}
void none(){ gl_Position=vec4(2.,2.,2.,1.); }
void main(){
  vec3 at=vec3(iA.x,iA.y,-(iA.z-uBase));
  float z0=at.z,far=length(at.xz-uMe);
  vec3 P0=rd(-z0,0).xyz,R0=rd(-z0,1).xyz,U0=rd(-z0,2).xyz,B0=cross(R0,U0);
  {
    vec3 q=(viewMatrix*vec4(P0+R0*at.x+U0*(at.y+1.),1.)).xyz;
    float e=1./projectionMatrix[0][0];
    if(q.z>1.7||abs(q.x)>e*max(-q.z,0.)+1.7*sqrt(1.+e*e)){
      none();
      return;
    }
  }
  // вдали стеблей меньше, зато каждый толще: стена остаётся сплошной
#ifdef PLAIN
  float need=.21;
#else
  float need=mix(mix(1.1,.518,smoothstep(1.7,3.6,far)),.21,smoothstep(5.4,8.8,far));
#endif
  float end=1.-smoothstep(78.,94.,far),keep=clamp((need-aS.z)*30.,0.,1.)*end;
  if(keep<.01){
    none();
    return;
  }
  int kind=int(aV.y+.5);
  float rnd=aS.w,cr=cos(iB.x),sr=sin(iB.x),ch=cos(iC.z),sh=sin(iC.z),H=TALL*(.84+.26*aS.x)*iB.y*mix(.4,1.,end);
  vec2 o=position.xz*iB.y,q=vec2(cr*o.x+sr*o.y,cr*o.y-sr*o.x);
  at.xz+=q;
  // где проехали колёса, рожь лежит
  vec4 tr=textureLod(tTramp,(iC.xy+vec2(ch*q.x-sh*q.y,sh*q.x+ch*q.y))/${SPAN.toFixed(1)},0.);
  vec2 dw=tr.gb*2.-1.,down=vec2(ch*dw.x+sh*dw.y,ch*dw.y-sh*dw.x);
  float lie=smoothstep(.12,.80,tr.r);
  // ветер идёт по полю волнами
  vec2 w=uAir.xy;
  float force=length(w),g=textureLod(tNoise,(vec2(at.x,at.z-uS)-w*uTime)*.013,0.).r,push=.3+1.3*g,e=max(iB.z+iB.w*q.x,0.),turn=aS.y*6.283+iB.x;
  vec2 lean=vec2(cos(turn),sin(turn))*(.04+.13*rnd)+w*.012*push
    +vec2(.8,.6)*sin(uTime*(1.5+rnd)+rnd*40.+at.x*.7+(at.z-uS)*.5)*(.018+.006*force);
  lean.x-=iB.w*exp(-e/.26)*(.10+.95*rnd*rnd*rnd);
  for(int i=0;i<3;i++){
    vec4 k=uWake[i];
    if(k.w<=0.)continue;
    vec2 d=at.xz-k.xy;
    float v=abs(k.z),dz=d.y*sign(k.z),A=min(v/30.,1.5)*exp(-max(abs(d.x)-k.w,0.)/1.1)*smoothstep(-3.5,-.5,dz)*exp(-max(dz-1.,0.)/(2.+v*.2));
    lean+=vec2(sign(d.x)*(.15+.45*exp(-dz*dz/7.)),-sign(k.z)*.6)*A;
  }
  // своя машина: перед носом стебли клонятся вперёд, вдоль бортов — наружу
  vec2 fw=vec2(sin(uNose.z),-cos(uNose.z)),rt=vec2(-fw.y,fw.x),rel=at.xz-vec2(uNose.x,0.);
  float lx=dot(rel,rt),back=uHalf.x-dot(rel,fw),own=smoothstep(uHalf.y+.08,uHalf.y-.02,abs(lx)); // back — метры за носом
  lean+=rt*sign(lx)*.75*uHalf.w*smoothstep(uHalf.y+.5,uHalf.y,abs(lx))*smoothstep(-.2,.3,back)*smoothstep(2.*uHalf.x+.6,2.*uHalf.x,back);
  lean+=fw*.40*uHalf.z*own*smoothstep(-.45,0.,back)*step(back,0.);
  lean*=1.-lie;
  float a=length(lean),t=position.y,nod=.35+1.25*rnd;
  vec2 D=a>1e-4?lean/a:vec2(1.,0.);
  a=min(a,1.35);
  vec3 b=bow(t,a,nod),p=vec3(D.x*b.x,b.y,D.y*b.x)*H,T=vec3(D.x*sin(b.z),cos(b.z),D.y*sin(b.z));
  float on=0.,L=t*H,l1=length(vec2(back,LIP));
  if(uHalf.z>.01&&own>.01&&back>0.&&back<2.4){
    // корень за бампером: до него стебель натянут, остальное откинуто на капот
    on=own*uHalf.z*smoothstep(0.,.10,back)*smoothstep(2.4,2.,back);
    float ph=mix(-.6,1.40,uNose.w)*smoothstep(0.,.75,back)+.25*(rnd-.5);
    vec3 F=vec3(fw.x,0.,fw.y),c=F*(back+.03)+vec3(rt.x,0.,rt.y)*lx*.04+vec3(0.,LIP,0.),up=vec3(-F.x*sin(ph),cos(ph),-F.z*sin(ph));
    p=mix(p,L<l1?c*(L/l1):c+up*(L-l1),on);
    T=normalize(mix(T,L<l1?c/l1:up,on));
    lie*=1.-on;
  }
  if(lie>.01){
    vec2 d=normalize(down+vec2(cos(turn),sin(turn))*.28+1e-4);
    float f=lie*(1.44+.10*rnd);
    p=fell(p,d,f);
    T=fell(T,d,f);
    p.y+=lie*(.02+.10*rnd);
  }
  if(kind==${KIND.LEAF}){
    // сухой лист: отходит от стебля вверх и падает
    float j=aV.z,f=aV.w*6.283+turn,l=(.13+.15*fract(aV.w*7.3))*(1.-.6*lie);
    vec2 d=vec2(cos(f),sin(f));
    p+=vec3(d.x*j,.55*j-1.15*j*j,d.y*j)*l;
    T=normalize(vec3(d.x,.55-2.3*j,d.y));
  }
  vec3 P=at+p;
  if(uHalf.w>.01&&L>l1*on){
    // кузов непрозрачен для стебля: он ложится сверху
    vec2 r=P.xz-vec2(uNose.x,0.);
    float z=uHalf.x-dot(r,fw);
    if(abs(dot(r,rt))<uHalf.y-.03&&z>0.&&z<2.*uHalf.x)P.y=max(P.y,uNose.y+hood(z)+.012+.035*rnd);
  }
  // лента повёрнута к глазу. Тоньше точки экрана стебель не бывает: иначе он мерцает
  standIn(P,P0+B0*(P.z-z0),R0,U0);
  float d=length(vV),px=2.*d/(projectionMatrix[1][1]*uRes.y),wide=pow(min(1.1/need,5.),.62);
  vec3 v=vV/d,S=cross(T,v);
  S*=inversesqrt(max(dot(S,S),1e-6));
  float r=kind==${KIND.EAR}?.036*mix(1.,wide,.5):max((kind==${KIND.LEAF}?.0050*(1.-.9*aV.z):.0027-.0010*t)*wide,px*.62);
  P+=S*(aV.x*r*keep);
  vec3 n=normalize(v-T*dot(v,T)+S*(aV.x*(kind==${KIND.LEAF}?.35:1.2)));
  gl_Position=standIn(P,P0+B0*(P.z-z0),R0,U0);
  vP=P;
  vN=n;
  vU=vec3(aV.x,aV.z,aV.y);
  vRnd=rnd;
  vec4 A=rd(-P.z,3),B=rd(-P.z,4);
  A.w=0.;
  gather(P,vW,A.z,B.x,vC,vD);
  // свет сверху глохнет между стеблями, сбоку — за первыми рядами
  float up=sat((P.y-iA.y)/1.75),in_=max(e-.25,0.),open=mix(mix(.10,.55,exp(-in_*1.6)),1.,up*up);
  vC*=mix(exp(-in_*1.1)*mix(.7,1.,up),open,sat(vD.y));
  float deep=iB.w>0.?uDeep.y:uDeep.x,lamp=length(vH);
  // фара — не точка: вплотную к ней светло, но не ярче самого стекла
  vOwn=beamE(vW)*sift(lamp,e,deep,up)*(lamp*lamp+2.5)/(lamp*lamp+8.);
  // вплотную к стеблям свет рассеивается о них и светит во все стороны
  vOwn+=HEAD*.010*sat(deep*2.+1.)*exp(-lamp*1.1)/(lamp*lamp+.5)*(uHead[0].w+uHead[1].w)*.5;
  vAm=ambient(n,A,B)*1.3*open;
  vFog=veil(P,d,A,B);
}`;
const cropFS =
  FRAG +
  GATHERED +
  OUT('in') +
  /* glsl */ `
uniform sampler2D tEar;
void main(){
  int kind=int(vU.z+.5);
  vec3 v=normalize(vV),n=normalize(vN),alb;
  float cov=1.,trans=.3;
  if(kind==${KIND.EAR}){
    vec2 uv=vec2(vU.x*.5+.5,vU.y),size=vec2(textureSize(tEar,0)),dx=dFdx(uv)*size,dy=dFdy(uv)*size;
    float lod=max(.5*log2(max(max(dot(dx,dx),dot(dy,dy)),1e-6)),0.);
    vec4 t=texture(tEar,uv);
    float a=t.a*(1.+min(lod,5.)*.30);
    cov=mix(clamp((a-.42)/max(fwidth(a),1e-4)+.5,0.,1.),sat(t.a*1.35),smoothstep(1.4,3.2,lod));
    if(cov<.06)discard;
    alb=t.rgb/max(t.a,.25)*(.72+.45*vRnd);
    trans=.4;
  } else if(kind==${KIND.LEAF})alb=mix(vec3(.23,.165,.072),vec3(.36,.27,.135),vRnd)*(.75+.4*vU.y);
  else{
    // у земли стебель ещё зеленоватый, выше — солома; на узлах темнее
    float node=smoothstep(.030,.012,abs(fract(vU.y*4.+vRnd)-.5));
    alb=mix(vec3(.150,.140,.052),vec3(.42,.315,.150),smoothstep(.05,.6,vU.y))*(.72+.45*vRnd)*(1.-.45*node);
  }
  alb*=mix(1.,.70,uWet);
  vec3 bd=normalize(vH);
  float nl=dot(n,bd),lit=max(nl,0.)*.86+.14+max(-nl,0.)*trans;
  vec3 c=alb*(gathered(n,vC,vD)*1.1+vAm+vOwn*lit)/PI;
  c+=(vOwn*.055*pow(max(dot(n,normalize(bd+v)),0.),18.)+vC*.02*pow(max(dot(n,normalize(vD+v)),0.),12.))*(.35+.65*uWet);
  outC=vec4(safe(c*vFog.a+vFog.rgb),cov);
}`;

export const crop = (sh, own, defines = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, ...own },
    vertexShader: cropVS,
    fragmentShader: cropFS,
    defines,
    side: THREE.DoubleSide,
    ...COVER,
  });
