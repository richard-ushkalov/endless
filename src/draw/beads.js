// Капли на своей машине. Каждая — тело: села туда, куда упала, держится краем за лак, пока мала, растёт от новых капель,
// срывается, бежит вниз по капоту или назад по ветру, собирает соседей и оставляет след. Лежат они на настоящей форме
// кузова, поэтому сам шейдер кузова о каплях больше ничего не знает и считается быстрее.
import * as THREE from 'three';
import { FRAG, STAND, VERT } from './glsl.js';
import { KEEP_ALPHA } from './car/index.js';
import { Q } from './quality.js';
import { MAT, PART } from './assets.js';
import { sat } from '../rng.js';

const MANY = 7000,
  STEP = 0.025, // клетка карты высот кузова, м
  NEARBY = 0.02, // клетка поиска соседей
  R = Math.random;

const VS =
  VERT +
  STAND +
  /* glsl */ `
in vec4 iP; // место на кузове и радиус
in vec4 iN; // нормаль и вытянутость
in vec2 iD; // куда ползёт
uniform mat4 uBody,uFr;
out vec3 vP,vN,vT,vB_;
out vec2 vQ;
out vec4 vA,vB;
out float vF; // капля мельче точки экрана рисуется точкой, но бледнее
void main(){
  vec3 n=normalize(iN.xyz),t=normalize(vec3(iD.x,0.,iD.y)-n*dot(n,vec3(iD.x,0.,iD.y))+vec3(1e-4,0.,0.)),b=cross(n,t);
  vQ=position.xy;
  vec4 w0=uBody*vec4(iP.xyz,1.);
  float far=length(uFr[3].xyz+uFr[0].xyz*w0.x+uFr[1].xyz*w0.y+uFr[2].xyz*w0.z-uCam),px=iP.w*uRes_()/far,big=max(1.,.8/px);
  vF=min(1.,px/.8);
  vF*=vF;
  vec3 p=iP.xyz+n*iP.w*.22+(t*position.x*iN.w+b*position.y/sqrt(iN.w))*iP.w*big;
  vec4 w=uBody*vec4(p,1.);
  mat3 m=mat3(uBody);
  vP=w.xyz;
  vN=m*n;
  vT=m*t;
  vB_=m*b;
  vA=tubed(w.xyz,rd(-w.z,3));
  vB=rd(-w.z,4);
  gl_Position=standIn(vec3(w.xy,0.),uFr[3].xyz+uFr[2].xyz*w.z,uFr[0].xyz,uFr[1].xyz);
  if(far>14.||vF<.02)gl_Position=vec4(2.,2.,2.,0.);
}`.replace(
    'void main(){',
    'uniform vec2 uRes;\nfloat uRes_(){ return uRes.y*projectionMatrix[1][1]*.5; }\nvoid main(){',
  );
