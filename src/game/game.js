// Заезд: кто рулит, шаг мира, авария и итог. Очки — в score.js, удары — в impact.js, картинка — в view.js.
import * as THREE from 'three';
import { CarView } from '../traffic/fleet.js';
import { Car } from './car.js';
import { Traffic } from '../traffic/traffic.js';
import { Impact, place } from './impact.js';
import { Head } from '../view/head.js';
import { Wreckage } from './wreckage.js';
import { Fittings, PART } from '../sim/fittings.js';
import { Vehicle } from '../sim/vehicle.js';
import { advance, near } from '../sim/arena.js';
import { packWreck, unpackWreck, oldDents } from './save.js';
import { points, photo, zero } from './score.js';
import { BAG } from '../cabin/bag.js';
import { clamp, damp, sat, seedToText } from '../rng.js';
import { Osd } from '../ui/osd.js';
import { Tracks } from '../view/tracks.js';
import { Trample } from '../view/trample.js';
import { Exhaust } from '../view/exhaust.js';
import { Clutter } from './clutter.js';
import { Forks } from './forks.js';

const V = () => new THREE.Vector3(),
  H = 1 / 120,
  ARMS = 16,
  NOTHING = { steer: 0, thr: 0, brk: 0, hb: 0 };

export class Game {
  constructor(kit, store) {
    this.kit = kit;
    this.store = store;
    this.osd = new Osd();
    kit.pipe.fin.u.tOsd.value = this.osd.tex;
    const meta = kit.models.hero.meta;
    this.car = new Car(meta);
    this.car.surface = kit.surface;
    this.car.water = kit.pud;
    this.fit = new Fittings(this.car, meta);
    this.fit.on = (kind, o) => this.broke(null, kind, o);
    kit.hurt = (o, kind, e) => this.broke(o, kind, e);
    const h = (this.hero = new CarView({ ...kit, mir: { l: kit.pipe.mL.texture, r: kit.pipe.mR.texture } }, 3));
    h.setType('hero', 1);
    h.nose = true;
    h.u.uHero.value = 1;
    h.u.uCrk.value = kit.cockpit.g.uCrack.value;
    h.mesh.visible = true;
    this.tr = kit.tr = new Traffic(kit, store.seed);
    this.parts = new Wreckage(kit);
    this.impact = new Impact(this);
    this.head = new Head();
    this.tracks = new Tracks(kit);
    this.trample = new Trample(kit.shared);
    this.wind = { x: 0, z: 0, gust: 0, side: 0 };
    this.exhaust = new Exhaust(kit);
    this.clutter = new Clutter(kit);
    this.ev = {};
    this.subs = {};
    this.mods = [];
    this.state = 'menu';
    this.cam = 0;
    this.t = 0;
    this.acc = 0;
    this.inp = { ...NOTHING };
    this.jolt = V();
    this.ctl = {
      flash: false,
      horn: false,
      mad: (c, k) => {
        if (this.state === 'run') this.emit('mad', c, k);
      },
    };
    this.eye = V();
    this.q = new THREE.Quaternion();
    this.pq = new THREE.Quaternion();
    this.vel = V();
    this.lampA = new THREE.Vector4();
    this.lampB = new THREE.Vector4();
    this.bd = {};
    kit.police.bind(this.tr);
    this.police = this.use(kit.police);
    this.use(new Forks(kit)); // последним: дорога меняется, когда такт уже посчитан
    this.reset(store.seed, true);
  }
  emit(n, ...a) {
    try {
      this.ev[n]?.(...a);
      const l = this.subs[n];
      if (l) for (const f of l) f(...a);
    } catch (e) {
      console.error(n, e);
    }
  } // звук и меню не должны ронять заезд
  /** Подписаться на событие заезда, не трогая общий список в main.js */
  on(n, f) {
    (this.subs[n] ||= []).push(f);
    return this;
  }
  /**
   * Подключить подсистему. Всё по желанию: reset(G, seed, menu) — новый заезд; step(G, dt) — такт физики до расчёта
   * машин, after(G, dt) — после него; draw(G, ds, cam) — раз в кадр перед рендером; hud(h) — дописать надписи.
   * Порядок подключения и есть порядок вызова: от него зависит повторяемость заезда.
   */
  use(m) {
    this.mods.push(m);
    m.reset?.(this, this.seed, this.state === 'menu');
    return m;
  }

