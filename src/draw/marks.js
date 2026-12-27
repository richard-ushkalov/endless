// Следы шин: лента коротких отрезков на асфальте. Чёрная резина держится долго, мокрая колея затягивается за пару секунд.
import * as THREE from 'three';
import { FRAG, STAND, VERT } from './glsl.js';
import { KEEP_ALPHA } from './car/index.js';

const VS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iA,iB; // концы отрезка: поперёк, путь от начала отсчёта, высота земли
in vec4 iC;    // полуширина, сила в начале и в конце, когда затянется
in vec2 iD;    // время рождения, вид: 0 резина, 1 вода, 2 колея в грунте
uniform float uFrom,uNow;
out vec4 vM;
void main(){
  float t=position.y*.5+.5,age=uNow-iD.x,k=1.-smoothstep(iC.w*.45,iC.w,age);
  vec2 a=vec2(iA.x,iA.y-uFrom),b=vec2(iB.x,iB.y-uFrom),d=b-a;
  float L=length(d);
  d=L>1e-4?d/L:vec2(0.,1.);
  vec2 q=mix(a,b,t)+vec2(d.y,-d.x)*position.x*iC.x;
  vM=vec4(position.x,mix(iC.y,iC.z,t)*k,iD.y,mix(iA.y,iB.y,t));
  gl_Position=stand(vec3(q.x,.007+mix(iA.z,iB.z,t),-q.y));
  gl_Position.z-=.0004*gl_Position.w;
  if(k<=0.)gl_Position=vec4(2.,2.,2.,0.);
}`;
const FS =
  FRAG +
  /* glsl */ `
in vec4 vM;
void main(){
  float d=length(vV),x=abs(vM.x),px=fwidth(vM.x),soft=smoothstep(1.,.72-px,x);
  vec4 n=texture(tNoise,vec2(vM.x*.06+vW.x*.4,vM.w*.09)),f=texture(tNoise,vec2(vM.x*.11,vM.w*.6));
  // протектор: четыре дорожки с канавками
  float rib=mix(1.,.55+.45*smoothstep(.10,.30,abs(fract(vM.x*2.)-.5)*2.),smoothstep(.55,.12,px));
  float a=vM.y*soft*rib;
  if(vM.z<.5){
    a*=.62+.6*smoothstep(.30,.62,n.g*.6+f.r*.4);
    a=clamp(a,0.,.93)*exp(-d*.003);
    outC=vec4(vec3(.0012)*a,1.-a);
  } else if(vM.z<1.5){
    a*=(.75+.5*n.r)*exp(-d*.012);
    outC=vec4(0.,0.,0.,1.-clamp(a*.55,0.,.6));
  } else{
    a*=.6+.8*n.g;
    a=clamp(a,0.,.8);
    outC=vec4(vec3(.0016,.0012,.0008)*a,1.-a);
  }
}`;

export class Marks {
  constructor(scene, shared, N = 1800) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.N = N;
    this.at = {};
    for (const [k, w] of [
      ['iA', 4],
      ['iB', 4],
      ['iC', 4],
      ['iD', 2],
    ]) {
      const b = new THREE.InstancedBufferAttribute(new Float32Array(N * w), w);
      b.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, b);
      this.at[k] = b;
    }
    g.instanceCount = 0;
    this.u = { uFrom: { value: 0 }, uNow: { value: 0 } };
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, ...this.u },
        vertexShader: VS,
        fragmentShader: FS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
    this.mesh.layers.set(1);
    scene.add(this.mesh);
    this.reset(0);
  }
  /** Отсчёт пути начинается с base: так во float хватает точности на любом километре */
  reset(base) {
    this.base = Math.round(base);
    this.n = 0;
    this.head = 0;
    this.lo = 1e9;
    this.hi = -1;
    this.mesh.geometry.instanceCount = 0;
  }
  /** Новый отрезок, его номер. life — через сколько секунд след исчезнет, y — высота земли */
  add(x, s, half, k, kind, life, now, y = 0) {
    const i = this.head;
    this.head = (i + 1) % this.N;
    this.n = Math.min(this.N, this.n + 1);
    const { iA, iB, iC, iD } = this.at;
    iA.setXYZW(i, x, s - this.base, y, 0);
    iB.setXYZW(i, x, s - this.base, y, 0);
    iC.setXYZW(i, half, k, k, life);
    iD.setXY(i, now, kind);
    this.touch(i);
    return i;
  }
  /** Дотянуть отрезок до новой точки */
  pull(i, x, s, k, y = 0) {
    this.at.iB.setXYZ(i, x, s - this.base, y);
    this.at.iC.setZ(i, k);
    this.touch(i);
  }
  /** Ось дороги сместилась на dx */
  slide(dx) {
    const { iA, iB } = this.at;
    for (let i = 0; i < this.n; i++) {
      iA.array[i * 4] += dx;
      iB.array[i * 4] += dx;
    }
    this.lo = 0;
    this.hi = Math.max(this.hi, this.n - 1);
  }
  touch(i) {
    if (i < this.lo) this.lo = i;
    if (i > this.hi) this.hi = i;
  }
  draw(sc, now) {
    this.u.uFrom.value = sc - this.base;
    this.u.uNow.value = now;
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.hi < 0) return;
    for (const k in this.at) {
      const a = this.at[k],
        w = a.itemSize;
      a.clearUpdateRanges();
      a.addUpdateRange(this.lo * w, (this.hi - this.lo + 1) * w);
      a.needsUpdate = true;
    }
    this.lo = 1e9;
    this.hi = -1;
  }
}
