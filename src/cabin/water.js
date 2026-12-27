// Вода на стёклах салона. Мелкие капли, плёнка и грязь копятся в карте, крупные капли живут каждая сама по себе:
// растут, сливаются, срываются, оставляют след. Щётка сгоняет их к краю, ветер — вверх и назад.
import * as THREE from 'three';
import { clamp, sat } from '../rng.js';

/** Щётки: ось, внешний и внутренний радиус в метрах на лобовом; размах от A0 до A1 */
export const WIPERS = [
  { x: -0.44, y: -0.05, r1: 0.615, r0: 0.115 },
  { x: 0.14, y: -0.055, r1: 0.5, r0: 0.1 },
];
export const A0 = 0.045,
  A1 = 1.83;
export const blade = t => A0 + (A1 - A0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t));

const W = 1536,
  H = 1232,
  STAMPS = 1536,
  R = Math.random,
  // куски карты: лобовое и передние части боковых стёкол. u0, v0, w, h — метры по стеклу, x, y, W, H — пиксели
  PANES = [
    { u0: -0.68, v0: 0, w: 1.36, h: 0.722, x: 0, y: 416, W: 1536, H: 816, small: 1500, big: 24, max: 210 },
    { u0: -0.17, v0: 0.93, w: 0.95, h: 0.38, x: 0, y: 0, W: 1040, H: 416, small: 560, big: 26, max: 110, side: -1 },
    { u0: -0.17, v0: 0.93, w: 0.95, h: 0.38, x: 1040, y: 0, W: 480, H: 192, small: 150, big: 12, max: 50, side: 1 },
  ];
for (const p of PANES) p.k = p.W / p.w;
/** Из метров стекла в место на карте: xy — сдвиг, zw — масштаб */
export const atlas = i => {
  const p = PANES[i];
  return new THREE.Vector4(p.x / W - (p.u0 * p.k) / W, p.y / H - (p.v0 * p.k) / H, p.k / W, p.k / H);
};
export const TEXEL = new THREE.Vector2(1 / W, 1 / H);

const VS = /* glsl */ `
precision highp float;
in vec4 iA,iB,iC; // место и полуоси в пикселях; поворот, вид, зерно; числа
out vec2 vQ,vPx;
flat out vec4 vI,vC,vBox;
void main(){
  vec2 q=position.xy;
  vQ=q;
  vec2 d=q*iA.zw;
  vPx=iA.xy+vec2(d.x*iB.x-d.y*iB.y,d.x*iB.y+d.y*iB.x);
  vI=iB;
  vC=iC;
  vBox=iA.y>416.?vec4(0.,417.,1536.,1232.):iA.x<1040.?vec4(0.,0.,1039.,415.):vec4(1041.,0.,1520.,192.);
  gl_Position=vec4(vPx/vec2(${W}.,${H}.)*2.-1.,0.,1.);
}`;
const FS = body => /* glsl */ `
precision highp float;
uniform sampler2D tNoise;
in vec2 vQ,vPx;
flat in vec4 vI,vC,vBox;
layout(location=0) out vec4 o;
void main(){
  if(vPx.x<vBox.x||vPx.y<vBox.y||vPx.x>vBox.z||vPx.y>vBox.w)discard;
  float k=length(vQ);
${body}}`;

/** Пачка одинаковых прямоугольников со своим смешиванием */
class Stamps {
  constructor(n, fs, blending, noise) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = ['iA', 'iB', 'iC'].map(k => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * 4), 4);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(k, a);
      return a;
    });
    this.max = n;
    this.n = 0;
    this.g = g;
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { tNoise: { value: noise } },
        vertexShader: VS,
        fragmentShader: FS(fs),
        depthTest: false,
        depthWrite: false,
        ...blending,
      }),
    );
    this.mesh.frustumCulled = false;
  }
  /** Стекло p, место в метрах, полуоси в метрах, поворот, вид, четыре числа */
  add(p, u, v, ru, rv, ang, kind, c0, c1 = 0, c2 = 0, c3 = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    this.a[0].setXYZW(i, p.x + (u - p.u0) * p.k, p.y + (v - p.v0) * p.k, ru * p.k, rv * p.k);
    this.a[1].setXYZW(i, Math.cos(ang), Math.sin(ang), kind, R());
    this.a[2].setXYZW(i, c0, c1, c2, c3);
  }
  flush() {
    this.g.instanceCount = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n)
      for (const a of this.a) {
        a.clearUpdateRanges();
        a.addUpdateRange(0, this.n * 4);
        a.needsUpdate = true;
      }
    this.n = 0;
  }
}
const MAX = {
    blending: THREE.CustomBlending,
    blendEquation: THREE.MaxEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
  },
  MUL = {
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.ZeroFactor,
    blendDst: THREE.SrcColorFactor,
  };

