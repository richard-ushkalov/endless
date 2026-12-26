// Показ людей: все сразу, по одному вызову на фигуру и подробность. Кого и в какой позе показать, решают другие файлы.
import * as THREE from 'three';
import { Body, Pose, BONES } from './pose.js';
import { VERT, STAND } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/car/index.js';
import { Q } from '../draw/quality.js';
import { peopleVS, peopleFS, WIDTH } from './shade.js';
import { hash } from '../rng.js';

/** Больше людей в кадре не бывает: дальние пропадают первыми */
export const ROWS = 72;
/** Что надето: номера битов совпадают с KIT в blender/human.py */
export const KIT = {
  JACKET: 1,
  SUIT: 2,
  HAIR_A: 3,
  HAIR_B: 4,
  HOOD: 5,
  CAP: 6,
  HELMET: 7,
  VEST: 8,
  SKIRT: 9,
  BROLLY: 10,
  PHONE: 11,
  ROD: 12,
  BEANIE: 13,
  SELF: 14, // это сам игрок: голову не рисуем, на её месте камера
};
const bits = (...k) => k.reduce((m, i) => m | (1 << i), 0);

// ткани: множители к серой куртке атласа
const TOPS = [
    [0.32, 0.33, 0.36],
    [0.5, 0.62, 1.1],
    [1, 1, 1],
    [2.6, 2.2, 1.55],
    [1.9, 0.32, 0.28],
    [0.45, 0.8, 0.72],
    [1.5, 1.45, 1.4],
    [0.8, 0.62, 0.45],
    [3.4, 2.5, 0.5],
  ],
  LOWS = [
    [1, 1, 1],
    [0.42, 0.42, 0.44],
    [0.7, 0.72, 0.8],
    [0.25, 0.25, 0.26],
    [1.3, 1.15, 0.9],
  ],
  CAPS = [
    [0.3, 0.31, 0.34],
    [0.42, 0.4, 0.38],
    [0.35, 0.42, 0.62],
    [0.75, 0.2, 0.18],
    [0.9, 0.86, 0.78],
    [0.36, 0.5, 0.42],
  ],
  HAIRS = [
    [0.02, 0.014, 0.01],
    [0.05, 0.03, 0.017],
    [0.09, 0.05, 0.022],
    [0.2, 0.13, 0.06],
    [0.16, 0.15, 0.145],
    [0.012, 0.011, 0.012],
  ],
  BROLLIES = [
    [0.012, 0.012, 0.014],
    [0.014, 0.02, 0.05],
    [0.2, 0.012, 0.012],
    [0.02, 0.06, 0.045],
    [0.32, 0.29, 0.24],
    [0.3, 0.17, 0.01],
  ];

/** Внешность по номеру: один номер — один и тот же человек. style — 'walk', 'cop', 'work', 'drive' */
export function look(seed, style = 'walk', wet = 1) {
  const h = k => hash(seed, 7300, k),
    of = (a, k) => a[(h(k) * a.length) | 0],
    woman = (style === 'walk' || style === 'drive') && h(0) < 0.46,
    o = {
      woman,
      k: (woman ? 1.02 : 1.015) + 0.075 * (h(1) + h(2) - 1),
      face: woman ? 0 : (h(3) * 3) | 0,
      top: of(TOPS, 4),
      low: of(LOWS, 5),
      hair: of(HAIRS, 6),
      skin: 0.72 + 0.35 * h(7),
      cap: of(CAPS, 8),
      dim: 1,
      v: 0,
      phone: 0,
      umbrella: false,
      seed: h(9),
    };
  const hair = h(10) < 0.5 ? KIT.HAIR_A : KIT.HAIR_B;
  if (style === 'cop') {
    o.kit = bits(KIT.JACKET, KIT.VEST, KIT.CAP, KIT.HAIR_B, KIT.ROD);
    o.top = [0.3, 0.36, 0.62];
    o.low = [0.3, 0.33, 0.45];
    o.cap = [1, 1, 1];
    return o;
  }
  if (style === 'work') {
    o.kit = bits(KIT.JACKET, KIT.VEST, KIT.HELMET, KIT.HAIR_B);
    o.top = [3.2, 0.9, 0.12];
    o.low = [0.3, 0.33, 0.5];
    o.cap = h(11) < 0.6 ? [58, 14, 0.4] : [46, 42, 30];
    o.face += 4;
    return o;
  }
  if (style === 'drive') {
    o.kit = bits(!woman && h(11) < 0.3 ? KIT.SUIT : KIT.JACKET, hair);
    if (h(12) < 0.12) o.kit = bits(KIT.JACKET, KIT.BEANIE);
    return o;
  }
  // под дождём у каждого своя защита: зонт, капюшон плаща, шапка или ничего
  const u = h(13);
  if (u < 0.42 * wet) {
    o.kit = bits(!woman && h(11) < 0.35 ? KIT.SUIT : KIT.JACKET, hair, KIT.BROLLY);
    if (h(12) < 0.5 && !(o.kit & bits(KIT.SUIT))) o.kit |= bits(KIT.SKIRT);
    o.umbrella = true;
    o.cap = of(BROLLIES, 14);
  } else if (u < 0.78 * wet) o.kit = bits(KIT.JACKET, KIT.HOOD) | (h(12) < 0.6 ? bits(KIT.SKIRT) : 0);
  else if (u < 0.9) o.kit = bits(KIT.JACKET, KIT.BEANIE);
  else o.kit = bits(KIT.JACKET, hair);
  if (h(15) < (o.umbrella ? 0.25 : 0.12)) {
    o.kit |= bits(KIT.PHONE);
    o.phone = 0.05;
  }
  return o;
}

