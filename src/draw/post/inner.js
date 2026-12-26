// Короткий смаз салона: стойки, приборы и руки тянутся только оттого, что голова движется относительно машины,
// а руль и кисти на нём — ещё и оттого, что он крутится. Скорость самой машины салон не размывает, улицу за
// стеклом второй раз не трогаем. В alpha кадра: 0 — улица, 1 — салон, 2 — то, что едет вместе с рулём.
import * as THREE from 'three';
import { Pass } from './pass.js';

const innerFS = /* glsl */ `
uniform sampler2D t,tNoise;
uniform mat4 uInvC,uPrevC; // экран → оси машины сейчас; оси машины → экран в начале выдержки
uniform vec3 uEye,uWc,uWa;
uniform float uTurn,uRim,uFrame,uCap;
uniform vec2 uRes;
const int N=7;
vec2 shift(vec3 p){
  vec4 q=uPrevC*vec4(p,1.);
  return vQ-(q.xy/q.w*.5+.5);
}
void main(){
  vec4 c0=texelFetch(t,ivec2(gl_FragCoord.xy),0),h=uInvC*vec4(vQ*2.-1.,0.,1.);
  vec3 d=normalize(h.xyz/h.w-uEye);
  vec2 v=shift(uEye+d*.75); // всё в салоне примерно на таком расстоянии: поворот головы от него не зависит
  float need=.5,dn=dot(d,uWa);
  if(abs(uTurn)>.0004&&abs(dn)>.05){
    float k=dot(uWc-uEye,uWa)/dn;
    vec3 q=uEye+d*k-uWc;
    if(k>0.&&dot(q,q)<(uRim+.07)*(uRim+.07)){
      vec2 w=shift(uWc+q*cos(uTurn)+cross(uWa,q)*sin(uTurn));
      if(length(w*uRes)>length(v*uRes)){
        v=w;
        need=1.5;
      }
    }
  }
  float L=length(v*uRes);
  if(L<.7){
    o=c0;
    return;
  }
  v*=min(1.,uCap/L);
  float jt=texelFetch(tNoise,ivec2(mod(gl_FragCoord.xy+vec2(uFrame*31.,uFrame*47.),256.)),0).a-.5;
  vec3 s=vec3(0.);
  for(int i=0;i<N;i++){
    vec4 e=textureLod(t,vQ+v*((float(i)+.5+jt)/float(N)-.5),0.);
    s+=e.a>need||c0.a>need?e.rgb:c0.rgb;
  }
  o=vec4(s/float(N),c0.a);
}`;

const E = new THREE.Vector3(),
  Q = new THREE.Quaternion(),
  B = new THREE.Quaternion(),
  ONE = new THREE.Vector3(1, 1, 1),
  M = new THREE.Matrix4();

export class Inner {
  constructor(noise) {
    this.pass = new Pass(innerFS, {
      t: null,
      tNoise: noise,
      uInvC: new THREE.Matrix4(),
      uPrevC: new THREE.Matrix4(),
      uEye: new THREE.Vector3(),
      uWc: new THREE.Vector3(),
      uWa: new THREE.Vector3(),
      uTurn: 0,
      uRim: 0.19,
      uFrame: 0,
      uCap: 40,
      uRes: new THREE.Vector2(),
    });
    this.eye = new THREE.Vector3();
    this.q = new THREE.Quaternion();
    this.st = 0;
    this.ok = false;
  }
  /** Готовит проход. Возвращает false, когда смазывать нечего: голова и руль почти не движутся */
  aim(cam, cockpit, k, cut, h) {
    const u = this.pass.u,
      W = cockpit.u;
    M.copy(cockpit.car).invert();
    E.copy(cam.position).applyMatrix4(M);
    Q.setFromRotationMatrix(cockpit.car).invert().multiply(cam.quaternion);
    const st = W.uSt.value,
      had = this.ok && !cut && k > 0,
      f = (0.5 * h) / Math.tan((cam.fov * Math.PI) / 360);
    let far = 0;
    if (had) {
      if (Q.dot(this.q) < 0) this.q.set(-this.q.x, -this.q.y, -this.q.z, -this.q.w);
      far = (2 * Math.acos(Math.min(1, Q.dot(this.q))) + E.distanceTo(this.eye) / 0.75) * f * k;
      u.uTurn.value = -(st - this.st) * k;
      far = Math.max(far, (Math.abs(u.uTurn.value) * W.uRim.value * f) / 0.6);
      // положение камеры в начале выдержки: k — какую долю кадра затвор открыт
      B.copy(Q).slerp(this.q, Math.min(k, 1.5));
      this.eye.lerpVectors(E, this.eye, k);
      M.compose(this.eye, B, ONE);
      u.uPrevC.value.copy(M).invert().premultiply(cam.projectionMatrix);
      M.compose(E, Q, ONE);
      u.uInvC.value.copy(M).multiply(cam.projectionMatrixInverse);
      u.uEye.value.copy(E);
      u.uWc.value.copy(W.uWc.value);
      u.uWa.value.copy(W.uWa.value);
      u.uRim.value = W.uRim.value;
      u.uCap.value = h * 0.05;
    }
    this.eye.copy(E);
    this.q.copy(Q);
    this.st = st;
    this.ok = true;
    return far > 0.8;
  }
}
