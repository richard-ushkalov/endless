// Живая вода на дороге. Настоящий расчёт мелкой воды на видеокарте: у каждой клетки в ладонь шириной своя глубина и
// свой расход, вода течёт под уклон, наполняет ямы и колеи, расходится волной от колеса и возвращается обратно. Дождь
// доливает её каплями. Второй расчёт, клетка в сантиметр, ведёт круги от капель у самой машины.
import * as THREE from 'three';
import { RAIN } from '../sim/flood.js';
import { HEAD, QUAD, rt } from '../draw/post/pass.js';

const NX = 256,
  NS = 512,
  RIP = 512, // клеток в окне кругов
  FINE = 0.01, // и их размер, м
  WHEELS = 28;
/** Метров в окне кругов */
export const RING = RIP * FINE;

const COMMON = /* glsl */ `
uniform sampler2D tBed,tFlow;
uniform float uCell; // клетка, м
const ivec2 N=ivec2(${NX},${NS});
ivec2 at(ivec2 p){ return ivec2(p.x,p.y&${NS - 1}); }
float bed(ivec2 p){ return texelFetch(tBed,at(p),0).r; }
vec4 cell(ivec2 p){ return texelFetch(tFlow,at(p),0); }
`;
/** Дно: среднее из высот полотна по клетке плюс уклон к обочине */
const bedFS = /* glsl */ `
uniform sampler2D tTops;
uniform vec4 uEdge; // край асфальта слева и справа; уклон к обочине; середина горба (1e3 — наклон в одну сторону)
uniform float uX0,uCell;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy)*4;
  float h=0.;
  for(int j=0;j<4;j++)for(int i=0;i<4;i++)h+=texelFetch(tTops,p+ivec2(i,j),0).r;
  float x=uX0+(gl_FragCoord.x)*uCell;
  h=h/16.+uEdge.z*(uEdge.w>500.?x:abs(x-uEdge.w));
  if(x<uEdge.x||x>uEdge.y)h=-.4; // за асфальтом вода уходит в землю
  o=vec4(h,0.,0.,1.);
}`;
/** Начальная вода: столько, сколько её набралось во впадинах к этой минуте */
const bornFS = /* glsl */ `
precision highp sampler2DArray;
uniform sampler2DArray tSkin;
uniform float uDeep;
void main(){
  o=vec4(textureLod(tSkin,vec3(gl_FragCoord.xy/vec2(${NX}.,${NS}.),0.),0.).a*uDeep,0.,0.,0.);
}`;
/**
 * Расход через правую и дальнюю грань клетки. Уравнение мелкой воды без переноса, с трением по Маннингу: на плёнке трение
 * огромно, и она ползёт, в луже его почти нет, и по ней бежит волна
 */
