// Шейдер живых растений: кора, листва, хвоя и трава на настоящей сетке. Ветер гнёт ствол, качает ветки и дрожит листом,
// проехавшая машина прижимает траву и низкие ветки. Свет тот же, что у всего мира, но на точку экрана считаются только
// свои фары на коре: у них резкая граница и тени. Остальное складывают вершины. DIM — дальний лес: по вершинам всё.
import * as THREE from 'three';
import { FRAG, GATHER, GATHERED, LIGHT, STAND, VEIL, VERT } from '../../draw/glsl.js';
import { ROWS } from '../../grow/leaf.js';

export const WAKES = 6;
const OUT = way => /* glsl */ `
${way} vec3 vP,vN,vO,vU;
${way} vec3 vC,vD,vAm; // средняя лампа и рассеянный свет
${way} vec3 vOwn; // свои фары — для листвы и травы: веточка меньше полуметра, на ней хватает и вершин
${way} vec4 vFog;
${way} float vAo;
flat ${way} vec2 vI; // видимость и случайное
`,
  // всё, что нужно свету, в одном месте: и для леса, и для отдельного листа
  LIT = /* glsl */ `
void shine(){
#ifndef CAST
  vec4 A=rd(-vP.z,3),B=rd(-vP.z,4);
  A.w=0.;
  gather(vP,vW,A.z,B.x,vC,vD);
  vOwn=vec3(0.);
#ifdef DIM
  vec3 own=beamE(vW);
  float k=dot(vC,vec3(.3,.6,.1)),q=dot(own,vec3(.3,.6,.1));
  vD=(vD*k+normalize(vH)*q)/max(k+q,1e-6);
  vC+=own;
#else
  if(vU.z>9.5)vOwn=beamE(vW);
#endif
  vAm=ambient(normalize(vN),A,B)*1.3;
  vFog=veil(vP,length(vV),A,B);
#endif
}
`;
export const woodVS =
  VERT +
  STAND +
  LIGHT +
  GATHER +
  VEIL +
  OUT('out') +
  LIT +
  /* glsl */ `
in vec4 aN,iA,iB; // нормаль и затенение; место; размер, наклон, случайное, поворот
in vec3 aU,aW; // место в атласе и вид поверхности; своя волна ветки, гибкость, дрожь
uniform float uBase;
uniform vec2 uMe;
uniform vec4 uLod; // откуда проявляется, где в полную силу, где начинает и где кончает исчезать
uniform vec4 uWake[${WAKES}]; // машины рядом: x, z, скорость вперёд, половина ширины
void main(){
  vec3 at=vec3(iA.x,iA.y,-(iA.z-uBase));
  float far=length(vec2(at.x-uMe.x,at.z-2.-uMe.y)),fade=(iA.w>.5&&iA.w<1.5?1.:smoothstep(uLod.x,uLod.y,far))*(1.-smoothstep(uLod.z,uLod.w,far)); // iA.w: 1 — дерево в глубине, подробной сетки у него нет; от 2 — его задела машина
  if(fade<.004){
    gl_Position=vec4(2.,2.,2.,1.);
    return;
  }
  // растение, которое целиком за краем кадра, дальше не считаем: ветер и свет — самое дорогое в этом шейдере
#ifndef CAST
  {
    vec3 q=(viewMatrix*vec4(rd(-at.z,0).xyz+rd(-at.z,1).xyz*at.x,1.)).xyz;
#ifdef SOFT
    float R=2.4;
#else
    float R=6.5;
#endif
    float e=1./projectionMatrix[0][0];
    if(q.z>R||abs(q.x)>e*max(-q.z,0.)+R*sqrt(1.+e*e)){
      gl_Position=vec4(2.,2.,2.,1.);
      return;
    }
  }
#endif
  float k=iB.x,rnd=iB.z,c=cos(iB.w),s=sin(iB.w);
  vec3 p=position*k,n=aN.xyz;
  vO=p+vec3(rnd*37.,rnd*11.,0.);
  if(iA.w<1.5)p.x+=iB.y*p.y*p.y; // сгибается к дороге
  p=vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x);
  n=vec3(c*n.x+s*n.z,n.y,c*n.z-s*n.x);
  if(iA.w>1.5&&p.y>.45){
    // клонится и падает на изломе ствола
    float a=iA.w-2.,ct=cos(iB.y),st=sin(iB.y);
    vec3 ax=vec3(sin(a),0.,-cos(a));
    p.y-=.45;
    p=p*ct+cross(ax,p)*st+ax*dot(ax,p)*(1.-ct);
    n=n*ct+cross(ax,n)*st+ax*dot(ax,n)*(1.-ct);
    p.y+=.45;
  }
  // порывы идут по лесу волнами: одна и та же волна проходит по всем деревьям
  vec2 w=uAir.xy;
  float force=length(w),g=texture(tNoise,(at.xz-w*uTime)*.011).r,push=.3+1.3*g,h=max(p.y,0.);
  float ph=(aW.x+rnd)*6.283,t=uTime;
#ifdef SOFT
  vec2 lean=w*.030*push*h+vec2(.8,.6)*sin(t*(2.2+rnd)+ph+at.z*.4)*(.02+.006*force)*h;
#else
  vec2 lean=w*.00021*push*h*h+vec2(.7,.5)*sin(t*(.8+.4*rnd)+rnd*40.)*(.0006+.00012*force)*h*h;
#endif
  p.xz+=lean;
  p.y-=dot(lean,lean)*.5/max(h,.3);
  p+=vec3(sin(t*(1.7+aW.x*1.3)+ph),.7*sin(t*(2.3+aW.x)+ph*1.7),cos(t*(1.4+aW.x)+ph*1.3))*aW.y*(.012+.0085*force*push)*k;
  p+=n*sin(t*(8.+7.*aW.x)+ph*5.+position.x*7.+position.z*5.)*aW.z*(.003+.0022*force*push);
  // воздух от машин: у носа расталкивает в стороны, за кормой тянет за собой
  for(int i=0;i<${WAKES};i++){
    vec4 q=uWake[i];
    if(q.w<=0.)continue;
    vec2 d=at.xz+p.xz-q.xy;
    float v=abs(q.z),dz=d.y*sign(q.z); // dz>0 — позади машины
    float A=sat2(v/32.)*exp(-max(abs(d.x)-q.w,0.)/1.5)*exp(-h/2.4)*smoothstep(-5.,-1.,dz)*exp(-max(dz-1.,0.)/(2.+v*.22));
    if(A<.004)continue;
    float nose=exp(-sq2(dz/2.6));
    p+=vec3(sign(d.x)*(.25+.55*nose),-.35,-sign(q.z)*(.55-.4*nose))*A*min(h*1.1,1.3)*(.25+aW.y);
  }
  vP=at+p;
  vN=n;
  vU=aU;
  vAo=aN.w;
  vI=vec2(fade,rnd);
  gl_Position=stand(vP);
  shine();
}`.replace(
    'void main(){',
    'float sat2(float x){ return x*x/(1.+x*x)*1.6; }\nfloat sq2(float x){ return x*x; }\nvoid main(){',
  );
