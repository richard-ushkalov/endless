// Форма пучка фары. Рефлектор — это сотни граней, и каждая бросает вперёд своё изображение нити накала: вытянутое пятнышко.
// Складываем их, как складывает настоящая фара: отсюда яркое ядро под границей, широкие крылья и неровный, полосатый свет.
// У левой и правой ламп грани разные, поэтому рисунков два.
import * as THREE from 'three';
import { Rng, smooth } from '../rng.js';
import { SHADE } from './shade.js';

const W = 256,
  H = 128,
  SIDE = 1.5, // тангенс крайнего угла вбок
  UP = 0.36, // вверх
  DOWN = 0.6, // и вниз
  MID = -0.02; // здесь точность таблицы наибольшая: у самой границы ближнего света

/** Граница ближнего света: слева ровная, справа поднимается, чтобы осветить обочину и знаки */
const cut = a => -0.011 + 0.085 * smooth(0, 0.3, a) * smooth(0.75, 0.35, a);

/** Одна лампа: ближний и дальний свет, W×H чисел каждый */
function lamp(seed) {
  const r = new Rng(seed),
    low = new Float32Array(W * H),
    high = new Float32Array(W * H),
    A = Float32Array.from({ length: W }, (_, i) => {
      const t = ((i + 0.5) / W) * 2 - 1;
      return SIDE * t * Math.abs(t);
    }),
    E = Float32Array.from({ length: H }, (_, j) => {
      const t = ((j + 0.5) / H) * 2 - 1;
      return MID + (t > 0 ? UP : DOWN) * t * Math.abs(t);
    });
  // изображение нити: где, длина и толщина в тангенсах, поворот, сила
  const spot = (to, a, e, l, w, turn, k) => {
    const c = Math.cos(turn),
      s = Math.sin(turn),
      R = 3 * l;
    for (let j = 0; j < H; j++) {
      const y = E[j] - e;
      if (y > R || y < -R) continue;
      for (let i = 0; i < W; i++) {
        const x = A[i] - a;
        if (x > R || x < -R) continue;
        const u = (x * c + y * s) / l,
          v = (y * c - x * s) / w,
          q = u * u + v * v;
        if (q < 9) to[j * W + i] += k * Math.exp(-q);
      }
    }
  };
  const g = () => (r.next() + r.next() + r.next()) * 2 - 3; // −3…3, чаще около нуля
  // ближний: линза разводит грани вбок, верхний край каждого пятна прижат к границе
  for (let i = 0; i < 170; i++) {
    const a = 0.34 * g(),
      w = 0.014 + 0.03 * r.next();
    spot(
      low,
      a,
      cut(a) - w * 1.1 - 0.05 * r.next() ** 2 - 0.02 * Math.abs(a),
      0.09 + 0.15 * r.next(),
      w,
      0.03 * g(),
      0.018,
    );
  }
  for (let i = 0; i < 90; i++) {
    const a = 0.02 + 0.13 * g(),
      w = 0.008 + 0.01 * r.next();
    spot(low, a, cut(a) - w - 0.018 * r.next(), 0.05 + 0.06 * r.next(), w, a > 0.03 ? 0.24 : 0.03 * g(), 0.028);
  }
  for (let i = 0; i < 46; i++) {
    const w = 0.006 + 0.006 * r.next();
    spot(low, 0.03 + 0.035 * g(), -0.012 - w - 0.01 * r.next(), 0.028 + 0.02 * r.next(), w, 0.12 * r.next(), 0.034);
  }
  // передний план: широкий ровный свет, который ложится под самый бампер
  for (let i = 0; i < 110; i++)
    spot(
      low,
      1.9 * (r.next() - 0.5),
      -0.07 - 0.4 * r.next() ** 1.5,
      0.12 + 0.16 * r.next(),
      0.03 + 0.05 * r.next(),
      0.06 * g(),
      0.0135,
    );
  // дальний: нить в фокусе, изображения лежат лучами вокруг оси
  for (let i = 0; i < 150; i++) {
    const t = r.next() * Math.PI * 2,
      d = 0.075 * r.next() ** 1.3,
      l = 0.035 + 0.05 * r.next();
    spot(
      high,
      Math.cos(t) * d * 1.9,
      0.006 + Math.sin(t) * d * 0.62,
      l,
      0.011 + 0.01 * r.next(),
      Math.atan2(Math.sin(t) * 0.5, Math.cos(t)),
      0.03,
    );
  }
  for (let i = 0; i < 90; i++)
    spot(high, 0.17 * g(), 0.02 + 0.035 * g(), 0.14 + 0.16 * r.next(), 0.03 + 0.04 * r.next(), 0.08 * g(), 0.016);
  for (let j = 0; j < H; j++)
    for (let i = 0; i < W; i++) {
      const n = j * W + i,
        a = A[i],
        e = E[j],
        c = cut(a),
        // выше границы остаётся рассеянный свет: стекло фары мутное. Он и показывает стволы с листвой
        stray =
          0.012 * Math.exp(-((a / 0.75) ** 2) - (Math.max(0, e - c) / 0.2) ** 2) +
          0.004 * Math.exp(-((a / 1.3) ** 2) - (e / 0.4) ** 2);
      low[n] = low[n] * smooth(c + 0.012, c - 0.012, e) + stray;
      // у дальнего вверх уходит заметно больше: кроны над дорогой светлеют именно от него
      high[n] += 0.2 * Math.exp(-((a / 0.8) ** 2) - ((e - 0.05) / 0.24) ** 2);
    }
  return [low, high];
}