const pushFS =
  COMMON +
  /* glsl */ `
uniform float uDt,uTilt;
uniform ivec2 uRow; // первая строка окна и сколько в нём строк
uniform vec4 uWa[${WHEELS}],uWb[${WHEELS}]; // колесо: откуда и куда проехало за шаг; скорость вправо и вперёд, полуширина, тяжесть
uniform int uWn;
float face(float q,float h0,float z0,float h1,float z1,float slope){
  float d=max(h0,h1)-max(z0,z1);
  if(d<2e-5)return 0.;
  q+=9.81*d*uDt*((h0-h1)/uCell+slope);
  return q/(1.+9.81*uDt*1.7e-4*abs(q)/pow(d,2.3333));
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 c=cell(p);
  float z=bed(p),h=z+c.r;
  int row=(p.y-uRow.x)&${NS - 1};
  vec2 q=vec2(0.);
  if(p.x<${NX - 1}){
    float d1=cell(p+ivec2(1,0)).r,z1=bed(p+ivec2(1,0));
    q.x=face(c.g,h,z,z1+d1,z1,0.);
  }
  if(row<uRow.y-1){
    float d1=cell(p+ivec2(0,1)).r,z1=bed(p+ivec2(0,1));
    q.y=face(c.b,h,z,z1+d1,z1,-uTilt);
  }
  // колесо раздвигает воду: скорость воды у него — вбок от следа и вслед за шиной
  vec2 w=vec2((float(p.x)+.5)*uCell,(float(row)+.5)*uCell);
  float foam=c.a*exp(-uDt*2.2);
  for(int i=0;i<${WHEELS};i++){
    if(i>=uWn)break;
    vec4 a=uWa[i],b=uWb[i];
    vec2 r=a.zw-a.xy,e=w-a.xy;
    float t=clamp(dot(e,r)/max(dot(r,r),1e-6),0.,1.);
    vec2 n=e-r*t;
    float l=length(n);
    if(l>b.z+.34)continue;
    float v=length(b.xy),k=smoothstep(b.z+.34,b.z,l)*smoothstep(.2,3.,v)*b.w;
    vec2 side=l>.01?n/l:vec2(0.);
    q=mix(q,c.r*(side*min(v*.28,3.2)+b.xy*.12),k*.8);
    foam=max(foam,k*smoothstep(3.,16.,v)*smoothstep(.0008,.004,c.r));
  }
  o=vec4(c.r,q,foam);
}`;
/** Глубина: сколько втекло, столько и стало. Ни одна клетка не отдаёт больше, чем в ней есть */
const fillFS =
  COMMON +
  /* glsl */ `
uniform float uDt,uRain;
uniform ivec2 uRow;
uniform vec4 uWa[${WHEELS}],uWb[${WHEELS}];
uniform int uWn;
// какую долю запрошенного клетка может отдать
float gives(ivec2 p,vec4 c){
  float o=max(c.g,0.)+max(c.b,0.)+max(-cell(p-ivec2(1,0)).g,0.)*step(1.,float(p.x))+max(-cell(p-ivec2(0,1)).b,0.);
  return min(1.,c.r*uCell/max(o*uDt,1e-9));
}
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  int row=(p.y-uRow.x)&${NS - 1};
  vec4 c=cell(p),l=cell(p-ivec2(1,0)),b=cell(p-ivec2(0,1)),r=cell(p+ivec2(1,0)),t=cell(p+ivec2(0,1));
  if(p.x==0)l=vec4(0.);
  if(row==0)b=vec4(0.);
  if(p.x==${NX - 1})r=vec4(0.);
  float k=gives(p,c);
  float qr=c.g*(c.g>0.?k:gives(p+ivec2(1,0),r)),qt=c.b*(c.b>0.?k:gives(p+ivec2(0,1),t)),
    ql=l.g*(l.g>0.?gives(p-ivec2(1,0),l):k),qb=b.b*(b.b>0.?gives(p-ivec2(0,1),b):k);
  float d=c.r+uDt/uCell*(ql-qr+qb-qt)+uRain*uDt;
  // под самой шиной вода уходит в канавки протектора и вверх, брызгами
  vec2 w=vec2((float(p.x)+.5)*uCell,(float(row)+.5)*uCell);
  for(int i=0;i<${WHEELS};i++){
    if(i>=uWn)break;
    vec4 a=uWa[i],e=uWb[i];
    vec2 g=a.zw-a.xy,f=w-a.xy;
    float u=length(f-g*clamp(dot(f,g)/max(dot(g,g),1e-6),0.,1.));
    d*=1.-.8*smoothstep(e.z+.05,e.z-.03,u)*smoothstep(.1,4.,length(e.xy))*e.w;
  }
  if(bed(p)<-.3)d=0.;
  o=vec4(clamp(d,0.,.2),c.gba);
}`;
/** Что нужно дороге: глубина, уклон поверхности воды, пена */
const lookFS =
  COMMON +
  /* glsl */ `
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy);
  vec4 c=cell(p);
  float L[4];
  for(int i=0;i<4;i++){
    ivec2 e=p+(i==0?ivec2(-1,0):i==1?ivec2(1,0):i==2?ivec2(0,-1):ivec2(0,1));
    e.x=clamp(e.x,0,${NX - 1});
    float d=cell(e).r;
    L[i]=d>2e-4?bed(e)+d:bed(p)+c.r; // суша уклона воды не даёт
  }
  o=vec4(c.r,vec2(L[1]-L[0],L[3]-L[2])/(2.*uCell),c.a);
}`;
/** Круги от капель: волновое уравнение. r — высота, g — скорость, ba — уклон */
const ringFS = /* glsl */ `
uniform sampler2D tRing;
uniform float uDt;
void main(){
  ivec2 p=ivec2(gl_FragCoord.xy),m=ivec2(${RIP - 1});
  vec4 c=texelFetch(tRing,p,0);
  float l=texelFetch(tRing,(p-ivec2(1,0))&m,0).r,r=texelFetch(tRing,(p+ivec2(1,0))&m,0).r,
    b=texelFetch(tRing,(p-ivec2(0,1))&m,0).r,t=texelFetch(tRing,(p+ivec2(0,1))&m,0).r;
  float k=min(uDt,.02),v=(c.g+k*.075*(l+r+b+t-4.*c.r)/${(FINE * FINE).toFixed(6)})*exp(-k*3.4),h=(c.r+v*k)*exp(-k*1.3);
  o=vec4(h,v,(r-l)/${(2 * FINE).toFixed(2)},(t-b)/${(2 * FINE).toFixed(2)});
}`;

