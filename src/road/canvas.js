// Полотно, по которому рисует кисть. Два листа ездят по дороге вместе с машиной и печатаются кусками: ближний — клетка
// два сантиметра, дальний — на оба полотна шоссе. В каждом три картинки: рельеф (уклоны, тень от бугра, высота),
// изъяны (трещины, битум, тон, глубина лужи) и краска. Шейдер дороги читает их одной функцией top().
import * as THREE from 'three';
import { Brush, PASS } from '../draw/brush.js';
import { INK, Strokes } from './ink.js';
import { HEAD, QUAD } from '../draw/post/pass.js';
import { PAGE, ROWS as POND, STEP } from '../sim/flood.js';
import { WAVES } from '../sim/surface.js';
import { CELL } from '../sim/wear.js';
import { FORK } from './fork.js';

const ROWS = 2048,
  COLS = 1024,
  PART = 128, // строк печатается за раз
  SLOW = 40, // столько кадров новая дорога печатается не спеша
  WATER = 0.032, // такая глубина — единица в карте
  LOW = -0.044, // высоты в карте: от этой
  HIGH = 0.02; // до этой
/** Листы: шаг пикселя поперёк и вдоль, левый край; сколько метров листа впереди машины */
export const SHEETS = [
    { dx: 0.02, ds: 0.02, x0: -9.6, ahead: 30.5 },
    { dx: 0.048, ds: 0.08, x0: -30.08, ahead: 142 },
  ],
  /** То же для стартовой площадки: она шире дороги, и ездят по ней медленно */
  LOT_SHEETS = [
    { dx: 0.03, ds: 0.03, x0: 12.48, ahead: 40 },
    { dx: 0.04, ds: 0.08, x0: 7.36, ahead: 120 },
  ];

/** Основа: неровности подстилки и колеи. Те же формулы и те же случайные числа, что в sim/surface.js и sim/wear.js */
const baseFS = /* glsl */ `
uniform ivec4 uI[${WAVES.length}]; // целые части начала листа в клетках шума: поперёк, вдоль, зерно
uniform vec4 uF[${WAVES.length}]; // дробные части и сколько клеток в метре
uniform float uAmp[${WAVES.length}];
uniform vec4 uBox; // левый край, ширина, длина, шаг
uniform vec4 uLane[2]; // в начале и в конце куска: левая краевая, правая, левый край нулевого ряда, глубина колеи
uniform float uLw; // ширина ряда
uniform vec4 uPond; // какая часть страницы луж нам нужна
uniform sampler2D tPond,tNoise;
uniform int uStage;
float hash(int a,int b,int c){
  uint h=((uint(a)^0x9e3779b9u)*0x85ebca6bu)^((uint(b)+0x7f4a7c15u)*0xc2b2ae35u)^((uint(c)+0x165667b1u)*0x27d4eb2fu);
  h^=h>>15;
  h*=0x2c1b3c6du;
  h^=h>>12;
  h*=0x297a2d39u;
  h^=h>>15;
  return float(h)*2.3283064365386963e-10;
}
void main(){
  vec2 m=vQ*uBox.yz;
  if(uStage==0){
    float z=0.;
    for(int k=0;k<${WAVES.length};k++){
      vec2 p=uF[k].xy+m*uF[k].zw,f=fract(p);
      ivec2 i=uI[k].xy+ivec2(floor(p));
      int s=uI[k].z;
      vec2 w=f*f*f*(f*(f*6.-15.)+10.);
      z+=uAmp[k]*(mix(mix(hash(i.x,i.y,s),hash(i.x+1,i.y,s),w.x),mix(hash(i.x,i.y+1,s),hash(i.x+1,i.y+1,s),w.x),w.y)*2.-1.);
    }
    float x=uBox.x+m.x;
    vec4 L=mix(uLane[0],uLane[1],vQ.y);
    if(x>L.x&&x<L.y){
      float xl=abs(mod(x-L.z,uLw)-uLw*.5),d=(xl-.8)/.33;
      z-=L.w*exp(-d*d);
    }
    o=vec4(z,0.,0.,1.);
  } else{
    vec2 w=vec2(vQ.x*uPond.x+uPond.y,vQ.y*uPond.z+uPond.w);
    float d=texture(tPond,w).r*step(abs(w.x-.5),.5);
    o=vec4(0.,0.,.5,d);
  }
}`;
/** Рельеф: из высот получаем уклоны и горизонт — под каким углом бугор закрывает точку от фар позади */
const reliefFS = /* glsl */ `
uniform sampler2D tTops;
uniform vec3 uGrid; // шаг поперёк и вдоль, первая строка куска
float at(ivec2 p){ return texelFetch(tTops,ivec2(clamp(p.x,0,${COLS - 1}),p.y&${ROWS - 1}),0).r; }
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  float h=at(p);
  vec2 g=vec2(at(p+ivec2(1,0))-at(p-ivec2(1,0)),at(p+ivec2(0,1))-at(p-ivec2(0,1)))/(2.*uGrid.xy);
  float hor=0.;
  int t=1;
  for(int i=0;i<7;i++){
    hor=max(hor,(at(p-ivec2(0,t))-h)/(float(t)*uGrid.y));
    t+=i<2?1:i<4?3:8;
  }
  o=vec4(g*vec2(1.25)+.5,sat(hor*4.),(h-(${LOW}))/${(HIGH - LOW).toFixed(3)});
}`.replace('void main(){', 'float sat(float x){ return clamp(x,0.,1.); }\nvoid main(){');

