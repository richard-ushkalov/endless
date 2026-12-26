// Конвейер кадра: зеркала -> отражение -> улица -> ореолы -> смаз -> салон -> bloom -> экспозиция -> «камера на груди».
import * as THREE from 'three';
import { LAMP_P } from '../road/plan.js';

const QV = 'precision highp float; out vec2 vQ; void main(){vQ=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
const H =
  'precision highp float; precision highp int; precision highp sampler2D; layout(location=0) out vec4 o; in vec2 vQ;\n';
const HF = THREE.HalfFloatType,
  LN = THREE.LinearFilter,
  MM = THREE.LinearMipmapLinearFilter;
const rt = (w, h, o = {}) => {
  const t = new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), {
    type: HF,
    minFilter: LN,
    magFilter: LN,
    depthBuffer: false,
    ...o,
  });
  t.texture.generateMipmaps = !!o.mips;
  if (o.mips) t.texture.minFilter = MM;
  return t;
};

class Pass {
  constructor(fs, uniforms = {}) {
    this.u = {};
    for (const k in uniforms) this.u[k] = { value: uniforms[k] };
    this.m = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: this.u,
      vertexShader: QV,
      fragmentShader: H + fs,
      depthTest: false,
      depthWrite: false,
    });
  }
}

const haloFS = /* glsl */ `
uniform sampler2D tDepth;
uniform mat4 uInvP;
uniform mat3 uCamR;
uniform vec3 uCam;
uniform vec4 uL[28];
uniform vec3 uLc[28];
uniform int uN;
uniform float uSig;
uniform vec4 uBm;
uniform vec3 uBi;
float beam(vec3 p){
  vec3 d=p-uBm.xyz;
  float c=cos(uBm.w),s=sin(uBm.w),f=d.x*s-d.z*c;
  if(f<.3)return 0.;
  float a=(d.x*c+d.z*s)/f,e=d.y/f-uBi.z;
  float ec=-.011+.085*smoothstep(.0,.30,a)*smoothstep(.75,.35,a);
  float lo=smoothstep(ec+.02,ec-.02,e)*(exp(-(e-ec)*(e-ec)*220.)+.35*exp(-(e-ec)*(e-ec)*25.))*(exp(-a*a*40.)
    +.4*exp(-a*a*4.7));
  float hi=exp(-a*a*34.-e*e*330.)*2.6;
  return (lo+hi*uBi.y)*uBi.x/(dot(d,d)+3.);
}
void main(){
  float z=texture(tDepth,vQ).r;
  vec4 h=uInvP*vec4(vQ*2.-1.,z*2.-1.,1.);
  vec3 pv=h.xyz/h.w;
  float T=min(length(pv),600.);
  vec3 d=uCamR*normalize(pv);
  vec3 c=vec3(0.);
  for(int i=0;i<uN;i++){
    vec3 l=uL[i].xyz-uCam;
    float b=dot(l,d);
    vec3 q=l-d*b;
    float hh=max(dot(q,q),.0016),h1=sqrt(hh);
    float I=(atan((T-b)/h1)+atan(b/h1))/h1;
    float w=1.;
    if(uL[i].w>.5&&uL[i].w<1.5){
      float t=clamp(b,0.,T);
      vec3 e=normalize(uCam+d*t-uL[i].xyz);
      w=smoothstep(-.05,.55,-e.y)*(.45+.8*(1.+e.y))+.10;
    } else if(uL[i].w>1.5){
      float t=clamp(b,0.,T);
      vec3 e=normalize(uCam+d*t-uL[i].xyz);
      w=pow(max(e.z*(uL[i].w>2.5?-1.:1.),0.),3.)+.12;
    }
    c+=uLc[i]*w*I*exp(-length(l)*uSig*1.1);
  }
  c*=.052;
  {
    float s=0.,t0=1.5,Tm=min(T,90.);
    for(int i=0;i<9;i++){
      float k=(float(i)+.5)/9.,t=t0+(Tm-t0)*k*k,dt=(Tm-t0)*2.*k/9.;
      s+=beam(uCam+d*t)*dt;
    }
    c+=vec3(1.,.90,.74)*s*760.*.030;
  }
  o=vec4(c*uSig/(1.+uSig*60.),1.); // в густом тумане свет рассеивается много раз и гаснет, а не заливает кадр
}`;

