// Подача кадра: из состояния игры собираются матрицы, свет, частицы и настройки «камеры на груди».
import { flicker } from '../draw/lamps.js';
import * as THREE from 'three';
import { clamp, damp, sat } from '../rng.js';
import { KIND } from '../road/plan.js';
import { lotNear } from '../road/lot.js';
import { BAG } from '../cabin/bag.js';
import { A0, blade } from '../water/wipers.js';
import { PART } from '../draw/assets.js';
import { aim, CABIN, HOOD, WALK, WITNESS } from './camera.js';
import { tremor } from './gaze.js';
import { lamps, near, glints } from './light.js';
import { leaves } from './leaves.js';
import { spray } from './spray.js';
import { heads } from './heads.js';
import { pools } from './pools.js';
import { flats } from './flats.js';
import { movers } from './motion.js';
import { mutual } from './mutual.js';
import { drivers } from '../people/drivers.js';
import { self } from './walk.js';

const dq = new THREE.Quaternion(),
  iq = new THREE.Quaternion(),
  far = new THREE.Matrix4(),
  at = new THREE.Vector3(),
  INNER = (1 << PART.CABIN) | (1 << PART.ARMS),
  MIRRORS = (1 << PART.MIRL) | (1 << PART.MIRR),
  EDGE = 3.6; // во сколько раз на полном ходу длиннее штрих у самого края кадра
const two = n => String(n).padStart(2, '0');

