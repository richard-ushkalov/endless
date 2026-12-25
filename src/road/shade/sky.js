// Шейдер неба: облака над городом и дымка у горизонта.
import { FRAG } from '../../draw/glsl.js';

export const skyFS =
  FRAG +
  /* glsl */ `
in vec2 vQ;
uniform mat4 uInvP,uCamW;
void main(){
  vec4 h=uInvP*vec4(vQ.x,vQ.y*uMirror,1.,1.);
  vec3 d=normalize(mat3(uCamW)*(h.xyz/h.w));
  d.y*=uMirror;
  vec4 B=rd(-d.z*300.,4);
  vec3 c=sky(d,B.z),f=rd(-d.z*420.,5).rgb;
  c=mix(c,f,exp(-max(d.y,0.)*mix(9.,2.2,sat(B.y*90.)))*.85);
  outC=vec4(safe(c+uFlash*vec3(.5,.6,.8)*.4),.5);
}`;
