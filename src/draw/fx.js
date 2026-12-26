// Дождь и частицы: водяная пыль из-под колёс, искры, стёкла, пар.
import * as THREE from 'three';
import { FRAG, LIGHT, VERT } from './glsl.js';
import { KEEP_ALPHA } from './car/index.js';
import { Q } from './quality.js';

const quad = () => {
  const g = new THREE.InstancedBufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e5);
  return g;
};

const rainVS =
  VERT +
  LIGHT +
  /* glsl */ `
in vec4 iR;
uniform vec3 uOff,uRel;
uniform float uAmt;
const vec3 B=vec3(17.,8.5,30.);
out vec2 vQ;
out vec3 vC;
out float vK;
void main(){
  vec3 q=fract(iR.xyz+uOff/B)*B-B*.5;
  vec3 p=vec3(uCam.x,0.,uCam.z-9.)+q;
  p.y=q.y+B.y*.5+.02;
  float dk=1.;
  if(uOver.y>.5&&abs(p.z-uOver.x)<5.5){
    dk=step(iR.x,.26)*step(p.y,6.25)*4.;
    p.z=uOver.x+(iR.y>.5?5.62:-5.62);
  }
  vec4 A=tubed(p,rd(-p.z,3)),Bb=rd(-p.z,4);
  vec3 a=p,b=p+uRel*(.55+.6*fract(iR.w*37.))*(1.+.35*max(uAmt-1.,0.));
  vec4 ca=screen(a),cb=screen(b); // дождь падает рядом с камерой и прямо, дорога ему не указ
  vec2 sa=ca.xy/max(ca.w,.05),sb=cb.xy/max(cb.w,.05),d=(sb-sa)*uRes;
  float L=length(d);
  d=L>1e-3?d/L:vec2(0.,1.);
  vec2 n=vec2(-d.y,d.x);
  float t=position.y*.5+.5;
  vec4 c=mix(ca,cb,t);
  float w0=.0011*uRes.y/max(c.w,.3),w=max(w0,1.05);
  c.xy+=n*position.x*w/uRes*2.*c.w;
  if(ca.w<.25||cb.w<.25||iR.w>uAmt*.44*dk||A.w>.5)c=vec4(2.,2.,2.,0.);
  gl_Position=c;
  vec3 v=normalize(uCam-p);
  Lit o;
  o.d=vec3(0.);
  o.s=vec3(0.);
  vec3 E=vec3(0.);
  float s=uS-p.z;
  for(int f=0;f<2;f++){
    float off=f==0?0.:.5,k=floor(s/LP-off+.5);
    for(int j=-1;j<=1;j++){
      float lz=uS-(k+float(j)+off)*LP;
      vec2 lx=lampX(f,lz);
      vec3 l=vec3(lx.x,10.4,lz)-p;
      float r2=dot(l,l);
      l*=inversesqrt(r2);
      float ph=.35+2.6*pow(max(dot(-l,v),0.),6.);
      E+=lampCol(Bb.x)*A.z*lampOn((k+float(j))*2.+float(f))*lx.y*330.*l.y*.8/r2*ph;
    }
  }
  E+=(beamE(p)+shotA(p)+spotA(p))*.7;
  vC=(E*.55+vec3(.01))*min(1.,w0/.80)*min(1.,14./max(L,1.)+.12);
  vK=smoothstep(26.,9.,length(p-uCam))*smoothstep(.5,1.6,length(p-uCam));
  vQ=position.xy;
}`;
const rainFS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
in vec2 vQ;
in vec3 vC;
in float vK;
void main(){
  float a=(1.-vQ.x*vQ.x)*smoothstep(1.,.5,abs(vQ.y))*vK;
  outC=vec4(clamp(vC*a*.30,0.,80.),1.-a*.05);
}`;

const pVS =
  VERT +
  LIGHT +
  /* glsl */ `