/** Что меняет кадр: далеко ли человек. Ближе 7 м видны складки, за 30 м хватает силуэта */
const NEAR = 7,
  FAR = 30;

/** Тень у ног: без неё человек висит над дорогой */
const footVS =
    VERT +
    STAND +
    /* glsl */ `
in vec4 at;
out vec2 vQ;
out float vK;
void main(){
  vQ=position.xy;
  vK=at.w;
  gl_Position=stand(vec3(at.x+position.x*.62,at.y+.012,-at.z-position.y*.62));
}`,
  footFS = `
precision highp float;
layout(location=0) out vec4 outC;
in vec2 vQ;
in float vK;
void main(){
  float r=dot(vQ,vQ);
  outC=vec4(0.,0.,0.,1.-vK*exp(-r*5.5)*smoothstep(1.,.6,r));
}`;

export class Crowd {
  constructor(scene, shared, models, map) {
    const m = models.people;
    this.bodies = { man: new Body(m.meta.man, m.meta.up), woman: new Body(m.meta.woman, m.meta.up) };
    this.poses = { man: new Pose(this.bodies.man), woman: new Pose(this.bodies.woman) };
    this.data = new Float32Array(WIDTH * ROWS * 4);
    this.tex = new THREE.DataTexture(this.data, WIDTH, ROWS, THREE.RGBAFormat, THREE.FloatType);
    this.tex.minFilter = this.tex.magFilter = THREE.NearestFilter;
    this.tex.generateMipmaps = false;
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...shared, tBones: { value: this.tex }, tPeople: { value: map } },
      vertexShader: peopleVS,
      fragmentShader: peopleFS,
      side: THREE.DoubleSide,
    });
    this.sets = {};
    for (const who of ['man', 'woman'])
      this.sets[who] = ['', '_lod', '_far'].map((k, at, all) => {
        const row = new THREE.InstancedBufferAttribute(new Float32Array(ROWS), 1).setUsage(THREE.DynamicDrawUsage),
          body = like => {
            const i = new THREE.InstancedBufferGeometry();
            for (const a in like.attributes) i.setAttribute(a, like.attributes[a]);
            i.setIndex(like.index);
            i.setAttribute('row', row);
            i.instanceCount = 0;
            return i;
          },
          full = body(m[who + k]),
          o = new THREE.Mesh(full, mat);
        o.frustumCulled = false;
        o.renderOrder = 3;
        scene.add(o);
        // те же люди попроще: для зеркал и отражения в дороге
        return { o, full, plain: body(m[who + all[Math.min(at + 1, 2)]]), row, n: 0 };
      });
    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.at = new THREE.InstancedBufferAttribute(new Float32Array(ROWS * 4), 4).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('at', this.at);
    this.feet = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: shared,
        vertexShader: footVS,
        fragmentShader: footFS,
        ...KEEP_ALPHA,
      }),
    );
    this.feet.frustumCulled = false;
    this.feet.renderOrder = 12;
    this.feet.layers.set(1);
    scene.add(this.feet);
    this.n = this.steps = 0;
  }
  /** Вид для зеркала или отражения: люди там мелкие и размытые, хватает модели проще */
  plain(on) {
    for (const k in this.sets) for (const s of this.sets[k]) s.o.geometry = on ? s.plain : s.full;
  }
  begin() {
    this.n = this.steps = 0;
    for (const k in this.sets) for (const s of this.sets[k]) s.n = 0;
  }
  /** Чья это фигура: свободная поза, которую можно крутить до следующего вызова put */
  pose(who) {
    return who.woman ? this.poses.woman : this.poses.man;
  }
  /** Поставить человека: who — внешность, m — где он в d метрах от машины (x, y и поворот), dist — сколько до камеры,
   *  shade — стоит ли он на земле и насколько темна тень у ног */
  put(who, pose, m, d, dist, shade = 0) {
    if (this.n >= ROWS) return;
    const r = this.n++,
      D = this.data,
      s = this.sets[who.woman ? 'woman' : 'man'][dist * Q.lod < NEAR ? 0 : dist * Q.lod < FAR ? 1 : 2];
    let o = r * WIDTH * 4;
    pose.write(D, o, m, who.k);
    o += BONES * 8;
    D[o] = d;
    D[o + 1] = who.k;
    D[o + 2] = who.kit;
    D[o + 3] = who.face;
    D[o + 4] = who.top[0];
    D[o + 5] = who.top[1];
    D[o + 6] = who.top[2];
    D[o + 7] = who.dim;
    D[o + 8] = who.low[0];
    D[o + 9] = who.low[1];
    D[o + 10] = who.low[2];
    D[o + 11] = who.v;
    D[o + 12] = who.hair[0];
    D[o + 13] = who.hair[1];
    D[o + 14] = who.hair[2];
    D[o + 15] = who.skin;
    D[o + 16] = who.cap[0];
    D[o + 17] = who.cap[1];
    D[o + 18] = who.cap[2];
    D[o + 19] = who.phone;
    s.row.array[s.n++] = r;
    if (shade) this.at.array.set([m.elements[12], m.elements[13], d, shade * 0.72], this.steps++ * 4);
  }
  end() {
    if (this.n) this.tex.needsUpdate = true;
    this.feet.geometry.instanceCount = this.steps;
    this.feet.visible = this.steps > 0;
    if (this.steps) this.at.needsUpdate = true;
    for (const k in this.sets)
      for (const s of this.sets[k]) {
        s.full.instanceCount = s.plain.instanceCount = s.n;
        s.o.visible = s.n > 0;
        if (s.n) s.row.needsUpdate = true;
      }
  }
}
