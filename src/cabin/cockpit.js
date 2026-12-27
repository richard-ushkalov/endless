// Салон: собирает сетки, стёкла, подушки и руки водителя. Рисуется отдельным проходом поверх улицы.
import * as THREE from 'three';
import { bagGeo, bagMatrix, deflated } from './bag.js';
import { faceTex, Screens } from './dials.js';
import { glFS, glVS } from './glass.js';
import { armVS, BONES, inFS, inVS } from './inside.js';
import { BUTTON, Hands } from '../arms/hands.js';
import { lampsInside, slots } from './windows.js';
import { aimPanes, Live, PANES } from './live.js';
import { atlas, TEXEL, Water, WIPERS } from './water.js';
import { clamp, damp, noise1 } from '../rng.js';

const P = new THREE.Vector3();
const V3 = THREE.Vector3,
  M4 = THREE.Matrix4,
  MASK = 'precision highp float; layout(location=0) out vec4 o; void main(){o=vec4(0.,0.,0.,3.);}',
  DARK = 'precision highp float; layout(location=0) out vec4 o; void main(){o=vec4(.0012,.0012,.0013,1.);}';
const bl = a => new V3(a[0], a[2], -a[1]); // оси Blender -> three
const MB = r =>
  new M4().set(
    r[0][0],
    r[0][1],
    r[0][2],
    r[0][3],
    r[2][0],
    r[2][1],
    r[2][2],
    r[2][3],
    -r[1][0],
    -r[1][1],
    -r[1][2],
    -r[1][3],
    0,
    0,
    0,
    1,
  );

/** Матрица предмета, который смотрит из торпедо на водителя */
function place({ at, n }) {
  const z = new V3(...n).normalize(),
    x = new V3(0, 1, 0).cross(z).normalize();
  return new M4().makeBasis(x, new V3().crossVectors(z, x), z).setPosition(...at);
}
/** Кнопка запуска: металлическое кольцо и чуть утопленная крышка со значком */
function button() {
  const p = [],
    n = [],
    uv = [],
    ids = [],
    I = [],
    N = 40,
    // профиль: радиус, высота, нормаль наружу и вверх, материал
    ring = [
      [0.0182, -0.002, 1, 0, 3],
      [0.0182, 0.0022, 0.8, 0.6, 3],
      [0.017, 0.0034, 0.2, 0.98, 3],
      [0.0158, 0.0032, -0.6, 0.8, 3],
      [0.0152, 0.0006, -1, 0.1, 3],
      [0.0152, 0.0006, 0.2, 0.98, 26],
      [0.0135, 0.0018, 0.1, 0.99, 26],
      [0, 0.0014, 0, 1, 26],
    ];
  for (const [r, h, nr, nz, m] of ring)
    for (let i = 0; i <= N; i++) {
      const a = (i / N) * Math.PI * 2,
        c = Math.cos(a),
        s = Math.sin(a);
      p.push(c * r, s * r, h);
      n.push(c * nr, s * nr, nz);
      uv.push(0.5 + (c * r) / 0.0304, 0.5 + (s * r) / 0.0304);
      ids.push(m, 0, 235, 0);
    }
  for (let k = 0; k < ring.length - 1; k++)
    if (k !== 4)
      for (let i = 0; i < N; i++) {
        const a = k * (N + 1) + i,
          b = a + N + 1;
        I.push(a, a + 1, b, b, a + 1, b + 1);
      }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('ids', new THREE.Uint8BufferAttribute(ids, 4));
  g.setIndex(I);
  return g;
}