/** Кадр рисуется по месту между двумя последними тактами физики, см. game/between.js */
export function present(G, dt) {
  G.between.show(G.acc);
  try {
    frame(G, dt);
  } finally {
    G.between.back();
  }
}
function frame(G, dt) {
  const k = G.kit,
    c = G.car,
    tr = G.tr,
    sh = k.shared,
    T = k.track,
    W = k.world,
    P = k.pipe,
    cp = k.cockpit,
    fly = G.fly, // камера летает сама по себе, см. editor/flight.js
    bare = !!fly?.bare, // на дороге никого: ни заезда, ни своей машины
    sc = (G.at = fly ? fly.find(T) : c.s), // метр дороги, вокруг которого собран кадр
    face = fly ? fly.face : G.face,
    ds = G.halt ? (bare ? dt : 0) : (G.dtS ?? dt),
    t = bare ? fly.t : G.t,
    wreck = !!c.wreck,
    vs = c.vS;
  W.ownX = fly ? fly.x : c.x;
  T.face(face);
  T.clearAir = !!fly?.wide;
  T.update(sc);
  sh.uSpan.value.set(-1e6, T.end);
  W.span = T.round(sc);
  k.side.update(W.ownX, sc, face, fly?.wide); // раньше своего мира: на развязке часть дороги рисует он
  sh.uS.value = ((sc % 4096) + 4096) % 4096;
  sh.uTime.value = t % 3600;
  flicker(sh.tLamp.value, sh.uTime.value);
  sh.uTun.value.set(T.tun[0], T.tun[1]);
  const part = T.parting(sc);
  sh.uFork.value.set(part ? part.s - sc : 1e6, part ? 1 : 0, part?.dx ?? 0, part?.turn ?? 0);
  const deck = T.unlit(sc);
  sh.uDeck.value.set(deck ? deck.s0 - sc : 1e6, deck ? deck.s1 - sc : 1e6);
  sh.uXoff.value = T.xoff;
  sh.uFace.value = face;
  sh.uMe.value.set(W.ownX, 0);
  sh.uJoin.value.set(T.join ? T.join.s - sc : 0, T.join ? (T.join.main ? 1 : 2) : 0);
  W.update(T, sc, face);
  gusts(G, sc);
  sh.uWet.value = T.val('WET', sc);
  k.pipe.wet = Math.max(sh.uWet.value, T.val('WET', sc - 40), T.val('WET', sc + 220)); // мокро ли хоть где-то на виду
  k.net.update(T, sc);
  k.tarmac.update(sc, face, G.cut);
  if (lotNear(sc, 200)) k.lot.update(sc, face, G.cut);
  else if (k.lot.done) k.lot.free(); // уехали со старта: его полотно больше не нужно
  const lit = T.lampNear(0),
    tn = T.tunNear(0),
    led = T.ledNear(0),
    fog = T.fogNear(0);
  T.windAt(sc, t, fly ? 0 : vs, G.wind);
  sh.uAir.value.set(G.wind.x, G.wind.z, G.wind.gust, G.rain);
  bridge(G, ds, sc);
  const rain = G.rain * (1 - tn) * (1 - G.und);
  if (!bare) hero(G, sc, t, wreck, ds);
  if (!bare) tr.draw(sc, ds);
  for (const v of k.views) if (v.mesh.visible) T.frame(-v.mesh.matrix.elements[14], v.u.uFr.value);
  if (!bare) G.parts.draw(sc);
  if (ds > 0) G.sc = Math.max(0, G.sc - ds);
  const all = bare ? [] : tr.all.filter(o => o.state !== 'off').sort((p, q) => Math.abs(p.s - sc) - Math.abs(q.s - sc));
  if (bare) W.road.uCarN.value = 0;
  else shadows(G, all, sc);
  pools(G, ds, all, rain, bare);
  k.taxi.draw(all, sc);

  const cut = G.cut;
  cp.car.copy(G.hero.mesh.matrix);
  if (sc !== c.s) cp.car.premultiply(G.hero.u.uFr.value);
  G.hw = wreck ? 0 : sat((c.dmg - 22) / 60) * sat((c.vx - 7) / 24);
  const cam = fly ? fly.aim(G, T) : aim(G, dt, ds, all),
    { mode, cabin } = cam;
  if (bare) torch(G, fly.wide ? 0 : fly.lamp);
  W.woods.look(P.cam);
  W.crop.touch(G);
  if (k.side.on) k.side.W.woods.look(P.cam);
  {
    const l = Math.min(1, lit + tn);
    sh.uFill.value = fly ? 0 : G.dbg ? G.dbg.fill || 0 : mode === WITNESS ? 0.55 + 0.45 * l : 0;
    G.wit = mode === WITNESS ? sat(1 - l * 1.4) : 0;
  } // в темноте место аварии светит фарами остановившийся свидетель
  const om = spin(G, fly ? 0 : ds, cam.still ? 0 : T.curv(sc) * vs);
  G.vel.set(cam.still ? 0 : c.v.x, 0, cam.still ? 0 : c.v.z);
  if (mode === WALK && !G.dbg) G.vel.add(G.walkV);
  const po = lamps(G, ds, rain, all);
  movers(G, all, sc);
  mutual(G, all, heads(G, all));
  k.crowd.begin();
  drivers(G, all, ds, cam);
  if (mode === WALK && !G.dbg) self(G);
  if (!bare) {
    spray(G, ds, all, 1 - tn, 0.5);
    G.tracks.draw(G, ds);
    G.exhaust.draw(G, ds, all, !cabin);
    flats(G, ds, all);
    G.clutter.draw(G, ds);
  }
  G.trample.draw(G, bare ? 0 : ds);
  k.shafts.begin((0.1 + 0.34 * rain + 28 * fog) * (1 - 0.6 * tn), 0.9 * rain * (1 - tn));
  k.shafts.end();
  k.fx.update(ds, sc, G.vel);
  k.contact.update(G, ds, rain, { all: mode !== CABIN && mode !== HOOD, dead: G.start.power === 0, bare });
  k.skin.draw(!G.hideBeads && !bare, cabin);
  leaves(G, ds);
  k.litter.draw(G, ds);
  if (cabin) near(G, all, Math.min(1, lit + tn));
  glints(G, all, po, cabin);

  // салон
  G.lampA.set(0, 0, lit, tn);
  G.lampB.set(led, fog, 0, 0);
  if (!fly)
    cp.update(Math.min(ds, 0.05), {
      car: c,
      wreck,
      head: G.head,
      jolt: G.jolt,
      rpm: wreck ? 0 : c.rpm,
      kmh: Math.abs(vs) * 3.6,
      rain: k.contact.wet,
      wipers: k.wipers,
      bag: G.bag,
      on: G.start.power,
      sweep: G.start.sweep,
      push: G.start.push,
      dome: G.start.dome,
      lampA: G.lampA,
      lampB: G.lampB,
    });
  if (!fly) G.jolt.set(0, 0, 0);
  if (!fly && (G.scrT = (G.scrT || 0) - dt) <= 0) {
    G.scrT = 0.1;
    const d = new Date(),
      g = c.driver.gear;
    cp.screens({
      gear: wreck ? '—' : c.off ? 'N' : g < 0 ? 'R' : g === 0 ? 'N' : String(g),
      km: (Math.max(0, sc) / 1000).toFixed(1).replace('.', ','),
      time: two(d.getHours()) + ':' + two(d.getMinutes()),
      track: `ТРАССА ${G.code}`,
      deg: '+6°',
      vol: G.vol ?? 0,
      hi: G.flashT > 0 || G.far > 0.5,
      check: c.dmg > 40,
    });
  }

  // объектив и сам кадр
  const u = P.fin.u,
    S = G.quake,
    ext = mode === WITNESS;
  G.imp = Math.max(0, G.imp - ds * 1.7);
  u.uShake.value.set(
    clamp(-om.y * 0.01, -0.05, 0.05),
    clamp(om.x * 0.01, -0.04, 0.04),
    Math.min(1, S * 0.5 + G.imp * 0.25),
    0,
  );
  u.uHit.value.set(G.from.x, G.from.y, sat(G.imp * 1.3 - 0.06));
  G.dead = Math.max(0, (G.dead || 0) - dt * 1.6);
  if (ext && G.cut && !G.extOnce) {
    G.dead = 0.55;
    G.extOnce = true;
  }
  u.uDead.value = G.dead;
  u.uFade.value = G.start.shade;
  const gleam = P.gleam ?? 1; // настройка «блики объектива»
  u.uBloom.value = 0.085 * gleam;
  u.uVeil.value = 0.012 * gleam;
  P.opt.u.uOpt.value.set(0.05 * gleam, 0.002 * gleam, 0.004 * gleam, 9);
  P.streaks.u.uGain.value = fly?.wide ? 0 : 0.0026 * gleam;
  u.uLens.value = gleam * (cabin || mode === WALK ? 0.035 : 0.075);
  u.uCA.value = 0.0022 + 0.004 * Math.min(1, S);
  u.uA.value = cam.bend;
  const hid = G.hidden;
  if (!bare) for (const m of G.mods) m.draw?.(G, ds, cam);
  k.crowd.end();
  P.render({
    eye: G.eye,
    quat: G.q,
    fov: cam.fov,
    far: cam.far,
    cabin,
    outside: fly || (G.dbg ? !G.dbg.cabin : mode !== CABIN && mode !== HOOD),
    car: cp.car,
    vel: G.vel,
    omega: om,
    tau: P.shutter * (G.ts || 1) * (ds > 0 ? 1 : 0),
    edge: fly ? 0 : EDGE * sat((Math.abs(vs) - 12) / 34),
    dt: Math.max(dt, 0.001),
    hero: G.hero,
    near: G.view === HOOD ? 0.07 : mode === WALK ? 0.1 : cabin ? 0.16 : 0.22,
    // мотор под закрытым капотом из-за руля не виден: щель у стекла в модели ничем не прикрыта
    hideMain: cabin ? hid | INNER | (1 << BAG) | (G.fit.hood.st ? 0 : 1 << PART.ENG) : hid,
    hideMir: hid | INNER | MIRRORS,
    sigma: fog * (1 + 0.5 * rain),
    cut: G.cut || cut,
    quick: !!po && po.d < 4 && po.d > -90,
    time: t,
  });
  G.cut = false;
}

