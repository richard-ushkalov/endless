// Конвейер кадра: зеркала → отражение → улица → свет в дымке → смаз → салон → bloom → оптика → экспозиция → увеличение
// → «камера». Всё до увеличения считается в разрешении сцены (W, H), после — в разрешении экрана (ow, oh).
// Здесь только порядок и цели рендера, сами проходы лежат в post/.
import * as THREE from 'three';
import { HEAD, rt } from './post/pass.js';
import { LIGHTS, haloPass } from './post/halo.js';
import { Motion, TILE } from './post/motion.js';
import { Inner } from './post/inner.js';
import { downPass, upPass } from './post/bloom.js';
import { LEVELS, farPass, glossPass, thinPass } from './post/gloss.js';
import { opticsPass } from './post/optics.js';
import { Streaks } from './post/streak.js';
import { smearPass } from './post/smear.js';
import { GRID, expoPass, meterPass } from './post/expo.js';
import { filmPass } from './post/film.js';
import { easuPass } from './post/fsr.js';
import { Q, fresh } from './quality.js';

const FAR = 1400; // м: дальше ночью ничего не видно

export class Pipeline {
  constructor(renderer, kit) {
    this.r = renderer;
    this.kit = kit;
    renderer.autoClear = false;
    this.qs = new THREE.Scene();
    this.qc = new THREE.Camera();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
    this.q = new THREE.Mesh(g, null);
    this.q.frustumCulled = false;
    this.qs.add(this.q);
    this.cam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.06, FAR);
    this.cam.layers.enable(1);
    this.cam.layers.enable(3);
    this.rcam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.06, 900);
    this.rcam.layers.set(0);
    this.mc = new THREE.PerspectiveCamera(20, 400 / 112, 0.1, 400);
    this.mc.layers.enable(1);
    this.mc.layers.enable(5);
    this.sc = new THREE.PerspectiveCamera(26, 1.5, 0.1, 400);
    this.sc.layers.enable(1);
    this.sc.layers.enable(3);
    this.sc.layers.enable(5);
    this.ccam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.02, 12);
    this.cube = new THREE.WebGLCubeRenderTarget(256, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearMipmapLinearFilter,
      magFilter: THREE.LinearFilter,
      generateMipmaps: true,
      depthBuffer: true,
    });
    this.cubeCam = new THREE.CubeCamera(0.3, 900, this.cube);
    this.cubeCam.coordinateSystem = renderer.coordinateSystem;
    this.cubeCam.updateCoordinateSystem();
    for (const c of this.cubeCam.children) {
      c.layers.set(0);
      c.layers.enable(1);
    }
    this.turn = 0; // чья очередь: пять граней по кругу, нижнюю заменяет формула
    // сглаживать HDR умеет не всякая видеокарта: спрашиваем про сам формат, а не про общий предел
    const gl = renderer.getContext();
    this.most = Math.max(0, ...(gl.getInternalformatParameter(gl.RENDERBUFFER, gl.RGBA16F, gl.SAMPLES) ?? []));
    this.ex = [
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
    ];
    this.met = rt(...GRID, { mips: true });
    const N = kit.shared.tNoise.value;
    this.halo = haloPass(kit.shared);
    this.motion = new Motion();
    this.inner = new Inner(N);
    this.shutter = 1 / 60; // сколько секунд открыт затвор: ночью дешёвая камера держит его, пока идёт кадр
    this.down = downPass();
    this.up = upPass();
    this.gloss = { far: farPass(), thin: thinPass(), sum: glossPass(kit.shared) };
    this.opt = opticsPass();
    this.streaks = new Streaks();
    this.smear = smearPass();
    this.meter = meterPass();
    this.expo = expoPass();
    this.fin = filmPass(N);
    this.easu = easuPass(this.fin.u);
    this.fsr = true; // увеличивать кадр FSR, а не растягивать
    this.bg = new THREE.Mesh(
      g,
      new THREE.ShaderMaterial({
        glslVersion: THREE.GLSL3,
        uniforms: { t: { value: null } },
        vertexShader: 'out vec2 vQ; void main(){vQ=position.xy*.5+.5;gl_Position=vec4(position.xy,.9999,1.);}',
        fragmentShader: HEAD + 'uniform sampler2D t; void main(){o=vec4(textureLod(t,vQ,0.).rgb,0.);}',
        depthTest: false,
        depthWrite: false,
      }),
    );
    this.bg.frustumCulled = false;
    this.bg.renderOrder = -10;
    this.cabScene = new THREE.Scene();
    this.cabScene.add(this.bg);
    this.frame = 0;
    this.key = [0.0145, 0.013]; // какой яркости держать дорогу: из салона и снаружи. Сверено с ночными фотографиями
    this.light = 1; // настройка «яркость»
    this.lights = [];
    this.w = 0;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    kit.world.road.uProjK.value.set(1, 1);
    renderer.info.autoReset = false;
    this.level();
  }
  /** Уровень качества сменился: зеркала пересоздаём сразу, остальное — при следующем size() */
  level() {
    const m = Q.mirror;
    this.samples = Math.min(Q.msaa, this.most);
    for (const k of ['mir', 'mL', 'mR']) this[k]?.dispose();
    this.mir = rt(440 * m, 124 * m, { depthBuffer: true, samples: this.samples });
    this.mL = rt(208 * m, 140 * m, { depthBuffer: true });
    this.mR = rt(208 * m, 140 * m, { depthBuffer: true });
    this.w = 0;
  }
  size(w, h, scale) {
    // w,h — размер canvas в пикселях, scale — качество сцены
    const W = Math.round((w * scale) / 2) * 2,
      Hh = Math.round((h * scale) / 2) * 2;
    if (W === this.w && Hh === this.h && w === this.ow && h === this.oh) return;
    for (const k of [
      'big',
      'out',
      'refl',
      'rfl',
      'hal',
      'scn',
      'raw',
      'cab',
      'glo',
      'sme',
      'vel',
      'row',
      'cel',
      'ngb',
      'cbl',
    ])
      this[k]?.dispose();
    this.out?.depthTexture?.dispose();
    this.refl?.depthTexture?.dispose();
    for (const b of this.blm || []) b.dispose();
    for (const b of this.thin || []) b.dispose();
    for (const b of this.blu || []) b.dispose();
    this.w = W;
    this.h = Hh;
    this.ow = w;
    this.oh = h;
    this.r.setSize(w, h, false);
    // увеличенный кадр сжат в 0…1, десяти бит на цвет ему хватает
    this.big = rt(w, h, { type: 'UNSIGNED_INT_2_10_10_10_REV', internalFormat: 'RGB10_A2' });
    this.easu.u.uSrc.value.set(W, Hh);
    this.out = rt(W, Hh, { depthBuffer: true, samples: this.samples });
    this.out.depthTexture = new THREE.DepthTexture(W, Hh, THREE.UnsignedIntType);
    this.refl = rt(W * Q.refl, Hh * Q.refl, { depthBuffer: true, mips: true });
    this.refl.depthTexture = new THREE.DepthTexture(this.refl.width, this.refl.height, THREE.UnsignedIntType);
    // та же картинка мельче, с расстояниями, и сам блеск, см. post/gloss.js
    this.thin = Array.from({ length: LEVELS }, (_, i) => rt(W / 4, Hh / (4 << i)));
    this.rfl = rt(W / 4, Hh / 4);
    this.hal = rt(W / 4, Hh / 4);
    this.raw = rt(W, Hh);
    this.scn = rt(W, Hh, { mips: true });
    this.cab = rt(W, Hh, { depthBuffer: true, samples: this.samples });
    this.cbl = rt(W, Hh);
    this.blm = [];
    this.blu = [];
    let a = W,
      b = Hh;
    for (let i = 0; i < 6; i++) {
      a = Math.max(2, (a / 2) | 0);
      b = Math.max(2, (b / 2) | 0);
      this.blm.push(rt(a, b));
      if (i < 5) this.blu.push(rt(a, b));
    }
    this.glo = rt(W / 8, Hh / 8);
    this.sme = rt(W / 4, Hh / 4);
    // скорости не смешиваются: соседние пиксели могут принадлежать разным машинам
    const near = { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter },
      tw = Math.ceil(W / 2 / TILE),
      th = Math.ceil(Hh / 2 / TILE);
    this.vel = rt(W / 2, Hh / 2, near);
    this.row = rt(tw, Hh / 2, near);
    this.cel = rt(tw, th, near);
    this.ngb = rt(tw, th, near);
    const asp = w / h;
    for (const c of [this.cam, this.rcam, this.ccam]) {
      c.aspect = asp;
      c.updateProjectionMatrix();
    }
    this.fin.u.uAsp.value = asp;
    this.opt.u.uAsp.value = this.streaks.u.uAsp.value = asp;
    this.smear.u.uAsp.value = asp;
    this.fin.u.uRes.value.set(w, h);
  }
  /** Пикселей в радиане у середины кадра */
  get focal() {
    return (0.5 * (this.h || 810)) / Math.tan((this.cam.fov * Math.PI) / 360);
  }
  pass(p, target, m = p.m) {
    this.r.setRenderTarget(target);
    this.q.material = m;
    this.r.render(this.qs, this.qc);
  }
  /**
   * Прогрев. Всё, чего коснётся игра, готовится до первого кадра, иначе она спотыкается в самом начале: шейдеры
   * собираются сразу все и в фоне, картинки и модели заранее уезжают в видеокарту.
   * shots — кадры, которые вместе проходят через все проходы: вместо рисования движок только собирает их шейдеры
   */
  async warm(shots, step) {
    const r = this.r,
      draw = r.render,
      pics = new Set(),
      note = o => {
        for (const m of [o.material].flat())
          for (const u of Object.values(m?.uniforms ?? {})) if (u.value?.isTexture && u.value.image) pics.add(u.value);
      };
    r.render = (s, c) => {
      r.compile(s, c);
      s.traverse(note);
    };
    try {
      for (const f of shots) f();
    } finally {
      r.render = draw;
    }
    await this.ready(k => step?.(0.7 * k));
    let n = 0;
    for (const t of pics) {
      if (!t.isRenderTargetTexture) r.initTexture(t);
      if (++n % 4) continue;
      step?.(0.7 + (0.2 * n) / pics.size);
      await new Promise(f => setTimeout(f));
    }
    this.touch();
    step?.(1);
  }
  /** Нарисовать каждую сетку по одному разу в угол: модели уезжают в видеокарту, а драйвер узнаёт все сочетания */
  touch() {
    const r = this.r,
      was = [],
      { scene, models, views } = this.kit,
      show = o => {
        if (!o.isMesh) return;
        const g = o.geometry;
        was.push([o, o.visible, o.count, g.instanceCount]);
        o.visible = true;
        if (o.isInstancedMesh) o.count = Math.max(1, o.count);
        if (g.isInstancedBufferGeometry) g.instanceCount = Math.max(1, Math.min(g.instanceCount, 1e5));
      };
    scene.traverse(show);
    this.cabScene.traverse(show);
    r.setRenderTarget(this.out);
    r.setScissorTest(true);
    r.setScissor(0, 0, 2, 2);
    r.render(scene, this.cam);
    const m = views[0].mesh,
      g = m.geometry;
    for (const q of Object.values(models))
      for (const k of ['geo', 'lod', 'far', 'tiny', 'nose', 'torn'])
        if (q[k]?.isBufferGeometry) {
          m.geometry = q[k];
          r.render(m, this.cam);
        }
    m.geometry = g;
    r.setRenderTarget(this.cab);
    r.render(this.cabScene, this.ccam);
    r.setScissorTest(false);
    r.setRenderTarget(null);
    for (const [o, v, c, n] of was) {
      o.visible = v;
      if (o.isInstancedMesh) o.count = c;
      if (o.geometry.isInstancedBufferGeometry) o.geometry.instanceCount = n;
    }
  }
  async ready(step) {
    const P = this.r.info.programs,
      n = P.length,
      t0 = performance.now();
    for (;;) {
      const k = P.filter(p => p.isReady()).length;
      step?.(k / n);
      if (k === n || performance.now() - t0 > 2e4) return;
      await new Promise(f => setTimeout(f, 40));
    }
  }
  /** Сменились числа внутри шейдеров. Новые программы собираются в фоне на копиях материалов, старые рисуют, пока
   *  те не готовы, поэтому кадр не замирает */
  async retune() {
    const next = new Map(),
      look = m => {
        const d = !next.has(m) && fresh(m);
        if (!d) return;
        const u = m.uniforms;
        m.uniforms = {}; // копировать числа и текстуры незачем, они общие
        const q = m.clone();
        q.uniforms = m.uniforms = u;
        q.defines = d;
        next.set(m, q);
      };
    this.kit.scene.traverse(o => o.material && [o.material].flat().forEach(look));
    for (const p of [this.halo, ...this.motion.passes()]) look(p.m);
    if (!next.size) return;
    const r = this.r,
      was = r.getRenderTarget();
    r.setRenderTarget(this.out);
    for (const q of next.values()) {
      this.q.material = q;
      r.compile(this.qs, this.qc);
    }
    r.setRenderTarget(was);
    await this.ready();
    for (const [m, q] of next)
      if (fresh(m)) {
        m.defines = q.defines;
        m.needsUpdate = true;
      }
    // копии держат программы, пока их не взяли сами материалы
    setTimeout(() => next.forEach(q => q.dispose()), 3000);
  }
  /** Смаз за выдержку и ореолы поверх: скорость пикселей → самая быстрая рядом → сборка */
  smooth(f, inv, R3) {
    if (f.tau > 0) this.speeds(f, inv, R3);
    else {
      // смаз выключен или игра на паузе: скорости нулевые, остаётся только добавить свет в дымке
      this.r.setRenderTarget(this.ngb);
      this.r.clear(true, false, false);
    }
    const g = this.motion.gather.u;
    g.tCol.value = this.out.texture;
    g.tDepth.value = this.out.depthTexture;
    g.tHalo.value = this.hal.texture;
    g.tVel.value = this.vel.texture;
    g.tMax.value = this.ngb.texture;
    g.uInvP.value.copy(inv);
    g.uFrame.value = this.frame % 64;
    g.uRes.value.set(this.w, this.h);
    this.pass(this.motion.gather, this.raw);
    this.motion.comb.u.t.value = this.raw.texture;
    this.pass(this.motion.comb, this.scn);
  }
  /** Скорость каждого пикселя за выдержку и самая быстрая рядом с ним */
  speeds(f, inv, R3) {
    const { vel, row, near } = this.motion,
      u = vel.u,
      w = f.omega,
      a = w.length() * f.tau;
    u.tCol.value = this.out.texture;
    u.tDepth.value = this.out.depthTexture;
    u.uInvP.value.copy(inv);
    u.uCamR.value.copy(R3);
    u.uDisp.value.copy(f.vel).multiplyScalar(f.tau);
    u.uTau.value = f.tau;
    u.uCap.value = this.motion.cap * this.h;
    u.uEdge.value = f.edge;
    u.uRes.value.set(this.w, this.h);
    this._q.copy(f.quat);
    if (a > 1e-6) this._q.premultiply(new THREE.Quaternion().setFromAxisAngle(this._v.copy(w).normalize(), -a));
    u.uPrevP.value.makeRotationFromQuaternion(this._q).transpose().premultiply(this.cam.projectionMatrix);
    this.pass(vel, this.vel);
    row.u.t.value = this.vel.texture;
    row.u.uD.value.set(1, 0);
    this.pass(row, this.row);
    row.u.t.value = this.row.texture;
    row.u.uD.value.set(0, 1);
    this.pass(row, this.cel);
    near.u.t.value = this.cel.texture;
    this.pass(near, this.ngb);
  }
  view(cam, target, mirror, cheap, face = 0) {
    // один вид на мир
    const k = this.kit,
      s = k.shared,
      W = k.world;
    cam.updateMatrixWorld();
    s.uCam.value.setFromMatrixPosition(cam.matrixWorld);
    s.uMirror.value = mirror;
    s.uRes.value.set(target.width, target.height);
    W.invP.value.copy(cam.projectionMatrixInverse);
    W.camW.value.copy(cam.matrixWorld);
    s.uCheap.value = cheap || mirror < 0 ? 1 : 0;
    for (const f of k.plain) f(cheap || mirror < 0);
    W.road.uProjK.value.set(
      0.5 / Math.tan((cam.fov * Math.PI) / 360) / cam.aspect,
      0.5 / Math.tan((cam.fov * Math.PI) / 360),
    );
    {
      const e = cam.matrixWorld.elements,
        k0 = (target.height * 0.5) / Math.tan((Math.abs(cam.fov) * Math.PI) / 360),
        main = target === this.out && this.inside;
      for (const v of k.views)
        if (v.mesh.visible) {
          const m = v.mesh.matrixWorld.elements;
          v.detail(k0 / Math.max(1, Math.hypot(m[12] - e[12], m[14] - e[14]) - v.L * 0.4), main, cheap || mirror < 0);
        }
    }
    this.r.setRenderTarget(target, face);
    this.r.setClearAlpha(0.5);
    this.r.clear(true, true, false);
    this.r.setClearAlpha(1);
    this.r.render(k.scene, cam);
  }
  /** Улица «снизу», какой её видно в воде. По ней же отражает свой капот. Сухой дороге она не нужна */
  below(f, hu) {
    const back = hu.uBackN.value,
      wet = this.wet > 0.03 || f.cut,
      see = !f.outside && (wet || Q.hood);
    hu.tBack.value = this.ex[0].texture;
    hu.tBackD.value = null;
    back.set(f.near, this.rcam.far, see ? 1 : 0);
    if (!wet && !see) return;
    this.view(this.rcam, this.refl, -1, false);
    if (see) {
      hu.tBack.value = this.refl.texture;
      hu.tBackD.value = this.refl.depthTexture;
      hu.uBackP.value.multiplyMatrices(this.rcam.projectionMatrix, this.rcam.matrixWorldInverse);
    }
    if (!wet) return;
    const { far, thin, sum } = this.gloss,
      u = sum.u;
    far.u.t.value = this.refl.texture;
    far.u.tD.value = this.refl.depthTexture;
    far.u.uN.value.set(f.near, this.rcam.far);
    this.pass(far, this.thin[0]);
    this.thin.forEach((q, i) => {
      if (i) {
        thin.u.t.value = this.thin[i - 1].texture;
        this.pass(thin, q);
      }
      u['t' + i].value = q.texture;
    });
    u.uInvP.value.copy(this.rcam.projectionMatrixInverse);
    u.uCamR.value.setFromMatrix4(this.rcam.matrixWorld);
    u.uCam.value.setFromMatrixPosition(this.rcam.matrixWorld);
    this.pass(sum, this.rfl);
  }
  /** Снимок улицы вокруг машины: по нему отражают кузова и стёкла. Нужен только на проспекте: на шоссе ряд фонарей
   *  точнее и дешевле даёт формула. Грань за кадр; из салона — через кадр, там своё время берут зеркала */
  around(f) {
    const S = this.kit.shared,
      T = this.kit.track,
      road = this.kit.world.road,
      city = T.val('CITY', T.s);
    S.tCube.value = null; // читать картинку, в которую рисуем, нельзя
    S.uCube.value = 0;
    if (city <= 0) return;
    const q = this.cubeCam,
      refl = road.tRefl.value;
    road.tRefl.value = this.ex[0].texture;
    q.position.set(0, 1, 0).applyMatrix4(f.car);
    q.updateMatrixWorld(true);
    for (let i = f.cut ? 5 : f.cabin ? this.frame % 2 : 1; i > 0; i--) {
      const face = [5, 0, 1, 2, 4][this.turn++ % 5];
      this.view(q.children[face], this.cube, 1, true, face);
    }
    road.tRefl.value = refl;
    S.tCube.value = this.cube.texture;
    S.uCube.value = city;
  }
  /** Боковое зеркало. Пока рисуем его, в самих зеркалах машины картинки нет */
  side(f, hu, left) {
    const c = this.sc;
    hu.tMirL.value = hu.tMirR.value = this.ex[0].texture;
    c.position.set(left ? -0.93 : 0.93, 0.98, -0.52).applyMatrix4(f.car);
    this._m.lookAt(
      this._v.set(0, 0, 0),
      new THREE.Vector3(left ? -0.22 : 0.24, -0.05, 1).transformDirection(f.car),
      new THREE.Vector3(0, 1, 0).transformDirection(f.car),
    );
    c.quaternion.setFromRotationMatrix(this._m);
    this.view(c, left ? this.mL : this.mR, 1, true);
  }
  // f: { eye:Vector3, quat, fov, near, car:Matrix4 (кузов), cabin:bool, outside:bool (смотрим на свою машину со стороны), vel:Vector3, omega:Vector3, tau, dt, time, hero:CarView, hideMain, hideMir }
  render(f) {
    const r = this.r,
      k = this.kit,
      W = k.world;
    this.frame++;
    this.inside = f.cabin;
    r.info.reset();
    // картинки, которые меняются на ходу, грузим до проходов: посреди прохода загрузка рвёт его надвое,
    // а на тайловых видеокартах это лишняя запись и чтение всего кадра
    for (const t of [k.track.tex, k.track.rel, k.shared.tTramp.value, k.crowd.tex]) if (t) r.initTexture(t);
    if (k.side.on) for (const t of [k.side.T.tex, k.side.T.rel]) r.initTexture(t);
    for (const v of k.views) if (v.metal) r.initTexture(v.metal.tex);
    const F = this.frame;
    W.road.tRefl.value = null;
    k.shade.draw(r, k.hero ?? f.hero);
    // чем дальше ближняя граница, тем точнее глубина вдали: щит в полукилометре не мерцает своей обратной стороной
    for (const c of [this.cam, this.rcam, this.ccam]) {
      const near = c === this.ccam ? c.near : f.near,
        far = c === this.cam ? (f.far ?? FAR) : c.far;
      if (c.fov !== f.fov || c.near !== near || c.far !== far) {
        c.fov = f.fov;
        c.far = far;
        c.near = near;
        c.updateProjectionMatrix();
      }
      c.position.copy(f.eye);
      c.quaternion.copy(f.quat);
    }
    W.road.tRefl.value = this.refl.texture;
    const hu = f.hero.u;
    this.around(f);
    if (f.cabin) {
      // зеркала: смотрим назад, при показе переворачиваем
      hu.uHide.value = f.hideMir;
      const m = this.mc;
      m.position.set(0, 1.23, 0.1).applyMatrix4(f.car);
      this._m.lookAt(
        this._v.set(0, 0, 0),
        new THREE.Vector3(0.02, -0.035, 1).transformDirection(f.car),
        new THREE.Vector3(0, 1, 0).transformDirection(f.car),
      );
      m.quaternion.setFromRotationMatrix(this._m);
      W.road.tRefl.value = this.ex[0].texture;
      // по кругу: правое, среднее, левое, среднее. Когда сзади мигает патруль, боковые рисуем оба сразу:
      // иначе вспышки в них запаздывают
      const turn = F % Q.rest ? 'rest' : 'RMLM'[(F / Q.rest) % 4],
        both = f.cut || (f.quick && Q.rest < 2 && turn !== 'M');
      if (turn === 'M' || f.cut) this.view(m, this.mir, 1, true);
      if (turn === 'L' || both) this.side(f, hu, true);
      if (turn === 'R' || both) this.side(f, hu, false);
    }
    hu.tMirL.value = this.mL.texture;
    hu.tMirR.value = this.mR.texture;
    W.road.tRefl.value = this.ex[0].texture;
    hu.uHide.value = f.hideMain;
    // с капота и из салона отражение своей машины в дороге не видно, а капоту оно загородило бы улицу
    f.outside ? this.rcam.layers.enable(3) : this.rcam.layers.disable(3);
    f.cabin ? this.cam.layers.enable(4) : this.cam.layers.disable(4);
    this.below(f, hu);
    W.road.tRefl.value = this.refl.texture;
    W.road.tReflV.value = this.rfl.texture;
    this.view(this.cam, this.out, 1, false);
    const inv = this.cam.projectionMatrixInverse,
      R3 = this.halo.u.uCamR.value.setFromMatrix4(this.cam.matrixWorld);
    {
      const u = this.halo.u;
      u.tDepth.value = this.out.depthTexture;
      u.uInvP.value.copy(inv);
      u.uCam.value.copy(this.cam.position);
      u.uSig.value = f.sigma;
      u.uPix.value = (F * 0.618) % 1;
      const air = k.shared.uAir.value,
        at = k.shared.uTime.value;
      u.uDrift.value.set(air.x * at * 0.6, 0, -k.shared.uS.value - air.y * at * 0.4);
      let n = 0;
      for (const l of this.lights) {
        if (n >= Math.min(LIGHTS, Q.lights)) break;
        u.uL.value[n].set(l.x, l.y, l.z, l.k);
        u.uLc.value[n].set(l.r, l.g, l.b);
        n++;
      }
      u.uN.value = n;
      this.pass(this.halo, this.hal);
    }
    this.smooth(f, inv, R3);
    let src = this.scn;
    if (f.cabin) {
      k.shared.uMirror.value = 1;
      k.shared.uRes.value.set(this.w, this.h);
      const cu = k.cockpit.u;
      cu.tScene.value = this.scn.texture;
      cu.tMirror.value = this.mir.texture;
      this.bg.material.uniforms.t.value = this.scn.texture;
      this.ccam.updateMatrixWorld();
      this.ccam.matrixWorldInverse.copy(this.ccam.matrixWorld).invert();
      k.panes.draw(r, k.beads);
      const m = this.smear.u;
      m.t.value = this.scn.texture;
      k.cockpit.pivots(this.ccam, m.uA.value, m.uB.value);
      this.pass(this.smear, this.sme);
      k.cockpit.g.tSmear.value = this.sme.texture;
      r.setRenderTarget(this.cab);
      r.clear(true, true, false);
      k.cockpit.aim(this.ccam);
      r.render(this.cabScene, this.ccam);
      src = this.cab;
      if (this.inner.aim(this.ccam, k.cockpit, f.tau > 0 ? this.shutter / f.dt : 0, f.cut, this.h)) {
        const i = this.inner.pass.u;
        i.t.value = this.cab.texture;
        i.uFrame.value = F % 64;
        i.uRes.value.set(this.w, this.h);
        this.pass(this.inner.pass, this.cbl);
        src = this.cbl;
      }
    }
    const D = this.down.u,
      U = this.up.u,
      B = this.blm;
    let p = src;
    for (let i = 0; i < 6; i++) {
      D.t.value = p.texture;
      D.px.value.set(1 / p.width, 1 / p.height);
      D.uFirst.value = i ? 0 : 1;
      this.pass(this.down, B[i]);
      p = B[i];
    }
    p = B[5];
    const wt = [0.62, 0.75, 0.9, 1, 1.05];
    for (let i = 4; i >= 0; i--) {
      U.t.value = p.texture;
      U.tB.value = B[i].texture;
      U.px.value.set(1 / p.width, 1 / p.height);
      U.uW.value = wt[i];
      this.pass(this.up, this.blu[i]);
      p = this.blu[i];
    }
    {
      // замер — по улице без салона: приборная панель и блики на ней не должны менять яркость дороги
      const m = this.meter.u,
        e = this.expo.u,
        go = k => (f.cut ? 1 : 1 - Math.exp(-f.dt * k));
      m.t.value = this.scn.texture;
      m.tP.value = this.ex[0].texture;
      m.uCut.value = f.cut ? 1 : 0;
      m.uKey.value = e.uKey.value = (f.cabin ? this.key[0] : this.key[1]) * this.light ** 1.25; // 1/uNight
      this.pass(this.meter, this.met);
      e.t.value = this.met.texture;
      e.tP.value = this.ex[0].texture;
      e.uK.value.set(go(4), go(1.5), go(0.5));
      this.pass(this.expo, this.ex[1]);
      this.ex.reverse();
    }
    {
      const o = this.opt.u;
      o.tM.value = B[2].texture;
      o.tF.value = B[3].texture;
      o.tExp.value = this.ex[0].texture;
      this.pass(this.opt, this.glo);
      const q = this.streaks.u;
      if (q.uGain.value && this.streaks.gather(this.cam, this.lights, k.shared)) {
        q.tB.value = B[2].texture;
        q.tExp.value = this.ex[0].texture;
        r.setRenderTarget(src);
        r.render(this.streaks.scene, this.cam);
      }
    }
    const u = this.fin.u;
    u.uTime.value = f.time % 1000;
    u.uFrame.value = F;
    u.tExp.value = this.ex[0].texture;
    if (this.fsr) {
      this.easu.u.t.value = src.texture;
      this.pass(this.easu, this.big);
      src = this.big;
    }
    u.t.value = src.texture;
    u.tB.value = this.blu[0].texture;
    u.tL1.value = B[0].texture;
    u.tL2.value = B[1].texture;
    u.tL3.value = B[2].texture;
    u.tL4.value = B[3].texture;
    u.tW.value = this.blu[3].texture;
    u.tOpt.value = this.glo.texture;
    this.pass(this.fin, null, this.fsr ? this.fin.fsr : this.fin.m);
    const gl = r.getContext();
    gl.deleteSync(this.sent);
    this.sent = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  }
  /** Закончила ли видеокарта прошлый кадр. Спрашивать в начале следующего */
  get idle() {
    const gl = this.r.getContext();
    return !this.sent || gl.getSyncParameter(this.sent, gl.SYNC_STATUS) === gl.SIGNALED;
  }
}