export const woodFS =
  FRAG +
  GATHERED +
  OUT('in') +
  /* glsl */ `
uniform sampler2D tLeaf,tLeafN;
// узор коры на точку ствола: без шва, с двух сторон, поперёк нормали
vec4 barkAt(vec3 q,vec3 n,vec2 k){
  vec2 w=abs(n.xz);
  w/=w.x+w.y+1e-4;
  return texture(tNoise,vec2(q.z,q.y)*k)*w.x+texture(tNoise,vec2(q.x+.37,q.y)*k)*w.y;
}
void main(){
  int kind=int(vU.z+.5);
  vec3 v=vV,n=normalize(vN);
  float dist=length(v),cov=1.,rough=.9,trans=0.,gloss=0.;
  v/=dist;
  vec3 alb;
  // проявление и исчезновение — зерном, а не прозрачностью
  float dz=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vI.y*97.,256.)),0).a;
  if(vI.x<.999&&dz>vI.x)discard;
#ifdef CAST
  if(kind>=10&&kind<30&&texture(tLeaf,vU.xy).a<.4)discard;
  outC=vec4(1.);
  return;
#endif
  if(kind>=30){
    // травинка: у корня тёмная и зелёная, к концу желтее
    if(dot(n,v)<0.)n=-n;
    vec3 a=mix(vec3(.020,.034,.010),vec3(.070,.098,.024),vU.x),b=mix(vec3(.070,.046,.018),vec3(.235,.165,.070),vU.x);
    alb=mix(a,b,vU.y);
    n=normalize(n+vec3(0.,.5,0.));
    trans=.55;
    gloss=.35;
  } else if(kind>=10){
    vec2 size=vec2(textureSize(tLeaf,0)),dx=dFdx(vU.xy)*size,dy=dFdy(vU.xy)*size;
    float lod=max(.5*log2(max(max(dot(dx,dx),dot(dy,dy)),1e-6)),0.);
    vec4 t=texture(tLeaf,vU.xy);
    float a=t.a*(1.+min(lod,5.)*.28);
    cov=clamp((a-.45)/max(fwidth(a),1e-4)+.5,0.,1.);
    // вдали листья мельче пикселя: ветка становится прозрачной дымкой, а не лопаткой
    cov=mix(cov,sat(t.a*1.25+(dz-.5)*.4),smoothstep(1.6,3.4,lod));
    if(cov<.06)discard;
    alb=t.rgb/max(t.a,.25);
    bool needle=kind==14||kind==15||kind==18;
#ifndef DIM
    // каждый лист на веточке повёрнут по-своему: наклон лежит в карте нормалей
    vec3 m=texture(tLeafN,vU.xy).rgb/max(t.a,.25);
    vec2 e=(m.xy*2.-1.)*.95;
    vec3 px=dFdx(vP),py=dFdy(vP);
    vec2 ux=dFdx(vU.xy),uy=dFdy(vU.xy);
    vec3 T=px*uy.y-py*ux.y,B=py*ux.x-px*uy.x;
    float q=inversesqrt(max(max(dot(T,T),dot(B,B)),1e-20));
    if(dot(n,v)<0.)n=-n;
    n=normalize(n+(T*e.x+B*e.y)*q*(ux.x*uy.y-ux.y*uy.x<0.?-1.:1.));
    alb*=.55+.45*m.z;
#endif
    alb*=needle?vec3(.62,.60,.50):vec3(.66,.64,.60);
    trans=needle?.15:.7;
    gloss=needle?.15:.5;
  } else{
    vec3 q=vO;
    vec4 a=barkAt(q,n,vec2(1.7,.42));
#ifdef DIM
    vec4 b=a,c=a;
#else
    vec4 b=barkAt(q,n,vec2(5.2,1.3)),c=barkAt(q,n,vec2(.45,.21));
#endif
    float near=smoothstep(34.,6.,dist);
    float hgt;
    if(kind==1){
      // берёза: белая, с чёрными чёрточками поперёк и грубым низом
      vec4 l=barkAt(q,n,vec2(.9,5.5));
      float dash=smoothstep(.60,.72,l.r)*smoothstep(.35,.6,a.g),low=smoothstep(1.7,.1,vP.y-iABase());
      alb=mix(vec3(.50,.47,.42)*(.8+.35*c.g),vec3(.030,.026,.022),max(dash,low*smoothstep(.35,.62,a.r+.15*b.r)));
      hgt=.5-.5*max(dash,low*a.r);
    } else{
      float rid=smoothstep(.20,.75,a.b*.62+b.b*.30+.10*b.r);
      hgt=rid;
      vec3 deep,top;
      if(kind==0){
        // сосна: внизу серо-бурые плиты, выше — рыжая чешуя
        float up=smoothstep(3.5,9.5,vP.y+2.*c.g);
        // отражает как настоящая: внизу 19, 13 и 10 % красного, зелёного и синего, наверху 29, 15 и 7
        deep=mix(vec3(.072,.050,.037),vec3(.155,.074,.038),up);
        top=mix(vec3(.310,.215,.158),vec3(.425,.225,.108),up)*(.65+.6*b.g);
        hgt=mix(hgt,.6+.4*b.r,up*.6);
      } else if(kind==3){
        // ель: серо-бурая чешуя с пятнами лишайника
        deep=vec3(.075,.060,.048);
        top=mix(vec3(.245,.205,.168),vec3(.250,.262,.215),smoothstep(.52,.70,c.g))*(.7+.5*b.g);
      } else if(kind==4){
        // осина: гладкая оливковая кора с тёмными ромбами, у земли — грубая и чёрная
        float low=smoothstep(3.2,.4,vP.y+1.6*c.g),dia=smoothstep(.60,.74,barkAt(q,n,vec2(2.1,2.6)).r);
        deep=mix(vec3(.105,.112,.070),vec3(.024,.020,.016),low);
        top=mix(vec3(.200,.205,.135)*(1.-.75*dia),vec3(.100,.086,.068),low)*(.75+.4*b.g);
        hgt=mix(.6-.4*dia,hgt,low);
      } else{
        deep=vec3(.058,.049,.040);
        top=vec3(.255,.225,.190)*(.6+.7*b.g);
      }
      alb=mix(deep,top,rid);
      // мох у корней и с одной стороны
      float moss=smoothstep(1.5,.0,vP.y+1.2*(c.g-.5))*.8+smoothstep(.2,.9,n.x*.6+n.z*.5)*.45*smoothstep(5.,1.,vP.y);
      alb=mix(alb,vec3(.046,.053,.024)*(.5+b.r),sat(moss)*smoothstep(.35,.6,c.r+.3*b.g)*(kind==2?.6:.45));
    }
#ifndef DIM
    // рельеф: уклон высоты по экрану
    vec3 px=dFdx(vP),py=dFdy(vP),r1=cross(py,n),r2=cross(n,px);
    float det=dot(px,r1),hx=dFdx(hgt),hy=dFdy(hgt);
    n=normalize(abs(det)*n-sign(det)*(hx*r1+hy*r2)*.028*near);
    alb*=mix(1.,.55+.6*hgt,near);
#endif
  }
  alb*=mix(1.,.68,uWet);
  float ao=vAo;
  vec3 E=(gathered(n,vC,vD)*1.1+vAm)*ao,c;
#ifdef DIM
  c=alb*E/PI;
#else
  vec3 bd=normalize(vH),hb=vOwn;
  if(kind<10)hb=beamE(vW); // а на коре граница света и тени видны
  float nl=dot(n,bd),lit=trans>0.?max(nl,0.)*.82+.18+max(-nl,0.)*trans*.6:max(nl,0.),wet=ao*max(uWet*.9,gloss*.35);
  c=alb*(E+hb*lit*mix(ao,1.,.15))/PI;
  c+=(hb*.045*pow(max(dot(n,normalize(bd+v)),0.),22.)+vC*.02*pow(max(dot(n,normalize(vD+v)),0.),12.))*wet;
#endif
  outC=vec4(safe(c*vFog.a+vFog.rgb),cov);
}`.replaceAll('iABase()', '0.');

