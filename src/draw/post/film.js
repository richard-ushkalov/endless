// Последний проход — камера на груди водителя: линза, матрица, сжатие видео и надписи. Единственное место, где линейный
// свет переводится в цвет экрана.
import * as THREE from 'three';
import { Pass, LUMA } from './pass.js';
import { LENS } from './lens.js';
import { PACK, RCAS } from './fsr.js';
import { grain } from './grain.js';
import { setting } from '../../game/settings.js';

setting({
  id: 'gfx.grain',
  label: 'Зерно',
  hint: 'Как на чувствительной плёнке',
  kind: 'pick',
  options: [
    [0, 'нет'],
    [0.021, 'плёнка'],
    [0.045, 'сильное'],
  ],
  def: 0.021,
  on: (v, { kit }) => {
    kit.pipe.fin.u.uGrain.value = v;
  },
});
setting({
  id: 'gfx.optics',
  label: 'Блики объектива',
  hint: 'Ореолы, лучи и вуаль вокруг ярких ламп',
  kind: 'range',
  min: 0,
  max: 150,
  step: 10,
  unit: '%',
  def: 100,
  on: (v, { kit }) => {
    kit.pipe.gleam = v / 100;
  },
});

// FSR: кадр уже увеличен и согнут линзой (fsr.js), остаются резкость и расхождение цветов
const filmFS = /* glsl */ `
uniform sampler2D t,tB,tL1,tL2,tW,tOpt,tExp,tOsd,tNoise,tGrain;
uniform vec2 uRes;
uniform float uFrame,uCA,uBloom,uVeil,uSharp,uRcas,uOsd,uLens,uFade,uDrops;
uniform float uBlackLift,uBlockStrength,uGrain,uChroma,uToe;
uniform vec3 uTint;
${LENS}
${LUMA}
#ifdef FSR
${PACK}
${RCAS}
#endif
// кривая камеры. У матрицы цвета смешиваются: очень яркий красный стоп в середине становится белым
vec3 curve(vec3 x){
  x=max(x,vec3(0.));
  float hi=max(max(x.r,x.g),x.b);
  x=mix(x,vec3(hi),.24*smoothstep(3.,40.,hi));
  x*=hi/(hi+uToe); // точка чёрного: всё, что едва светится, проваливается в ночь, освещённое остаётся как было
  return clamp((x*(2.43*x+.04))/(x*(2.36*x+.62)+.15),0.,1.);
}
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
    float r=(.075+.150*b*b+.050*e)*smoothstep(0.,.015,k)*(1.-.30*k);
    vec2 d=(q-c)*vec2(1.+.14*sin(e*30.),1.)/r;
    float l=length(d);
    l*=1.+.07*sin(atan(d.y,d.x)*3.+e*20.);
    if(l<1.){
      float z=smoothstep(1.,.18,l)*smoothstep(1.,.80,k); // капля в сантиметре от матрицы: края расплываются
      if(z>o.z)o=vec4(d,z,r);
    }
  }
  return o;
}
void main(){
  vec2 u=lensAt(vQ),q=(u*2.-1.)*vec2(uAsp,1.);
  float rr=length(q)/length(vec2(uAsp,1.));
  vec2 c0=fish(q);
  float ca=uCA*(.25+rr*rr*1.6);
  vec3 l2=texture(tL2,c0).rgb,b=texture(tB,c0).rgb*.21,wide=texture(tW,c0).rgb*.30;
  vec3 E=texture(tExp,vec2(.5)).rgb;
  float ex=E.r;
#ifdef FSR
  vec2 dc=q*ca*.5/vec2(uAsp,1.);
  vec3 e=textureLod(t,vQ,0.).rgb;
  vec3 c=vec3(textureLod(t,vQ+dc,0.).r,e.g,textureLod(t,vQ-dc,0.).b);
  c=unpack(clamp(c+rcas(t,vQ,1./uRes,e,uRcas)-e,0.,.9995),ex);
#else
  vec3 c=vec3(texture(t,fish(q*(1.+ca))).r,texture(t,c0).g,texture(t,fish(q*(1.-ca))).b);
  c+=clamp((c-texture(tL1,c0).rgb)*uSharp,-c*.22,c*.5+.004)*smoothstep(3.,.4,luma(c)*ex); // цифровая резкость
  c=max(c,vec3(0.));
#endif
  if(uDrops>.01){
    vec4 D=lensDrop(q);
    if(D.z>0.){
      // капля в сантиметре от матрицы: своей картинки в ней не видно, она размывает и чуть сдвигает то, что под ней
      float dl=length(D.xy);
      vec2 du=fish(q-D.xy*D.w*(.35+.55*dl*dl));
      vec3 wet=mix(textureLod(tL2,du,0.).rgb,textureLod(tB,du,0.).rgb*.21,.55)*1.08+b*.10*max(-D.y,0.);
      c=mix(c,wet,D.z*.9);
      l2=mix(l2,wet,D.z*.9);
    }
  }
  // стекло линз: узкое сияние, широкая вуаль вокруг яркого, лучи и отражения между линзами
  c=mix(c,b,uBloom)+wide*uVeil+texture(tOpt,c0).rgb;
  vec2 sm=q*vec2(.8,1.);
  float dirt=texture(tNoise,sm*.11+.2).g*.6+texture(tNoise,sm*.37+.6).b*.55;
  c+=b*uLens*smoothstep(.45,.95,dirt)*(.35+rr);
  float vg=1./(1.+pow(rr*.98,4.)*1.5);
  vg*=smoothstep(1.13,.80,rr*(1.+.012*sin(atan(q.y,q.x)*7.)))*.82+.18;
  vec3 K=vec3(E.g,1.,E.b)*uTint*(ex*vg);
  vec3 m=curve(c*K);
  vec3 lo=curve(max(mix(l2,b,uBloom),0.)*K);
  float Y=luma(m),Yl=max(luma(lo),.004); // цвет беднее яркости: видео 4:2:0
  vec3 ch=m-Y,cl=(lo-Yl)*min(1.,(Y+.012)/Yl);
  m=Y+mix(ch,cl,uChroma)*.94;
  float mb=hash(floor(vQ*uRes/8.)+floor(uTime*7.5))-.5;
  m+=mb*uBlockStrength*(1.-smoothstep(.05,.34,Y))*smoothstep(0.,.03,Y); // блоки сжатия в тенях, но не в чёрном
  m+=vec3(.0055,.0075,.0085)*(1.-Y)*uBlackLift;
  if(uDead>0.){
    float n=hash(vec2(floor(vQ.y*uRes.y*.25),floor(uTime*24.)));
    m=mix(m,vec3(n)*.35,uDead*.22*step(.8,n));
  }
  vec3 g=pow(clamp(m,0.,1.),vec3(1./2.2));
  if(uGrain>0.){
    // зерно лежит в плотности плёнки: в полутонах его видно, в чёрном и на ярком нет. Плитка раз в 1/24 с встаёт
    // на новое место и поворачивается, размер зерна — доля высоты кадра, поэтому на любом экране оно одинаковое
    float y=luma(g),fr=floor(uTime*24.),am=uGrain*smoothstep(.012,.17,y)*mix(1.,.30,smoothstep(.42,.95,y));
    vec2 p=gl_FragCoord.xy*(1080./uRes.y)/512.,o1=vec2(hash(vec2(fr,3.7)),hash(vec2(fr,9.1)));
    float k=mod(fr,4.);
    p=k<1.?p:k<2.?vec2(-p.y,p.x):k<3.?-p:p.yx;
    vec4 n=(texture(tGrain,p+o1)-.5)*7.;
    g+=(n.r*.86+n.gba*.42)*am;
  }
  vec4 os=texture(tOsd,u);
  os.rgb=vec3(texture(tOsd,u+vec2(.0005,0.)).r,os.g,texture(tOsd,u-vec2(.0005,0.)).b);
  g=g*(1.-os.a*uOsd)+os.rgb*uOsd;
  o=vec4(clamp(g,0.,1.)*pow(uFade,1./2.2),1.);
}`;

