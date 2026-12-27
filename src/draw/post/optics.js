// Оптика объектива: что стекло линз добавляет к кадру от самых ярких источников. Берёт готовый кадр с салоном, поэтому
// закрытая грузовиком фара не даёт ничего. Считается в одну восьмую размера из уровней bloom.
import * as THREE from 'three';
import { Pass } from './pass.js';

const opticsFS = /* glsl */ `
uniform sampler2D tM,tF,tExp; // уровни bloom: 1/8 и 1/16 кадра
uniform float uAsp;
uniform vec4 uOpt; // лучи, внутренние отражения, ореол, порог
uniform vec4 uWipe; // куда провели пальцем по стеклу объектива, длина мазка в долях высоты кадра, сила
float ex;
// мягкий порог в единицах экрана: 1 — белый лист, фара — сотни
vec3 hot(vec3 c,float a,float b){ return c*smoothstep(a,b,max(max(c.r,c.g),c.b)*ex); }
// шаг — один пиксель уровня: иначе луч распадается на цепочку копий фонаря
vec3 ray(vec2 dir,float len){
  vec3 s=vec3(0.);
  float w=0.;
  dir*=1.1/float(textureSize(tM,0).y)/vec2(uAsp,1.);
  for(int i=-11;i<=11;i++){
    float t=abs(float(i))/11.,k=exp(-t*3.2/len)*(1.-t);
    vec3 e=hot(textureLod(tM,vQ+dir*float(i),0.).rgb,uOpt.w*.6,uOpt.w*5.);
    s+=min(e*ex,vec3(40.))*mix(vec3(1.),vec3(1.12,.98,.80),t)*k;
    w+=k;
  }
  return s/w;
}
// Жирный след пальца на стекле: от каждой лампы через кадр тянется один тонкий косой луч, к концу он синеет
vec3 wipe(){
  float n=uWipe.z*float(textureSize(tM,0).y)/40.; // шаг в пикселях уровня
  vec2 dir=uWipe.xy/vec2(uAsp,1.)*uWipe.z/40.;
  vec3 s=vec3(0.);
  for(int i=0;i<40;i++){
    float x=(float(i)+.5)/40.;
    vec3 e=textureLod(tM,vQ+dir*(float(i)+.5),0.).rgb+textureLod(tM,vQ-dir*(float(i)+.5),0.).rgb;
    s+=min(hot(e,uOpt.w*.5,uOpt.w*4.)*ex,vec3(70.))*mix(vec3(1.,.96,.92),vec3(.62,.72,1.),sqrt(x))*exp(-x*3.6)*(1.-x);
  }
  return s*uWipe.w*n;
}
vec3 ghost(float k,vec3 tint){
  vec2 p=.5-(vQ-.5)*k,b=smoothstep(vec2(.0),vec2(.12),p)*smoothstep(vec2(1.),vec2(.88),p);
  return min(hot(textureLod(tF,p,0.).rgb,uOpt.w*.8,uOpt.w*6.)*ex,vec3(30.))*tint*(b.x*b.y);
}
void main(){
  ex=texture(tExp,vec2(.5)).r;
  // диафрагма и разводы на линзе дают лучи разной длины: одинаковая звезда выглядела бы наклейкой
  vec3 c=(ray(vec2(.10,.995),1.)+ray(vec2(.93,.37),.55)*.42+ray(vec2(.76,-.65),.40)*.30)*uOpt.x;
  c+=wipe();
  c+=(ghost(.42,vec3(.35,.9,.62))+ghost(.86,vec3(.75,.45,1.))*.7+ghost(-.34,vec3(1.,.7,.35))*.5)*uOpt.y;
  vec3 h=min(hot(textureLod(tM,vQ,0.).rgb,uOpt.w*.6,uOpt.w*3.)*ex,vec3(60.));
  c+=dot(h,vec3(.3,.6,.1))*vec3(1.,.20,.05)*uOpt.z;
  o=vec4(c/ex,1.); // пределы считаны в яркостях экрана: объектив один, как камеру ни выстави
}`;

export const opticsPass = () =>
  new Pass(opticsFS, {
    tM: null,
    tF: null,
    tExp: null,
    uAsp: 1.78,
    uOpt: new THREE.Vector4(0.05, 0.004, 0.004, 9),
    uWipe: new THREE.Vector4(0.62, 0.785, 0.5, 0.004),
  });