/** Прозрачность у растений — покрытие пикселя: метку скорости в альфе не трогаем */
export const COVER = {
  alphaToCoverage: true,
  blending: THREE.CustomBlending,
  blendSrc: THREE.OneFactor,
  blendDst: THREE.ZeroFactor,
  blendSrcAlpha: THREE.ZeroFactor,
  blendDstAlpha: THREE.OneFactor,
};
export const wood = (sh, own, defines = {}) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, ...own },
    vertexShader: woodVS,
    fragmentShader: woodFS,
    defines,
    side: THREE.DoubleSide,
    ...COVER,
  });

/** Отдельный лист: лежит, катится или летит. Освещает его тот же шейдер, что и листву */
const litterVS =
  VERT +
  STAND +
  LIGHT +
  GATHER +
  VEIL +
  OUT('out') +
  LIT +
  /* glsl */ `
in vec4 iA,iB; // место и номер листа; поворот, вокруг чего наклонён, наклон, длина
uniform float uBase;
vec3 around(vec3 p,vec3 a,float t){ return p*cos(t)+cross(a,p)*sin(t)+a*dot(a,p)*(1.-cos(t)); }
void main(){
  float c=cos(iB.x),s=sin(iB.x);
  vec3 p=position*iB.w,n=normal,a=vec3(cos(iB.y),0.,sin(iB.y));
  p=around(vec3(c*p.x+s*p.z,p.y,c*p.z-s*p.x),a,iB.z);
  n=around(vec3(c*n.x+s*n.z,n.y,c*n.z-s*n.x),a,iB.z);
  vP=vec3(iA.x,iA.y,-(iA.z-uBase))+p;
  vN=n;
  vO=p;
  float row=floor(iA.w/8.),col=iA.w-row*8.;
  vU=vec3((col+uv.x)/8.,1.-(${ROWS * 2 - 4}.+row+1.-uv.y)/${ROWS * 2}.,29.);
  vAo=1.;
  vI=vec2(1.,fract(iA.w*.37));
  gl_Position=stand(vP);
  shine();
}`;
export const litterMat = (sh, pic) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: { ...sh, tLeaf: { value: pic.leaf }, tLeafN: { value: pic.leafN } },
    vertexShader: litterVS,
    fragmentShader: woodFS,
    side: THREE.DoubleSide,
    ...COVER,
  });
