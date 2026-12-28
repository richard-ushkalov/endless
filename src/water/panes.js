// Стёкла изнутри: карта воды, по которой их рисует cabin/glass.js. Бегущие и крупные капли приходят из beads.js и ложатся
// в неё каждый кадр заново; морось, плёнка от брызг и грязь копятся, пока их не сгонит щётка или капля.
import * as THREE from 'three';
import { sat } from '../rng.js';
import { PANE } from './hull.js';
import { WIPERS, blade } from './wipers.js';

const W = 1536,
  H = 1520,
  STAMPS = 3000,
  BIG_ONES = 1800,
  R = Math.random,
  // куски карты: лобовое, передние двери, задние двери, заднее стекло. u0, v0, w, h — метры по стеклу, x, y, W, H — пиксели.
  // Боковые стёкла: u вперёд, v — высота; заднее: u вправо, v назад
  PARTS = [
    { u0: -0.68, v0: 0, w: 1.36, h: 0.722, x: 0, y: 416, W: 1536, H: 816 },
    { u0: -0.17, v0: 0.93, w: 0.95, h: 0.38, x: 0, y: 0, W: 1040, H: 416 },
    { u0: -0.17, v0: 0.93, w: 0.95, h: 0.38, x: 1040, y: 0, W: 480, H: 192 },
    { u0: -1.155, v0: 0.93, w: 0.99, h: 0.38, x: 0, y: 1236, W: 500, H: 192 },
    { u0: -1.155, v0: 0.93, w: 0.99, h: 0.38, x: 512, y: 1236, W: 500, H: 192 },
    { u0: -0.77, v0: 0.92, w: 1.54, h: 0.85, x: 1024, y: 1236, W: 508, H: 280 },
  ];
PARTS.forEach((p, i) => {
  p.k = p.W / p.w;
  p.i = i;
});
/** Кусок карты для точки u на стекле pane */
const part = (pane, u) =>
  PARTS[pane === PANE.FRONT ? 0 : pane === PANE.REAR ? 5 : (pane === PANE.LEFT ? 1 : 2) + (u < -0.165 ? 2 : 0)];
/** Из метров стекла в место на карте: xy — сдвиг, zw — масштаб */
export const atlas = () =>
  PARTS.map(p => new THREE.Vector4(p.x / W - (p.u0 * p.k) / W, p.y / H - (p.v0 * p.k) / H, p.k / W, p.k / H));
export const TEXEL = new THREE.Vector2(1 / W, 1 / H);

const VS = /* glsl */ `
precision highp float;
in vec4 iA,iB,iC; // место и полуоси в пикселях; поворот, вид + 4·часть карты, зерно; числа
const vec4 BOX[6]=vec4[](${PARTS.map(p => `vec4(${p.x}.,${p.y + (p.i ? 0 : 1)}.,${p.x + p.W}.,${p.y + p.H}.)`).join(',')});
out vec2 vQ,vPx;
flat out vec4 vI,vC,vBox;
void main(){
  vec2 q=position.xy;
  vQ=q;
  vec2 d=q*iA.zw;
  vPx=iA.xy+vec2(d.x*iB.x-d.y*iB.y,d.x*iB.y+d.y*iB.x);
  int part=int(iB.z+.5)>>2;
  vI=vec4(iB.xy,iB.z-float(part*4),iB.w);
  vC=iC;
  vBox=BOX[part];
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
  /** Часть карты p, место в метрах, полуоси в метрах, поворот, вид, четыре числа */
  add(p, u, v, ru, rv, ang, kind, c0, c1 = 0, c2 = 0, c3 = 0) {
    if (this.n >= this.max) return;
    const i = this.n++;
    // на дальних стёклах карта грубее: точка мельче её клетки пропала бы совсем
    this.a[0].setXYZW(
      i,
      p.x + (u - p.u0) * p.k,
      p.y + (v - p.v0) * p.k,
      Math.max(0.85, ru * p.k),
      Math.max(0.85, rv * p.k),
    );
    this.a[1].setXYZW(i, Math.cos(ang), Math.sin(ang), kind + 4 * p.i, R());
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

// мелкая капля — параболоид; след капли — лента воды, выпуклая поперёк; лист воды от брызг — рваное пятно плёнки и грязи
const BORN = /* glsl */ `
  if(vI.z>1.5){
    // лента толще у капли, края у неё неровные
    float w=.72+.28*texture(tNoise,vPx*.021).g,y=vQ.y/w;
    if(abs(y)>1.)discard;
    o=vec4(0.,0.,0.,(1.-y*y)*vC.x);
    return;
  }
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