const full = (fs, u) =>
  new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3,
    uniforms: u,
    vertexShader: QUAD,
    fragmentShader: HEAD + fs,
    depthTest: false,
    depthWrite: false,
  });
const F = value => ({ value });
const V4 = n => Array.from({ length: n }, () => new THREE.Vector4());

/** Пятна, которые подмешиваются в расчёт: упавшие брызги и удары капель */
class Dots {
  constructor(n, size, k, w, h) {
    const g = new THREE.BufferGeometry();
    this.a = new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.a);
    this.max = n;
    this.n = 0;
    this.m = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        vertexShader: `out float vK; void main(){vK=position.z;gl_Position=vec4(position.xy/vec2(${w}.,${h}.)*2.-1.,0.,1.);gl_PointSize=${size}.;}`,
        fragmentShader: `precision highp float; in float vK; layout(location=0) out vec4 o; void main(){vec2 q=gl_PointCoord*2.-1.;float g=exp(-dot(q,q)*3.);o=vec4(${k});}`,
        depthTest: false,
        depthWrite: false,
        transparent: true,
        blending: THREE.CustomBlending,
        blendSrc: THREE.OneFactor,
        blendDst: THREE.OneFactor,
      }),
    );
    this.m.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.m);
  }
  add(x, y, k) {
    if (this.n < this.max) this.a.setXYZ(this.n++, x, y, k);
  }
  flush() {
    const n = this.n;
    this.m.geometry.setDrawRange(0, n);
    this.a.clearUpdateRanges();
    this.a.addUpdateRange(0, n * 3);
    this.a.needsUpdate = n > 0;
    this.n = 0;
    return n;
  }
}

