// Кисть по асфальту. Рисует не картинку, а слои покрытия: высоту, трещины, битум, тон и краску. Поэтому нарисованное
// сразу ведёт себя как настоящее: у краски есть толщина и тень от фар, в яме стоит вода, заплатка закрывает трещины.
//
// Мазок — прямоугольник со своей формулой внутри. Края хранятся не цветом, а расстоянием до края: шейдер дороги режет их
// по порогу вместе с зерном камня, и линия остаётся резкой, даже когда пиксель карты больше её неровностей.
import * as THREE from 'three';

/** Что умеет кисть. Первые три — формы из sim/wear.js */
export const INK = { DIP: 0, PIT: 1, PATCH: 2, CRACK: 3, TAR: 4, NET: 5, LINE: 6, BOX: 7, TIP: 8, GLYPH: 9 };
/** Проходы: в какой слой и как ложится */
export const PASS = { TOPS: 0, MARKS: 1, COVER: 2, SEAL: 3, PAINT: 4, STRIP: 5 };

const VS = /* glsl */ `
precision highp float;
in vec4 iA; // место: x и метры от начала листа; полуразмеры
in vec4 iB; // поворот, что рисуем, номер, сила
in vec4 iC; // цвет краски и её износ; у заплатки: тон, край в битуме
uniform vec4 uBox; // левый край и ширина листа, его длина, шаг пикселя
uniform float uFrom; // на каком метре дороги начинается лист
out vec2 vU,vW;
flat out vec4 vA,vB,vC;
void main(){
  float c=cos(iB.x),n=sin(iB.x),k=iB.y<.5?2.3:iB.y<1.5?1.4:1.,pad=iB.y<1.5?0.:max(.12,uBox.w*3.);
  vU=position.xy*(iA.zw*k+pad);
  vA=iA;
  vB=iB;
  vC=iC;
  vec2 w=vec2(vU.x*c-vU.y*n,vU.x*n+vU.y*c)+iA.xy;
  vW=w+vec2(0.,uFrom);
  gl_Position=vec4((w.x-uBox.x)/uBox.y*2.-1.,w.y/uBox.z*2.-1.,0.,1.);
}`;
const FS = /* glsl */ `
precision highp float;
precision highp int;
layout(location=0) out vec4 o;
in vec2 vU,vW;
flat in vec4 vA,vB,vC;
uniform vec4 uBox;
uniform int uPass;
uniform sampler2D tNoise,tGlyph;
float sat(float x){ return clamp(x,0.,1.); }
float ragged(float a,float id){ return 1.+.15*sin(3.*a+id*17.)+.10*sin(5.*a+id*41.)+.06*sin(9.*a+id*73.); }
vec2 h2(vec2 p){
  vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.xx+q.yz)*q.zy);
}
// мелкие плитки уставшего асфальта: метры до ближайшего шва между ними
float net(vec2 p,float size,float id){
  p=p/size+id*57.;
  p+=.22*(texture(tNoise,p*.11).rg-.5);
  vec2 n=floor(p),f=p-n,mg=vec2(0.),mr=vec2(0.);
  float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){
    vec2 g=vec2(i,j),r=g+.12+.76*h2(n+g)-f;
    float d=dot(r,r);
    if(d<md){
      md=d;
      mr=r;
      mg=g;
    }
  }
  md=8.;
  for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){
    vec2 g=mg+vec2(i,j),r=g+.12+.76*h2(n+g)-f;
    if(dot(mr-r,mr-r)>1e-5)md=min(md,dot(.5*(mr+r),normalize(r-mr)));
  }
  return md*size;
}
void main(){
  int k=int(vB.y+.5);
  vec2 R=vA.zw,u=vU/R;
  float px=uBox.w,ramp=max(.045,px*2.6),d;
  o=vec4(0.);
  // расстояние до края формы, м: внутри меньше нуля
  if(k==${INK.CRACK}||k==${INK.TAR}||k==${INK.LINE})d=length(vec2(max(abs(vU.x)-R.x,0.),vU.y))-R.y;
  else if(k==${INK.TIP})d=max(-vU.y-R.y,(abs(vU.x)*2.*R.y+(vU.y-R.y)*R.x)/length(vec2(2.*R.y,R.x))); // остриё стрелки: треугольник вершиной вперёд
  else d=max(abs(vU.x)-R.x,abs(vU.y)-R.y);
  float ink=sat(.5-d/ramp); // половина — ровно на краю
  if(k==${INK.GLYPH}){
    ink=texture(tGlyph,mix(vC.xy,vC.zw,u*.5+.5)).r;
    if(any(greaterThan(abs(u),vec2(1.))))ink=0.;
  }
  float pit=0.;
  if(k==${INK.PIT}){
    float r=length(u)/ragged(atan(u.y,u.x),vB.z);
    pit=smoothstep(1.,.62,r);
    d=(r-1.)*min(R.x,R.y);
    ink=sat(.5-d/ramp);
  }
  // износ — какая доля краски осыпалась. Выедает её пятнами; узор стоит на дороге, а не едет с мазком, поэтому линия
  // из кусков стёрта без швов. Порог берём по распределению самого узора: середина .494, разброс .105
  float w=clamp(vC.a,.003,.997),chip=texture(tNoise,vW*.5+vB.z*7.).r*.55+texture(tNoise,vW*2.25+vB.z*3.).r*.45,
    lim=.494+.058*log((1.-w)/w),left=1.-smoothstep(lim-.05,lim+.05,chip);
  if(uPass==${PASS.TOPS}){
    float h=0.;
    if(k==${INK.DIP})h=vB.w*exp(-dot(u,u));
    else if(k==${INK.PIT})h=vB.w*pit*(.82+.5*texture(tNoise,vU*1.9+vB.z).r*pit);
    else if(k==${INK.PATCH})h=vB.w*sat(.5-d/.05);
    else if(k==${INK.CRACK}){
      // края трещины просели, а сама она глубже, чем видно
      float q=(d+R.y)/.05;
      h=(-.0032*exp(-q*q)-.006*ink*sat(R.y/.006))*step(abs(vU.x),R.x); // без круглых концов: на стыке отрезков они сложились бы вдвое
    } else if(k==${INK.TAR})h=.0022*smoothstep(.55,.0,(d+R.y)/(R.y*2.))*step(abs(vU.x),R.x);
    else if(k==${INK.NET}){
      float e=net(vU,vB.w,vB.z),m=smoothstep(1.,.55,length(u)+.35*(texture(tNoise,vU*.6+vB.z).r-.5));
      h=-m*(.0016+.0035*exp(-e*e/.0004));
    } else h=vB.w*sat(.5-d/max(.012,px))*left; // краска: толщина слоя
    o.r=h;
  } else if(uPass==${PASS.MARKS}){
    // поле: единица внутри, к нулю за ramp. Узкая трещина слабее широкой
    float f=sat(1.-max(d,0.)/ramp);
    if(k==${INK.CRACK})o.r=f*mix(.80,1.,sat(R.y/.007));
    else if(k==${INK.TAR})o.g=f;
    else if(k==${INK.NET}){
      float e=net(vU,vB.w,vB.z),m=smoothstep(1.05,.5,length(u)+.45*(texture(tNoise,vU*.6+vB.z).r-.5));
      o.r=sat(1.-e/ramp)*.93*sqrt(m);
    }
  } else if(uPass==${PASS.COVER}){
    // умножение на удвоенное: половина оставляет как было, ноль стирает
    o=vec4(.5);
    if(k==${INK.PATCH}){
      float in_=sat(.5-d/max(.02,px));
      o.rg=vec2(.5*(1.-in_));
      o.b=.5*mix(1.,vC.x*(.92+.16*texture(tNoise,vU*.37+vB.z).r),in_);
    } else if(k==${INK.PIT}){
      float in_=smoothstep(.02,-.03,d);
      o.rg=vec2(.5*(1.-in_));
      o.b=.5*mix(1.,.62,in_);
    }
  } else if(uPass==${PASS.SEAL}){
    if(k==${INK.PATCH}&&vC.y>.5)o.g=sat(1.-max(abs(d+.01)-.028,0.)/ramp);
    else if(k==${INK.PIT})o.r=.72*sat(1.-abs(d)/ramp); // край ямы надломлен
  } else if(uPass==${PASS.PAINT}){
    // слой краски поверх прежнего: где он стёрт, виден старый
    float a=ink*left;
    o=vec4(vC.rgb*a,a);
  } else{
    // яма и заплатка краску не щадят, а пологая просадка её только гнёт
    float in_=k==${INK.PIT}?smoothstep(.02,-.02,d):k==${INK.PATCH}?sat(.5-d/max(.02,px)):0.;
    o=vec4(.5*(1.-in_));
  }
}`;