// мелкая капля — параболоид; лист воды от брызг — рваное пятно плёнки и грязи
const BORN = /* glsl */ `
  if(k>1.)discard;
  if(vI.z<.5)o=vec4((1.-k*k)*vC.x,vC.y*(1.-k*k),vC.z,0.);
  else{
    float n=texture(tNoise,vPx*.0031+vI.w*7.).r*.6+texture(tNoise,vPx*.0127+vI.w*3.).g*.45,
      m=smoothstep(.30,.72,n+.55*(1.-k*k)-.28);
    o=vec4(0.,vC.y*m,vC.z*smoothstep(.1,.9,m*(.4+n)),0.);
  }
`;
const ERASE = /* glsl */ `
  if(k>1.)discard;
  o=vec4(1.)-vC*smoothstep(1.,.70,k);
`;
// крупная капля: неровный край, наклон поверхности в rg, покрытие в b, толщина в a
const BIG = /* glsl */ `
  float a=atan(vQ.y,vQ.x),e=1.-.10*sin(a*2.+vI.w*40.)-.07*sin(a*3.+vI.w*90.)-.04*sin(a*5.+vI.w*23.);
  k/=e*.96;
  if(k>1.)discard;
  // движущаяся капля налита спереди и худеет к хвосту
  float f=1.+vC.y*vQ.x*.45;
  vec2 n=normalize(vQ+1e-5)*k*k*(1.6-.6*k)*f;
  n=vec2(n.x*vI.x-n.y*vI.y,n.x*vI.y+n.y*vI.x);
  o=vec4(clamp(n,-1.,1.)*.5+.5,smoothstep(1.,.80,k),vC.x*(1.-k*k*.7));
`;

const target = () =>
  new THREE.WebGLRenderTarget(W, H, {
    minFilter: THREE.LinearFilter,
    magFilter: THREE.LinearFilter,
    depthBuffer: false,
  });

