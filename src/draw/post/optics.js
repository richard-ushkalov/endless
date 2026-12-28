// Оптика объектива: что стекло линз добавляет к кадру от самых ярких источников. Берёт готовый кадр с салоном, поэтому
// закрытая грузовиком фара не даёт ничего. Считается в одну восьмую размера из уровней bloom.
import * as THREE from 'three';
import { Pass } from './pass.js';

const opticsFS = /* glsl */ `
uniform sampler2D tM,tF,tExp; // уровни bloom: 1/8 и 1/16 кадра
uniform float uAsp;
uniform vec4 uOpt; // лучи, внутренние отражения, ореол, порог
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
vec3 ghost(float k,vec3 tint){
  vec2 p=.5-(vQ-.5)*k,b=smoothstep(vec2(.0),vec2(.12),p)*smoothstep(vec2(1.),vec2(.88),p);
  return min(hot(textureLod(tF,p,0.).rgb,uOpt.w*.8,uOpt.w*6.)*ex,vec3(30.))*tint*(b.x*b.y);
}
void main(){
  ex=texture(tExp,vec2(.5)).r;
  // диафрагма и разводы на линзе дают лучи разной длины: одинаковая звезда выглядела бы наклейкой
  vec3 c=(ray(vec2(.10,.995),1.)+ray(vec2(.93,.37),.55)*.42+ray(vec2(.76,-.65),.40)*.30)*uOpt.x;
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
  });