export class Panes {
  constructor(noise) {
    this.map = target(); // r — высота мелких капель, g — плёнка, b — грязь, a — следы бегущих капель
    this.top = target(); // крупные капли, рисуются каждый кадр заново
    this.born = new Stamps(STAMPS, BORN, MAX, noise);
    this.gone = new Stamps(STAMPS, ERASE, MUL, noise);
    this.big = new Stamps(BIG_ONES, BIG, { blending: THREE.NoBlending }, noise);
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
    this.fresh = true;
    this.fast = this.slow = 0; // сколько не гасили плёнку и морось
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
void main(){float w=.5+.5*sin(vR*410.)*sin(vR*173.+1.);o=vec4(.0,.12,.46+.34*w*w*w,0.);}`,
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
    this.fresh = true;
  }
  /** Точка мороси: r — радиус, long — во сколько раз вытянута вдоль ang, wet — сколько за ней плёнки */
  mote(pane, u, v, r, long = 1, ang = 0, wet = 0) {
    this.born.add(part(pane, u), u, v, r * (0.9 + 0.3 * R()) * long, r * (0.9 + 0.3 * R()), ang, 0, r / 0.004, wet);
  }
  /** Капля радиуса r прошла отрезок du, dv и собрала морось */
  trace(pane, u, v, du, dv, r) {
    const l = Math.hypot(du, dv);
    this.gone.add(
      part(pane, u),
      u - du / 2,
      v - dv / 2,
      r * 1.1 + l * 0.6,
      r * 1.25,
      Math.atan2(dv, du),
      0,
      1,
      0,
      0.35,
    );
    // за каплей остаётся лента воды в её полширины: секунду она держится, потом рвётся на бусины
    this.born.add(
      part(pane, u),
      u - du / 2,
      v - dv / 2,
      l * 0.5 + r * 0.3,
      r * 0.62,
      Math.atan2(dv, du),
      2,
      sat(r / 0.0028),
    );
  }
  /**
   * Струя легла листом. ru, rv — размер пятна, wet 0…1 — сколько в нём воды, dirt 0…1 — сколько грязи; du, dv — куда несло
   */
  sheet(pane, u, v, ru, rv, wet, dirt, du = 0, dv = 1) {
    const p = part(pane, u),
      a = Math.atan2(dv, du);
    this.born.add(
      p,
      u,
      v,
      rv * (0.8 + 0.7 * R()),
      ru * (0.6 + 0.6 * R()),
      a + (R() - 0.5) * 0.5,
      1,
      0,
      wet * (0.8 + 0.2 * R()),
      dirt * wet * (0.6 + 0.6 * R()),
    );
    for (let n = 3000 * ru * rv * wet; n > R(); n--) {
      const t = 6.2832 * R(),
        q = Math.sqrt(R()) * 1.35,
        r = 0.0006 + 0.0011 * R() * R();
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
  }
  /** wipers — щётки, rain — сила дождя у машины */
  step(dt, wipers, rain) {
    if (this.fresh) this.prime(rain);
    this.sweep.visible = false;
    this.fade.visible = false;
    if (dt <= 0) return;
    if (wipers.on) this.swept(blade(wipers.from), blade(wipers.phase));
    // плёнка стекает за секунды, мелочь и грязь держатся долго; карта восьмибитная, поэтому гасим редко и заметно
    this.fast += dt;
    this.slow += dt;
    if (this.fast < 0.12) return;
    const k = this.fade.material.uniforms.k.value.set(1, 1, 1, 1);
    k.y = Math.exp(-this.fast / (1.3 + 1.2 * (1 - Math.min(1, rain))));
    k.w = Math.exp(-this.fast / 0.75);
    this.fast = 0;
    this.fade.visible = true;
    if (this.slow < 1.1) return;
    k.x = Math.exp(-this.slow / (rain < 0.05 ? 22 : 55));
    k.z = Math.exp(-this.slow / (rain < 0.05 ? 400 : 45));
    this.slow = 0;
  }
  /** Щётка прошла от угла a0 до a1: под ней сметено */
  swept(a0, a1) {
    const P = this.sweep.geometry.attributes.position,
      p = PARTS[0],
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
            Math.min(p.y + p.H, Math.max(p.y + 1, p.y + (q.y + Math.sin(a) * r - p.v0) * p.k)),
            r,
          );
        }
      }
    }
    P.needsUpdate = true;
    this.sweep.visible = true;
  }
  /** Машина уже давно под дождём: морось на стёклах есть с первого кадра */
  prime(rain) {
    this.fresh = false;
    this.clear = true;
    for (const p of PARTS) {
      for (let n = p.w * p.h * 1100 * Math.min(1, rain); n > 0; n--) {
        const r = 0.0005 + 0.0007 * R() * R();
        this.born.add(p, p.u0 + p.w * R(), p.v0 + p.h * R(), r, r, 0, 0, r / 0.004);
      }
      for (let i = 0; i < 5; i++)
        this.born.add(p, p.u0 + p.w * R(), p.v0 + p.h * R(), p.w * 0.4, p.h * 0.5, R() * 3, 1, 0, 0, 0.1 + 0.16 * R());
    }
  }
  /** Рисуем всё, что накопилось, до прохода салона. beads — капли на машине */
  draw(r, beads) {
    for (let i = 0, end = beads.end; i < end; i++) {
      const pane = beads.pane[i],
        d = beads.r[i];
      if (!pane || !(d > 0)) continue;
      beads.spot(i);
      const [du, dv] = beads.along(i),
        s = Math.hypot(du, dv),
        hang = s < 0.02 && (pane === PANE.LEFT || pane === PANE.RIGHT),
        long = 1 + Math.min(1.1, s * 1.7) + (hang ? 0.18 : 0);
      this.big.add(
        part(pane, beads.gu),
        beads.gu,
        beads.gv,
        d * long,
        (d * 0.96) / Math.sqrt(long),
        hang ? -1.5708 : Math.atan2(dv, du),
        0,
        sat(d / 0.005),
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