in vec4 iP,iV,iC,iK;
out vec2 vQ;
out vec4 vC,vK;
out vec3 vE;
out float vG;
void main(){
  vG=1.;
  vec3 p=iP.xyz,w=place(p);
  vec4 A=tubed(p,rd(-p.z,3)),Bb=rd(-p.z,4);
  vec4 c=toClip(p);
  vQ=position.xy;
  vC=iC;
  vK=iK;
  vec3 v=normalize(uCam-w);
  if(iK.x>.5&&iK.x<1.5){
    vec4 c2=toClip(p-iV.xyz*iK.w);
    vec2 d=(c.xy/max(c.w,.05)-c2.xy/max(c2.w,.05))*uRes;
    float L=length(d);
    d=L>1e-3?d/L:vec2(0.,1.);
    vec2 n=vec2(-d.y,d.x);
    c=mix(c2,c,position.y*.5+.5);
    float pw=max(iP.w*uRes.y/max(c.w,.2),.7);
    c.xy+=(n*position.x*pw+d*position.y*pw)/uRes*2.*c.w;
    if(c2.w<.1)c=vec4(2.,2.,2.,0.);
  } else if(iK.x>4.5&&iK.x<5.5){
    vec4 c2=toClip(p+iV.xyz*.022);
    float D=length(w-uCam);
    vC.a*=mix(.30,1.,smoothstep(2.,14.,D));
    vG=min(1.,5./max(D,1.));
    vec2 d=(c2.xy/max(c2.w,.05)-c.xy/max(c.w,.05))*uRes;
    float L=length(d);
    d=L>1e-3?d/L:vec2(0.,1.);
    float pw=iP.w*uRes.y*.5*projectionMatrix[1][1]/max(c.w,.3),ln=pw*1.15+min(L,pw*2.4);
    c.xy+=(vec2(-d.y,d.x)*position.x*pw*.62+d*position.y*ln)/uRes*2.*c.w;
    if(c.w<.6)c=vec4(2.,2.,2.,0.);
  } else{
    float a=iV.w;
    vec2 q=vec2(position.x*cos(a)-position.y*sin(a),position.x*sin(a)+position.y*cos(a));
    if(iK.x>1.5&&iK.x<3.5)q.y*=.35+.65*abs(cos(iV.w*2.3));
    if(iK.x>3.5&&iK.x<4.5){
      vG=(p.y+q.y*iP.w)/(iP.w*.55+.10);
      float D=length(w-uCam);
      vC.a*=smoothstep(.6,1.2+iP.w*1.6,D);
    }
    c.xy+=q*iP.w*vec2(projectionMatrix[0][0],projectionMatrix[1][1]*1.);
  }
  gl_Position=c;
  vec3 E=vec3(0.);
  float s=uS-p.z;
  for(int f=0;f<2;f++){
    float off=f==0?0.:.5,k=floor(s/LP-off+.5);
    for(int j=-1;j<=1;j++){
      float lz=uS-(k+float(j)+off)*LP;
      vec2 lx=lampX(f,lz);
      vec3 l=vec3(lx.x,10.4,lz)-p;
      float r2=dot(l,l);
      l*=inversesqrt(r2);
      E+=lampCol(Bb.x)*A.z*lampOn((k+float(j))*2.+float(f))*lx.y*330.*l.y*.75/r2*(.45+1.6*pow(max(dot(-l,v),0.),4.));
    }
  }
  vec3 be=(beamE(w)*(iK.x>3.5&&iK.x<5.5?.070:.42)+(shotA(p)+spotA(w))*.42)*smoothstep(.5,4.,length(w-uBeam.xyz));
  E+=be/(1.+dot(be,vec3(.33))*.30)+ambient(vec3(0.,1.,0.),A,Bb)*2.;
  vE=E;
}`;
const pFS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
uniform sampler2D tNoise;
in vec2 vQ;
in vec4 vC,vK;
in vec3 vE;
in float vG;
float shard(vec2 q,float sd,float mn){
  float m=-1.;
  for(int i=0;i<5;i++){
    float f=float(i),a=(f+.9*fract(sd*(13.7+f*7.3)))*1.2566;
    m=max(m,dot(q,vec2(cos(a),sin(a)))-mn-(.92-mn)*fract(sd*(91.7+f*31.1)));
  }
  return m;
}
void main(){
  float r=length(vQ);
  int k=int(vK.x+.5);
  if(k==4){
    if(r>1.||vG<0.)discard;
    float g=exp(-r*r*2.6)-.074;
    vec4 n=texture(tNoise,vQ*.13+vK.z*7.),m=texture(tNoise,vQ*.34+vK.z*3.+vK.y*.10);
    float a=vC.a*g*1.08*(.35+1.3*smoothstep(.22,.86,n.g*.55+m.g*.45))*smoothstep(0.,1.,vG);
    outC=vec4(clamp((vE*.30+vC.rgb)*a,0.,80.),1.-clamp(a,0.,.95));
  } // дымка
  else if(k==5){
    vec4 n=texture(tNoise,vec2(vQ.x*.42+vK.z*7.,vQ.y*.07+vK.z*3.+vK.y*.05)),
      m=texture(tNoise,vec2(vQ.x*1.15+vK.z*5.,vQ.y*.20-vK.z*9.)),
      w=texture(tNoise,vec2(vQ.x*2.3-vK.z*11.,vQ.y*.62+vK.z*6.-vK.y*.3));
    float a=vC.a*(1.-vQ.x*vQ.x)*smoothstep(1.,.1,vQ.y)*smoothstep(-1.,-.45,vQ.y)*(.08
      +1.6*smoothstep(.42,.85,n.b*.5+m.g*.5))*mix(1.,.25+2.4*smoothstep(.46,.80,w.b*.6+w.g*.4),vG);
    a=clamp(a,0.,.9);
    outC=vec4(clamp((vE*.34+vC.rgb)*a,0.,80.),1.-a);
  } // струи
  else if(k==6){
    if(r>1.)discard;
    float n=texture(tNoise,vQ*.21+vK.z*7.).g,a=smoothstep(1.,.05,r+.9*(n-.5));
    outC=vec4(mix(vC.rgb,vec3(30.,24.,17.),smoothstep(.62,1.,a)*.6)*a*a*vC.a,1.);
  } // пламя
  else if(k==0||k==7){
    if(r>1.)discard;
    vec4 n=texture(tNoise,vQ*.17+vK.z*7.),m=texture(tNoise,vQ*.45+vK.z*3.+vK.y*.12);
    vec4 q=texture(tNoise,vQ*.62-vK.z*5.-vK.y*.20);
    float er=smoothstep(.18+.35*vK.y,.80,m.g*.62+q.g*.45);
    float a=vC.a*smoothstep(1.,.10,r+.75*(n.g-.5))*smoothstep(1.,.62,r)*(.15+1.25*er);
    a=clamp(a,0.,.95);
    outC=vec4(clamp((vE*(k==7?.035:.21)+vC.rgb)*a,0.,80.),1.-a);
  } else if(k==1){
    float a=(1.-vQ.x*vQ.x)*smoothstep(1.,.2,abs(vQ.y));
    outC=vec4(vC.rgb*vC.a*a,1.);
  } else if(k==2){
    float g=pow(abs(fract(vK.z*17.+vK.y*9.)-.5)*2.,8.);
    if(shard(vQ,vK.z,.35)>0.)discard;
    outC=vec4(vE*(.03+1.9*g),.35);
  } else{
    if(shard(vQ,vK.z,.10)>0.)discard;
    float gl=pow(abs(sin(vK.z*40.+vK.y*23.)),14.);
    outC=vec4(vE*(vC.rgb*.05+.10*gl),0.);
  }
}`;