  reset(seed, menu) {
    const k = this.kit,
      c = this.car;
    this.seed = seed;
    k.track.reset(seed);
    this.code = seedToText(seed);
    c.start(k.track.laneX(1, 0), 0, menu ? 25 : 27);
    this.tr.reset(seed);
    this.tr.fill(c, true);
    this.tr.stop = false;
    k.works.reset();
    this.parts.clear(seed);
    k.fx.p.length = 0;
    this.fit.reset(seed + (this.runs = (this.runs || 0) + 1));
    this.impact.reset();
    this.head.reset();
    this.tracks.reset(this);
    this.trample.reset(this);
    this.exhaust.reset();
    this.clutter.reset();
    this.hero.repair();
    k.cockpit.g.uGone.value.set(0, 0);
    k.cockpit.glass[0].visible = true;
    k.cockpit.hands.reset();
    this.jolt.set(0, 0, 0);
    // часы тоже с нуля: один и тот же номер трассы даёт один и тот же заезд, сколько бы ни крутилась заставка
    Object.assign(this, zero(), {
      t: 0,
      acc: 0,
      was: undefined,
      pl: 1,
      plT: 0,
      splT: 0,
      dead: 0,
      ts: 1,
      shake: 0,
      imp: 0,
      crashT: 0,
      over: false,
      busted: false,
      cut: true,
      bag: -1,
      flashT: 0,
      lamps: 1, // фары: без них полиции труднее тебя увидеть
      hornT: 0,
      ltT: 14,
      bolt: { a: 0, r: 0, near: 0 },
      rain: 0.8,
      sc: 0,
      idle: 0,
      stuck: 0,
      view: 0,
      extOnce: false,
      pud: 0,
      spray: 0,
      rum: 0,
      eyeY: 1,
      face: 1,
      turnT: 0,
      rev: 0,
      revT: 0,
      hot: 0,
      mud: 0.2,
    });
    this.osd.clear();
    this.osd.pop.length = 0;
    this.placeGhost();
    for (const m of this.mods) m.reset?.(this, seed, !!menu);
  }
  /** Разбитая машина лучшего заезда стоит там, где он кончился */
  placeGhost() {
    const b = this.store.best,
      t = this.tr,
      g = t.ghost,
      p = t.guard,
      way = b?.way || '',
      here = this.kit.track.way.padEnd(way.length, '0').slice(0, way.length);
    // после развилок рекорд мог остаться на другой дороге
    if (!b || b.seed !== this.seed || b.dist < 400 || way !== here) return;
    const parked = { v: 0, state: 'parked', dir: 1, lane: 9, tl: 9, min: 9, seen: true };
    t.setType(g, 'hero', 1);
    Object.assign(g, parked, {
      s: b.dist,
      x: this.kit.track.wallR(b.dist) - 1.3,
      yaw: b.yaw || 0.2,
      haz: 0,
      hurt: true,
      dim: 0,
    });
    g.body = new Vehicle(t.chassis('hero'), 8);
    g.fit = new Fittings(g.body, this.kit.models.hero.meta);
    g.fit.on = (kind, o) => this.broke(g, kind, o);
    g.body.reset(g.x, g.s, g.yaw, 0);
    if (!b.wreck || !unpackWreck(b.wreck, g.body, g.fit, THREE.Vector4)) {
      oldDents(b.dents || [], g.body);
      g.body.acc.set(0, 9.81, 0);
      g.fit.step(H);
    }
    g.fit.hide |= 1 << ARMS;
    g.view.lights(0, 0, 0, 0, 0);
    t.setType(p, 'sedan', 12);
    p.view.livery(2, 0.56, 0.57, 0.58);
    Object.assign(p, parked, { s: b.dist - 13, x: this.kit.track.wallR(b.dist - 13) - 1.2, yaw: -0.05, haz: 1 });
  }
  begin() {
    this.state = 'run';
    this.emit('start');
    if (this.car.vx < 22) this.car.start(this.car.x, this.car.s, 25);
  }