export function filmPass(noise) {
  const p = new Pass(filmFS, {
    t: null,
    tB: null,
    tL1: null,
    tL2: null,
    tW: null,
    tOpt: null,
    tExp: null,
    tOsd: null,
    tNoise: noise,
    tGrain: grain(),
    uToe: 0.0075,
    uRes: new THREE.Vector2(),
    uAsp: 1.78,
    uA: 0.84,
    uTime: 0,
    uFrame: 0,
    uCA: 0.0024,
    uBloom: 0.085,
    uVeil: 0.012,
    uSharp: 0.34,
    uRcas: 0.8,
    uChroma: 0.42,
    uDead: 0,
    uOsd: 1,
    uLens: 0.05,
    uFade: 1,
    uDrops: 0,
    uBlackLift: 0.11, // сколько от прежнего подъёма теней осталось: с ним уровни сошлись с записью настоящей камеры
    uBlockStrength: 0,
    uGrain: 0.021,
    uShake: new THREE.Vector4(),
    uTint: new THREE.Vector3(1, 1, 1),
  });
  // тот же проход для кадра, который уже увеличил FSR: числа общие, собирается вместе с остальными
  p.fsr = p.m.clone();
  p.fsr.uniforms = p.u;
  p.fsr.defines = { FSR: '' };
  return p;
}