/** Днище. Между сиденьем и дверью в модели щель, и без него сквозь неё светит разметка под машиной */
function floor() {
  const g = new THREE.BufferGeometry(),
    [x, y, a, b] = [0.76, 0.2, -0.64, 1.1];
  g.setAttribute('position', new THREE.Float32BufferAttribute([-x, y, a, x, y, a, x, y, b, -x, y, b], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(8, 2));
  g.setAttribute('ids', new THREE.Uint8BufferAttribute(16, 4));
  g.setIndex([0, 2, 1, 0, 3, 2]);
  return g;
}

export class Cockpit {
  constructor(models, shared, scene, street) {
    const M = models.cockpit,
      me = M.meta,
      F = v => ({ value: v }),
      v4 = () => F(new THREE.Vector4());
    this.meta = me;
    this.shared = shared;
    this.scene = scene;
    this.car = new M4();
    this.carInv = new M4();
    this.screen = new Screens();
    this.hands = new Hands(models.arm.meta, me);
    this.pend = { a: 0, b: 0, va: 0, vb: 0, tw: 0.4, wt: 0, r: 0 };
    this.wipe = 0;
    this.water = new Water(shared.tNoise.value);
    this.u = {
      uCar: F(this.car),
      uCarInv: F(this.carInv),
      uSt: F(0),
      uWc: F(bl(me.wheel_c)),
      uWa: F(bl(me.wheel_ax)),
      uRim: F(me.wheel_r),
      uLev: F(new M4()),
      uBoot: F(new THREE.Vector2(0.537, 0.64)),
      uHb: F(0),
      uHbAt: F(bl(me.hbrake)),
      uClInv: F(MB(me.cluster).invert()),
      uObj: F(new M4()),
      uObjN: F(new V3(1, 1, 1)),
      uIsObj: F(0),
      uCapA: F(this.hands.capA),
      uCapB: F(this.hands.capB),
      tScene: F(null),
      tMirror: F(null),
      tFace: F(faceTex()),
      tLcd: F(this.screen.tLcd),
      tRadio: F(this.screen.tRad),
      uGauge: v4(),
      uClock: v4(),
      uFold: F(0),
      uChalf: F(new THREE.Vector2(...me.chalf)),
      uGx: F(me.gx),
      uGlow: F(1),
      uHi: F(0),
      uDead: F(0),
      uTunE: F(0),
      uLampA: v4(),
      uLampB: v4(),
    };
    this.live = new Live();
    Object.assign(this.u, { uLs: F(slots()), uLn: F(0), uUpC: F(new V3(0, 1, 0)) });
    Object.assign(this.u, {
      uLiveN: F(0),
      uLive: F(this.live.at),
      uLiveC: F(this.live.color),
      uPane: F(PANES.map(() => new THREE.Vector2(0.5, 0.5))),
      uCabinAmbient: F(1),
      uDome: F(new V3()), // плафон у зеркала
      uStart: F(new V3()), // подсветка кнопки запуска
      uShiver: F(new THREE.Vector2()),
      uDial: F(0.12),
      uLensK: F(new THREE.Vector2(0.4, 0.8)),
    });
    this.g = {
      uRain: F(1),
      uWipeT: F(0),
      uWipeP: F(1.25),
      uIdle: F(0),
      tWater: F(null),
      tTop: F(null),
      tSmear: F(null),
      uAtlas: F([0, 1, 2].map(atlas)),
      uTexel: F(TEXEL),
      uCrack: F([0, 1, 2].map(() => new THREE.Vector4())),
      uGlowG: F(new V3(0.4, 0.9, 0.9)),
      uGone: F(new THREE.Vector2()),
    };
    this.g.tWater.value = this.water.map.texture;
    this.g.tTop.value = this.water.top.texture;
    const uni = { ...shared, ...this.u },
      mat = (u, vertexShader = inVS, fragmentShader = inFS) =>
        new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          side: THREE.DoubleSide,
          uniforms: { ...uni, ...u },
          vertexShader,
          fragmentShader,
        });
    const add = (g, m, order) => {
      const x = new THREE.Mesh(g, m);
      x.frustumCulled = false;
      x.renderOrder = order;
      scene.add(x);
      return x;
    };
    this.inner = add(M.geo, mat({}), 1);
    add(floor(), mat({}, inVS, DARK), 1);
    this.obj = F(new M4());
    this.piece = add(M.piece, mat({ uObj: this.obj, uIsObj: F(1) }), 1);
    add(button(), mat({ uObj: F(place(BUTTON)), uIsObj: F(1) }), 1);
    this.on = 1;
    this.bags = [0, 1].map(i => {
      const o = F(new M4()),
        s = F(new V3(1, 1, 1)),
        x = add(bagGeo(17, i, 96, 48), mat({ uObj: o, uObjN: s, uIsObj: F(1) }), 1);
      x.visible = false;
      return { x, o, s };
    });
    this.arms = this.hands.arms.map(a =>
      add(models.arm.geo, mat({ uBone: F(a.rig.skin), uSide: F(new THREE.Vector2(a.side, this.hands.x0)) }, armVS), 0),
    );
    this.glass = [
      ['glass_ws', 0],
      ['glass_gl', 1],
      ['glass_gr', 1],
      ['glass_gb', 2],
    ].map(([n, k]) => add(M[n], mat({ ...this.g, uKind: F(k) }, glVS, glFS), 5));
    // маска салона в проходе улицы: пиксели под торпедо не считаем
    this.mask = new THREE.Mesh(M.mask, mat({}, inVS, MASK));
    this.mask.frustumCulled = false;
    this.mask.renderOrder = -100;
    this.mask.layers.set(4);
    street.add(this.mask);
  }
  screens(o) {
    this.screen.show(o);
  }

  /** Где на экране оси щёток: вокруг них веером расходятся полосы света на стекле */
  pivots(cam, a, b) {
    [a, b].forEach((o, i) => {
      const w = WIPERS[i];
      P.set(w.x, 0.972 + 0.533 * w.y, -0.91 + 0.89 * w.y).applyMatrix4(this.car);
      P.project(cam);
      o.set(0.5 + 0.5 * P.x, 0.5 + 0.5 * P.y);
    });
  }
  /** Перед отрисовкой: где на экране участки стёкол, через которые светит улица */
  aim(cam) {
    aimPanes(cam, this.car, this.u.uPane.value);
    const f = 0.5 / Math.tan((cam.fov * Math.PI) / 360);
    this.u.uLensK.value.set(f / cam.aspect, f);
  }
  /** o: car, wreck, head, rpm, kmh, rain, v, bag, lampA, lampB, jolt; on, sweep, push, dome — питание, проверка стрелок, рука на кнопке, плафон */
  update(dt, o) {
    const u = this.u,
      g = this.g,
      sh = this.shared,
      c = o.car,
      d = c.driver,
      ease = k => Math.min(1, dt * k);
    this.carInv.copy(this.car).invert();
    u.uLn.value =
      o.lampA.z > 0.01
        ? lampsInside(this.carInv, sh.uS.value, sh.uOver.value, sh.uFork.value, sh.uDeck.value, u.uLs.value)
        : 0;
    u.uUpC.value.set(0, 1, 0).transformDirection(this.carInv);
    u.uLiveN.value = this.live.n;
    this.hands.step(dt, {
      wheel: d.wheel,
      hand: d.hand,
      lever: d.lever,
      hb: o.wreck ? 0 : d.handbrake,
      push: o.push,
      head: o.head,
      wreck: o.wreck,
      bag: o.bag,
      jolt: o.jolt,
    });
    u.uSt.value = -d.wheel;
    u.uLev.value.copy(this.hands.leverCar);
    u.uHb.value = this.hands.hb * 0.42;
    const run = o.sweep || 0; // при включении стрелки пробегают шкалу до конца и обратно
    u.uGauge.value.set(Math.max(o.kmh / 260, run), Math.max(o.rpm / 8000, run), 0, 0);
    this.on = damp(this.on, o.on ?? 1, 14, dt);
    u.uDome.value.set(1, 0.7, 0.42).multiplyScalar(0.42 * (o.dome || 0));
    // машина открыта, мотор молчит: кнопка дышит и зовёт
    const call = o.on ? 0.16 : 0.75 + 0.45 * Math.sin(sh.uTime.value * 4.2);
    u.uStart.value.set(1, 0.16, 0.06).multiplyScalar(call);
    {
      const t = new Date(),
        s = t.getSeconds(),
        m = t.getMinutes() + s / 60,
        h = (t.getHours() % 12) + m / 60;
      u.uClock.value.set(h / 12, m / 60, s / 60, 0).multiplyScalar(2 * Math.PI);
    }
    u.uLampA.value.copy(o.lampA);
    u.uLampB.value.copy(o.lampB);
    u.uTunE.value = o.lampA.w;
    this.glow = (this.glow ?? 1) + (0.24 + 0.76 * Math.min(1, o.lampA.z + o.lampA.w) - (this.glow ?? 1)) * ease(1.5);
    u.uGlow.value = this.glow * this.on;
    g.uRain.value += (o.rain - g.uRain.value) * ease(1.2);
    g.uWipeP.value += ((o.rain > 1.05 ? 0.78 : o.rain < 0.45 ? 1.7 : 1.25) - g.uWipeP.value) * ease(1.5);
    const w = this.water;
    w.step(dt, {
      dead: o.on === 0,
      rain: o.rain,
      v: o.v,
      ax: o.wreck ? 0 : c.ax,
      ay: o.wreck ? 0 : c.ay,
      period: g.uWipeP.value,
    });
    this.wipe = g.uWipeT.value = w.phase;
    g.uIdle.value = w.quiet;
    {
      // зеркало держится на одной ножке: на холостых и на неровностях картинка в нём мелко дрожит
      const t = sh.uTime.value,
        k = 0.0007 * o.head.hum + 0.00022 * Math.abs(o.head.jit);
      u.uShiver.value.set(k * 0.6 * noise1(t * 31, 71), k * 3 * noise1(t * 27, 72));
      sh.uShiver.value.copy(u.uShiver.value).multiplyScalar(1.6);
    }
    u.uFold.value = deflated(o.bag);
    this.bags.forEach((b, i) => {
      b.x.visible = o.bag >= 0;
      if (o.bag >= 0) bagMatrix(i, o.bag, b.o.value, b.s.value);
    });
    this.swing(dt, o.wreck ? 0 : c.ax, o.wreck ? 0 : c.ay, o.wreck ? 0 : c.r || 0);
  }
  /** Шашка на нитке под зеркалом: маятник от ускорений кузова. Вокруг нитки её крутит то же, что качает */
  swing(dt, ax, ay, r) {
    const p = this.pend,
      k = 9.8 / 0.125;
    p.va += (-Math.sin(p.a) * k - (ay / 0.125) * Math.cos(p.a) - p.va * 1.1) * dt;
    p.a = clamp(p.a + p.va * dt, -1.2, 1.2);
    p.vb += (-Math.sin(p.b) * k + (ax / 0.125) * Math.cos(p.b) - p.vb * 1.1) * dt;
    p.b = clamp(p.b + p.vb * dt, -0.9, 0.9);
    // машина повернула, а шашка по инерции осталась как была; круговое качание её раскручивает, нитка возвращает
    if (dt > 0) p.wt -= clamp(r - p.r, -0.6, 0.6) * 0.8;
    p.r = r;
    p.wt += (-(p.tw - 0.4) * 1.9 - p.wt * 0.22 + (p.a * p.vb - p.b * p.va) * 9 + (ax * 0.7 + ay) * 0.05) * dt;
    p.wt = clamp(p.wt, -9, 9);
    p.tw += p.wt * dt;
    this.obj.value
      .makeTranslation(0, 1.205, -0.325)
      .multiply(new M4().makeRotationZ(p.a))
      .multiply(new M4().makeRotationX(p.b))
      .multiply(new M4().makeTranslation(0, -0.105, 0))
      .multiply(new M4().makeRotationY(p.tw));
  }
}
