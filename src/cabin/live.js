// Живой свет в салоне: фары и маячки сзади, сбоку и спереди, стопы, светофор, вывески. Фонари и
// туннель салон считает отдельно. Источников вокруг много, шейдеру достаются пять самых заметных.
import * as THREE from 'three';

export const LIVE = 5;
const v = new THREE.Vector3();

export class Live {
  constructor() {
    this.at = Array.from({ length: LIVE }, () => new THREE.Vector4()); // место в осях машины; w — размер источника
    this.color = Array.from({ length: LIVE }, () => new THREE.Vector3());
    this.list = [];
    this.n = 0;
  }
  begin(carInv) {
    this.inv = carInv;
    this.k = 0;
  }
  /** Место — в пространстве кадра, цвет сразу с силой, soft — размер источника в квадрате */
  put(x, y, z, r, g, b, soft = 2) {
    v.set(x, y, z).applyMatrix4(this.inv);
    const o = (this.list[this.k++] ??= {});
    o.x = v.x;
    o.y = v.y;
    o.z = v.z;
    o.r = r;
    o.g = g;
    o.b = b;
    o.soft = soft;
    o.w = Math.max(r, g, b) / (v.lengthSq() + soft);
  }
  /** floor — всё, что слабее, теряется на фоне уличного света */
  end(floor = 0) {
    const L = this.list;
    for (let i = this.k; i < L.length; i++) L[i].w = 0;
    L.sort((p, q) => q.w - p.w);
    // чем ближе источник к тому, кто не поместился, тем он слабее: свет не включается рывком
    const edge = Math.max(L[LIVE]?.w || 0, 0.002, floor);
    let n = 0;
    for (; n < LIVE && L[n]?.w > edge; n++) {
      const o = L[n],
        k = 1 - (edge / o.w) ** 2;
      this.at[n].set(o.x, o.y, o.z, o.soft);
      this.color[n].set(o.r * k, o.g * k, o.b * k);
    }
    this.n = n;
  }
}

/** Участки стёкол, через которые улица светит в салон: середина, нормаль внутрь, площадь. Оси машины */
const S = [0, 0.438, 0.899], // вверх по лобовому
  B = [0, 0.925, -0.955];
export const PANES = [
  ...[0.22, 0.64].flatMap(h =>
    [-0.42, 0, 0.42].map(x => ({ p: [x, B[1] + S[1] * h, B[2] + S[2] * h], n: [0, -0.899, 0.438], a: 0.17 })),
  ),
  { p: [-0.775, 1.08, -0.1], n: [1, 0, 0], a: 0.3 },
  { p: [0.775, 1.08, -0.1], n: [-1, 0, 0], a: 0.3 },
];
const vec = a => `vec3(${a.map(x => x.toFixed(3)).join(',')})`;
/** Свет улицы в точке салона: каждый участок стекла светит тем, что видно сквозь него */
export const PANE = /* glsl */ `
uniform vec2 uPane[${PANES.length}]; // где участки стёкол на экране
const vec3 PP[${PANES.length}]=vec3[](${PANES.map(q => vec(q.p)).join(',')});
const vec4 PN[${PANES.length}]=vec4[](${PANES.map(q => `vec4(${vec(q.n)},${q.a.toFixed(3)})`).join(',')});
uniform sampler2D tScene;
// E — сколько света приходит на поверхность, D — откуда он в среднем. Меняется плавно, хватает точности вершин
void paneLight(vec3 p,vec3 n,out vec3 E,out vec3 D){
  E=vec3(0.);
  D=vec3(0.);
  float w=1e-5;
  for(int i=0;i<${PANES.length};i++){
    vec3 l=PP[i]-p;
    float r2=dot(l,l);
    l*=inversesqrt(r2);
    float c=-dot(l,PN[i].xyz)*PN[i].w/(r2+.05);
    if(c<=0.)continue;
    vec3 e=textureLod(tScene,uPane[i],6.).rgb*(c*max((dot(n,l)+.05)/1.05,0.));
    float k=dot(e,vec3(.3,.6,.1));
    E+=e;
    D+=l*k;
    w+=k;
  }
  D/=w;
}
`;
/** Где участки стёкол оказались на экране: за краем кадра берём то, что у края */
export function aimPanes(cam, car, out) {
  PANES.forEach((q, i) => {
    v.fromArray(q.p).applyMatrix4(car).applyMatrix4(cam.matrixWorldInverse);
    const z = Math.min(v.z, -0.05),
      f = 0.5 / Math.tan((cam.fov * Math.PI) / 360);
    out[i].set(
      Math.min(0.94, Math.max(0.06, 0.5 + (v.x / -z) * (f / cam.aspect))),
      Math.min(0.92, Math.max(0.08, 0.5 + (v.y / -z) * f)),
    );
  });
}
