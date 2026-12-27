// Дождь, в котором каждая капля настоящая: у неё есть место, размер и скорость, и она куда-то попадает. На дорогу — тогда
// в луже расходится круг, а в свете фар вспыхивает всплеск; на свою машину — и остаётся на ней ровно там, где ударила
// (beads.js). Капель два роя: редкий вокруг камеры и густой у самой машины.
import * as THREE from 'three';
import { FRAG, LIGHT, VERT } from './glsl.js';
import { KEEP_ALPHA } from './car/index.js';
import { Q } from './quality.js';

/** Рои: коробка, м; сколько капель; размах размеров, м; как далеко коробка впереди своей середины */
const FAR = { box: [18, 9, 34], n: 5200, r: [0.0009, 0.0018], lead: 11 },
  NEAR = { box: [7.4, 3.6, 12], n: 2600, r: [0.0005, 0.0012], lead: 1.6 },
  SPLASH = 700, // всплесков на дороге разом
  LIFE = 0.085; // секунд живёт всплеск

/** Сколько света капля бросает в глаз. p — место на дороге, q — в пространстве, v — к камере */
export const LENS = /* glsl */ `
vec3 lens(vec3 p,vec3 q,vec3 v){
  vec4 A=tubed(p,rd(-p.z,3)),B=rd(-p.z,4);
  vec3 E=vec3(0.);
  float s=uS-p.z;
  if(A.z>.01)for(int f=0;f<2;f++){
    float off=f==0?0.:.5,k=floor(s/LP-off+.5);
    for(int j=-1;j<=1;j++){
      float lz=uS-(k+float(j)+off)*LP;
      vec2 lx=lampX(f,lz);
      vec3 l=vec3(lx.x,10.4,lz)-p;
      float r2=dot(l,l);
      l*=inversesqrt(r2);
      // капля — линза: вперёд по лучу она бросает света в десять раз больше, чем назад
      E+=lampCol(B.x)*A.z*lampOn((k+float(j))*2.+float(f))*lx.y*330.*max(l.y,0.)*.8/r2*(.30+2.8*pow(max(dot(-l,v),0.),6.));
    }
  }
  E+=(beamE(q)+shotA(p)+spotA(q))*.55;
  if(uCarL[0].w>0.)for(int i=0;i<2;i++){
    vec3 d=q-uCarL[i].xyz;
    float f=dot(d.xz,uCarF[i].xy);
    if(uCarL[i].w<.001||f<.3)continue;
    float r2=dot(d,d);
    E+=HEAD*(headI(i,vec2(d.z*uCarF[i].x-d.x*uCarF[i].y,d.y)/f-vec2(0.,uCarF[i].z),uCarF[i].w)*uCarL[i].w*2./(r2+1.)
      *(.3+4.*pow(max(dot(d*inversesqrt(r2),v),0.),6.)));
  }
  return E;
}`;
const VS =
  VERT +
  LIGHT +
  LENS +
  /* glsl */ `
in vec4 iR; // место: x, y, −метры от машины; радиус, у всплеска — минус возраст
uniform vec3 uRel; // сколько капля проходит в кадре за выдержку
out vec2 vQ;
out vec3 vC;
flat out float vS;
void main(){
  vQ=position.xy;
  vS=iR.w<0.?-iR.w:0.;
  vec3 p=iR.xyz,q=p; // дождь рядом с камерой идёт прямо, дорога ему не указ
  vec4 c;
  float dim=1.;
  if(iR.w<0.){
    float t=vS;
    q=place(vec3(p.x,.0,p.z));
    c=screen(q);
    float r=(.010+.022*t);
    c.xy+=vec2(position.x*r,(position.y*.5+.5)*(.034*t*(1.6-t)+.004))*vec2(projectionMatrix[0][0],projectionMatrix[1][1]);
    dim=(1.-t)*.9;
  } else{
    vec3 b=p+uRel*(.75+.35*fract(iR.w*7331.));
    vec4 ca=screen(p),cb=screen(b);
    vec2 sa=ca.xy/max(ca.w,.05),sb=cb.xy/max(cb.w,.05),d=(sb-sa)*uRes;
    float L=length(d);
    d=L>1e-3?d/L:vec2(0.,1.);
    c=mix(ca,cb,position.y*.5+.5);
    float w0=iR.w*uRes.y*projectionMatrix[1][1]*.5/max(c.w,.3),w=max(w0,.62);
    c.xy+=vec2(-d.y,d.x)*position.x*w/uRes*2.*c.w;
    if(ca.w<.22||cb.w<.22)c=vec4(2.,2.,2.,0.);
    dim=min(1.,w0/.62)*min(1.,16./max(L,1.)+.12);
  }
  gl_Position=c;
  float far=length(q-uCam);
  dim*=smoothstep(27.,10.,far)*smoothstep(.25,.9,far);
  if(dim<.004){
    gl_Position=vec4(2.,2.,2.,0.);
    vC=vec3(0.);
    return;
  }
  vC=(lens(p,q,(uCam-q)/max(far,.1))*.55+vec3(.006))*dim;
}`;
const FS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
in vec2 vQ;
in vec3 vC;
flat in float vS;
void main(){
  float a;
  if(vS>0.){
    // всплеск: венчик из нескольких струек
    float y=vQ.y*.5+.5,x=vQ.x*(1.2-.45*y),k=abs(fract(x*2.5+.5)-.5)*2.;
    a=(1.-smoothstep(.35,1.,abs(x)))*smoothstep(1.,.35,y)*(.35+.9*smoothstep(.55,.0,k));
  } else a=(1.-vQ.x*vQ.x)*smoothstep(1.,.55,abs(vQ.y));
  outC=vec4(clamp(vC*a*.42,0.,80.),1.-a*.05);
}`;

const mod = (a, b) => ((a % b) + b) % b;

class Swarm {
  constructor(o) {
    Object.assign(this, o);
    this.p = new Float32Array(o.n * 4); // x, y, s, радиус; s — от нуля коробки
    this.reset();
  }
  reset() {
    const [bx, by, bz] = this.box,
      [r0, r1] = this.r;
    for (let i = 0; i < this.n * 4; i += 4) {
      this.p[i] = Math.random() * bx;
      this.p[i + 1] = Math.random() * by;
      this.p[i + 2] = Math.random() * bz;
      this.p[i + 3] = r0 + (r1 - r0) * Math.random() ** 2;
    }
  }
}

export class Rain {
  constructor(scene, shared) {
    this.far = new Swarm(FAR);
    this.near = new Swarm(NEAR);
    this.most = FAR.n + NEAR.n + SPLASH;
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = new THREE.InstancedBufferAttribute(new Float32Array(this.most * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iR', this.a);
    this.u = { uRel: { value: new THREE.Vector3() } };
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
    this.mesh.renderOrder = 90;
    this.mesh.layers.set(1);
    scene.add(this.mesh);
    this.sp = Array.from({ length: SPLASH }, () => ({ x: 0, s: 0, t: 9 }));
    this.at = 0;
  }
  /**
   * o: cam — где камера (x, y, s), car — где своя машина (x, s), wind — ветер вправо и назад, vel — скорость камеры,
   * rain — сила, roof(x, s) — на какой высоте здесь крыша; hit(x, y, s, r, i) — попала ли капля в машину;
   * land(x, s, r) — капля упала на дорогу
   */
  update(dt, o) {
    const n = Math.min(1, 0.5 * o.rain) * Q.rain,
      A = this.a.array,
      wx = o.wind.x * 0.75 - 0.3,
      ws = -o.wind.y * 0.75;
    let k = 0;
    this.mesh.visible = o.rain > 0.02;
    if (!this.mesh.visible) return;
    for (const w of [this.far, this.near]) {
      const P = w.p,
        [bx, by, bz] = w.box,
        near = w === this.near,
        cx = near ? o.car.x : o.cam.x,
        cs = (near ? o.car.s : o.cam.s) + w.lead * o.face,
        x0 = cx - bx / 2,
        s0 = cs - bz / 2,
        // коробка едет, капли стоят в мире: место в коробке — остаток от деления на её размер
        fx = mod(x0, bx),
        fs = mod(s0, bz),
        m = Math.floor(w.n * n) * 4;
      for (let i = 0; i < m; i += 4) {
        const r = P[i + 3],
          fall = 3.6 + 2300 * r; // крупная летит быстрее: от пяти до восьми метров в секунду
        P[i] += wx * dt;
        P[i + 1] -= fall * dt;
        P[i + 2] += ws * dt;
        const x = x0 + mod(P[i] - fx, bx),
          s = s0 + mod(P[i + 2] - fs, bz);
        let y = P[i + 1];
        if (near && y < 1.75 && dt > 0 && o.hit(x, y, s, r, wx, -fall, ws)) y = -1; // осталась на машине
        if (y < 0) {
          if (y > -0.9 && dt > 0) o.land(x, s, r);
          P[i + 1] = y = by + (y > -0.9 ? mod(y, 0.2) : -0.2 * Math.random());
          P[i] += (Math.random() - 0.5) * bx; // новая капля — в новом месте
          P[i + 2] += (Math.random() - 0.5) * bz;
          continue;
        }
        if (o.roof && y < o.roof(x, s)) continue;
        A[k++] = x;
        A[k++] = y;
        A[k++] = o.zero - s;
        // густой рой к краям своей коробки редеет: иначе у машины видно облако дождя
        A[k++] = near
          ? r *
            Math.min(1, (x - x0) / 1.6, (x0 + bx - x) / 1.6, (s - s0) / 2.4, (s0 + bz - s) / 2.4, (by - y) / 0.9 + 0.05)
          : r;
      }
    }
    for (const q of this.sp) {
      if (q.t >= 1) continue;
      q.t += dt / LIFE;
      if (q.t >= 1) continue;
      A[k++] = q.x;
      A[k++] = 0;
      A[k++] = o.zero - q.s;
      A[k++] = -Math.max(q.t, 0.02);
    }
    this.a.clearUpdateRanges();
    this.a.addUpdateRange(0, k);
    this.a.needsUpdate = true;
    this.mesh.geometry.instanceCount = k / 4;
    const e = 1 / 75;
    this.u.uRel.value.set((wx - o.vel.x) * e, -6.8 * e, (-ws - o.vel.z) * e);
  }
  splash(x, s) {
    const q = this.sp[(this.at = (this.at + 1) % SPLASH)];
    q.x = x;
    q.s = s;
    q.t = 0;
  }
}