/** Воздух от машин рядом: он прижимает траву, качает низкие ветки и поднимает листья */
function gusts(G, sc) {
  const w = G.kit.world.woods.wake,
    near = G.tr.all
      .filter(o => o.state !== 'off' && o.state !== 'parked' && Math.abs(o.s - sc) < 60)
      .sort((p, q) => Math.abs(p.s - sc) - Math.abs(q.s - sc));
  w[0].set(G.car.x, 0, G.car.vS, 0.92);
  for (let i = 1; i < w.length; i++) {
    const o = near[i - 1];
    if (o) w[i].set(o.x, sc - o.s, o.state === 'loose' ? o.body.vS : o.v, o.W / 2);
    else w[i].set(0, 1e4, 0, 0);
  }
}

/** Под плитой путепровода дождь смолкает, а с каждой её кромки льёт капель: въехал под неё — капли на машине */
function bridge(G, ds, sc) {
  const b = G.kit.track.nearBridge(sc, 700),
    d = b ? b - sc : 1e6,
    d0 = G.brD ?? d;
  G.kit.shared.uOver.value.set(-d, b ? 1 : 0);
  G.und = b ? sat((6.2 - Math.abs(d)) / 1.3) : 0;
  if (ds > 0 && b && d < 70 && d > -20)
    for (const e of [5.6, -5.6]) {
      if (!G.cut && Math.abs(d - d0) < 4 && (d0 - e) * (d - e) <= 0 && d !== d0)
        G.emit('drip', Math.min(1, G.rain * 1.1));
      for (let n = ds * 900 * G.rain + Math.random(); n >= 1; n--)
        G.kit.splash.put(
          G.car.x + (Math.random() - 0.5) * 9,
          6.25,
          b + e + (Math.random() - 0.5) * 0.1,
          0,
          -2 * Math.random(),
          0,
          0.0014 + 0.0012 * Math.random(),
          0,
          0,
          0,
        );
    }
  G.brD = d;
}