export class Water {
  constructor(noise) {
    this.map = target(); // r — высота мелких капель, g — плёнка, b — грязь
    this.top = target(); // крупные капли, рисуются каждый кадр заново
    this.born = new Stamps(STAMPS, BORN, MAX, noise);
    this.gone = new Stamps(STAMPS, ERASE, MUL, noise);
    this.big = new Stamps(400, BIG, { blending: THREE.NoBlending }, noise);
    this.drops = [];
    this.low = new THREE.Scene();
    this.high = new THREE.Scene();
    this.cam = new THREE.Camera();
    this.low.add(this.gone.mesh, this.born.mesh);
    this.gone.mesh.renderOrder = 1;
    this.born.mesh.renderOrder = 3;
    this.high.add(this.big.mesh);
    this.sweep = this.strip();
    this.low.add(this.sweep);
    this.fade = this.full();
    this.low.add(this.fade);
    this.carry = [0, 0];
    this.air = [1, 1, 1];
    this.fresh = true;
    this.quiet = 0; // сколько секунд щётки стоят
    this.on = true;
    this.phase = 0;
    this.tick = 0;
    this.acc = { fast: 0, slow: 0 };
  }
  /** Лента, которую щётка прошла за кадр: всё, что под ней, сметено */
  strip() {
    const n = 2 * 9 * 2,
      g = new THREE.BufferGeometry(),
      ix = [];
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
    for (let w = 0; w < 2; w++)
      for (let i = 0; i < 8; i++) {
        const a = w * 18 + i * 2;
        ix.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    g.setIndex(ix);
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: `out float vR; void main(){vR=position.z;gl_Position=vec4(position.xy/vec2(${W}.,${H}.)*2.-1.,0.,1.);}`,
        // резина сгоняет воду, но грязь размазывает: за один проход уходит около половины
        fragmentShader: `precision highp float; in float vR; layout(location=0) out vec4 o;
void main(){float w=.5+.5*sin(vR*410.)*sin(vR*173.+1.);o=vec4(.0,.12,.46+.34*w*w*w,1.);}`,
        depthTest: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        ...MUL,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 2;
    return m;
  }
  full() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    const m = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { k: { value: new THREE.Vector4(1, 1, 1, 1) } },
        vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}',
        fragmentShader: 'precision highp float; uniform vec4 k; layout(location=0) out vec4 o; void main(){o=k;}',
        depthTest: false,
        depthWrite: false,
        ...MUL,
      }),
    );
    m.frustumCulled = false;
    m.renderOrder = 0;
    return m;
  }
  reset() {
    this.drops.length = 0;
    this.fresh = true;
    this.quiet = 0;
    this.on = true;
    this.phase = 0;
    this.carry.fill(0);
  }
  put(p, u, v, r, vu = 0, vv = 0) {
    if (this.drops.length < 380) this.drops.push({ p, u, v, r, vu, vv, w: 0, go: 0, trail: 0, seed: R() });
  }
  rainOn(p, n, m, wide = 1) {
    for (; n > R(); n--) {
      const u = p.u0 + p.w * R(),
        v = p.v0 + p.h * R(),
        q = R(),
        r = 0.0008 + 0.0014 * q * q + (R() < 0.16 ? 0.0012 * R() : 0);
      this.born.add(p, u, v, r * (0.85 + 0.4 * R()) * wide, r * (0.9 + 0.5 * R()), R() * 0.6 - 0.3, 0, r / 0.004);
    }
    for (; m > R(); m--) this.put(p, p.u0 + p.w * R(), p.v0 + p.h * R(), 0.0016 + 0.0019 * R() * R());
  }
  /** Капля дождя ударила в лобовое: u, v — где именно, r — её радиус */
  strike(u, v, r) {
    const p = PANES[0];
    this.put(p, u, v, Math.min(0.0036, r * 1.55));
    for (let i = 0; i < 4; i++) {
      const a = 6.2832 * R(),
        l = 0.004 + 0.012 * R();
      this.born.add(p, u + Math.cos(a) * l, v + Math.sin(a) * l, 0.0011, 0.0009, a, 0, 0.25);
    }
  }
  /**
   * Брызги попали в стекло. side: 0 лобовое, −1 левое, 1 правое; u, v — метры по стеклу; ru, rv — размер пятна;
   * force 0…1 — сколько воды, dirt 0…1 — сколько в ней грязи; du, dv — куда несло струю
   */
  hit(side, u, v, ru, rv, force, dirt, du = 0, dv = 1) {
    const p = PANES[side < 0 ? 1 : side > 0 ? 2 : 0],
      a = Math.atan2(dv, du),
      wet = 1 - Math.exp(-force * 4.2); // даже небольшой ком закрывает стекло листом воды, сила решает, насколько широко
    ru *= 0.7 + 0.6 * wet;
    rv *= 0.7 + 0.6 * wet;
    for (let i = 0; i < 3; i++)
      this.born.add(
        p,
        u + (R() - 0.5) * ru,
        v + (R() - 0.3) * rv,
        rv * (0.8 + 0.7 * R()),
        ru * (0.6 + 0.6 * R()),
        a + (R() - 0.5) * 0.5,
        1,
        0,
        wet * (0.8 + 0.2 * R()),
        dirt * wet * (0.6 + 0.6 * R()),
      );
    for (let n = 130 * wet; n > R(); n--) {
      const t = 6.2832 * R(),
        q = Math.sqrt(R()) * 1.35,
        r = 0.0008 + 0.0021 * R() * R();
      this.born.add(
        p,
        u + Math.cos(t) * q * ru,
        v + Math.sin(t) * q * rv,
        r * (1 + R()),
        r,
        a,
        0,
        r / 0.004,
        0,
        dirt * 0.5,
      );
    }
    for (let n = 18 * wet; n > R(); n--) {
      const t = 6.2832 * R(),
        q = Math.sqrt(R());
      this.put(
        p,
        u + Math.cos(t) * q * ru,
        v + Math.sin(t) * q * rv,
        0.002 + 0.0028 * R(),
        du * 0.5 * R(),
        dv * 0.5 * R(),
      );
    }
  }

  /** o: rain — дождь у машины, v — скорость, ax, ay — ускорения кузова, period — период щёток */
  step(dt, o) {
    const T = this,
      flow = o.rain * Math.min(2.4, 0.3 + o.v * 0.034);
    // щётки: останавливаются внизу, когда воды нет, и сразу просыпаются с дождём
    this.dry = o.rain < 0.05 ? (this.dry || 0) + dt : 0;
    const from = this.phase;
    if (this.on) {
      this.phase += dt / o.period;
      if (this.phase >= 1) {
        this.phase %= 1;
        if (this.dry > 2.2 || o.dead) {
          this.on = false;
          this.phase = 0;
        }
      }
      this.quiet = 0;
    } else {
      this.quiet += dt;
      if (this.dry < 0.1 && !o.dead) this.on = true;
    }
    if (this.fresh) {
      if (o.dead) this.on = false; // мотор ещё не заведён: щётки лежат, стекло в каплях
      this.prime(o, flow);
    }
    if (dt <= 0) return;
    const D = this.drops,
      a0 = blade(from),
      a1 = blade(this.phase);
    if (this.on) this.swept(a0, a1, dt, flow);
    else this.sweep.visible = false;
    for (const p of PANES)
      this.rainOn(p, dt * p.small * (p.side ? o.rain : flow), dt * p.big * (p.side ? o.rain : flow));

    const lo = Math.min(a0, a1) - 0.012,
      hi = Math.max(a0, a1) + 0.012,
      e1 = 1 - Math.exp(-dt * 12);
    for (let i = D.length - 1; i >= 0; i--) {
      const d = D[i],
        p = d.p;
      let fu, fv;
      if (!p.side) {
        const air = (2.6e-5 * o.v * o.v) / d.r;
        fu = -o.ay + air * d.u * 0.75;
        fv = -4.3 + o.ax * 0.87 + air;
      } else {
        const air = (2.1e-5 * o.v * o.v) / d.r;
        fu = -o.ax - air * (0.75 + 0.5 * Math.sin(d.v * 21));
        fv = -9.4 - air * 0.12;
      }
      // вода держится за стекло краем капли; царапины и жир держат по-разному
      const F = Math.hypot(fu, fv),
        grip = (3.1e-5 / (d.r * d.r)) * (0.65 + 0.7 * hold(d.u, d.v)) * (d.go ? 0.55 : 1);
      let su = 0,
        sv = 0;
      if (F > grip) {
        const w = Math.sin(d.v * 57 + d.u * 43 + d.seed * 9) * 0.42 * Math.exp(-F * 0.06),
          s = Math.min(1.7, ((F - grip * 0.55) * 0.034 * d.r * d.r) / 9e-6) / F;
        su = (fu * Math.cos(w) - fv * Math.sin(w)) * s;
        sv = (fu * Math.sin(w) + fv * Math.cos(w)) * s;
        d.go = 1;
      } else if (F < grip * 0.8) d.go = 0;
      d.vu += (su - d.vu) * e1;
      d.vv += (sv - d.vv) * e1;
      const du = d.vu * dt,
        dv = d.vv * dt,
        ds = Math.hypot(du, dv);
      d.u += du;
      d.v += dv;
      d.r += dt * flow * 0.00002;
      let dead = d.u < p.u0 - 0.01 || d.u > p.u0 + p.w + 0.01 || d.v < p.v0 - 0.01 || d.v > p.v0 + p.h + 0.01;
      if (ds > 1e-5) {
        // по дороге капля собирает мелочь и оставляет за собой мокрую дорожку
        const ang = Math.atan2(dv, du),
          fast = sat(ds / dt / 0.5);
        this.gone.add(p, d.u - du * 0.5, d.v - dv * 0.5, d.r * 1.1 + ds * 0.6, d.r * 1.25, ang, 0, 1, 0, 0.35);
        d.r = Math.min(0.0056, d.r + ds * 0.0013 * Math.min(1, flow + 0.15));
        d.trail -= ds;
        if (d.trail <= 0) {
          d.trail = (0.0035 + 0.009 * R()) * (1 + 1.5 * fast);
          const q = d.r * (0.16 + 0.24 * R()),
            back = d.r * 1.15;
          this.born.add(
            p,
            d.u - Math.cos(ang) * back - Math.sin(ang) * d.r * (R() - 0.5) * 0.7,
            d.v - Math.sin(ang) * back + Math.cos(ang) * d.r * (R() - 0.5) * 0.7,
            q * (1.1 + 1.6 * fast),
            q,
            ang,
            0,
            q / 0.004,
            0.35 * fast,
          );
          d.r = Math.max(0.0011, Math.cbrt(d.r ** 3 - q ** 3 * 1.6));
        }
      } else if (o.rain < 0.05) d.r -= dt * 0.000012;
      if (d.r < 0.001) dead = true;
      if (!p.side && this.on)
        for (let w = 0; w < 2 && !dead; w++) {
          const q = WIPERS[w],
            x = d.u - q.x,
            y = d.v - q.y,
            l = Math.hypot(x, y),
            a = Math.atan2(y, x);
          if (l > q.r0 && l < q.r1 && a > lo && a < hi) {
            dead = true;
            this.carry[w] += (d.r / 0.003) ** 3;
          }
        }
      if (dead) {
        D[i] = D[D.length - 1];
        D.pop();
      }
    }
    this.merge();
    // плёнка стекает за секунды, мелочь и грязь держатся долго; карта восьмибитная, поэтому гасим редко и заметно
    const A = this.acc;
    A.fast += dt;
    A.slow += dt;
    const k = T.fade.material.uniforms.k.value.set(1, 1, 1, 1);
    this.fade.visible = false;
    if (A.fast > 0.12) {
      k.y = Math.exp(-A.fast / (1.3 + 1.2 * (1 - Math.min(1, o.rain))));
      A.fast = 0;
      this.fade.visible = true;
      if (A.slow > 1.1) {
        k.x = Math.exp(-A.slow / (o.rain < 0.05 ? 22 : 55));
        k.z = Math.exp(-A.slow / (o.rain < 0.05 ? 400 : 45));
        A.slow = 0;
      }
    }
  }
  merge() {
    const D = this.drops;
    for (let i = D.length - 1; i >= 0; i--) {
      const a = D[i];
      if (!a.go) continue;
      for (let j = D.length - 1; j >= 0; j--) {
        const b = D[j];
        if (b === a || b.p !== a.p) continue;
        const x = b.u - a.u,
          y = b.v - a.v,
          s = (a.r + b.r) * 0.85;
        if (x * x + y * y > s * s) continue;
        a.r = Math.min(0.0058, Math.cbrt(a.r ** 3 + b.r ** 3));
        D[j] = D[D.length - 1];
        D.pop();
        if (j < i) break;
      }
    }
  }
  /** Щётка прошла от угла a0 до a1: сметает карту и гонит воду к внешнему краю */
  swept(a0, a1, dt, flow) {
    const P = this.sweep.geometry.attributes.position,
      p = PANES[0],
      s = Math.sign(a1 - a0) || 1;
    for (let w = 0; w < 2; w++) {
      const q = WIPERS[w];
      for (let i = 0; i < 9; i++) {
        const a = a0 - 0.006 * s + ((a1 - a0 + 0.006 * s) * i) / 8;
        for (let e = 0; e < 2; e++) {
          const r = e ? q.r1 : q.r0;
          P.setXYZ(
            w * 18 + i * 2 + e,
            p.x + (q.x + Math.cos(a) * r - p.u0) * p.k,
            Math.max(417, p.y + (q.y + Math.sin(a) * r - p.v0) * p.k),
            r,
          );
        }
      }
      // собранная вода выходит валиком за конец щётки
      this.carry[w] += dt * flow * 26;
      const turn = (blade(this.phase + 1e-3) - a1) * (a1 - a0) < 0;
      for (let n = Math.min(3, this.carry[w] * dt * 7); n > R(); n--) {
        const r = q.r1 + 0.002 + 0.012 * R() * R();
        this.put(p, q.x + Math.cos(a1) * r, q.y + Math.sin(a1) * r, 0.0014 + 0.0019 * R(), 0, 0);
        this.carry[w] = Math.max(0, this.carry[w] - 1);
      }
      if (turn) {
        const n = Math.min(12, 2 + this.carry[w] * 0.5);
        for (let i = 0; i < n; i++) {
          const r = q.r0 + (q.r1 - q.r0) * (0.25 + 0.75 * Math.sqrt(R())),
            a = a1 + s * (0.012 + 0.02 * R());
          this.put(p, q.x + Math.cos(a) * r, q.y + Math.sin(a) * r, 0.0015 + 0.0022 * R() * R(), 0, 0);
        }
        this.carry[w] = 0;
      }
    }
    P.needsUpdate = true;
    this.sweep.visible = true;
  }
  /** Машина уже давно под дождём: вода на стёклах есть с первого кадра */
  prime(o, flow) {
    this.fresh = false;
    this.clear = true;
    for (const p of PANES) {
      const k = Math.min(1, o.rain) * (p.side ? 1 : 0.9);
      this.rainOn(p, (p.side ? (p.k > 700 ? 420 : 160) : 440) * k, p.max * 0.55 * k);
      for (let i = 0; i < 5; i++)
        this.born.add(p, p.u0 + p.w * R(), p.v0 + p.h * R(), p.w * 0.4, p.h * 0.5, R() * 3, 1, 0, 0, 0.1 + 0.16 * R());
    }
  }
  /** Рисуем всё, что накопилось, до прохода салона */
  draw(r) {
    for (const d of this.drops) {
      const s = Math.hypot(d.vu, d.vv),
        up = d.p.side && s < 0.02,
        long = 1 + Math.min(1.1, s * 1.7) + (up ? 0.18 : 0);
      this.big.add(
        d.p,
        d.u,
        d.v,
        d.r * long,
        (d.r * 0.96) / Math.sqrt(long),
        up ? -1.5708 : Math.atan2(d.vv, d.vu),
        0,
        sat(d.r / 0.005),
        sat(s * 4),
      );
    }
    const old = r.getRenderTarget(),
      auto = r.autoClear;
    r.autoClear = false;
    if (this.gone.n || this.born.n || this.sweep.visible || this.fade.visible || this.clear) {
      this.gone.flush();
      this.born.flush();
      r.setRenderTarget(this.map);
      if (this.clear) {
        r.getClearColor(KEEP);
        const a = r.getClearAlpha();
        r.setClearColor(0, 0);
        r.clear(true, false, false);
        r.setClearColor(KEEP, a);
        this.clear = false;
      }
      r.render(this.low, this.cam);
    }
    this.big.flush();
    r.setRenderTarget(this.top);
    r.getClearColor(KEEP);
    const a = r.getClearAlpha();
    r.setClearColor(MID, 0);
    r.clear(true, false, false);
    r.setClearColor(KEEP, a);
    r.render(this.high, this.cam);
    r.autoClear = auto;
    r.setRenderTarget(old);
  }
}
const KEEP = new THREE.Color(),
  MID = new THREE.Color().setRGB(0.5, 0.5, 0, THREE.LinearSRGBColorSpace);
/** Насколько цепко стекло в этом месте, 0…1 */
function hold(u, v) {
  const s = Math.sin(u * 131.7 + v * 71.3) * 43758.5453;
  return clamp(0.5 + 0.5 * Math.sin(u * 61 + Math.sin(v * 47) * 2) * 0.7 + (s - Math.floor(s) - 0.5) * 0.4, 0, 1);
}