const blurFS = /* glsl */ `
uniform sampler2D tCol,tDepth,tHalo,tNoise;
uniform mat4 uInvP,uPrevP;
uniform mat3 uCamR;
uniform vec3 uDisp;
uniform float uTau,uFrame,uAmt;
uniform vec2 uRes;
void main(){
  vec4 c0=texture(tCol,vQ);
  float z=texture(tDepth,vQ).r;
  if(c0.a>1.6){
    o=vec4(0.,0.,0.,1.);
    return;
  }
  vec4 h=uInvP*vec4(vQ*2.-1.,z*2.-1.,1.);
  vec3 pv=h.xyz/h.w;
  vec3 R=uCamR*pv;
  float vo=(c0.a-.5)*200.;
  if(z>.99999)vo=0.;
  vec3 R0=R+uDisp+vec3(0.,0.,vo*uTau);
  vec4 q=uPrevP*vec4(R0,1.);
  vec2 u0=q.xy/max(q.w,.02)*.5+.5;
  vec2 d=(vQ-u0)*uAmt;
  if(q.w<.05)d=vec2(0.);
  float L=length(d*vec2(uRes.x/uRes.y,1.));
  d*=min(1.,.075/max(L,1e-5));
  L=min(L,.075)*uRes.y;
  vec3 c=c0.rgb;
  if(L>.8){
    float j=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(uFrame*61.,uFrame*23.),256.)),0).a-.5;
    vec3 s=vec3(0.);
    float w=0.;
    for(int i=0;i<11;i++){
      float t=(float(i)+j)/10.-.5;
      vec4 e=textureLod(tCol,vQ+d*t,0.);
      float k=exp(-abs(e.a-c0.a)*34.);
      k=mix(k,1.,step(abs(t),.05));
      s+=min(e.rgb,vec3(40.))*k;
      w+=k;
    }
    c=s/max(w,1e-4);
  }
  // ореол посчитан в четверть размера: поднимаем с оглядкой на глубину, чтобы не было квадратов по краям машин
  vec2 hr=vec2(textureSize(tHalo,0)),g=vQ*hr-.5,b=floor(g),f=g-b;
  float zl=length(pv);
  vec3 hs=vec3(0.);
  float hw=0.;
  for(int i=0;i<4;i++){
    vec2 q2=vec2(i&1,i>>1),u2=(b+q2+.5)/hr;
    float zi=textureLod(tDepth,u2,0.).r; // в цикле без производных: иначе Direct3D предупреждает и может дать мусор
    vec4 hh=uInvP*vec4(u2*2.-1.,zi*2.-1.,1.);
    float dl=abs(min(length(hh.xyz/hh.w),600.)-min(zl,600.));
    float k=(q2.x>.5?f.x:1.-f.x)*(q2.y>.5?f.y:1.-f.y)+.02;
    k/=.02+dl/(zl*.06+.4);
    hs+=textureLod(tHalo,u2,0.).rgb*k;
    hw+=k;
  }
  c+=hs/hw;
  o=vec4(c,1.);
}`;

