// Щётка оставляет на лобовом тончайшие дуги воды и жира. Свет на них рассеивается поперёк дуг, то есть вдоль щётки:
// от каждой яркой точки по стеклу тянется почти вертикальный штрих, у краёв стекла он заваливается веером.
import * as THREE from 'three';
import { Pass } from './pass.js';

const fs = /* glsl */ `
uniform sampler2D t; // улица с уменьшенными копиями
uniform vec2 uA,uB; // оси щёток на экране
uniform float uAsp;
void main(){
  vec2 k=vec2(uAsp,1.),da=(vQ-uA)*k,db=(vQ-uB)*k;
  // правая половина стекла протёрта правой щёткой
  vec2 d=normalize(mix(normalize(da),normalize(db),smoothstep(-.10,.10,(vQ.x-mix(uA.x,uB.x,.62))*uAsp)))/k;
  vec3 s=textureLod(t,vQ,2.).rgb*1.4;
  float w=1.4,x=.0042;
  for(int i=0;i<15;i++){
    float q=.86*exp(-x*26.)+.14*exp(-x*7.),l=clamp(log2(x*520.)-.4,1.4,4.6);
    s+=(textureLod(t,vQ+d*x,l).rgb*1.1+textureLod(t,vQ-d*x,l).rgb*.9)*q;
    w+=2.*q;
    x=x*1.19+.0016;
  }
  o=vec4(s/w,1.);
}`;
export const smearPass = () => new Pass(fs, { t: null, uA: new THREE.Vector2(), uB: new THREE.Vector2(), uAsp: 1.78 });