/** Как ложится каждый проход: уравнение, множитель нового, множитель старого */
const BLEND = [
  [THREE.AddEquation, THREE.OneFactor, THREE.OneFactor],
  [THREE.MaxEquation, THREE.OneFactor, THREE.OneFactor],
  [THREE.AddEquation, THREE.DstColorFactor, THREE.SrcColorFactor],
  [THREE.MaxEquation, THREE.OneFactor, THREE.OneFactor],
  [THREE.AddEquation, THREE.OneFactor, THREE.OneMinusSrcAlphaFactor],
  [THREE.AddEquation, THREE.DstColorFactor, THREE.SrcColorFactor],
];

/** Список мазков одного листа. Мазки ложатся в том порядке, в каком их добавили */
export class Strokes {
  constructor(cap = 512) {
    this.n = 0;
    this.grow(cap);
  }
  grow(cap) {
    const was = this.a;
    this.cap = cap;
    this.a = new Float32Array(cap * 12);
    if (was) this.a.set(was);
  }
  clear() {
    this.n = 0;
    return this;
  }
  put(kind, x, s, rx, rs, rot = 0, id = 0, amp = 0, c = [0, 0, 0, 0]) {
    if (this.n === this.cap) this.grow(this.cap * 2);
    this.a.set([x, s, rx, rs, rot, kind, id, amp, ...c], this.n++ * 12);
    return this;
  }
  /** Отрезок от точки до точки, w — половина ширины */
  seg(kind, x0, s0, x1, s1, w, id = 0, amp = 0, c) {
    const dx = x1 - x0,
      ds = s1 - s0;
    return this.put(kind, (x0 + x1) / 2, (s0 + s1) / 2, Math.hypot(dx, ds) / 2, w, Math.atan2(ds, dx), id, amp, c);
  }
  /** Ломаная краской: pts — точки [x, s], w — ширина, m; ink — { color, thick, wear }: толщина слоя в метрах, износ — доля осыпавшейся краски */
  line(pts, w, ink) {
    for (let i = 1; i < pts.length; i++)
      this.seg(INK.LINE, ...pts[i - 1], ...pts[i], w / 2, ink.id ?? 0.3, ink.thick, [...ink.color, ink.wear]);
    return this;
  }
  /** Прямоугольник краской, w на h метров */
  box(x, s, w, h, rot, ink) {
    return this.put(INK.BOX, x, s, w / 2, h / 2, rot, ink.id ?? 0.6, ink.thick, [...ink.color, ink.wear]);
  }
  /** Стрелка остриём вперёд, h — длина */
  arrow(x, s, h, ink, rot = 0) {
    const c = Math.cos(rot),
      n = Math.sin(rot),
      at = q => [x - n * q, s + c * q];
    this.box(...at(-h * 0.2), 0.15, h * 0.6, rot, ink);
    return this.put(INK.TIP, ...at(h * 0.3), 0.36, h * 0.2, rot, 0.4, ink.thick, [...ink.color, ink.wear]);
  }
}

