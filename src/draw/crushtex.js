// Мятый металл на видеокарте: решётка смятия лежит в объёмной текстуре, вершинный шейдер берёт из неё сдвиг
// каждой точки. Складки рисует шум, привязанный к месту на кузове, поэтому соседние детали мнутся без щелей.
import * as THREE from 'three';

export const CRUSH = /* glsl */ `
precision highp sampler3D;
uniform sampler3D tCrush;
uniform vec3 uCrO,uCrK;
uniform float uCrush;
float h3(vec3 p){
  p=fract(p*vec3(.1031,.1030,.0973));
  p+=dot(p,p.yxz+33.33);
  return fract((p.x+p.y)*p.z);
}
float n3(vec3 p){
  vec3 i=floor(p),f=p-i;
  f=f*f*(3.-2.*f);
  i+=57.;
  return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),
    mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z)*2.-1.;
}
vec4 crushAt(vec3 p){ return textureLod(tCrush,(p-uCrO)*uCrK,0.); }
// место на мятом кузове; s — насколько металл измят
vec3 crumple(vec3 p,float fold,out float s){
  vec4 c=crushAt(p);
  s=c.w;
  float k=smoothstep(.04,.55,s)*fold;
  vec3 q=p+c.xyz;
  if(k<.01)return q;
  vec3 a=p*vec3(4.6,5.4,7.2),b=p*vec3(12.7,14.1,16.9)+9.;
  float ridge=1.-abs(n3(a+5.))*2.; // гребни поперёк сжатия
  q+=vec3(n3(a+11.)*.045+n3(b)*.016,ridge*.040+n3(b+3.)*.015,n3(a+23.)*.045+n3(b+7.)*.016)*k;
  q.y=max(q.y,.05);
  return q;
}
// part — номер детали: каждую ведёт по-своему, и ровные зазоры между панелями расходятся
void wreck(inout vec3 p,inout vec3 n,int part,float fold,out float s){
  vec3 t=normalize(abs(n.y)<.9?cross(n,vec3(0.,1.,0.)):cross(n,vec3(1.,0.,0.))),u=cross(n,t);
  float s1,s2;
  vec3 a=crumple(p,fold,s),b=crumple(p+t*.025,fold,s1)-a,c=crumple(p+u*.025,fold,s2)-a;
  vec3 m=cross(b,c);
  float l=length(m);
  if(l>1e-7)n=m/l;
  if(part>0){
    float f=float(part),k=smoothstep(.02,.45,s)*fold;
    a+=(vec3(h3(vec3(f,3.1,7.)),h3(vec3(f,9.7,2.)),h3(vec3(f,5.3,4.)))-.5)*vec3(.035,.045,.035)*k;
  }
  p=a;
}`;

let zero = null;
/** Пустая решётка для целых машин: у всех одна */
const flat = () => (zero ??= make(new Uint16Array(4), [1, 1, 1]));
function make(data, [x, y, z]) {
  const t = new THREE.Data3DTexture(data, x, y, z);
  t.format = THREE.RGBAFormat;
  t.type = THREE.HalfFloatType;
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = THREE.ClampToEdgeWrapping;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}

/** Uniforms решётки: одни и те же у кузова снаружи и у салона изнутри */
export const crushUniforms = () => ({
  tCrush: { value: flat() },
  uCrO: { value: new THREE.Vector3() },
  uCrK: { value: new THREE.Vector3(1, 1, 1) },
  uCrush: { value: 0 },
});

/** Текстура одной решётки. Перезаливается, только когда металл сдвинулся */
export class CrushTex {
  constructor(crush) {
    this.crush = crush;
    const s = crush.shape;
    this.data = new Uint16Array(s.nodes * 4);
    this.tex = make(this.data, s.dims);
    this.seen = -1;
    this.sync();
  }
  sync() {
    const c = this.crush;
    if (this.seen === c.version) return;
    this.seen = c.version;
    const h = THREE.DataUtils.toHalfFloat,
      D = c.D,
      S = c.S,
      d = this.data;
    for (let i = 0; i < S.length; i++) {
      d[i * 4] = h(D[i * 3]);
      d[i * 4 + 1] = h(D[i * 3 + 1]);
      d[i * 4 + 2] = h(D[i * 3 + 2]);
      d[i * 4 + 3] = h(S[i]);
    }
    this.tex.needsUpdate = true;
  }
  bind(u) {
    const s = this.crush.shape,
      [a, b, c] = s.cell,
      [nx, ny, nz] = s.dims;
    u.tCrush.value = this.tex;
    u.uCrO.value.set(s.org[0] - a / 2, s.org[1] - b / 2, s.org[2] - c / 2);
    u.uCrK.value.set(1 / (a * nx), 1 / (b * ny), 1 / (c * nz));
    u.uCrush.value = 1;
  }
  /** Оторванная деталь уносит свою копию: дальше кузов мнётся уже без неё */
  freeze() {
    const c = this.crush,
      o = Object.create(CrushTex.prototype);
    o.crush = { shape: c.shape };
    o.data = this.data.slice();
    o.tex = make(o.data, c.shape.dims);
    return o;
  }
  dispose() {
    this.tex.dispose();
  }
}
export function unbind(u) {
  u.tCrush.value = flat();
  u.uCrush.value = 0;
}
