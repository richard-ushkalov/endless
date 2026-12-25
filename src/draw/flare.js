// Блики в зеркалах: фары и маячки за спиной горят через мокрое заднее стекло. Видят их только камеры зеркал (слой 5).
import * as THREE from 'three';
import { VERT } from './glsl.js';

const VS =
  VERT +
  /* glsl */ `
in vec4 iP;
in vec3 iC;
uniform vec2 uAsp;
out vec2 vQ;
out vec3 vC;
out float vS;
void main(){
  vec4 c=toClip(iP.xyz);
  vQ=position.xy;
  vC=iC;
  vS=iP.w;
  float r=.34*iP.w;
  c.xy+=position.xy*r*uAsp*c.w;
  c.z-=.0016*c.w;
  gl_Position=c.w<.4?vec4(2.,2.,2.,1.):c;
}`;
const FS = /* glsl */ `precision highp float;
layout(location=0) out vec4 o;
in vec2 vQ;
in vec3 vC;
in float vS;
void main(){
  float r=length(vQ);
  if(r>1.)discard;
  float a=atan(vQ.y,vQ.x),w=1.-r;
  w*=w;
  float core=exp(-r*r*340.),glow=.085*exp(-r*7.5)+.012*w,ray=.10*pow(abs(cos(a*3.+.35)),46.)*exp(-r*5.);
  o=vec4(clamp(vC*(core+glow+ray)*w,0.,60.),1.);
}`;

export class Flares {
  constructor(scene, shared, N = 28) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.N = N;
    this.p = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
    this.c = new THREE.InstancedBufferAttribute(new Float32Array(N * 3), 3);
    for (const a of [this.p, this.c]) a.setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', this.p);
    g.setAttribute('iC', this.c);
    g.instanceCount = 0;
    this.u = { uAsp: { value: new THREE.Vector2(0.28, 1) } };
    this.m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, ...this.u },
        vertexShader: VS,
        fragmentShader: FS,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    this.m.frustumCulled = false;
    this.m.renderOrder = 95;
    this.m.layers.set(5);
    scene.add(this.m);
    this.n = 0;
    this.m.onBeforeRender = (r, s, cam) => {
      this.u.uAsp.value.set(1 / cam.aspect, 1);
      this.m.material.uniformsNeedUpdate = true;
    };
  }
  begin() {
    this.n = 0;
  }
  add(x, y, z, size, r, g, b) {
    if (this.n >= this.N) return;
    const i = this.n++;
    this.p.array.set([x, y, z, size], i * 4);
    this.c.array.set([r, g, b], i * 3);
  }
  end() {
    this.m.geometry.instanceCount = this.n;
    this.m.visible = this.n > 0;
    for (const a of [this.p, this.c]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }
  }
}