const downFS = /* glsl */ `uniform sampler2D t;
uniform vec2 px;
uniform float uFirst;
vec3 g(vec2 d){
  vec3 c=texture(t,vQ+d*px).rgb;
  return uFirst>.5?min(c,vec3(45.)):c;
}
void main(){
  vec3 a=g(vec2(-1,-1))+g(vec2(1,-1))+g(vec2(-1,1))+g(vec2(1,1)),b=g(vec2(-2,-2))+g(vec2(2,-2))+g(vec2(-2,2))
    +g(vec2(2,2)),c=g(vec2(0,-2))+g(vec2(-2,0))+g(vec2(2,0))+g(vec2(0,2));
  o=vec4(a*.125+b*.03125+c*.0625+g(vec2(0))*.125,1.);
}`;
const streakFS = /* glsl */ `uniform sampler2D t;
uniform vec2 px;
uniform float uLod;
void main(){
  vec3 c=vec3(0.);
  float w=0.;
  for(int i=-6;i<=6;i++){
    float k=exp(-float(i*i)*.075);
    c+=min(textureLod(t,vQ+px*float(i),uLod).rgb,vec3(30.))*k;
    w+=k;
  }
  o=vec4(c/w,1.);
}`;
const upFS = /* glsl */ `uniform sampler2D t,tB;
uniform vec2 px;
uniform float uW;
void main(){
  vec3 s=texture(t,vQ).rgb*4.;
  s+=(texture(t,vQ+vec2(px.x,0.)).rgb+texture(t,vQ-vec2(px.x,0.)).rgb+texture(t,vQ+vec2(0.,px.y)).rgb
    +texture(t,vQ-vec2(0.,px.y)).rgb)*2.;
  s+=texture(t,vQ+px).rgb+texture(t,vQ-px).rgb+texture(t,vQ+vec2(px.x,-px.y)).rgb+texture(t,vQ+vec2(-px.x,px.y)).rgb;
  o=vec4(texture(tB,vQ).rgb+s/16.*uW,1.);
}`;
const expFS = /* glsl */ `uniform sampler2D t,tC,tP;
uniform float uK,uKey;
void main(){
  float s=0.,w=0.;
  for(int y=0;y<6;y++)for(int x=0;x<8;x++){
    vec2 u=(vec2(x,y)+.5)/vec2(8.,6.);
    float k=exp(-dot((u-vec2(.5,.56))*vec2(1.6,2.),(u-vec2(.5,.56))*vec2(1.6,2.))*2.);
    const vec3 Y=vec3(.25,.65,.10);
    float a=dot(textureLod(t,u,3.).rgb,Y);
    if(a<.0011)k*=.02;
    s+=log(a+.0008)*k;
    w+=k;
  }
  float e=uKey/exp(s/w);
  if(e>8.)e=8.*pow(e*.125,.78);
  e=clamp(e,1.6,25.);
  float p=texture(tP,vec2(.5)).r;
  o=vec4(p<=0.?e:exp(mix(log(p),log(e),uK)),0.,0.,1.);
}`;

