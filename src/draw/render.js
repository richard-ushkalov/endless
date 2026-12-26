// Конвейер кадра: зеркала → отражение → улица → свет в дымке → смаз → салон → bloom → оптика → экспозиция → «камера».
// Здесь только порядок и цели рендера, сами проходы лежат в post/.
import * as THREE from 'three';
import { HEAD, rt } from './post/pass.js';
import { LIGHTS, haloPass } from './post/halo.js';
import { Motion, TILE } from './post/motion.js';
import { Inner } from './post/inner.js';
import { downPass, streakPass, upPass } from './post/bloom.js';
import { opticsPass } from './post/optics.js';
import { smearPass } from './post/smear.js';
import { GRID, expoPass, meterPass } from './post/expo.js';
import { filmPass } from './post/film.js';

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
    this.cam = new THREE.PerspectiveCamera(71.5, 16 / 9, 0.06, 1400);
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
    this.mir = rt(440, 124, { depthBuffer: true, samples: 4 });
    this.mL = rt(208, 140, { depthBuffer: true });
    this.mR = rt(208, 140, { depthBuffer: true });
    this.ex = [
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
      rt(1, 1, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }),
    ];
    this.met = rt(...GRID, { mips: true });
    const N = kit.shared.tNoise.value;
    this.halo = haloPass(N);
    this.motion = new Motion();
    this.inner = new Inner(N);
    this.shutter = 1 / 60; // сколько секунд открыт затвор: ночью дешёвая камера держит его, пока идёт кадр
    this.down = downPass();
    this.up = upPass();
    this.strk = streakPass();
    this.opt = opticsPass();
    this.smear = smearPass();
    this.meter = meterPass();
    this.expo = expoPass();
    this.fin = filmPass(N);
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
    this.key = [0.055, 0.05]; // какой яркости держать дорогу: из салона и снаружи
    this.lights = [];
    this.w = 0;
    this._v = new THREE.Vector3();
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    kit.world.road.uProjK.value.set(1, 1);
    renderer.info.autoReset = false;
  }
  size(w, h, scale) {
    // w,h — размер canvas в пикселях, scale — качество сцены
    const W = Math.round((w * scale) / 2) * 2,
      Hh = Math.round((h * scale) / 2) * 2;
    if (W === this.w && Hh === this.h && w === this.ow && h === this.oh) return;
    for (const k of ['out', 'refl', 'rv0', 'rv1', 'hal', 'scn', 'cab', 'glo', 'sme', 'vel', 'row', 'cel', 'ngb', 'cbl'])
      this[k]?.dispose();
    this.out?.depthTexture?.dispose();
    for (const b of this.blm || []) b.dispose();
    for (const b of this.blu || []) b.dispose();
    this.w = W;
    this.h = Hh;
    this.ow = w;
    this.oh = h;
    this.r.setSize(w, h, false);
    this.out = rt(W, Hh, { depthBuffer: true, samples: 4 });
    this.out.depthTexture = new THREE.DepthTexture(W, Hh, THREE.UnsignedIntType);
    this.refl = rt(W * 0.5, Hh * 0.5, { depthBuffer: true, mips: true });
    this.rv0 = rt(W / 4, Hh / 8);
    this.rv1 = rt(W / 4, Hh / 8);
    this.hal = rt(W / 4, Hh / 4);
    this.scn = rt(W, Hh, { mips: true });
    this.cab = rt(W, Hh, { depthBuffer: true, samples: 4 });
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
    this.glo = rt(W / 4, Hh / 4);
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
    this.opt.u.uAsp.value = asp;
    this.smear.u.uAsp.value = asp;
    this.fin.u.uRes.value.set(w, h);
  }
  /** Пикселей в радиане у середины кадра */
  get focal() {
    return (0.5 * (this.h || 810)) / Math.tan((this.cam.fov * Math.PI) / 360);
  }
  pass(p, target) {
    this.r.setRenderTarget(target);
    this.q.material = p.m;
    this.r.render(this.qs, this.qc);
  }
  // прогрев: все шейдеры собираются до первого кадра и в фоне, иначе при первом запуске страница стоит секунд пять
  async warm(step) {
    const r = this.r,
      take = (s, c, t) => {
        r.setRenderTarget(t);
        r.compile(s, c);
      };
    take(this.kit.scene, this.cam, this.out);
    take(this.cabScene, this.ccam, this.cab);
    for (const p of [
      this.halo,
      ...this.motion.passes(),
      this.inner.pass,
      this.down,
      this.up,
      this.strk,
      this.opt,
      this.smear,
      this.meter,
      this.expo,
      this.fin,
    ]) {
      this.q.material = p.m;
      take(this.qs, this.qc, this.hal);
    }
    r.setRenderTarget(null);
    const P = r.info.programs,
      n = P.length,
      t0 = performance.now();
    for (;;) {
      const k = P.filter(p => p.isReady()).length;
      step(k / n);
      if (k === n || performance.now() - t0 > 2e4) return;
      await new Promise(f => setTimeout(f, 40));
    }
  }
  /** Смаз за выдержку и ореолы поверх: скорость пикселей → самая быстрая рядом → сборка */
  smooth(f, inv, R3) {
    const { vel, row, near, gather } = this.motion,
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
    const g = gather.u;
    g.tCol.value = this.out.texture;
    g.tDepth.value = this.out.depthTexture;
    g.tHalo.value = this.hal.texture;
    g.tVel.value = this.vel.texture;
    g.tMax.value = this.ngb.texture;
    g.uInvP.value.copy(inv);
    g.uFrame.value = this.frame % 64;
    g.uRes.value.set(this.w, this.h);
    this.pass(gather, this.scn);
  }
  view(cam, target, mirror, cheap) {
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
    W.road.uCheap.value = cheap ? 1 : 0;
    W.road.uProjK.value.set(
      0.5 / Math.tan((cam.fov * Math.PI) / 360) / cam.aspect,
      0.5 / Math.tan((cam.fov * Math.PI) / 360),
    );
    {
      const e = cam.matrixWorld.elements,
        k0 = (target.height * 0.5) / Math.tan((cam.fov * Math.PI) / 360),
        main = target === this.out && this.inside;
      for (const v of k.views)
        if (v.mesh.visible) {
          const m = v.mesh.matrixWorld.elements;
          v.detail(k0 / Math.max(1, Math.hypot(m[12] - e[12], m[14] - e[14]) - v.L * 0.4), main);
        }
    }
    this.r.setRenderTarget(target);
    this.r.setClearAlpha(0.5);
    this.r.clear(true, true, false);
    this.r.setClearAlpha(1);
    this.r.render(k.scene, cam);
  }
  /** Боковое зеркало. Пока рисуем его, в самих зеркалах машины картинки нет */
  side(f, hu, left) {
    const c = this.sc,
      ml = hu.tMirL.value,
      mr = hu.tMirR.value;
    hu.tMirL.value = hu.tMirR.value = this.ex[0].texture;
    c.position.set(left ? -0.93 : 0.93, 0.98, -0.52).applyMatrix4(f.car);
    this._m.lookAt(
      this._v.set(0, 0, 0),
      new THREE.Vector3(left ? -0.22 : 0.24, -0.05, 1).transformDirection(f.car),
      new THREE.Vector3(0, 1, 0).transformDirection(f.car),
    );
    c.quaternion.setFromRotationMatrix(this._m);
    this.view(c, left ? this.mL : this.mR, 1, true);
    hu.tMirL.value = ml;
    hu.tMirR.value = mr;
  }
  // f: { eye:Vector3, quat, fov, near, car:Matrix4 (кузов), cabin:bool, vel:Vector3, omega:Vector3, tau, dt, time, hero:CarView, hideMain, hideMir }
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
    for (const v of k.views) if (v.metal) r.initTexture(v.metal.tex);
    const F = this.frame;
    W.road.tRefl.value = null;
    // чем дальше ближняя граница, тем точнее глубина вдали: щит в полукилометре не мерцает своей обратной стороной
    for (const c of [this.cam, this.rcam, this.ccam]) {
      const near = c === this.ccam ? c.near : f.near;
      if (c.fov !== f.fov || c.near !== near) {
        c.fov = f.fov;
        c.near = near;
        c.updateProjectionMatrix();
      }
      c.position.copy(f.eye);
      c.quaternion.copy(f.quat);
    }
    W.road.tRefl.value = this.refl.texture;
    const hu = f.hero.u;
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
      if (F & 1 || f.cut) this.view(m, this.mir, 1, true);
      // боковые по очереди, а когда сзади мигает патруль — оба сразу: иначе вспышки в них запаздывают
      if (!(F & 1) || f.cut) for (const left of f.quick || f.cut ? [true, false] : [!!(F & 2)]) this.side(f, hu, left);
    }
    W.road.tRefl.value = this.ex[0].texture;
    hu.uHide.value = f.hideMain;
    f.cabin ? this.rcam.layers.disable(3) : this.rcam.layers.enable(3);
    f.cabin ? this.cam.layers.enable(4) : this.cam.layers.disable(4);
    this.view(this.rcam, this.refl, -1, false);
    {
      const u = this.strk.u;
      u.t.value = this.refl.texture;
      u.uLod.value = 1;
      u.px.value.set(0, 0.0085);
      this.pass(this.strk, this.rv0);
      u.t.value = this.rv0.texture;
      u.uLod.value = 0;
      u.px.value.set(0, 0.017);
      this.pass(this.strk, this.rv1);
    }
    W.road.tRefl.value = this.refl.texture;
    W.road.tReflV.value = this.rv1.texture;
    this.view(this.cam, this.out, 1, false);
    const inv = this.cam.projectionMatrixInverse,
      R3 = this.halo.u.uCamR.value.setFromMatrix4(this.cam.matrixWorld);
    {
      const u = this.halo.u;
      u.tDepth.value = this.out.depthTexture;
      u.uInvP.value.copy(inv);
      u.uCam.value.copy(this.cam.position);
      u.uSig.value = f.sigma;
      u.uBm.value.copy(k.shared.uBeam.value);
      u.uBi.value.copy(k.shared.uBeamI.value);
      const air = k.shared.uAir.value,
        at = k.shared.uTime.value;
      u.uDrift.value.set(air.x * at * 0.6, 0, -k.shared.uS.value - air.y * at * 0.4);
      let n = 0;
      for (const l of this.lights) {
        if (n >= LIGHTS) break;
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
      k.cockpit.water.draw(r);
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
      m.uKey.value = e.uKey.value = f.cabin ? this.key[0] : this.key[1];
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
    }
    const u = this.fin.u;
    u.t.value = src.texture;
    u.tB.value = this.blu[0].texture;
    u.tL1.value = B[0].texture;
    u.tL2.value = B[1].texture;
    u.tW.value = this.blu[3].texture;
    u.tOpt.value = this.glo.texture;
    u.tExp.value = this.ex[0].texture;
    u.uTime.value = f.time % 1000;
    u.uFrame.value = F;
    this.pass(this.fin, null);
  }
}