/** Печать мазков: один шейдер, шесть способов смешивания */
export class Brush {
  constructor(r, tNoise, tGlyph = null) {
    this.r = r;
    this.cam = new THREE.Camera();
    this.scene = new THREE.Scene();
    this.u = {
      uBox: { value: new THREE.Vector4() },
      uFrom: { value: 0 },
      tNoise: { value: tNoise },
      tGlyph: { value: tGlyph ?? tNoise },
    };
    this.mats = BLEND.map(
      ([eq, a, b], i) =>
        new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          uniforms: { ...this.u, uPass: { value: i } },
          vertexShader: VS,
          fragmentShader: FS,
          depthTest: false,
          depthWrite: false,
          side: THREE.DoubleSide,
          transparent: true,
          blending: THREE.CustomBlending,
          blendEquation: eq,
          blendSrc: a,
          blendDst: b,
        }),
    );
    this.mesh = null;
    this.size(512);
  }
  size(cap) {
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.buf = new THREE.InstancedInterleavedBuffer(new Float32Array(cap * 12), 12);
    this.buf.setUsage(THREE.DynamicDrawUsage);
    ['iA', 'iB', 'iC'].forEach((k, i) => g.setAttribute(k, new THREE.InterleavedBufferAttribute(this.buf, 4, i * 4)));
    this.cap = cap;
    if (this.mesh) {
      this.mesh.geometry.dispose();
      this.mesh.geometry = g;
    } else {
      this.mesh = new THREE.Mesh(g, this.mats[0]);
      this.mesh.frustumCulled = false;
      this.scene.add(this.mesh);
    }
  }
  /** Загрузить мазки: после этого их можно печатать в несколько проходов. from — на каком метре дороги начинается лист */
  load(list, box, from = 0) {
    if (list.n > this.cap) this.size(Math.ceil(list.n * 1.5));
    this.buf.array.set(list.a.subarray(0, list.n * 12));
    this.buf.clearUpdateRanges();
    this.buf.addUpdateRange(0, list.n * 12);
    this.buf.needsUpdate = true;
    this.mesh.geometry.instanceCount = list.n;
    this.u.uBox.value.set(...box);
    this.u.uFrom.value = ((from % 8) + 8) % 8; // оба узора износа повторяются на восьми метрах
    this.n = list.n;
  }
  /** Цель рендера уже выбрана, в ней стоит нужное окно */
  print(pass) {
    if (!this.n) return;
    this.mesh.material = this.mats[pass];
    this.r.render(this.scene, this.cam);
  }
}