export class Fx {
  constructor(scene, shared, rainN = 3400, N = 1400) {
    const g = quad(),
      a = new Float32Array(rainN * 4);
    let s = 1;
    const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < a.length; i++) a[i] = r();
    g.setAttribute('iR', new THREE.InstancedBufferAttribute(a, 4));
    this.streaks = rainN;
    this.ru = { uOff: { value: new THREE.Vector3() }, uRel: { value: new THREE.Vector3() }, uAmt: { value: 0.8 } };
    this.rain = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared, ...this.ru },
        vertexShader: rainVS,
        fragmentShader: rainFS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.rain.frustumCulled = false;
    this.rain.renderOrder = 90;
    this.rain.layers.set(1);
    scene.add(this.rain);
    const h = quad();
    this.N = N;
    this.at = {};
    for (const k of ['iP', 'iV', 'iC', 'iK']) {
      const b = new THREE.InstancedBufferAttribute(new Float32Array(N * 4), 4);
      b.setUsage(THREE.DynamicDrawUsage);
      h.setAttribute(k, b);
      this.at[k] = b;
    }
    h.instanceCount = 0;
    this.pm = new THREE.Mesh(
      h,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared },
        vertexShader: pVS,
        fragmentShader: pFS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.pm.frustumCulled = false;
    this.pm.renderOrder = 80;
    scene.add(this.pm);
    this.p = [];
    this.off = [0, 0, 0];
  }
  add(o) {
    if (this.p.length >= this.N) this.p.shift();
    this.p.push({
      kind: 0,
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      size: 0.3,
      grow: 0,
      life: 1,
      t: 0,
      r: 0,
      g: 0,
      b: 0,
      a: 1,
      rot: Math.random() * 6.28,
      vr: 0,
      seed: Math.random(),
      drag: 1,
      grav: 0,
      st: 0.012,
      floor: false,
      ...o,
    });
  }
  sparks(x, y, z, n, vx, vz, k = 1) {
    for (let i = 0; i < n; i++) {
      const q = Math.random(),
        a = Math.random() * 6.28,
        sp = (2 + 9 * Math.random()) * k;
      this.add({
        kind: 1,
        x,
        y: y + Math.random() * 0.2,
        z: z + (Math.random() - 0.5) * 0.6,
        vx: vx * (0.5 + 0.5 * q) + Math.cos(a) * sp * 0.55,
        vy: Math.random() * 5.5 * k,
        vz: vz * (0.55 + 0.45 * q) + Math.sin(a) * sp,
        size: 0.0026 + 0.003 * Math.random(),
        life: 0.25 + 0.75 * Math.random() ** 2,
        r: 26,
        g: 11 + 6 * q,
        b: 2.4 + 3 * q,
        drag: 0.5,
        grav: 9.8,
        st: 0.011,
        floor: true,
      });
    }
  }
  glass(x, y, z, n, vx, vz) {
    for (let i = 0; i < n; i++)
      this.add({
        kind: 2,
        x: x + (Math.random() - 0.5) * 0.7,
        y: y + (Math.random() - 0.5) * 0.3,
        z: z + (Math.random() - 0.5) * 0.7,
        vx: vx * 0.8 + (Math.random() - 0.5) * 7,
        vy: Math.random() * 4,
        vz: vz * 0.8 + (Math.random() - 0.5) * 7,
        size: 0.004 + 0.009 * Math.random() ** 2,
        life: 1.2 + Math.random(),
        vr: 20 * (Math.random() - 0.5),
        drag: 0.25,
        grav: 9.8,
        floor: true,
      });
  }
  junk(x, y, z, n, vx, vz) {
    for (let i = 0; i < n; i++)
      this.add({
        kind: 3,
        x,
        y,
        z,
        vx: vx * 0.8 + (Math.random() - 0.5) * 8,
        vy: 1 + Math.random() * 5,
        vz: vz * 0.8 + (Math.random() - 0.5) * 8,
        size: 0.014 + 0.055 * Math.random() ** 3,
        life: 2.2,
        r: 0.22,
        g: 0.22,
        b: 0.23,
        vr: 14 * (Math.random() - 0.5),
        drag: 0.3,
        grav: 9.8,
        floor: true,
      });
  }
  smoke(x, y, z, n, vx, vz, o = {}) {
    for (let i = 0; i < n; i++)
      this.add({
        x: x + (Math.random() - 0.5) * 0.5,
        y,
        z: z + (Math.random() - 0.5) * 0.5,
        vx: vx * 0.5 + (Math.random() - 0.5),
        vy: 0.6 + Math.random(),
        vz: vz * 0.5 + (Math.random() - 0.5),
        size: 0.25,
        grow: 1.5,
        life: 1.6 + Math.random(),
        a: 0.34,
        vr: Math.random() - 0.5,
        drag: 1.4,
        grav: -0.5,
        ...o,
      });
  }
  // z частиц хранится как -s: камера едет, база вычитается при загрузке
  /** air — ветер: x — вправо, y — назад по дороге */
  update(dt, s, air, vel, rain) {
    this.rain.geometry.instanceCount = this.streaks * Q.rain;
    const P = this.p,
      A = this.at;
    let n = 0;
    for (let i = 0; i < P.length; i++) {
      const p = P[i];
      p.t += dt;
      if (p.t >= p.life) continue;
      const d = Math.exp(-p.drag * dt);
      p.vx *= d;
      p.vz *= d;
      p.vy = p.vy * d - p.grav * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.size += p.grow * dt;
      p.rot += p.vr * dt;
      if (p.floor && p.y < 0.012) {
        p.y = 0.012;
        p.vy = Math.abs(p.vy) * 0.32;
        p.vx *= 0.7;
        p.vz *= 0.7;
      }
      P[n++] = p;
    }
    P.length = n;
    for (let i = 0; i < n; i++) {
      const p = P[i],
        j = i * 4,
        k = p.t / p.life,
        f =
          p.kind === 0 || p.kind === 7
            ? Math.min(1, k * 7) * (1 - k) ** 1.4
            : p.kind === 4
              ? Math.min(1, k * 6) * (1 - k) ** 1.25
              : p.kind === 5
                ? Math.min(1, k * 9) * (1 - k)
                : p.kind === 1
                  ? 1 - k * k
                  : 1;
      A.iP.array.set([p.x, p.y, p.z + s, p.size], j);
      A.iV.array.set([p.vx, p.vy, p.vz + vel.z * -0, p.rot], j);
      const rd = p.kind === 4 ? Math.exp(-p.t * 5) : 1;
      A.iC.array.set([p.r * rd, p.g * rd, p.b * rd, p.a * f], j);
      A.iK.array.set([p.kind, k, p.seed, p.st], j);
    }
    for (const k in A) {
      A[k].clearUpdateRanges();
      A[k].addUpdateRange(0, n * 4);
      A[k].needsUpdate = true;
    }
    this.pm.geometry.instanceCount = n;
    this.pm.visible = n > 0;
    // дождь стоит в мире, коробка едет вместе с камерой
    const wx = air.x * 0.75 - 0.3,
      wy = -8.6,
      wz = air.y * 0.75,
      o = this.off,
      B = [17, 8.5, 30];
    o[0] = (o[0] + (wx - vel.x) * dt) % B[0];
    o[1] = (o[1] + wy * dt) % B[1];
    o[2] = (o[2] + (wz - vel.z) * dt) % B[2];
    this.ru.uOff.value.set(...o);
    const e = 1 / 75;
    this.ru.uRel.value.set((wx - vel.x) * e, wy * e, (wz - vel.z) * e);
    this.ru.uAmt.value = rain;
    this.rain.visible = rain > 0.02;
  }
}