/** Своя машина: кузов, колёса, вмятины, огни и ближний свет */
function hero(G, sc, t, wreck, ds) {
  const c = G.car,
    H = G.hero,
    u = H.u,
    sh = G.kit.shared,
    e = c.R.elements,
    d = c.driver;
  H.pose(c, sc);
  tremor(G, H.mesh);
  H.wheels(c);
  H.damage(c, G.fit);
  u.uWipe.value.x = blade(G.kit.wipers.phase) - A0; // те же щётки, что видны изнутри
  u.uSpeed.value = c.vS;
  {
    const g = G.kit.cockpit.g.uGone.value,
      p = G.fit.panes,
      gone = id => p.some(q => q.part === id && q.st === 2) || G.fit.doors[id - 17]?.st === 2;
    g.set(gone(17) ? 1 : 0, gone(18) ? 1 : 0);
    G.kit.cockpit.glass[0].visible = !p.some(q => q.kind === 'front' && q.st === 2);
  }
  const bl = G.start.blink || ((wreck || c.dmg > 85) && Math.sin(t * 9.4) > 0 ? 1 : 0);
  G.far = distant(G, ds);
  const hi = G.flashT > 0 ? (Math.sin(t * 30) > -0.35 ? 1 : 0) : G.far,
    stop = d.brake > 0.08 || (wreck && c.ctl.brake > 0.3) ? 1 : 0;
  H.lights(G.lamps, stop, bl, bl, G.lamps, hi, !wreck && d.gear < 0 ? 1 : 0);
  // диски греются от торможения и остывают на ветру
  G.hot = clamp(
    (G.hot || 0) + ds * (stop * d.brake * Math.abs(c.vS) * 0.012 - (G.hot || 0) * (0.05 + Math.abs(c.vS) * 0.0022)),
    0,
    1,
  );
  u.uHot.value = G.hot;
  // шоссе покрывает кузов серой плёнкой за километры, грунт пачкает сразу, ливень держит машину чище
  const soft = G.kit.track.int('KIND', sc) === KIND.DIRT,
    v = sat(Math.abs(c.vS) / 40),
    aim = soft ? 1 : 0.72 - 0.3 * sat(G.rain - 0.6);
  G.mud += (aim - G.mud) * Math.min(1, ds * v * (soft ? 0.09 : aim > G.mud ? 0.0045 : 0.012));
  u.uDirt.value = G.mud;
  const br = u.uBroken.value,
    fx = u.uFwdX.value,
    fz = u.uFwdZ.value,
    M = H.mesh.matrix.elements;
  // камера улетела от машины: лампы стоят там, где дорога уже повернула
  const off = c.s - sc,
    turn = off ? G.kit.track.row(off, 0, 3) : 0,
    FR = off ? G.kit.track.frame(off, far) : null;
  // у модели две точки, где стоят лампы: из них и светит. Разбитая гаснет вместе со своей половиной дороги
  const power = (e[4] < 0.5 ? 0.1 : 1) * Math.max(G.lamps, hi, 0.001),
    B = sh.uBeam.value.set(0, 0, 0, Math.atan2(fx, -fz) + turn),
    Z = -H.L / 2 + 0.1;
  sh.uHead.value.forEach((v, i) => {
    const x = (i ? 1 : -1) * H.half,
      y = H.lampY;
    v.set(
      M[0] * x + M[4] * y + M[8] * Z + M[12],
      M[1] * x + M[5] * y + M[9] * Z + M[13],
      M[2] * x + M[6] * y + M[10] * Z + M[14],
      power * (1 - (i ? br.y : br.x)),
    );
    if (FR) {
      at.set(v.x, v.y, v.z).applyMatrix4(FR);
      v.set(at.x, at.y, at.z, Math.abs(off) < 600 ? v.w : 0);
    }
    B.x += v.x / 2;
    B.y += v.y / 2;
    B.z += v.z / 2;
  });
  sh.uBeamI.value.set(power, hi, -0.004 - Math.asin(clamp(e[7], -1, 1)) * 0.8, (1 - br.x) * (1 - br.y));
  G.eyeY = damp(G.eyeY, hoodTop(G), 6, 1 / 60);
}
/** Полёт над своей дорогой: фары едут вместе с камерой, будто она на капоте. Без них в лесу ничего не видно */
function torch(G, on) {
  const { uHead, uBeam, uBeamI } = G.kit.shared,
    { eye } = G;
  at.set(0, 0, -1).applyQuaternion(G.q);
  const yaw = Math.atan2(at.x, -at.z),
    s = Math.sin(yaw),
    c = Math.cos(yaw);
  uHead.value.forEach((v, i) => {
    const x = i ? 0.62 : -0.62;
    v.set(eye.x + c * x + s * 1.9, eye.y - 0.7, eye.z + s * x - c * 1.9, on ? 1 : 0);
  });
  uBeam.value.set(eye.x + s * 1.9, eye.y - 0.7, eye.z - c * 1.9, yaw);
  uBeamI.value.set(on ? 1 : 0, on > 1 ? 1 : 0, -0.004, 1);
}
/** Дальний включается сам, когда вокруг темно, впереди никого не слепит и воздух чист: в тумане он бьёт в глаза самому водителю */
function distant(G, ds) {
  const T = G.kit.track,
    s = G.car.s,
    dark =
      !G.car.wreck && T.lampNear(25) < 0.05 && T.tunNear(0) < 0.5 && T.tunNear(40) < 0.5 && T.fogNear(30) < 1 / 190,
    free = G.tr.all.every(o => {
      const d = o.s - s;
      return o.state === 'off' || o.dark || d < 0 || d > (o.dir < 0 ? 170 : 125);
    });
  G.farT = dark && free && G.lamps ? (G.cut ? 1 : (G.farT || 0) + ds) : 0;
  const want = G.farT > 0.5 ? 1 : 0;
  return G.cut ? want : damp(G.far || 0, want, want ? 9 : 16, ds);
}
/** Камера на капоте едет поверх смятого металла, а не под ним */
const o3 = new Float32Array(3),
  HOOD_Y = 1.13; // чуть выше капота у самого стекла