const FS =
  FRAG +
  /* glsl */ `
in vec3 vP,vN,vT,vB_;
in vec2 vQ;
in vec4 vA,vB;
in float vF;
uniform mat4 uFr;
uniform vec3 uNearB;
uniform vec4 uNearP[2],uNearD[2];
uniform int uNearN;
uniform vec3 uColor;
void main(){
  float k=dot(vQ,vQ);
  if(k>1.)discard;
  vec3 v=normalize(vV),N=normalize(vN);
  // край капли стоит к лаку под семьдесят градусов, верх плоский
  vec3 n=normalize(N*(1.08-k*.72)+(vT*vQ.x+vB_*vQ.y)*(.35+.55*k)),r=reflect(-v,n);
  float F=.02+.98*pow(1.-sat(dot(n,v)),5.);
  vec3 c=env(vP,r,.05,vA,vB)*F;
  Lit L;
  L.d=vec3(0.);
  L.s=vec3(0.);
  lamps(vP,n,v,.10,vA.z,vB.x,L);
  if(uSpotN>0)spots(vW,mat3(uFr),n,v,.12,L);
  c+=L.s*.10;
  // сквозь каплю свет фонаря собирается на другой её стороне и зажигает лак под ней
  Lit T;
  T.d=vec3(0.);
  T.s=vec3(0.);
  vec3 in_=normalize(N*.8-(vT*vQ.x+vB_*vQ.y)*1.1);
  lamps(vP,in_,v,.16,vA.z,vB.x,T);
  c+=(uColor*.6+.02)*T.d*smoothstep(1.,.2,k)*.5+T.s*.07;
  for(int j=0;j<3;j++){
    int i=int(uNearB[j]);
    if(i<0)break;
    vec3 e;
    float I=beamI(i,vW,.14,e);
    vec3 u=normalize(-e*mat3(uFr));
    c+=uBmC[i]*(I*LAMP*(exp(-max(1.-dot(r,u),0.)*260.)*(.06+F)+.012*max(dot(in_,u),0.)));
  }
  for(int i=0;i<2;i++){
    if(i>=uNearN)break;
    vec3 q=uNearP[i].xyz-vP;
    float d2=dot(q,q);
    vec3 u=q*inversesqrt(d2);
    c+=vec3(1.,.03,.012)*(uNearP[i].w*smoothstep(-.1,.6,-dot(u.xz,uNearD[i].xy))/(d2+3.)*(exp(-max(1.-dot(r,u),0.)*260.)*(.06+F)+.012*max(dot(in_,u),0.)));
  }
  float edge=smoothstep(1.,.72,k),dist=length(vV),ft=exp(-dist*vB.y);
  c=mix(c,vec3(0.),1.-ft);
  outC=vec4(safe(c*edge*vF),1.-edge*vF*.62);
}`;

/** Верх кузова сверху: высота в каждой клетке. Ниже — только то, что под ней спрятано */
function roofOf(geo) {
  const P = geo.attributes.position,
    I = geo.attributes.ids,
    X = geo.index.array,
    b = new THREE.Box3().setFromBufferAttribute(P),
    x0 = b.min.x - STEP,
    z0 = b.min.z - STEP,
    nx = Math.ceil((b.max.x - x0) / STEP) + 2,
    nz = Math.ceil((b.max.z - z0) / STEP) + 2,
    h = new Float32Array(nx * nz).fill(-9),
    skip = new Set([
      PART.WFL,
      PART.WFR,
      PART.WRL,
      PART.WRR,
      PART.CABIN,
      PART.ARMS,
      PART.ENG,
      PART.BAG,
      PART.MIRL,
      PART.MIRR,
    ]);
  for (let i = 0; i < X.length; i += 3) {
    const a = X[i],
      c = X[i + 1],
      d = X[i + 2],
      part = I.getY(a),
      mat = I.getX(a);
    if (skip.has(part) || part >= 23 || mat === MAT.INNER || mat === MAT.UNDER) continue;
    const ax = (P.getX(a) - x0) / STEP,
      az = (P.getZ(a) - z0) / STEP,
      bx = (P.getX(c) - x0) / STEP,
      bz = (P.getZ(c) - z0) / STEP,
      cx = (P.getX(d) - x0) / STEP,
      cz = (P.getZ(d) - z0) / STEP,
      D = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(D) < 1e-9) continue;
    for (
      let z = Math.max(0, Math.floor(Math.min(az, bz, cz)));
      z <= Math.min(nz - 1, Math.ceil(Math.max(az, bz, cz)));
      z++
    )
      for (
        let x = Math.max(0, Math.floor(Math.min(ax, bx, cx)));
        x <= Math.min(nx - 1, Math.ceil(Math.max(ax, bx, cx)));
        x++
      ) {
        const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / D,
          v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / D,
          w = 1 - u - v;
        if (u < -0.02 || v < -0.02 || w < -0.02) continue;
        const y = u * P.getY(a) + v * P.getY(c) + w * P.getY(d),
          q = z * nx + x;
        if (y > h[q]) h[q] = y;
      }
  }
  return { h, nx, nz, x0, z0 };
}