export class Flow {
  /** @param tarmac полотно (road/canvas.js): вода живёт на его ближнем листе; u — куда отдать картинки: tWater и tRing */
  constructor(r, tarmac, u) {
    const q = tarmac.sheets[0];
    Object.assign(this, { r, shared: u, tarmac, x0: q.x0, cell: q.dx * 4 });
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter },
      wrap = { wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.RepeatWrapping };
    this.bed = rt(NX, NS, { ...near, ...wrap, format: THREE.RedFormat });
    this.bed.scissorTest = true;
    this.s = [rt(NX, NS, { ...near, ...wrap }), rt(NX, NS, { ...near, ...wrap })];
    this.look = rt(NX, NS, wrap);
    this.ring = [0, 1].map(() => rt(RIP, RIP, { wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping }));
    const wheels = { uWa: F(V4(WHEELS)), uWb: F(V4(WHEELS)), uWn: F(0) },
      base = {
        tBed: F(this.bed.texture),
        tFlow: F(null),
        uDt: F(1 / 60),
        uRow: F(new THREE.Vector2()),
        uCell: F(this.cell),
      };
    this.u = { ...base, ...wheels, uTilt: F(0), uRain: F(0) };
    this.mBed = full(bedFS, { tTops: F(null), uEdge: F(new THREE.Vector4()), uX0: F(q.x0), uCell: F(this.cell) });
    this.mBorn = full(bornFS, { tSkin: F(tarmac.skin.texture), uDeep: F(0.032) });
    this.mPush = full(pushFS, this.u);
    this.mFill = full(fillFS, this.u);
    this.mLook = full(lookFS, this.u);
    this.mRing = full(ringFS, { tRing: F(null), uDt: this.u.uDt });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.mPush);
    this.quad.frustumCulled = false;
    this.scene = new THREE.Scene();
    this.scene.add(this.quad);
    this.cam = new THREE.Camera();
    this.back = new Dots(700, 3, 'vK*g,0.,0.,vK*40.*g', NX, NS); // упавшая вода возвращается в лужу
    this.hits = new Dots(900, 5, '-vK*g,0.,0.,0.', RIP, RIP); // удар капли
    this.was = new WeakMap(); // где колёса машины были в прошлом кадре
    this.on = true;
    u.tWater.value = this.look.texture;
    u.tRing.value = this.ring[0].texture;
  }
  pass(m, t) {
    this.quad.material = m;
    this.r.setRenderTarget(t);
    this.r.render(this.scene, this.cam);
  }
  /** Полотно допечатало кусок ближнего листа: дно и вода в нём — новые. row — первая строка листа, rows — сколько их */
  part(row, rows, edge) {
    const j = row / 4,
      n = rows / 4;
    this.mBed.uniforms.tTops.value = this.tarmac.tops[0].texture;
    this.mBed.uniforms.uEdge.value.set(...edge);
    for (const t of [this.bed, this.s[0]]) {
      t.viewport.set(0, j, NX, n);
      t.scissor.set(0, j, NX, n);
      t.scissorTest = true;
      this.pass(t === this.bed ? this.mBed : this.mBorn, t);
    }
    const t = this.s[0];
    t.viewport.set(0, 0, NX, NS);
    t.scissor.set(0, 0, NX, NS);
    t.scissorTest = false;
  }
  /** Колёса машины o: at — их места [x, s], v — скорость вправо и вперёд, half — полуширина шины */
  wheels(o, at, vx, vs, half) {
    const p = this.was.get(o),
      u = this.u,
      s0 = this.s0;
    this.was.set(o, at);
    if (!p || p.length !== at.length) return;
    at.forEach(([x, s, load], i) => {
      const n = u.uWn.value,
        [px, ps] = p[i];
      if (n >= WHEELS || Math.abs(s - ps) > 3 || s < s0 || s > s0 + NS * this.cell) return;
      u.uWa.value[n].set(px - this.x0, ps - s0, x - this.x0, s - s0);
      u.uWb.value[n].set(vx, vs, half, load);
      u.uWn.value = n + 1;
    });
  }
  /** Ось дороги сместилась: колёса начинают след заново, а воду зальют перепечатанные куски полотна */
  slide() {
    this.was = new WeakMap();
  }
  /** Начать кадр: s0 — первый метр окна */
  begin(s0) {
    this.s0 = Math.round(s0 / this.cell) * this.cell;
    this.u.uWn.value = 0;
  }
  /** Вода упала на дорогу: x, s — где, m — сколько метров глубины добавится клетке */
  drop(x, s, m) {
    if (s > this.s0 && s < this.s0 + NS * this.cell)
      this.back.add((x - this.x0) / this.cell, (((s / this.cell) % NS) + NS) % NS, m);
  }
  /** Капля ударила в воду */
  hit(x, s, m) {
    this.hits.add((((x / FINE) % RIP) + RIP) % RIP, (((s / FINE) % RIP) + RIP) % RIP, m);
  }
  /** Шаг расчёта. tilt — уклон дороги вдоль, rain — сила дождя */
  step(dt, tilt, rain) {
    const r = this.r,
      was = r.getRenderTarget(),
      auto = r.autoClear,
      u = this.u;
    r.autoClear = false;
    if (this.fresh !== false) {
      // пустые карты: у нового буфера содержимое не определено
      for (const t of [...this.ring, this.s[1]]) {
        r.setRenderTarget(t);
        r.setClearColor(0, 0);
        r.clear(true, false, false);
      }
      this.fresh = false;
    }
    if (dt > 0) {
      const n = Math.min(3, Math.ceil(dt / 0.02));
      u.uDt.value = Math.min(dt, 0.05) / n;
      u.uTilt.value = tilt;
      u.uRain.value = RAIN * rain;
      u.uRow.value.set(((Math.round(this.s0 / this.cell) % NS) + NS) % NS, NS);
      if (this.back.flush()) {
        r.setRenderTarget(this.s[0]);
        r.render(this.back.scene, this.cam);
      }
      for (let i = 0; i < n; i++) {
        u.tFlow.value = this.s[0].texture;
        this.pass(this.mPush, this.s[1]);
        u.tFlow.value = this.s[1].texture;
        this.pass(this.mFill, this.s[0]);
      }
      if (this.hits.flush()) {
        r.setRenderTarget(this.ring[0]);
        r.render(this.hits.scene, this.cam);
      }
      this.mRing.uniforms.tRing.value = this.ring[0].texture;
      this.pass(this.mRing, this.ring[1]);
      this.ring.reverse();
      this.shared.tRing.value = this.ring[0].texture;
    }
    u.tFlow.value = this.s[0].texture;
    this.pass(this.mLook, this.look);
    r.autoClear = auto;
    r.setRenderTarget(was);
  }
}
