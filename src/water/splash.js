// Вода из-под колёс каплями: каждая летит сама — тяжесть, сопротивление воздуха по её размеру — и падает обратно на дорогу.
// Шина выдавливает лужу вбок листом, протектор уносит часть воды и бросает её назад. Лист сначала цельный, через одну-две
// десятых секунды он рвётся на капли. Сколько воды стояло перед колесом, столько и вылетит: над глубокой лужей лист густой,
// на мокром асфальте от него остаётся пара капель. Встретив свою машину, капля остаётся на ней (contact.js).
import * as THREE from 'three';
import { LIGHT, VERT } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/car/index.js';
import { LENS } from './rain.js';
import { Q } from '../draw/quality.js';
import { noise1, sat } from '../rng.js';

/** Сколько метров глубины добавит луже литр, упавший одной каплей: он расплывается по пятну в 0,032 м² */
export const LITRE = 0.001 / 0.032;

const MANY = 14000, // капель разом
  PER = 700, // нарисованных капель на литр
  CAP = 26000, // и не больше стольких в секунду от одного колеса
  EXPO = 1 / 70, // за сколько секунд капля рисует свой след
  TEAR = 0.17, // секунд лист летит целым
  FILM = 0.017, // полширины струйки в листе, м: соседние перекрываются и сливаются в плёнку
  N = 10,
  R = Math.random;

const VS =
  VERT +
  LIGHT +
  LENS +
  /* glsl */ `
in vec4 iR; // место: x, y, −метры от машины; радиус
in vec4 iU; // путь за выдержку; сколько капель слилось в одну
out vec2 vQ;
out vec3 vC;
out float vK;
void main(){
  vQ=position.xy;
  vec3 p=iR.xyz,q=place(p),b=place(p-iU.xyz);
  vec4 ca=screen(q),cb=screen(b),c;
  vec2 d=(ca.xy/max(ca.w,.05)-cb.xy/max(cb.w,.05))*uRes;
  float L=length(d);
  d=L>1e-3?d/L:vec2(0.,1.);
  c=mix(cb,ca,position.y*.5+.5);
  float w0=iR.w*uRes.y*projectionMatrix[1][1]*.5/max(c.w,.3),w=max(w0,.7),far=length(q-uCam);
  c.xy+=(vec2(-d.y,d.x)*position.x*w+d*position.y*w)/uRes*2.*c.w;
  vK=min(1.,w0/.7)*min(1.,14./max(L,1.)+.18)*iU.w*smoothstep(.3,1.1,far);
  if(ca.w<.25||cb.w<.25||vK<.003){
    gl_Position=vec4(2.,2.,2.,0.);
    return;
  }
  gl_Position=c;
  vC=lens(p,q,(uCam-q)/max(far,.1))*.62+vec3(.004);
}`;
const FS = /* glsl */ `precision highp float;
layout(location=0) out vec4 outC;
in vec2 vQ;
in vec3 vC;
in float vK;
void main(){
  float a=(1.-vQ.x*vQ.x)*smoothstep(1.,.45,abs(vQ.y))*vK;
  outC=vec4(clamp(vC*a,0.,80.),1.-min(a*.32,.9)); // вода не только блестит, но и заслоняет
}`;

