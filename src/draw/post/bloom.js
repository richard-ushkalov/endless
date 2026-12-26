// Рассеяние света: пирамида bloom и вытянутые блики для мокрой дороги.
import * as THREE from 'three';
import { Pass } from './pass.js';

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

export const downPass = () => new Pass(downFS, { t: null, px: new THREE.Vector2(), uFirst: 0 });
export const upPass = () => new Pass(upFS, { t: null, tB: null, px: new THREE.Vector2(), uW: 1 });
export const streakPass = () => new Pass(streakFS, { t: null, px: new THREE.Vector2(), uLod: 0 });