export class Beads {
  constructor(scene, shared, models) {
    this.roof = roofOf(models.hero.geo);
    const L = models.hero.meta;
    this.L = L.L;
    this.d = [];
    this.pool = [];
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(MANY * 10), 10).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('iP', new THREE.InterleavedBufferAttribute(this.buf, 4, 0));
    g.setAttribute('iN', new THREE.InterleavedBufferAttribute(this.buf, 4, 4));
    g.setAttribute('iD', new THREE.InterleavedBufferAttribute(this.buf, 2, 8));
    this.u = { uBody: { value: new THREE.Matrix4() } };
    this.shared = shared;
    this.scene = scene;
    this.g = g;
  }
  /** Материал ждёт свою машину: чужие фары рядом и цвет лака берутся у неё */
  wear(hero) {
    const { uNearB, uNearP, uNearD, uNearN, uFr, uColor } = hero.u;
    this.hero = hero;
    this.mesh = new THREE.Mesh(
      this.g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...this.shared, ...this.u, uNearB, uNearP, uNearD, uNearN, uFr, uColor },
        vertexShader: VS,
        fragmentShader: FS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 60;
    this.mesh.layers.set(1);
    this.scene.add(this.mesh);
  }
  reset() {
    this.d.length = 0;
    this.primed = false;
  }
  /** Высота кузова в точке, −9 — кузова здесь нет */
  top(x, z) {
    const r = this.roof,
      u = (x - r.x0) / STEP,
      v = (z - r.z0) / STEP,
      i = Math.floor(u),
      j = Math.floor(v);
    if (i < 0 || j < 0 || i >= r.nx - 1 || j >= r.nz - 1) return -9;
    const k = j * r.nx + i,
      a = u - i,
      b = v - j,
      h = r.h,
      p = h[k],
      q = h[k + 1],
      s = h[k + r.nx],
      t = h[k + r.nx + 1];
    if (p < 0 || q < 0 || s < 0 || t < 0) return Math.max(p, q, s, t);
    return (p * (1 - a) + q * a) * (1 - b) + (s * (1 - a) + t * a) * b;
  }
  put(x, z, r, vx = 0, vz = 0) {
    if (this.d.length >= MANY * Q.rain) {
      // место кончилось: высыхает случайная мелкая
      const i = (R() * this.d.length) | 0;
      if (this.d[i].r > r * 1.4) return;
      this.d[i] = this.d[this.d.length - 1];
      this.d.pop();
    }
    this.d.push({ x, z, r, vx, vz, go: 0, trail: 0, seed: R(), age: 0 });
  }
  /** Машина давно под дождём: капли на ней уже есть */
  prime(k) {
    this.primed = true;
    const r = this.roof;
    for (let n = MANY * 0.8 * k * Q.rain; n > 0; n--) {
      const x = r.x0 + R() * r.nx * STEP,
        z = r.z0 + R() * r.nz * STEP;
      if (this.top(x, z) > 0.5) this.put(x, z, 0.0011 + 0.0032 * R() ** 2);
    }
  }
  /**
   * o: v — скорость вперёд, ax, ay — ускорения кузова вперёд и вбок, rain — сколько мелочи садится, tilt — наклон кузова,
   * drip(x, z) — капля сорвалась с края
   */
  step(dt, o) {
    if (!this.primed && o.rain > 0.05) this.prime(Math.min(1, o.rain));
    if (dt <= 0) return;
    const D = this.d,
      r = this.roof;
    // мелочь, которую в воздухе не разглядеть, садится повсюду
    for (let n = dt * 700 * o.rain * Q.rain; n > R(); n--) {
      const x = r.x0 + R() * r.nx * STEP,
        z = r.z0 + R() * r.nz * STEP;
      if (this.top(x, z) > 0.5) this.put(x, z, 0.0009 + 0.0011 * R() * R());
    }
    const e1 = 1 - Math.exp(-dt * 14),
      E = 0.03;
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i];
      let dead = false;
      if (d.h === undefined || d.go) {
        // форму под каплей ищем, только пока она ползёт: лежачих тысячи
        const h = this.top(d.x, d.z),
          hx = this.top(d.x + E, d.z),
          hz = this.top(d.x, d.z + E),
          lx = this.top(d.x - E, d.z),
          lz = this.top(d.x, d.z - E);
        dead = h < 0.3 || Math.min(hx, hz, lx, lz) < h - 0.12;
        d.gx = (hx - lx) / (2 * E);
        d.gz = (hz - lz) / (2 * E);
        d.h = h;
      }
      const n2 = 1 + d.gx * d.gx + d.gz * d.gz,
        // встречный поток: сильнее на крутом капоте и стекле, назад — к плюсу z
        air = ((1.9e-5 * o.v * Math.abs(o.v)) / d.r) * (0.55 + 0.9 * sat(-d.gz * 2)),
        fx = (-9.81 * d.gx) / n2 - o.ay,
        fz = (-9.81 * d.gz) / n2 + air + o.ax,
        F = Math.hypot(fx, fz),
        grip = (3.4e-5 / (d.r * d.r)) * (0.7 + 0.6 * d.seed) * (d.go ? 0.5 : 1);
      let sx = 0,
        sz = 0;
      if (F > grip) {
        const w = Math.sin(d.x * 83 + d.z * 61 + d.seed * 9) * 0.35 * Math.exp(-F * 0.08),
          s = Math.min(1.4, ((F - grip * 0.5) * 0.03 * d.r * d.r) / 9e-6) / F;
        sx = (fx * Math.cos(w) - fz * Math.sin(w)) * s;
        sz = (fx * Math.sin(w) + fz * Math.cos(w)) * s;
        d.go = 1;
      } else if (F < grip * 0.8) d.go = 0;
      if (!d.go && d.vx === 0 && d.vz === 0) {
        d.age += dt;
        if (o.rain < 0.05) d.r -= dt * 0.000008; // сохнет
        if (dead || d.r < 0.0007) {
          D[i] = D[D.length - 1];
          D.pop();
        }
        continue;
      }
      d.vx += (sx - d.vx) * e1;
      d.vz += (sz - d.vz) * e1;
      if (!d.go && Math.abs(d.vx) + Math.abs(d.vz) < 1e-3) d.vx = d.vz = 0;
      d.x += d.vx * dt;
      d.z += d.vz * dt;
      d.age += dt;
      const go = Math.hypot(d.vx, d.vz) * dt;
      if (go > 1e-5) {
        d.trail -= go;
        if (d.trail < 0 && D.length < MANY * Q.rain) {
          // за бегущей каплей остаётся цепочка мелких
          d.trail = 0.012 + 0.03 * R();
          const q = d.r * (0.2 + 0.2 * R()),
            l = go / dt;
          D.push({
            x: d.x - (d.vx / l) * d.r * 1.6,
            z: d.z - (d.vz / l) * d.r * 1.6,
            r: q,
            vx: 0,
            vz: 0,
            go: 0,
            trail: 0,
            seed: R(),
            age: 0,
          });
          d.r = Math.cbrt(Math.max(1e-10, d.r ** 3 - q ** 3 * 1.5));
        }
      } else if (o.rain < 0.05) d.r -= dt * 0.000008; // сохнет
      if (d.r < 0.0007) dead = true;
      if (dead) {
        if (d.r > 0.0016) o.drip?.(d.x, d.z);
        D[i] = D[D.length - 1];
        D.pop();
      }
    }
    this.merge();
  }
  /** Капли, которые коснулись, становятся одной */
  merge() {
    const D = this.d,
      { x0, z0, nx, nz } = this.roof,
      H = Math.ceil((nz * STEP) / NEARBY) + 2,
      N = (Math.ceil((nx * STEP) / NEARBY) + 2) * H;
    // сетка из двух массивов: начало списка в клетке и следующая капля. Без новых объектов: их тысячи раз в кадр
    if (this.head?.length !== N) this.head = new Int32Array(N);
    if (!this.next || this.next.length < D.length) this.next = new Int32Array(D.length + 2048);
    const { head, next } = this,
      cell = d => (Math.floor((d.x - x0) / NEARBY) + 1) * H + Math.floor((d.z - z0) / NEARBY) + 1;
    head.fill(-1);
    for (let i = 0; i < D.length; i++) {
      const k = cell(D[i]);
      if (k < 0 || k >= N) continue;
      next[i] = head[k];
      head[k] = i;
    }
    for (let i = 0; i < D.length; i++) {
      const a = D[i];
      if (!a.go && a.age > 0.1) continue; // лежачие друг друга уже проверили
      if (a.r <= 0) continue;
      const k = cell(a);
      for (let u = -H; u <= H; u += H)
        for (let v = -1; v <= 1; v++)
          for (let j = head[k + u + v] ?? -1; j >= 0; j = next[j]) {
            const b = D[j];
            if (j === i || b.r <= 0) continue;
            const x = b.x - a.x,
              z = b.z - a.z,
              s = (a.r + b.r) * 0.92;
            if (x * x + z * z > s * s) continue;
            const m = a.r ** 3 + b.r ** 3;
            if (b.r > a.r && !a.go) {
              a.x = b.x;
              a.z = b.z;
            }
            a.r = Math.min(0.0062, Math.cbrt(m));
            a.go = Math.max(a.go, b.go);
            b.r = -1;
          }
    }
    for (let i = D.length - 1; i >= 0; i--)
      if (D[i].r <= 0) {
        D[i] = D[D.length - 1];
        D.pop();
      }
  }
  /** Капля летела из точки a в точку b (в осях машины). Вернёт true, если попала в кузов; seen(x, y, z) — куда именно */
  catch(ax, ay, az, bx, by, bz, r, seen) {
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.12));
    for (let i = 1; i <= n; i++) {
      const t = i / n,
        x = ax + (bx - ax) * t,
        y = ay + (by - ay) * t,
        z = az + (bz - az) * t,
        h = this.top(x, z);
      if (h < 0.3 || y > h) continue;
      if (h - y > 0.35) return true; // ударила в борт или бампер: там капля не держится
      this.put(x, z, r * 1.9);
      seen?.(x, h, z);
      if (R() < 0.6) this.put(x + (R() - 0.5) * 0.03, z + (R() - 0.5) * 0.03, r * 0.6); // брызнула
      return true;
    }
    return false;
  }
  draw(on, crush) {
    const m = this.mesh;
    if (!m) return;
    m.visible = on && this.d.length > 0;
    if (!m.visible) return;
    this.u.uBody.value.copy(this.hero.mesh.matrix);
    const A = this.buf.array;
    let k = 0;
    for (const d of this.d) {
      if (d.h === undefined) continue;
      let { x, z } = d,
        y = d.h;
      if (crush) [x, y, z] = crush(x, y, z);
      const v = Math.hypot(d.vx, d.vz);
      A[k++] = x;
      A[k++] = y;
      A[k++] = z;
      A[k++] = d.r;
      A[k++] = -d.gx;
      A[k++] = 1;
      A[k++] = -d.gz;
      A[k++] = 1 + Math.min(1.6, v * 3);
      A[k++] = v > 0.01 ? d.vx / v : 1;
      A[k++] = v > 0.01 ? d.vz / v : 0.01;
      if (k >= A.length) break;
    }
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, k);
    this.buf.needsUpdate = true;
    this.g.instanceCount = k / 10;
  }
}