function hoodTop(G) {
  const c = G.car.crush,
    h = G.fit.hood;
  if (h.st === 2 || !c.depth) return HOOD_Y;
  let m = 0;
  for (const x of [-0.4, 0, 0.4]) for (const z of [-1.1, -1.45, -1.8]) m = Math.max(m, c.at(x, 0.85, z, o3)[1]);
  return Math.min(HOOD_Y + 0.36, HOOD_Y + m + 0.22 * h.buckle + Math.sin(Math.min(h.a, 0.3)) * 0.5);
}

/** Прямоугольники машин для теней, отсветов и фар на асфальте */
function shadows(G, all, sc) {
  const {
      uCarA: { value: A },
      uCarB: { value: B },
      uCarV: { value: V },
      uCarN,
    } = G.kit.world.road,
    tr = G.tr,
    H = G.hero,
    M = H.mesh.matrix.elements;
  let n = 0;
  const put = (x, z, hw, hl, yaw, brk, head, h, v) => {
    V[n] = v;
    A[n].set(x, z, hw, hl);
    B[n].set(yaw, brk, head, h);
    n++;
  };
  put(
    M[12],
    M[14],
    0.9,
    2.33,
    Math.atan2(H.u.uFwdX.value, -H.u.uFwdZ.value),
    G.car.driver.brake > 0.08 ? 1 : 0,
    0,
    1.3,
    Math.abs(G.car.vS),
  );
  for (const o of all) {
    if (n >= 15) break;
    const d = o.s - sc;
    if (d > 160 || d < -70 || (o.spot && o.state === 'parked')) continue; // под рядом у тротуара тень своя
    const b = o.state === 'loose' ? o.body : null,
      up = b ? sat(1 - Math.max(0, b.p.y - b.cy) * 0.5) : 1;
    put(
      o.x,
      -d,
      (o.W / 2) * up,
      (o.L / 2) * up,
      b ? b.psi : o.yaw,
      o.brk || 0,
      (o.state === 'parked' && o !== tr.guard && !o.unit) || o.dim < 0.5 ? 0 : 1,
      o.H,
      o.state === 'parked' ? 0 : Math.abs(b ? b.vS : o.v),
    );
  }
  uCarN.value = n;
}

/** Угловая скорость камеры — для смаза */
function spin(G, ds, bend) {
  const om = (G.om ??= new THREE.Vector3());
  if (G.cut || ds <= 0) om.set(0, 0, 0);
  else {
    iq.copy(G.pq).invert();
    dq.copy(G.q).multiply(iq);
    if (dq.w < 0) dq.set(-dq.x, -dq.y, -dq.z, -dq.w);
    om.set(dq.x, dq.y, dq.z).multiplyScalar(2 / Math.max(ds, 1e-3));
    om.y -= bend;
    if (om.length() > 5) om.setLength(5);
  }
  G.pq.copy(G.q);
  return om;
}