  // ---------- время
  update(dt, inp) {
    if (this.state === 'pause') return;
    const c = this.car,
      t = this.crashT;
    if (this.state === 'crash') {
      this.crashT += dt;
      this.ts = this.busted ? 1 : t < 0.16 ? 0.55 : t < 1.5 ? 0.3 : Math.min(1, this.ts + dt * 0.55);
    }
    dt *= this.ts;
    this.dtS = dt;
    this.t += dt;
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= H) {
      this.acc -= H;
      this.tick(H, inp);
    }
    if (
      this.state === 'crash' &&
      !this.over &&
      (t > (this.busted ? 5.5 : 9) || (t > 5.5 && !this.busted && c.v.length() < 3) || (t > 3.2 && c.still > 0.3))
    )
      this.finish();
  }
  /** Куда едет игрок. Развернулся или долго сдаёт задом — дорога и поток строятся в ту сторону */
  heading(dt) {
    const c = this.car,
      nose = Math.cos(c.psi),
      back = this.face > 0 ? nose < -0.35 || c.vS < -2.5 : nose > 0.35 && c.vS > -0.5;
    this.turnT = back ? this.turnT + dt : 0;
    if (this.turnT > 0.9 && this.state === 'run') {
      this.face = -this.face;
      this.turnT = 0;
    }
    this.tr.face = this.face;
  }
  /** Кто держит руль: игрок, автопилот заставки или никто */
  steerBy(inp) {
    const c = this.car,
      i = this.inp;
    if (this.state === 'run') Object.assign(i, inp);
    else if (this.state === 'menu') this.pilot();
    else {
      Object.assign(i, NOTHING);
      if (this.busted) {
        const T = this.kit.track;
        i.steer = clamp((T.laneX(T.nearest(c.x, c.s), c.s) - c.x) * 0.16 - c.psi * 1.2, -0.4, 0.4);
        i.brk = c.vx > 0.3 ? 0.5 : 0;
      }
    }
  }
  tick(dt, inp) {
    const c = this.car,
      k = this.kit,
      T = k.track,
      tr = this.tr,
      run = this.state === 'run';
    this.steerBy(inp);
    this.heading(dt);
    const kappa = T.curv(c.s),
      tn = T.tunnelAt(c.s);
    tr.z = sat(c.s / 14000) * 0.8;
    tr.tunK = 1;
    k.works.step(dt, c, tr, this);
    tr.step(dt, c, this.ctl);
    for (const m of this.mods) m.step?.(this, dt);
    this.ctl.flash = this.flashT > 0;
    this.ctl.horn = this.hornT > 0;
    this.meet(dt);
    this.clutter.step(this, dt);
    c.control(dt, this.inp, kappa, tn);
    tr.minds(dt);
    // экипажи едут по-настоящему и вдали от игрока, поэтому считаем всех до края потока
    const loose = tr.all.filter(o => o.state === 'loose' && Math.abs(o.body.s - c.s) < 700);
    advance(
      [{ body: c, kappa, vk: T.vcurv(c.s) }, ...loose.map(o => ({ body: o.body, kappa: T.curv(o.body.s), vk: 0 }))],
      dt,
      this.impact.log,
    );
    c.after();
    tr.follow();
    this.feel(dt);
    this.shove(dt);
    this.head.step(dt, c, this.inp.steer, !!c.wreck, this.face > 0 ? T.bearing(c.s, clamp(c.vS * 1.1, 6, 60)) : 0);
    if (!c.asleep) this.fit.step(dt);
    for (const o of loose) if (!o.body.asleep || (o.fit.open && o.body.still < 3)) o.fit.step(dt);
    this.impact.step(dt, loose);
    this.parts.step(dt, this.onPart);
    if (this.bag >= 0) this.bag += dt;
    if (run && this.state === 'run') points(this, dt);
    this.air(dt);
    if (this.state !== 'crash') photo(this, dt, run);
    for (const m of this.mods) m.after?.(this, dt);
    if (this.state === 'menu') {
      // на перевале после чужой аварии машины могут запереть друг друга: заставка начинает заново
      this.stuck = c.vS < 1 ? this.stuck + dt : 0;
      if (c.dmg > 3 || this.stuck > 20) this.reset(this.seed, true);
    }
  }
  /** Звуки подвески и коробки: колесо ударилось о край ямы, рычаг вошёл в передачу */
  feel(dt) {
    const c = this.car;
    if (c.wreck) return;
    for (const w of c.wheels) {
      w.hush = Math.max(0, (w.hush || 0) - dt);
      if (w.bump > 0.55 && !w.hush && w.load) {
        w.hush = 0.2;
        this.emit('bump', sat((w.bump - 0.4) / 1.7), w.side, w.front);
      }
    }
    if (c.ctl.gear !== this.was) {
      if (this.was !== undefined && this.state === 'run') this.emit('lever');
      this.was = c.ctl.gear;
    }
  }
  /** Что чувствует незакреплённая рука: прирост скорости относительно салона, копится до следующего кадра */
  shove(dt) {
    const e = this.car.R.elements,
      A = this.car.acc;
    this.jolt.x -= (e[0] * A.x + e[1] * A.y + e[2] * A.z) * dt;
    this.jolt.y -= (e[3] * A.x + e[4] * A.y + e[5] * A.z) * dt;
    this.jolt.z -= (e[6] * A.x + e[7] * A.y + e[8] * A.z) * dt;
  }
  /** Машины потока, до которых вот-вот дотронутся, становятся настоящими телами */
  meet(dt) {
    const c = this.car,
      all = this.tr.all,
      hit = [c];
    for (const o of all) if (o.state === 'loose' && !o.body.asleep) hit.push(o.body);
    for (const a of hit)
      for (const o of all) {
        if (o.state !== 'drive' && o.state !== 'parked' && o.state !== 'cross') continue;
        const ds = o.s - a.s,
          dx = o.x - a.x,
          R = (o.L + a.c.L) / 2 + 1.2;
        if (Math.abs(ds) > R || Math.abs(dx) > R) continue;
        const lies = o.state === 'cross', // идёт поперёк: у него своя скорость и по x
          m = 0.06 + (lies ? Math.hypot(a.vS, a.v.x - o.vn * o.go) : Math.abs(a.vS - o.v)) * dt;
        if (
          near(
            a.x,
            a.s,
            a.psi,
            a.c.W,
            a.c.L,
            o.x,
            o.s,
            o.yaw,
            o.W,
            o.L,
            !lies && Math.abs(dx) > (o.W + a.c.W) / 2 - 0.1 ? 0.07 : m,
          )
        )
          this.tr.loose(o);
      }
  }
  pilot() {
    // автопилот для заставки: едет ровно и сам обгоняет
    const c = this.car,
      i = this.inp,
      T = this.kit.track,
      B = this.tr.block,
      open = L => T.lane(L, c.s) === 1 && T.lane(L, c.s + 160) === 1;
    let g = 200,
      v = 40;
    const free = L => {
      if (B && L === B.lane && c.s > B.s0 - 420 && c.s < B.s1 + 10) return false;
      for (const o of this.tr.cars)
        if (o.state !== 'off' && (o.lane === L || o.tl === L) && o.s - c.s > -16 && o.s - c.s < 42) return false;
      return true;
    };
    for (const o of this.tr.cars) {
      const d = o.s - c.s;
      if (o.state !== 'off' && d > 0 && Math.abs(o.x - T.laneX(this.pl, c.s)) < 2.3 && d < g) {
        g = d;
        v = o.v;
      }
    }
    const shut = !open(this.pl);
    if (shut || ((g < 36 || (B && this.pl === B.lane && c.s > B.s0 - 380 && c.s < B.s0)) && this.t - this.plT > 1.6))
      for (const L of this.pl < 2 ? [this.pl + 1, this.pl - 1] : [this.pl - 1, this.pl + 1])
        if (open(L) && (shut || free(L))) {
          this.pl = L;
          this.plT = this.t;
          break;
        }
    i.steer = clamp((T.laneX(this.pl, c.s) - c.x) * 0.1 - c.psi * 1.6, -0.35, 0.35);
    const want = Math.min(31, g < 30 ? v : 99, this.tr.flow.bends({ s: c.s, dir: 1, big: false, bold: 0.9 }));
    i.thr = c.vx < want ? 0.55 : 0;
    i.brk = c.vx > want + 3 ? 0.35 : 0;
    i.hb = 0;
  }

  // ---------- воздух, вода и полоса: фура толкает бортом, из-под её колёс летит пыль, обочина гудит
  air(dt) {
    const c = this.car,
      T = this.kit.track,
      P = this.kit.pud,
      dry = 1 - T.tunnelAt(c.s),
      v1 = sat((c.vS - 12) / 30);
    let g = 0,
      sp = 0;
    this.splT = Math.max(0, this.splT - dt);
    for (const o of this.tr.cars) {
      if (o.state !== 'drive') continue;
      const d = o.s - c.s,
        dx = o.x - c.x,
        ax = Math.abs(dx);
      if (d < -16 || d > 44) continue;
      if (d > 2 && ax < 2.7)
        sp = Math.max(sp, (o.big ? 1 : 0.38) * sat(1.12 - (d - o.L / 2) / 34) * sat((o.v - 12) / 12) * (1 - ax / 5));
      if (o.big && ax < 5.4 && d < 16) {
        const u = -d / (o.L / 2),
          q = (3.6 / Math.max(2.6, ax)) ** 2 * v1,
          e = (a, w) => Math.exp(-(((u - a) / w) ** 2));
        g += Math.sign(dx) * q * (0.8 * e(0, 0.6) - 1.9 * e(1.1, 0.24) - 1.0 * e(-1.12, 0.25));
      }
      if (o.v > 13 && ax < 5.4 && ax > 1.9 && d > -1 && d < 15) {
        const q =
          P(o.x - Math.sign(dx) * 0.8, o.s - o.L * 0.3) *
          sat((o.v - 11) / 18) *
          (o.big ? 1.15 : 0.7) *
          (1 - 0.5 * sat((ax - 2.4) / 3)) *
          dry;
        if (q > 0.45) {
          sp = Math.max(sp, q);
          if (this.splT <= 0) {
            this.splT = 0.55 + Math.random() * 0.5;
            this.emit('splash', Math.sign(dx), q);
          }
        }
      }
    }
    const kw = sat((c.vS - 9) / 30) * dry,
      w = c.wheels;
    c.wet = Math.max(w[0].wet, w[1].wet) * kw;
    const pw = Math.min(1, (w[0].wet + w[1].wet) * kw * 0.7);
    this.pud = damp(this.pud, pw, pw > this.pud ? 42 : 9, dt);
    if (pw > 0.6) this.shake = Math.max(this.shake, 0.06 * pw * kw);
    T.windAt(c.s, this.t, c.vS, this.wind);
    c.gust = this.state === 'run' ? g + this.wind.side : 0;
    const t = sp * this.rain * dry;
    this.spray = damp(this.spray, t, t > this.spray ? 4.5 : 1.0, dt);
    const el = T.val('EL', c.s) - 0.26,
      er = T.val('ER', c.s) + 0.26,
      on = x => Math.abs(x - el) < 0.2 || Math.abs(x - er) < 0.2, // шумовые полосы у краевых линий
      r = c.vx > 5 && T.int('KIND', c.s) === 0 && (on(c.x + 0.78) || on(c.x - 0.78)) ? 1 : 0;
    this.rum = damp(this.rum, r, r ? 30 : 16, dt);
  }

  // ---------- авария
  /** Что-то открылось, лопнуло или оторвалось. o — машина потока, null — своя */
  broke(o, kind, e) {
    const c = this.car,
      b = o ? o.body : c,
      f = o ? o.fit : this.fit,
      view = o ? o.view : this.hero,
      near = o ? Math.exp(-Math.abs(b.s - c.s) / 45) : 1,
      fx = this.kit.fx;
    if (near < 0.04) return;
    const vx = b.v.x,
      vz = b.v.z;
    if (kind === 'off') {
      this.parts.tear(view, b, f, e.id);
      this.emit('hit', ((e.id > 16 && e.id < 21) || e.id < 5 ? 0.42 : 0.2) * near, 'part');
      if (e.id === PART.HOOD) fx.smoke(...place(b, 0, 0.8, b.c.zf).toArray(), 6, vx, vz);
    } else if (kind === 'lamp') {
      fx.glass(...place(b, e.o.x, e.o.y, e.o.z).toArray(), 14, vx, vz);
      this.emit('glass', 0.25 * near);
    } else if (kind === 'shatter') {
      const p = e.o.c,
        n = e.o.kind === 'side' ? 5 : 9;
      for (let i = 0; i < n; i++) {
        const q = e.o.pts[i % 8],
          k = Math.random();
        fx.glass(
          ...place(b, p[0] + (q[0] - p[0]) * k, p[1] + (q[1] - p[1]) * k, p[2] + (q[2] - p[2]) * k).toArray(),
          13,
          vx,
          vz,
        );
      }
      this.emit('glass', 0.85 * near);
    } else if (kind === 'crack') this.emit('glass', (e.first ? 0.55 : 0.3) * near * (0.5 + e.k));
    else if (kind === 'slam') this.emit('slam', e.k * near);
    else if (kind === 'latch') this.emit('slam', 0.25 * near);
    else if (kind === 'drag' && Math.random() < 0.25) {
      fx.sparks(...place(b, e.side * b.c.W * 0.38, 0.08, e.z).toArray(), 2, vx, vz, 0.5);
      if (!o) this.sc = Math.max(this.sc, 0.08);
    }
  }
  onPart = (kind, x, y, z, v, w) => {
    if (kind === 'drag') {
      if (Math.random() < 0.1) this.kit.fx.sparks(x, y, z, 1, w.x, w.z, 0.5);
    } else this.emit('hit', Math.min(0.3, v * 0.035) * Math.exp(-Math.abs(z + this.car.s) / 30), 'part');
  };
  airbag() {
    this.bag = 0;
    this.emit('bag');
  }
  crash() {
    if (this.state !== 'run') return;
    this.state = 'crash';
    this.crashT = 0;
    this.cut = false;
    this.car.give();
    this.emit('crash');
  }
  bust() {
    if (this.state !== 'run') return;
    this.state = 'crash';
    this.busted = true;
    this.tr.stop = true;
    this.crashT = 0;
    this.osd.say('ОСТАНОВИЛИ', 'заезд окончен');
    this.emit('bust');
  } // патруль прижал
  finish() {
    if (this.over) return;
    this.over = true;
    const c = this.car,
      st = this.store,
      dist = c.s,
      prev = st.best,
      r = {
        score: Math.round(this.score),
        dist,
        combo: this.bestCombo,
        taken: this.taken,
        top: this.top,
        time: this.time,
        fines: this.fines,
        seed: this.seed,
        bust: this.busted,
      };
    r.record = !prev || r.score > prev.score;
    if (r.record) {
      r.prev = prev?.score || 0;
      st.save({
        score: r.score,
        dist,
        seed: this.seed,
        way: this.kit.track.way, // куда сворачивал на развилках
        yaw: clamp(c.wreck ? c.yaw() : 0, -0.6, 0.6),
        wreck: packWreck(c, this.fit),
        when: Date.now(),
      });
    }
    st.count();
    this.emit('over', r);
  }
  /** Что спрятано у своей машины: оторванное, а снаружи — подушки до аварии и руки после */
  get hidden() {
    return this.fit.hide | (this.bag < 0 ? 1 << BAG : 1 << ARMS);
  }
}