const finFS = /* glsl */ `
uniform sampler2D t,tB,tL1,tL2,tExp,tOsd,tNoise;
uniform vec2 uRes;
uniform float uAsp,uA,uTime,uFrame,uGrain,uCA,uBloom,uDead,uOsd,uLens,uFade,uDrops;
uniform vec4 uShake;
uniform vec3 uTint;
float hash(vec2 p){
  vec3 q=fract(vec3(p.xyx)*.1031);
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
vec2 fish(vec2 q,float k){
  float R=length(vec2(uAsp,1.));
  float r=length(q)/R;
  float f=tan(min(r*k,1.5)*uA)/max(r*tan(uA),1e-4);
  return .5+.5*q*f/vec2(uAsp,1.);
}
vec3 curve(vec3 x){
  x=max(x,vec3(0.));
  return clamp((x*(2.43*x+.04))/(x*(2.36*x+.62)+.15),0.,1.);
}
float luma(vec3 c){ return dot(c,vec3(.2126,.7152,.0722)); }
// капли на объективе наружной камеры: не в фокусе, живут несколько секунд, ветер сгоняет их к краю
vec4 lensDrop(vec2 q){
  vec4 o=vec4(0.);
  const float C=.62;
  vec2 w=q/C,g0=floor(w)-step(fract(w),vec2(.5));
  for(int y=0;y<=1;y++)for(int x=0;x<=1;x++){
    vec2 g=g0+vec2(x,y);
    float h=hash(g+53.7),tt=uTime/(5.+7.*h)+h*17.,id=floor(tt),k=fract(tt),a=hash(g*1.3+id*7.1+41.);
    if(a>uDrops*.74)continue;
    float b=hash(g*2.1+id*3.3+45.),e=hash(g*.7+id*5.9+49.);
    vec2 c=(g+.5+(vec2(b,e)-.5)*.78)*C;
    float R=length(c);
    if(R<.74)continue;
    c+=c/R*pow(max(k-.55,0.)*2.2,2.)*.11-vec2(0.,.04*k);
    float r=(.040+.150*b*b*b+.040*e)*smoothstep(0.,.015,k)*(1.-.35*k);
    vec2 d=(q-c)*vec2(1.+.14*sin(e*30.),1.)/r;
    float l=length(d);
    l*=1.+.07*sin(atan(d.y,d.x)*3.+e*20.);
    if(l<1.){
      float z=smoothstep(1.,.52,l)*smoothstep(1.,.84,k);
      if(z>o.z)o=vec4(d,z,r);
    }
  }
  return o;
}
void main(){
  vec2 u=vQ;
  float ln=(1.-u.y);
  u.x+=uShake.x*(ln-.5)+uShake.z*sin(ln*21.+uTime*55.)*.0045;
  u.y+=uShake.y*(ln-.5)*.6+uShake.z*sin(ln*13.+uTime*41.)*.003;
  if(uDead>0.){
    float b=floor(u.y*36.),n=hash(vec2(b,floor(uTime*17.)));
    u.x+=(n-.5)*.09*step(1.-uDead*.55,hash(vec2(b*1.7,floor(uTime*11.))));
  }
  vec2 q=(u*2.-1.)*vec2(uAsp,1.);
  float rr=length(q)/length(vec2(uAsp,1.));
  vec2 c0=fish(q,1.);
  float ca=uCA*(.25+rr*rr*1.6);
  vec2 cr=fish(q*(1.+ca),1.),cb=fish(q*(1.-ca),1.);
  vec3 c=vec3(texture(t,cr).r,texture(t,c0).g,texture(t,cb).b);
  vec3 l1=texture(tL1,c0).rgb,l2=texture(tL2,c0).rgb,b=texture(tB,c0).rgb*.21;
  float ex=texture(tExp,vec2(.5)).r;
  c+=clamp((c-l1)*.42,-c*.22,c*.5+.004)*smoothstep(3.,.4,luma(c)*ex);
  c=max(c,vec3(0.)); // цифровая резкость
  if(uDrops>.01){
    vec4 D=lensDrop(q);
    if(D.z>0.){
      float dl=length(D.xy);
      vec2 du=fish(clamp(q-D.xy*(D.w+.62*(1.+.5*dl*dl)),-vec2(uAsp,1.)*.97,vec2(uAsp,1.)*.97),1.);
      vec3 dc=mix(textureLod(tL2,du,0.).rgb,textureLod(tB,du,0.).rgb*.21,mix(.95,.60,smoothstep(.06,.20,D.w)))*(1.18
        -.45*smoothstep(.72,1.,dl))+b*(.10+.22*smoothstep(.35,.85,dl)*max(-D.y,0.));
      c=mix(c,dc,D.z*.86);
      l2=mix(l2,dc,D.z*.86);
    }
  }
  c=mix(c,b,uBloom);
  vec2 sm=q*vec2(.8,1.);
  float dirt=texture(tNoise,sm*.11+.2).g*.6+texture(tNoise,sm*.37+.6).b*.55;
  c+=b*uLens*smoothstep(.45,.95,dirt)*(.35+rr);
  float vg=1./(1.+pow(rr*.98,4.)*1.5);
  vg*=smoothstep(1.13,.80,rr*(1.+.012*sin(atan(q.y,q.x)*7.)))*.82+.18;
  c*=ex*vg;
  vec3 m=curve(c*uTint);
  vec3 lo=curve(max(mix(l2,b,uBloom),0.)*ex*vg*uTint);
  float Y=luma(m),Yl=max(luma(lo),.004); // цвет беднее яркости: видео 4:2:0
  vec3 ch=m-Y,cl=(lo-Yl)*min(1.,(Y+.012)/Yl);
  m=Y+mix(ch,cl,.42)*.90;
  vec2 bk=floor(vQ*uRes/8.);
  float mb=hash(bk+floor(uTime*7.5))-.5;
  m+=mb*.0045*smoothstep(.34,.05,Y)*smoothstep(.0,.03,Y); // блоки сжатия в тенях
  m=mix(vec3(Y),m,mix(.86,1.,smoothstep(.02,.5,Y)));
  m+=vec3(.0055,.0075,.0085)*(1.-Y);
  float fr=floor(uTime*30.);
  vec2 gp=gl_FragCoord.xy*(810./uRes.y);
  vec2 g0=floor(gp*1.02);
  float g=(hash(g0+fr*17.13)+hash(g0+fr*7.7+91.)-1.);
  vec2 gi=gp*.55,gf=fract(gi),gc=floor(gi);
  gf=gf*gf*(3.-2.*gf);
  float g2=mix(mix(hash(gc+fr*3.1),hash(gc+vec2(1,0)+fr*3.1),gf.x),
    mix(hash(gc+vec2(0,1)+fr*3.1),hash(gc+vec2(1,1)+fr*3.1),gf.x),gf.y)-.5;
  float ga=uGrain*mix(1.,.32,smoothstep(.0,.62,Y))*clamp(ex/15.,.6,1.12);
  float dk=mix(.22,1.,smoothstep(.0,.075,Y));
  /* в провалах сжатие съедает шум */ m+=(g*.46+g2*.95)*ga*dk;
  m+=(vec3(hash(gc*.5+fr),hash(gc*.5+fr+7.),hash(gc*.5+fr+13.))-.5)*ga*.30*mix(.6,1.,dk);
  m*=1.+.010*sin(ln*uRes.y*.012-uTime*9.)*smoothstep(.4,.0,Y);
  if(uDead>0.){
    float n=hash(vec2(floor(vQ.y*uRes.y*.25),floor(uTime*24.)));
    m=mix(m,vec3(n)*.35,uDead*.22*step(.8,n));
  }
  vec4 os=texture(tOsd,u+vec2(.0006,0.)*0.);
  os.rgb=vec3(texture(tOsd,u+vec2(.0005,0.)).r,os.g,texture(tOsd,u-vec2(.0005,0.)).b);
  m=m*(1.-os.a*uOsd)+os.rgb*uOsd*(.93+.07*hash(g0+fr));
  m*=uFade;
  o=vec4(pow(clamp(m,0.,1.),vec3(1./2.2)),1.);
}`;

