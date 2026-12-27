// Луч прожектора в дожде и дымке: вытянутый прозрачный клин, в котором вспыхивают капли. Фары считает post/halo.js.
import * as THREE from 'three';
import { FRAG, STAND, VERT } from './glsl.js';
import { KEEP_ALPHA } from './car/index.js';

const VS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iA; // откуда светит: x, y, z и длина луча
in vec4 iB; // куда: единичный вектор; полуширина луча на конце
in vec4 iC; // цвет и сила
uniform vec2 uRes;
out vec4 vQ;
flat out vec2 vL;
out vec3 vC;
void main(){
  vec3 A=iA.xyz,D=iB.xyz,B=A+D*iA.w;
  stand(A);
  vec3 pa=place(A),pb=place(B),ax=normalize(pb-pa),v=normalize(uCam-pa);
  // чем ближе взгляд к оси луча, тем больше света набирается вдоль него
  float c=dot(ax,v),s=sqrt(max(1.-c*c,.0)),gain=min(1./max(s,.35),2.2)*mix(1.,1.6,smoothstep(.2,1.,c));
  vec4 a=screen(pa),b=screen(pb);
  float wmin=.35;
  if(a.w<wmin&&b.w<wmin){
    gl_Position=vec4(2.,2.,2.,0.);
    return;
  }
  // конец за спиной подтягиваем к плоскости камеры
  if(b.w<wmin)b=mix(a,b,(a.w-wmin)/(a.w-b.w));
  if(a.w<wmin)a=mix(b,a,(b.w-wmin)/(b.w-a.w));
  vec2 sa=a.xy/a.w*uRes*.5,sb=b.xy/b.w*uRes*.5,d=sb-sa;
  float L=length(d),f=projectionMatrix[1][1]*uRes.y*.5,ra=.10*f/a.w,rb=iB.w*f/b.w;
  d=L>1e-3?d/L:vec2(1.,0.);
  vec2 n=vec2(-d.y,d.x);
  float t=position.y*.5+.5;
  vec4 q=mix(a,b,t);
  float r=mix(ra,rb,t);
  q.xy+=(n*position.x*r+d*position.y*r*.6)/uRes*2.*q.w;
  gl_Position=q;
  // отрицательная сила — прожектор: луч собран зеркалом и не гаснет за несколько метров
  // клин расширяется, и поперечную координату между вершинами надо вести по экрану, без перспективы: отсюда множитель w
  vQ=vec4(position.x*r,t,r,1.)*q.w;
  vL=vec2(iC.a<0.?-iA.w:iA.w,gain);
  vC=iC.rgb*abs(iC.a);
}`;
const FS =
  FRAG +
  /* glsl */ `
in vec4 vQ;
flat in vec2 vL;
in vec3 vC;
uniform float uHaze,uDrop;
void main(){
  float x=vQ.x/vQ.z,t=vQ.y/vQ.w,m=t*abs(vL.x);
  float core=exp(-x*x*(3.+5.*exp(-m*.8)))-.05,fall=smoothstep(1.,.0,t)/(1.+m*.55+m*m*.10);
  float dist=1./gl_FragCoord.w;
  if(vL.x<0.){
    core=smoothstep(1.,.25,abs(x));
    fall=smoothstep(1.,.80,t)*.055/(.12+t)*smoothstep(3.,34.,dist);
  }
  core*=smoothstep(.7,7.,dist);
  vec2 q=gl_FragCoord.xy/uRes.y;
  // капли: быстрые короткие штрихи, разные на каждом слое
  float k=texture(tNoise,vec2(q.x*7.+vL.x*.1,q.y*.9+uTime*2.9)).a*texture(tNoise,vec2(q.x*11.3,q.y*1.4+uTime*3.7)).a;
  float drop=smoothstep(.42,.95,k)*uDrop;
  float haze=uHaze*(.7+.6*texture(tNoise,vec2(q.x*.8,q.y*.8-uTime*.05)).g);
  float a=max(core,0.)*fall*vL.y;
  outC=vec4(vC*a*(haze+drop*2.6),1.);
}`;

export class Shafts {
  constructor(scene, shared, N = 40) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
    this.N = N;
    this.n = 0;
    this.wait = []; // лучи, поставленные раньше, чем начался кадр машин
    this.at = {};
    for (const k of ['iA', 'iB', 'iC']) {
      const b = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
      b.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, b);
      this.at[k] = b;
    }
    this.u = { uHaze: { value: 0 }, uDrop: { value: 0 } };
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
    this.mesh.renderOrder = 70;
    this.mesh.layers.set(1);
    scene.add(this.mesh);
  }
  begin(haze, drop) {
    this.n = 0;
    this.u.uHaze.value = haze;
    this.u.uDrop.value = drop;
    for (const q of this.wait) this.add(...q);
    this.wait.length = 0;
  }
  /** Луч из точки (x, y, z) по единичному направлению (dx, dy, dz) */
  add(x, y, z, dx, dy, dz, len, wide, r, g, b, k) {
    if (this.n >= this.N) return;
    const i = this.n++;
    this.at.iA.setXYZW(i, x, y, z, len);
    this.at.iB.setXYZW(i, dx, dy, dz, wide);
    this.at.iC.setXYZW(i, r, g, b, k);
  }
  end() {
    this.mesh.geometry.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    for (const k in this.at) {
      const a = this.at[k];
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * 4);
      a.needsUpdate = true;
    }
  }
}