export class Splash {
  constructor(scene, shared) {
    this.n = 0;
    // x, y, s; скорость вправо, вверх, вперёд; радиус; сколько воды несёт; яркость; сколько ещё лететь плёнкой
    this.p = new Float32Array(MANY * N);
    const g = new THREE.InstancedBufferGeometry(),
      attr = name => {
        const a = new THREE.InstancedBufferAttribute(new Float32Array(MANY * 4), 4).setUsage(THREE.DynamicDrawUsage);
        g.setAttribute(name, a);
        return a;
      };
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    this.a = attr('iR');
    this.b = attr('iU');
    this.mesh = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { ...shared },
        vertexShader: VS,
        fragmentShader: FS,
        ...KEEP_ALPHA,
        side: THREE.DoubleSide,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 85;
    this.mesh.layers.set(1);
    scene.add(this.mesh);
  }
  reset() {
    this.n = 0;
  }
  /** Ось дороги сместилась на dx */
  slide(dx) {
    for (let i = 0; i < this.n; i++) this.p[i * N] += dx;
  }
  /** Дорога другая: место и скорость капель записаны теперь в её осях */
  turn(M) {
    for (let i = 0; i < this.n * N; i += N) {
      const p = this.p,
        vx = p[i + 3],
        vs = p[i + 5];
      [p[i], p[i + 2]] = M.at(p[i], p[i + 2]);
      p[i + 1] += M.up;
      p[i + 3] = vx * M.cos + vs * M.sin;
      p[i + 5] = vs * M.cos - vx * M.sin;
    }
  }
  put(x, y, s, vx, vy, vs, r, vol, t, film) {
    if (this.n >= MANY * Q.rain) return;
    const i = this.n++ * N,
      p = this.p;
    p[i] = x + vx * t;
    p[i + 1] = Math.max(0.01, y + vy * t);
    p[i + 2] = s + vs * t;
    p[i + 3] = vx;
    p[i + 4] = vy;
    p[i + 5] = vs;
    p[i + 6] = r;
    p[i + 7] = vol;
    p[i + 8] = 0.16 + 1.2 * R() ** 4; // свет к нам поворачивает редкая капля: она и блестит, остальные еле видны
    p[i + 9] = film;
  }
  /**
   * Колесо в луже. x, s — пятно контакта, side — наружная сторона, v — скорость (со знаком направления), deep — глубина, м,
   * width — ширина шины, back — заднее: за ним летит шлейф с протектора; dt — длина кадра, thin — доля капель вдали
   */
  wheel(x, s, side, v, deep, width, back, dt, thin = 1) {
    const V = Math.abs(v),
      way = Math.sign(v) || 1,
      litres = deep * width * V * 1000,
      rate = Math.min(CAP, litres * PER) * sat((V - 1) / 5) * thin * Q.rain,
      each = (litres / Math.max(rate, 1)) * LITRE; // метров глубины в клетке расчёта, когда капля упадёт
    for (let k = rate * dt + R(); k >= 1; k--) {
      const t = R() * dt, // сколько назад по времени она вылетела
        at = s - v * t;
      if (back && R() < 0.34) {
        // протектор вынес воду вверх по дуге и отпустил под брызговик
        const a = 0.06 + 0.34 * R() ** 1.4;
        this.put(
          x + (R() - 0.5) * width,
          0.02 + 0.5 * a * a,
          at - way * 0.32 * Math.sin(a),
          (R() - 0.5) * 1.1,
          V * Math.sin(a) * (0.75 + 0.3 * R()),
          v * (1 - Math.cos(a)) * 1.4 + (R() - 0.5),
          0.0005 + 0.0016 * R() ** 2,
          each,
          t,
          0,
        );
        continue;
      }
      // лист: чем выше струя, тем она медленнее вбок. Пальцы и прорехи в листе живут вместе с дорогой, а не дрожат
      const inner = R() < 0.24,
        u = R() ** 1.1,
        finger = 0.62 + 0.75 * sat(0.5 + 0.9 * noise1(at * 7 + u * 1.7, 41) + 0.5 * noise1(at * 23 - u * 3, 42)),
        out = Math.min(9.5, V * (0.16 + 0.3 * (1 - 0.55 * u))) * finger * (inner ? 0.5 : 1),
        up = Math.min(7, 0.4 + V * (0.02 + 0.3 * u)) * finger * (inner ? 0.35 : 1);
      this.put(
        x + (inner ? -side : side) * (width * 0.5 + 0.02 * R()),
        0.01 + 0.03 * R(),
        at + way * (0.16 - 0.24 * R()),
        (inner ? -side : side) * out * (0.94 + 0.12 * R()),
        up * (0.92 + 0.16 * R()),
        v * (0.1 + 0.2 * R()) * finger,
        0.0006 + 0.003 * R() ** 3,
        each,
        t,
        TEAR * (0.5 + 0.8 * R()),
      );
    }
  }
  /**
   * o: zero — метр своей машины, vel — скорость камеры, wind — ветер вправо и назад; land(x, s, вода) — капля упала;
   * car — где своя машина (x, s), hit(откуда, куда, радиус, литры) — осталась ли капля на ней
   */
  update(dt, o) {
    const p = this.p,
      A = this.a.array,
      B = this.b.array;
    let n = this.n;
    if (dt > 0)
      for (let i = 0; i < n;) {
        const k = i * N,
          vx = p[k + 3] - o.wind.x * 0.5,
          vy = p[k + 4],
          vs = p[k + 5] + o.wind.y * 0.5,
          x = p[k],
          y = p[k + 1],
          s = p[k + 2],
          // воздух держит мелкую каплю крепче крупной: 3/8·Cd·ρ/ρводы·v²/r
          f = Math.min(1, (2.3e-4 * Math.hypot(vx, vy, vs) * dt) / p[k + 6]);
        p[k + 3] -= vx * f;
        p[k + 4] -= vy * f + 9.81 * dt;
        p[k + 5] -= vs * f;
        p[k] += p[k + 3] * dt;
        p[k + 1] += p[k + 4] * dt;
        p[k + 2] += p[k + 5] * dt;
        p[k + 9] -= dt;
        const near = o.hit && y < 2 && x - o.car.x < 2.4 && o.car.x - x < 2.4 && s - o.car.s < 3.6 && o.car.s - s < 3.6;
        if (!near || !o.hit(x, y, s, p[k], p[k + 1], p[k + 2], p[k + 6], p[k + 7] / LITRE)) {
          if (p[k + 1] > 0) {
            i++;
            continue;
          }
          o.land(p[k], p[k + 2], p[k + 7]);
        }
        n--;
        p.copyWithin(k, n * N, n * N + N);
      }
    this.n = n;
    for (let i = 0; i < n; i++) {
      const k = i * N,
        j = i * 4,
        film = sat(p[k + 9] / TEAR);
      A[j] = p[k];
      A[j + 1] = p[k + 1];
      A[j + 2] = o.zero - p[k + 2];
      A[j + 3] = p[k + 6] + FILM * film;
      B[j] = (p[k + 3] - o.vel.x) * EXPO;
      B[j + 1] = p[k + 4] * EXPO;
      B[j + 2] = (-p[k + 5] - o.vel.z) * EXPO;
      B[j + 3] = film > 0 ? 0.045 + 0.06 * film * p[k + 8] : p[k + 8];
    }
    for (const a of [this.a, this.b]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, n * 4);
      a.needsUpdate = true;
    }
    this.mesh.geometry.instanceCount = n;
    this.mesh.visible = n > 0;
  }
}