export class Pipeline {
  constructor(renderer, kit) {
    this.r = renderer;
    this.kit = kit;
    renderer.autoClear = false;
    this.qs = new THREE.Scene();
    this.qc = new THREE.Camera();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.q = new THREE.Mesh(g, null);
    this.q.frustumCulled = false;
    this.qs.add(this.q);
    this.cam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.06, 1400);
    this.cam.layers.enable(1);
    this.cam.layers.enable(3);
    this.rcam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.06, 900);
    this.rcam.layers.set(0);
    this.mc = new THREE.PerspectiveCamera(20, 400 / 112, 0.1, 400);
    this.mc.layers.enable(1);
    this.mc.layers.enable(5);
    this.sc = new THREE.PerspectiveCamera(26, 1.5, 0.1, 400);
    this.sc.layers.enable(1);
    this.sc.layers.enable(3);
    this.sc.layers.enable(5);
    this.ccam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.02, 12);
    this.mir = rt(440, 124, { depthBuffer: true, samples: 4 });
    this.mL = rt(208, 140, { depthBuffer: true });
    this.mR = rt(208, 140, { depthBuffer: true });
    this.ex = [
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
    ];
    const N = kit.shared.tNoise.value,
      M3 = () => new THREE.Matrix3(),
      M4 = () => new THREE.Matrix4(),
      V = () => new THREE.Vector3();
    this.halo = new Pass(haloFS, {
      tDepth: null,
      uInvP: M4(),
      uCamR: M3(),
      uCam: V(),
      uL: Array.from({ length: 28 }, () => new THREE.Vector4()),
      uLc: Array.from({ length: 28 }, V),
      uN: 0,
      uSig: 0.003,
      uBm: new THREE.Vector4(),
      uBi: V(),
    });
    this.blur = new Pass(blurFS, {
      tCol: null,
      tDepth: null,
      tHalo: null,
      tNoise: N,
      uInvP: M4(),
      uPrevP: M4(),
      uCamR: M3(),
      uDisp: V(),
      uTau: 0,
      uFrame: 0,
      uAmt: 1,
      uRes: new THREE.Vector2(),
    });
    this.down = new Pass(downFS, { t: null, px: new THREE.Vector2(), uFirst: 0 });
    this.up = new Pass(upFS, { t: null, tB: null, px: new THREE.Vector2(), uW: 1 });
    this.strk = new Pass(streakFS, { t: null, px: new THREE.Vector2(), uLod: 0 });
    this.expo = new Pass(expFS, { t: null, tC: null, tP: null, uK: 1, uKey: 0.078 });
    this.fin = new Pass(finFS, {
      t: null,
      tB: null,
      tL1: null,
      tL2: null,
      tExp: null,
      tOsd: null,
      tNoise: N,
      uRes: new THREE.Vector2(),
      uAsp: 1.78,
      uA: 0.84,
      uTime: 0,
      uFrame: 0,
      uGrain: 0.055,
      uCA: 0.0024,
      uBloom: 0.085,
      uDead: 0,
      uOsd: 1,
      uLens: 0.05,
      uFade: 1,
      uDrops: 0,
      uShake: new THREE.Vector4(),
      uTint: new THREE.Vector3(1, 1, 1),
    });
    this.bg = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { t: { value: null } },
        vertexShader: 'out vec2 vQ; void main(){vQ=position.xy*.5+.5;gl_Position=vec4(position.xy,.9999,1.);}',
        fragmentShader: H + 'uniform sampler2D t; void main(){o=vec4(textureLod(t,vQ,0.).rgb,1.);}',
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -10;
    this.cabScene = new THREE.Scene();
    this.cabScene.add(this.bg);
    this.frame = 0;
    this.lights = [];
    this.w = 0;
    this._v = V();
    this._m = M4();
    this._q = new THREE.Quaternion();
    kit.world.road.uProjK.value.set(1, 1);
    renderer.info.autoReset = false;
  }
  size(w, h, scale) {
    // w,h — размер canvas в пикселях, scale — качество сцены
    const W = Math.round((w * scale) / 2) * 2,
      Hh = Math.round((h * scale) / 2) * 2;
    if (W === this.w && Hh === this.h && w === this.ow && h === this.oh) return;
    for (const k of ['out', 'refl', 'rv0', 'rv1', 'hal', 'scn', 'cab']) this[k]?.dispose();
    this.out?.depthTexture?.dispose();
    for (const b of this.blm || []) b.dispose();
    for (const b of this.blu || []) b.dispose();
    this.w = W;
    this.h = Hh;
    this.ow = w;
    this.oh = h;
    this.r.setSize(w, h, false);
    this.out = rt(W, Hh, { depthBuffer: true, samples: 4 });
    this.out.depthTexture = new THREE.DepthTexture(W, Hh, THREE.UnsignedIntType);
    this.refl = rt(W * 0.5, Hh * 0.5, { depthBuffer: true, mips: true });
    this.rv0 = rt(W / 4, Hh / 8);
    this.rv1 = rt(W / 4, Hh / 8);
    this.hal = rt(W / 4, Hh / 4);
    this.scn = rt(W, Hh, { mips: true });
    this.cab = rt(W, Hh, { depthBuffer: true, samples: 4 });
    this.blm = [];
    this.blu = [];
    let a = W,
      b = Hh;
    for (let i = 0; i < 6; i++) {
      a = Math.max(2, (a / 2) | 0);
      b = Math.max(2, (b / 2) | 0);
      this.blm.push(rt(a, b));
      if (i < 5) this.blu.push(rt(a, b));
    }
    const asp = w / h;
    for (const c of [this.cam, this.rcam, this.ccam]) {
      c.aspect = asp;
      c.updateProjectionMatrix();
    }
    this.fin.u.uAsp.value = asp;
    this.fin.u.uRes.value.set(w, h);
  }
  pass(p, target, clear) {
    this.r.setRenderTarget(target);
    this.q.material = p.m;
    this.r.render(this.qs, this.qc);
  }
  // прогрев: все шейдеры собираются до первого кадра и в фоне, иначе при первом запуске страница стоит секунд пять
  async warm(step) {
    const r = this.r,
      take = (s, c, t) => {
        r.setRenderTarget(t);
        r.compile(s, c);
      };
    take(this.kit.scene, this.cam, this.out);
    take(this.cabScene, this.ccam, this.cab);
    for (const p of [this.halo, this.blur, this.down, this.up, this.strk, this.expo, this.fin]) {
      this.q.material = p.m;
      take(this.qs, this.qc, this.hal);
    }
    r.setRenderTarget(null);
    const P = r.info.programs,
      n = P.length,
      t0 = performance.now();
    for (;;) {
      const k = P.filter(p => p.isReady()).length;
      step(k / n);
      if (k === n || performance.now() - t0 > 2e4) return;
      await new Promise(f => setTimeout(f, 40));
    }
  }
  view(cam, target, mirror, cheap) {
    // один вид на мир
    const k = this.kit,
      s = k.shared,
      W = k.world;
    cam.updateMatrixWorld();
    s.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    s.uMirror.value = mirror;
    s.uRes.value.set(target.width, target.height);
    W.invP.value.copy(cam.projectionMatrixInverse);
    W.camW.value.copy(cam.matrixWorld);
    W.road.uCheap.value = cheap ? 1 : 0;
    W.road.uProjK.value.set(
      0.5 / Math.tan((cam.fov * Math.PI) / 360) / cam.aspect,
      0.5 / Math.tan((cam.fov * Math.PI) / 360),
    );
    {
      const e = cam.matrixWorld.elements,
        k0 = (target.height * 0.5) / Math.tan((cam.fov * Math.PI) / 360),
        main = target === this.out && this.inside;
      for (const v of k.views)
        if (v.mesh.visible) {
          const m = v.mesh.matrixWorld.elements;
          v.detail(k0 / Math.max(1, Math.hypot(m[12] - e[12], m[14] - e[14]) - v.L * 0.4), main);
        }
    }
    this.r.setRenderTarget(target);
    this.r.setClearAlpha(0.5);
    this.r.clear(true, true, false);
    this.r.setClearAlpha(1);
    this.r.render(k.scene, cam);
  }
  // f: { eye:Vector3, quat, fov, near, car:Matrix4 (кузов), cabin:bool, vel:Vector3, omega:Vector3, tau, dt, time, hero:CarView, hideMain, hideMir }
  render(f) {
    const r = this.r,
      k = this.kit,
      W = k.world;
    this.frame++;
    this.inside = f.cabin;
    r.info.reset();
    const F = this.frame;
    W.road.tRefl.value = null;
    // чем дальше ближняя граница, тем точнее глубина вдали: щит в полукилометре не мерцает своей обратной стороной
    for (const c of [this.cam, this.rcam, this.ccam]) {
      const near = c === this.ccam ? c.near : f.near;
      if (c.fov !== f.fov || c.near !== near) {
        c.fov = f.fov;
        c.near = near;
        c.updateProjectionMatrix();
      }
      c.position.copy(f.eye);
      c.quaternion.copy(f.quat);
    }
    W.road.tRefl.value = this.refl.texture;
    const hu = f.hero.u;
    if (f.cabin) {
      // зеркала: смотрим назад, при показе переворачиваем
      hu.uHide.value = f.hideMir;
      const m = this.mc;
      m.position.set(0, 1.23, 0.1).applyMatrix4(f.car);
      this._m.lookAt(
        this._v.set(0, 0, 0),
        new THREE.Vector3(0.02, -0.035, 1).transformDirection(f.car),
        new THREE.Vector3(0, 1, 0).transformDirection(f.car),
      );
      m.quaternion.setFromRotationMatrix(this._m);
      W.road.tRefl.value = this.ex[0].texture;
      if (F & 1 || f.cut) this.view(m, this.mir, 1, true);
      const left = F & 2,
        c = this.sc,
        ml = hu.tMirL.value,
        mr = hu.tMirR.value;
      hu.tMirL.value = hu.tMirR.value = this.ex[0].texture;
      c.position.set(left ? -0.93 : 0.93, 0.98, -0.52).applyMatrix4(f.car);
      this._m.lookAt(
        this._v.set(0, 0, 0),
        new THREE.Vector3(left ? -0.22 : 0.24, -0.05, 1).transformDirection(f.car),
        new THREE.Vector3(0, 1, 0).transformDirection(f.car),
      );
      c.quaternion.setFromRotationMatrix(this._m);
      if (!(F & 1) || f.cut) this.view(c, left ? this.mL : this.mR, 1, true);
      hu.tMirL.value = ml;
      hu.tMirR.value = mr;
    }
    W.road.tRefl.value = this.ex[0].texture;
    hu.uHide.value = f.hideMain;
    f.cabin ? this.rcam.layers.disable(3) : this.rcam.layers.enable(3);
    f.cabin ? this.cam.layers.enable(4) : this.cam.layers.disable(4);
    this.view(this.rcam, this.refl, -1, false);
    {
      const u = this.strk.u;
      u.t.value = this.refl.texture;
      u.uLod.value = 1;
      u.px.value.set(0, 0.0085);
      this.pass(this.strk, this.rv0);
      u.t.value = this.rv0.texture;
      u.uLod.value = 0;
      u.px.value.set(0, 0.017);
      this.pass(this.strk, this.rv1);
    }
    W.road.tRefl.value = this.refl.texture;
    W.road.tReflV.value = this.rv1.texture;
    this.view(this.cam, this.out, 1, false);
    const inv = this.cam.projectionMatrixInverse,
      R3 = this.halo.u.uCamR.value.setFromMatrix4(this.cam.matrixWorld);
    {
      const u = this.halo.u;
      u.tDepth.value = this.out.depthTexture;
      u.uInvP.value.copy(inv);
      u.uCam.value.copy(this.cam.position);
      u.uSig.value = f.sigma;
      u.uBm.value.copy(k.shared.uBeam.value);
      u.uBi.value.copy(k.shared.uBeamI.value);
      let n = 0;
      for (const l of this.lights) {
        if (n >= 28) break;
        u.uL.value[n].set(l.x, l.y, l.z, l.k);
        u.uLc.value[n].set(l.r, l.g, l.b);
        n++;
      }
      u.uN.value = n;
      this.pass(this.halo, this.hal);
    }
    {
      const u = this.blur.u;
      u.tCol.value = this.out.texture;
      u.tDepth.value = this.out.depthTexture;
      u.tHalo.value = this.hal.texture;
      u.uInvP.value.copy(inv);
      u.uCamR.value.copy(R3);
      u.uDisp.value.copy(f.vel).multiplyScalar(f.tau);
      u.uTau.value = f.tau;
      u.uFrame.value = F % 64;
      u.uRes.value.set(this.w, this.h);
      const w = f.omega,
        a = w.length() * f.tau;
      this._q.copy(f.quat);
      if (a > 1e-6) this._q.premultiply(new THREE.Quaternion().setFromAxisAngle(this._v.copy(w).normalize(), -a));
      u.uPrevP.value.makeRotationFromQuaternion(this._q).transpose().premultiply(this.cam.projectionMatrix);
      this.pass(this.blur, this.scn);
    }
    let src = this.scn;
    if (f.cabin) {
      k.shared.uMirror.value = 1;
      k.shared.uRes.value.set(this.w, this.h);
      const cu = k.cockpit.u;
      cu.tScene.value = this.scn.texture;
      cu.tMirror.value = this.mir.texture;
      this.bg.material.uniforms.t.value = this.scn.texture;
      r.setRenderTarget(this.cab);
      r.clear(true, true, false);
      this.ccam.updateMatrixWorld();
      r.render(this.cabScene, this.ccam);
      src = this.cab;
    }
    const D = this.down.u,
      U = this.up.u,
      B = this.blm;
    let p = src;
    for (let i = 0; i < 6; i++) {
      D.t.value = p.texture;
      D.px.value.set(1 / p.width, 1 / p.height);
      D.uFirst.value = i ? 0 : 1;
      this.pass(this.down, B[i]);
      p = B[i];
    }
    p = B[5];
    const wt = [0.62, 0.75, 0.9, 1, 1.05];
    for (let i = 4; i >= 0; i--) {
      U.t.value = p.texture;
      U.tB.value = B[i].texture;
      U.px.value.set(1 / p.width, 1 / p.height);
      U.uW.value = wt[i];
      this.pass(this.up, this.blu[i]);
      p = this.blu[i];
    }
    {
      const e = this.expo.u;
      e.t.value = this.scn.texture;
      e.tC.value = B[4].texture;
      e.uKey.value = f.cabin ? 0.112 : 0.088;
      e.tP.value = this.ex[0].texture;
      e.uK.value = f.cut ? 1 : 1 - Math.exp(-f.dt * 1.9);
      this.pass(this.expo, this.ex[1]);
      this.ex.reverse();
    }
    const u = this.fin.u;
    u.t.value = src.texture;
    u.tB.value = this.blu[0].texture;
    u.tL1.value = B[0].texture;
    u.tL2.value = B[1].texture;
    u.tExp.value = this.ex[0].texture;
    u.uTime.value = f.time % 1000;
    u.uFrame.value = F;
    this.pass(this.fin, null);
  }
}