/** Таблица пучка: ближний и дальний левой лампы, ближний и дальний правой */
export function beamTable() {
  const L = lamp(911),
    R = lamp(4177),
    d = new Uint16Array(W * H * 4),
    f = THREE.DataUtils.toHalfFloat;
  for (let n = 0; n < W * H; n++) {
    d[n * 4] = f(L[0][n]);
    d[n * 4 + 1] = f(L[1][n]);
    d[n * 4 + 2] = f(R[0][n]);
    d[n * 4 + 3] = f(R[1][n]);
  }
  const t = new THREE.DataTexture(d, W, H, THREE.RGBAFormat, THREE.HalfFloatType);
  t.minFilter = t.magFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

/** Сколько чужих ламп светит в дымке и сколько машин освещает обочину */
export const LAMPS_FAR = 12,
  CARS_FAR = 2;

/** Чтение таблицы. q — тангенсы вбок и вверх от оси лампы, i — левая (0) или правая (1) */
export const TABLE = /* glsl */ `
uniform sampler2D tBeam;
float headI(int i,vec2 q,float high){
  vec2 t=vec2(q.x/${SIDE.toFixed(2)},(q.y-(${MID.toFixed(2)}))/(q.y>${MID.toFixed(2)}?${UP.toFixed(2)}:${DOWN.toFixed(2)}));
  vec4 b=textureLod(tBeam,sign(t)*sqrt(min(abs(t),vec2(1.)))*.5+.5,0.);
  vec2 k=i==0?b.xy:b.zw;
  return k.x+k.y*high;
}
const vec3 HEAD=vec3(1.,.90,.74)*250.;
`;

/**
 * Свет своих фар и встречных. Источников у машины два, и каждый стоит там, где на модели стоит лампа. uHead — место лампы
 * и её сила: ноль, если разбита. Пучок повёрнут вместе с кузовом: uBeam.w — курс, uBeamI.z — наклон.
 */
export const BEAM = /* glsl */ `
${TABLE}
${SHADE}
uniform vec4 uHead[2];
// сила света одной лампы в сторону точки, делённая на квадрат расстояния
float headE(int i,vec3 p){
  vec3 d=p-uHead[i].xyz;
  float c=cos(uBeam.w),s=sin(uBeam.w),f=d.x*s-d.z*c;
  if(f<.06||uHead[i].w<.001)return 0.;
  vec2 q=vec2(d.x*c+d.z*s,d.y)/f;
  return headI(i,q-vec2(0.,uBeamI.z),uBeamI.y)*shadeAt(i,q,f)*uHead[i].w/(dot(d,d)+.6);
}
/** Свет обеих ламп: p — место в пространстве, а не на дороге, поэтому в повороте он летит прямо */
vec3 beamE(vec3 p){ return HEAD*(headE(0,p)+headE(1,p)); }
uniform vec4 uCarL[${CARS_FAR}]; // две чужие машины, которые светят на обочину: середина между лампами и сила
uniform vec4 uCarF[${CARS_FAR}]; // куда светит: x и z курса, наклон, дальний
// свет чужих фар и откуда он пришёл. Издали две лампы сливаются, поэтому здесь машина — один источник
vec3 farE(vec3 p,vec3 n,mat3 F){
  float e=0.;
  for(int i=0;i<${CARS_FAR};i++){
    if(uCarL[i].w<.001)continue;
    vec3 d=p-uCarL[i].xyz;
    float f=dot(d.xz,uCarF[i].xy);
    if(f<.3)continue;
    float r2=dot(d,d);
    e+=headI(i,vec2(d.z*uCarF[i].x-d.x*uCarF[i].y,d.y)/f-vec2(0.,uCarF[i].z),uCarF[i].w)*uCarL[i].w*2./(r2+1.)
      *(.12+.88*max(dot(n,-d*F)*inversesqrt(r2),0.));
  }
  return HEAD*e;
}
`;
