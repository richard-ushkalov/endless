// Последний проход — камера на груди водителя: линза, матрица, сжатие видео и надписи. Единственное место, где линейный
// свет переводится в цвет экрана.
import * as THREE from 'three';
import { Pass, LUMA } from './pass.js';
import { LENS } from './lens.js';
import { PACK, RCAS } from './fsr.js';
import { grain } from './grain.js';
import { setting } from '../../game/settings.js';

setting({
  id: 'gfx.light',
  label: 'Яркость',
  hint: 'Ночь по фотографиям — 100 %. Прибавь, если экран тёмный или в комнате светло',
  kind: 'range',
  min: 60,
  max: 220,
  step: 10,
  unit: '%',
  def: 100,
  on: (v, { kit }) => {
    kit.pipe.light = v / 100;
  },
});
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
uniform float uFrame,uCA,uBloom,uVeil,uSharp,uRcas,uOsd,uLens,uFade;
uniform float uGrain,uChroma,uToe;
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
  vec3 ch=m-Y,cl=(lo-Yl)*min(1.,Y*1.3/Yl); // в чёрное цвет от соседней лампы не затекает: иначе вокруг неё бурый диск
  m=Y+mix(ch,cl,uChroma)*.94;
  m-=.0014*exp(-Y*70.); // точка чёрного: всё, что темнее, камера не различает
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