/** Чтение полотна шейдером дороги */
export const TOP = /* glsl */ `
uniform sampler2DArray tSkin,tPaint,tRelief;
uniform vec4 uSheet[2]; // левый край, 1/ширина, 1/длина, доля листа, с которой стоит машина
uniform vec4 uSheetOn; // докуда читать ближний лист и докуда дальний: назад и вперёд от машины
uniform sampler2D tWater,tRing; // вода: глубина, уклон поверхности, пена; круги от капель: высота, скорость, уклон
uniform vec2 uPool; // идёт ли расчёт воды; с какой доли окна кругов стоит машина
uniform ivec4 uSlip; // какие куски напечатаны до обмена дорог: у ближнего листа правее и левее, то же у дальнего
struct Top{
  float crack; // поле трещин: порог около .8
  float tar; // то же для битума
  float tone; // во сколько раз светлее или темнее обычного
  float pond; // глубина лужи, м
  vec4 paint; // краска: цвет, умноженный на поле, и само поле
  vec2 slope; // уклон вправо и вперёд
  float hor; // тангенс угла, под которым фарам мешает ближний бугор
  float h; // высота, м
  float far; // 1 — прочитан дальний лист
  vec3 wave; // уклон воды вправо и вперёд, пена
};
float slip(ivec2 m,float v){
  int b=1<<int(fract(v)*16.);
  return ((m.x&b)!=0?${FORK.off.toFixed(1)}:0.)-((m.y&b)!=0?${FORK.off.toFixed(1)}:0.);
}
Top top(float x,float D){
  vec2 q=vec2(x,D),dx=dFdx(q),dy=dFdy(q);
  float X=x;
  if(uSlip!=ivec4(0)){
    X+=slip(uSlip.zw,D*uSheet[1].z+uSheet[1].w);
    x+=slip(uSlip.xy,D*uSheet[0].z+uSheet[0].w);
  }
  // ближний лист уже дороги: за его краями тоже дальний
  float k=min(smoothstep(uSheetOn.y-4.,uSheetOn.y,D)+smoothstep(-uSheetOn.x+2.,-uSheetOn.x,D)
    +step(x,uSheet[0].x+.08)+step(uSheet[0].x+1./uSheet[0].y-.08,x),1.);
  vec4 a=vec4(0.),b=vec4(0.),c=vec4(0.),wt=vec4(0.);
  if(k<1.){
    vec2 m=uSheet[0].yz;
    vec3 u=vec3((x-uSheet[0].x)*m.x,D*m.y+uSheet[0].w,0.);
    a+=textureGrad(tSkin,u,dx*m,dy*m)*(1.-k);
    b+=textureGrad(tPaint,u,dx*m,dy*m)*(1.-k);
    c+=textureGrad(tRelief,u,dx*m,dy*m)*(1.-k);
    if(uPool.x>.5){
      // уровень воды у клетки один, а дно под ней подробное: так край лужи повторяет каждую неровность
      wt=textureLod(tWater,u.xy,0.);
      wt.r=wt.r>1e-4?max(wt.r+(textureLod(tRelief,u,2.4).a-c.a/(1.-k))*${(HIGH - LOW).toFixed(3)},0.):0.;
      a.a=wt.r*(1.-k)*${(1 / WATER).toFixed(3)};
      wt.gba*=1.-k;
    }
  }
  if(k>0.&&D>-uSheetOn.z&&D<uSheetOn.w){
    vec2 m=uSheet[1].yz;
    vec3 u=vec3((X-uSheet[1].x)*m.x,D*m.y+uSheet[1].w,1.);
    a+=textureGrad(tSkin,u,dx*m,dy*m)*k;
    b+=textureGrad(tPaint,u,dx*m,dy*m)*k;
    c+=textureGrad(tRelief,u,dx*m,dy*m)*k;
  }
  if(D<-uSheetOn.z||D>uSheetOn.w)return Top(0.,0.,1.,0.,vec4(0.),vec2(0.),0.,0.,1.,vec3(0.));
  return Top(a.r,a.g,a.b*2.,a.a*${WATER},b,(c.rg-.5)*.8,c.b*.25,c.a*${(HIGH - LOW).toFixed(3)}+(${LOW}),k,wt.gba);
}
`;

