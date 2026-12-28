// Косой луч от яркой лампы: стекло объектива протирали пальцем, и свет расходится поперёк мазка. Настоящий луч тоньше самой
// лампы и длиной в полкадра, поэтому рисуем его узкой лентой через место лампы, а не из размытых копий кадра. Горит ли лампа
// и не закрыта ли фурой или стойкой, вершина узнаёт из готового кадра.
import * as THREE from 'three';
import { HEAD } from './pass.js';

const MOST = 24, // ламп разом
  LEN = 0.62, // в высотах кадра: половина луча
  WIDE = 0.0062, // то же, полуширина ленты; сам луч втрое уже
  DIR = new THREE.Vector2(0.62, 0.785).normalize();

const VS = /* glsl */ `
precision highp float;
uniform mat4 uVP;
uniform vec4 uP[${MOST}]; // где лампа, w — сила
uniform sampler2D tB,tExp; // кадр в одну восьмую: сколько света лампа даёт на стекло
uniform vec2 uDir;
uniform float uAsp,uGain;
out vec2 vT;
flat out vec3 vC;
void main(){
  gl_Position=vec4(2.,2.,2.,1.);
  vT=position.xy;
  vC=vec3(0.);
  vec4 q=uP[gl_InstanceID],c=uVP*vec4(q.xyz,1.);
  if(c.w<1.)return;
  vec2 u=c.xy/c.w*.5+.5,m=smoothstep(vec2(-.01),vec2(.04),u)*smoothstep(vec2(1.01),vec2(.96),u);
  if(m.x*m.y<=0.)return;
  vec2 px=.5/vec2(textureSize(tB,0));
  vec3 s=textureLod(tB,u+px,0.).rgb+textureLod(tB,u-px,0.).rgb
    +textureLod(tB,u+vec2(px.x,-px.y),0.).rgb+textureLod(tB,u+vec2(-px.x,px.y),0.).rgb;
  float ex=texelFetch(tExp,ivec2(0),0).r,l=max(max(s.r,s.g),s.b)*ex*.25;
  // освещённый асфальт и кузов не слепят: луч даёт только то, что ярче белого листа в разы
  float k=min(max(l-2.,0.),60.)*uGain*q.w*m.x*m.y;
  if(k<.0015)return;
  vC=s/max(max(s.r,s.g),max(s.b,1e-6))*k/ex;
  vec2 o=(uDir*position.x*${LEN}+vec2(-uDir.y,uDir.x)*position.y*${WIDE})/vec2(uAsp,1.);
  gl_Position=vec4((u+o)*2.-1.,0.,1.);
}`,
  FS =
    HEAD.replace('in vec2 vQ;', '') +
    /* glsl */ `
in vec2 vT;
flat in vec3 vC;
void main(){
  float x=abs(vT.x),y=vT.y*3.;
  // у лампы яркий, дальше быстро слабеет и синеет
  float a=(1.-x)*(1.-x)/(1.+x*7.)*exp(-y*y);
  o=vec4(vC*mix(vec3(1.),vec3(.66,.76,1.05),smoothstep(0.,.35,x))*a,0.);
}`;

export class Streaks {
  constructor() {
    this.u = {
      uVP: { value: new THREE.Matrix4() },
      uP: { value: Array.from({ length: MOST }, () => new THREE.Vector4()) },
      tB: { value: null },
      tExp: { value: null },
      uDir: { value: DIR },
      uAsp: { value: 1.78 },
      uGain: { value: 0.0026 },
    };
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute(
      'position',
      new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3),
    );
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: this.u,
        vertexShader: VS,
        fragmentShader: FS,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        side: THREE.DoubleSide,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
        blendSrcAlpha: THREE.ZeroFactor,
        blendDstAlpha: THREE.OneFactor,
      }),
    );
    this.mesh.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.mesh);
  }
  /** Собрать лампы: фонари из общего списка и чужие фары. Отвечает, есть ли что рисовать */
  gather(cam, lamps, sh) {
    const P = this.u.uP.value,
      e = cam.matrixWorld.elements;
    let n = 0;
    // за спиной камеры лампа луча не даёт
    const add = (x, y, z, k) => {
      if (n < MOST && -((x - e[12]) * e[8] + (y - e[13]) * e[9] + (z - e[14]) * e[10]) > 1) P[n++].set(x, y, z, k);
    };
    for (let i = 0; i < sh.uBmN.value; i++) {
      const p = sh.uBmP.value[i],
        d = sh.uBmD.value[i],
        k = sh.uBmK.value[i];
      for (const j of [-1, 1]) if (j < 0 ? k.y : k.z) add(p.x - d.y * k.x * j, p.y, p.z + d.x * k.x * j, 1);
    }
    for (const l of lamps) add(l.x, l.y, l.z, 1);
    this.mesh.geometry.instanceCount = n;
    this.u.uVP.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    return n > 0;
  }
}