const V4 = () => new THREE.Vector4();
const full = (fs, uniforms) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms,
    vertexShader: QUAD,
    fragmentShader: HEAD + fs,
    depthTest: false,
    depthWrite: false,
  });
const array = (mips, o) => {
  const t = new THREE.WebGLArrayRenderTarget(COLS, ROWS, 2, {
    depthBuffer: false,
    format: THREE.RGBAFormat,
    type: THREE.UnsignedByteType,
    ...o,
  });
  t.texture.wrapS = THREE.ClampToEdgeWrapping;
  t.texture.wrapT = THREE.RepeatWrapping;
  t.texture.minFilter = mips ? THREE.LinearMipmapLinearFilter : THREE.LinearFilter;
  t.texture.magFilter = THREE.LinearFilter;
  t.texture.generateMipmaps = mips;
  t.texture.mipmapsAutoUpdate = false; // уменьшенные копии пересчитывает finish(), один раз на все куски
  t.texture.anisotropy = 16;
  t.scissorTest = true;
  return t;
};

export class Canvas {
  /**
   * @param flood расчёт луж: у него же берём износ и поперечник; sheets — два листа; art — что нарисовать краской поверх
   * изъянов: art(мазки, метр от, метр до, лист, мазки поверх ям и заплаток)
   */
  constructor(r, shared, flood, { sheets = SHEETS, art, on = [9, 28] } = {}) {
    this.r = r;
    this.flood = flood;
    this.wear = flood.wear;
    this.road = flood.surface.road;
    this.sheets = sheets;
    this.art = art;
    const noise = shared.tNoise.value;
    this.brush = new Brush(r, noise);
    this.forms = new Strokes(128);
    this.lines = new Strokes(1024);
    this.inks = new Strokes(256);
    this.dirt = new Strokes(64); // земля: её нанесло поверх всего
    this.skin = array(true);
    this.paint = array(true);
    this.relief = array(true);
    this.tops = sheets.map(() => {
      const t = new THREE.WebGLRenderTarget(COLS, ROWS, {
        depthBuffer: false,
        format: THREE.RedFormat,
        type: THREE.HalfFloatType,
        minFilter: THREE.LinearFilter,
        magFilter: THREE.LinearFilter,
        wrapT: THREE.RepeatWrapping,
      });
      t.scissorTest = true;
      return t;
    });
    const wide = flood.wide;
    this.pond = sheets.map(() => {
      const t = new THREE.DataTexture(new Uint8Array(wide * POND), wide, POND, THREE.RedFormat);
      t.minFilter = t.magFilter = THREE.LinearFilter;
      return { t, page: NaN };
    });
    this.base = full(baseFS, {
      uI: { value: new Int32Array(WAVES.length * 4) },
      uF: { value: WAVES.map(V4) },
      uAmp: { value: WAVES.map(() => 0) },
      uBox: { value: V4() },
      uLane: { value: [V4(), V4()] },
      uLw: { value: 3.5 },
      uPond: { value: V4() },
      tPond: { value: null },
      tNoise: { value: noise },
      uStage: { value: 0 },
    });
    this.slope = full(reliefFS, { tTops: { value: null }, uGrid: { value: new THREE.Vector3() } });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.base);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.Camera();
    this.have = sheets.map(() => new Int32Array(ROWS / PART).fill(1 << 30)); // какой кусок дороги лежит в каждой части листа
    this.u = {
      tSkin: { value: this.skin.texture },
      tPaint: { value: this.paint.texture },
      tRelief: { value: this.relief.texture },
      uSheet: { value: sheets.map(q => new THREE.Vector4(q.x0, 1 / (q.dx * COLS), 1 / (q.ds * ROWS), 0)) },
      uSheetOn: { value: new THREE.Vector4(...on, 0, 0) },
      uSlip: { value: new Int32Array(4) },
    };
    this.slip = sheets.map(() => new Int8Array(ROWS / PART)); // на сколько съездов кусок левее или правее оси
    this.done = this.slow = 0;
  }
  reset() {
    for (const h of this.have) h.fill(1 << 30);
    for (const h of this.slip) h.fill(0);
    for (const p of this.pond) p.page = NaN;
  }
  /**
   * Ось дороги сместилась на dx метров, асфальт под ней прежний. Напечатанное читаем со сдвигом, пока куски понемногу
   * перепечатываются: разом они заняли бы целый кадр
   */
  slide(dx) {
    this.of = this.wear.road.sections;
    for (const p of this.pond) p.page = NaN;
    this.slip.forEach((h, l) =>
      h.forEach((v, i) => {
        h[i] = v - Math.sign(dx);
        if (Math.abs(h[i]) < 2) return;
        h[i] = 0;
        this.have[l][i] = 1 << 30;
      }),
    );
    this.flow?.slide();
  }
  /** Дорога другая, но до неё ещё ехать: печатаем её по куску за кадр */
  renew() {
    this.of = this.wear.road.sections;
    this.reset();
    this.slow = SLOW;
    this.flow?.slide();
  }
  /** Допечатать куски вокруг метра s. face — куда смотрит машина; all — всё сразу, пока экран тёмный */
  update(s, face = 1, all = false) {
    const of = this.wear.road?.sections ?? this.wear;
    if (this.of !== of) {
      this.of = of; // другая трасса или другая ветвь
      this.reset();
      all = true;
    }
    // в самом кадре обмена печатать некогда
    let left = all ? 1e9 : this.slow > 0 ? +(this.slow < SLOW) : 3;
    this.slow--;
    {
      // страница, которая понадобится следующей: готовим понемногу
      const q = this.sheets[1],
        len = PART * q.ds;
      this.flood.work(Math.floor((s + face * q.ahead) / len) + face, 5);
    }
    {
      const q = this.sheets[1],
        back = (ROWS - PART) * q.ds - q.ahead,
        u = this.u.uSheetOn.value;
      face > 0 ? ((u.z = back), (u.w = q.ahead)) : ((u.z = q.ahead), (u.w = back));
    }
    this.sheets.forEach((q, l) => {
      const len = ROWS * q.ds,
        step = PART * q.ds,
        ahead = face > 0 ? q.ahead : len - step - q.ahead,
        k0 = Math.floor((s - (len - step - ahead)) / step),
        n = ROWS / PART;
      if (!l) this.from = k0 * step; // первый метр ближнего листа: отсюда начинается и расчёт воды
      this.u.uSheet.value[l].w = (((s / len) % 1) + 1) % 1;
      // сначала то, что ближе к машине
      for (let i = 0; i < n && left > 0; i++) {
        const k = face > 0 ? k0 + i : k0 + n - 1 - i,
          at = ((k % n) + n) % n;
        if (this.have[l][at] === k && !this.slip[l][at]) continue;
        this.have[l][at] = k;
        this.slip[l][at] = 0;
        this.part(l, k, at);
        left--;
      }
    });
    this.u.uSlip.value.fill(0);
    this.slip.forEach((h, l) => h.forEach((v, i) => v && (this.u.uSlip.value[l * 2 + (v < 0)] |= 1 << i)));
    if (this.wrote) {
      this.finish();
      this.wrote = false;
    }
  }
  /** Напечатать кусок k листа l в часть at */
  part(l, k, at) {
    const q = this.sheets[l],
      len = PART * q.ds,
      s0 = k * len,
      row = at * PART,
      r = this.r,
      W = this.wear,
      wide = COLS * q.dx,
      sm = s0 + len / 2,
      box = [q.x0, wide, len, q.dx],
      u = this.base.uniforms,
      was = r.getRenderTarget();
    const into = (t, layer = 0) => {
      t.viewport.set(0, row, COLS, PART);
      t.scissor.set(0, row, COLS, PART);
      r.setRenderTarget(t, layer);
    };
    const draw = m => {
      this.quad.material = m;
      r.render(this.scene, this.cam);
    };
    const clear = r.autoClear;
    r.autoClear = false;
    // высоты: основа
    const fr = W.frame(sm),
      X0 = q.x0 + fr.xoff;
    WAVES.forEach(([a, wx, ws, seed], i) => {
      const x = X0 / wx,
        z = s0 / ws;
      u.uI.value.set([Math.floor(x), Math.floor(z), seed, 0], i * 4); // целые числа движок берёт только сплошным массивом
      u.uF.value[i].set(x - Math.floor(x), z - Math.floor(z), 1 / wx, 1 / ws);
      u.uAmp.value[i] = a * fr.rough;
    });
    u.uBox.value.set(...box);
    [s0, s0 + len].forEach((s, i) => {
      const f = W.frame(s);
      u.uLane.value[i].set(f.el, f.er, f.l0, f.rut);
    });
    u.uLw.value = fr.lw;
    u.uStage.value = 0;
    into(this.tops[l]);
    draw(this.base);
    // лужи: страница расчёта воды, в которую попал кусок
    const P = this.pond[l],
      page = Math.floor(sm / PAGE + 1e-6),
      wide_ = this.flood.wide;
    if (P.page !== page || l) {
      const F = this.flood,
        g = F.page(page),
        d = P.t.image.data;
      for (let j = 0, i = 0; j < POND; j++)
        for (let x = 0; x < wide_; x++, i++) d[i] = g.deep[i] > 0 ? Math.min(255, (F.cell(g, x, j) / WATER) * 255) : 0;
      P.t.needsUpdate = true;
      P.page = page;
    }
    u.tPond.value = P.t;
    {
      const w = wide_ * STEP;
      u.uPond.value.set(wide / w, (q.x0 - this.flood.left) / w, len / PAGE, s0 / PAGE - page);
    }
    u.uStage.value = 1;
    into(this.skin, l);
    draw(this.base);
    this.gather(s0, s0 + len, l);
    // изъяны с высотой, трещины, краска
    const B = this.brush;
    into(this.paint, l);
    r.setClearColor(0, 0);
    r.clear(true, false, false);
    B.load(this.lines, box, s0);
    into(this.tops[l]);
    B.print(PASS.TOPS);
    into(this.skin, l);
    B.print(PASS.MARKS);
    B.load(this.inks, box, s0);
    into(this.tops[l]);
    B.print(PASS.TOPS);
    into(this.paint, l);
    B.print(PASS.PAINT);
    B.load(this.forms, box, s0);
    into(this.tops[l]);
    B.print(PASS.TOPS);
    into(this.skin, l);
    B.print(PASS.COVER);
    B.print(PASS.SEAL);
    into(this.paint, l);
    B.print(PASS.STRIP);
    if (this.dirt.n) {
      B.load(this.dirt, box, s0);
      B.print(PASS.PAINT);
      into(this.tops[l]);
      B.print(PASS.TOPS);
    }
    // рельефу нужны соседние строки: заодно переделываем край куска, напечатанного раньше
    this.slope.uniforms.tTops.value = this.tops[l].texture;
    this.slope.uniforms.uGrid.value.set(q.dx, q.ds, row);
    for (const [a, n] of [
      [row, PART],
      [(row - 1 + ROWS) % ROWS, 1],
      [(row + PART) % ROWS, 28],
    ]) {
      this.relief.viewport.set(0, a, COLS, n);
      this.relief.scissor.set(0, a, COLS, n);
      r.setRenderTarget(this.relief, l);
      draw(this.slope);
    }
    for (const t of [this.skin, this.paint, this.relief]) t.touched = true;
    if (!l) this.flow?.part(row, PART, [fr.al, fr.ar, fr.tilt, fr.mid ?? 1e3]);
    r.autoClear = clear;
    r.setRenderTarget(was);
    this.wrote = true;
    this.done++;
  }
  /** Собрать мазки, которые задевают кусок [a, b] */
  gather(a, b, l) {
    const { forms, lines, inks, dirt, wear } = this;
    dirt.clear();
    forms.clear();
    lines.clear();
    inks.clear();
    for (let k = Math.floor((a - 9) / CELL); k <= Math.floor((b + 9) / CELL); k++) {
      const c = wear.cell(k);
      for (const f of c.forms) {
        if (f.form === 9) continue; // порожек уже нарисован самой трещиной
        const r = f.rs * 2.4 + f.rx * 0.3;
        if (f.s + r < a || f.s - r > b) continue;
        forms.put(f.form, f.x, f.s - a, f.rx, f.rs, f.rot, f.id, f.amp, [f.tone ?? 1, f.seal ? 1 : 0, 0, 0]);
        if (f.soil) dirt.put(f.form, f.x, f.s - a, f.rx, f.rs, f.rot, f.id, 0, [...f.soil, 0]);
      }
      for (const q of c.cracks) {
        if (Math.max(q.s0, q.s1) < a - 0.4 || Math.min(q.s0, q.s1) > b + 0.4) continue;
        lines.seg(q.tar ? INK.TAR : INK.CRACK, q.x0, q.s0 - a, q.x1, q.s1 - a, q.tar ? 0.026 + q.w : q.w, 0);
      }
      for (const n of c.nets)
        if (n.s + n.rs > a && n.s - n.rs < b) lines.put(INK.NET, n.x, n.s - a, n.rx, n.rs, n.rot, n.id, n.size);
    }
    this.art?.(inks, a, b, l, dirt);
  }
  /** Уменьшенные копии считаем один раз после всех кусков */
  finish() {
    const r = this.r,
      was = r.getRenderTarget(),
      clear = r.autoClear;
    r.autoClear = false;
    this.brush.n = 0;
    for (const t of [this.skin, this.paint, this.relief]) {
      if (!t.touched) continue;
      t.touched = false;
      t.texture.mipmapsAutoUpdate = true;
      t.scissor.set(0, 0, 1, 1);
      r.setRenderTarget(t, 0);
      r.render(EMPTY, this.cam); // пустой кадр: движок сам пересчитает уменьшенные копии
      t.texture.mipmapsAutoUpdate = false;
    }
    r.autoClear = clear;
    r.setRenderTarget(was);
  }
  /** Отдать память видеокарты. Понадобится снова — полотно напечатается заново */
  free() {
    for (const t of [this.skin, this.paint, this.relief, ...this.tops]) t.dispose();
    this.reset();
    this.done = 0;
  }
}
const EMPTY = new THREE.Scene();
