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
import { RAIN } from '../sim/flood.js';
import { packWreck, unpackWreck, oldDents } from './save.js';
import { points, photo, zero } from './score.js';
import { BAG } from '../cabin/bag.js';
import { clamp, damp, sat, seedToText } from '../rng.js';
import { fmt, km, Osd } from '../ui/osd.js';
import { Tracks } from '../view/tracks.js';
import { Trample } from '../view/trample.js';
import { Exhaust } from '../view/exhaust.js';
import { Bolt } from '../view/bolt.js';
import { Clutter } from './clutter.js';
import { Field } from './field.js';
import { Forks } from './forks.js';
import { Street } from '../people/street.js';
import { Rival } from './rival.js';
import { Start } from './start.js';
import { Lessons } from './lessons.js';
import { Timber } from './timber.js';
import { Between } from './between.js';
import { beyond, LOT, lotNear } from '../road/lot.js';

/** Сколько воды, м, выпало до начала заезда */
const SOAK = 4e-4;
const V = () => new THREE.Vector3(),
  H = 1 / 120,
  ARMS = 16,
  EASE = 0.9, // с: столько времени игра даёт взяться за руль после паузы
  SHARE = 0.1, // какая доля счёта остаётся деньгами: на них на площадке будут покупаться машины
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
    kit.skin.wear(h);
    this.tr = kit.tr = new Traffic(kit, store.seed);
    this.parts = new Wreckage(kit);
    this.impact = new Impact(this);
    this.head = new Head();
    this.tracks = new Tracks(kit);
    this.trample = new Trample(kit.shared);
    this.wind = { x: 0, z: 0, gust: 0, side: 0 };
    this.exhaust = new Exhaust(kit);
    this.bolts = new Bolt(kit);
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
    this.from = new THREE.Vector2(0, -1); // куда ударили в последний раз: x — вправо, y — назад; оттуда идут помехи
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
    this.start = this.use(new Start());
    this.lessons = this.use(new Lessons());
    this.police = this.use(kit.police);
    this.rival = this.use(new Rival(this));
    this.use(new Street());
    this.timber = this.use(new Timber(kit));
    // последними: дорога меняется, когда такт уже посчитан
    this.field = this.use(new Field(kit));
    this.forks = this.use(new Forks(kit));
    this.between = new Between(this);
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

  /** Новый заезд. lot — начинается на площадке у запертой машины, иначе сразу на шоссе и на ходу */
  reset(seed, lot) {
    const k = this.kit,
      c = this.car;
    this.seed = seed;
    k.track.reset(seed);
    this.code = seedToText(seed);
    const home = k.track.home;
    if (lot) c.park(LOT.own.x, LOT.own.s);
    else c.start(k.track.laneX(1, home), home, 27);
    this.at = c.s;
    this.tr.reset(seed);
    this.tr.fill(c, true);
    this.tr.stop = false;
    k.works.reset();
    this.parts.clear(seed);
    k.fx.p.length = 0;
    k.flood.rain = k.lotFlood.rain = SOAK; // к началу заезда лужи уже есть, но неполные
    this.fit.reset(seed + (this.runs = (this.runs || 0) + 1));
    this.impact.reset();
    this.head.reset();
    this.tracks.reset(this);
    this.trample.reset(this);
    k.world.reset();
    k.litter.reset();
    k.splash.reset();
    this.exhaust.reset();
    this.clutter.reset();
    this.hero.repair();
    k.cockpit.g.uGone.value.set(0, 0);
    k.cockpit.glass[0].visible = true;
    k.cockpit.hands.reset();
    k.contact.reset();
    this.jolt.set(0, 0, 0);
    // часы тоже с нуля: один и тот же номер трассы даёт один и тот же заезд, сколько бы ни крутилась заставка
    Object.assign(this, zero(), {
      t: 0,
      acc: 0,
      was: undefined,
      shifting: false,
      free: false, // сцепление выжато и ещё не схватило
      dead: 0,
      ts: 1,
      ease: 1, // после паузы время разгоняется с нуля до единицы
      shake: 0,
      imp: 0,
      crashT: 0,
      over: false,
      busted: false,
      turned: 0, // сколько раз свернул на перекрёстке
      past: -home, // метров проехано до последнего поворота: на новой дороге счёт s свой
      cut: true,
      bag: -1,
      flashT: 0,
      lamps: lot ? 0 : 1, // фары: без них полиции труднее тебя увидеть
      hornT: 0,
      ltT: 14,
      bolt: { a: 0, near: 0 },
      rain: 0.8,
      sc: 0,
      view: 0,
      extOnce: false,
      pud: 0,
      rum: 0,
      line: 0, // толчок в руле от слоя краски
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
    k.plate.write(this.code); // номер машины — это и есть номер трассы
    const b = this.store.best;
    k.board.write(b ? `РЕКОРД ${fmt(b.score).replace(/\u2009/g, ' ')} · ${km(b.dist)} КМ` : 'ОТКРЫТО ВСЮ НОЧЬ');
    for (const m of this.mods) m.reset?.(this, seed, !!lot);
    this.between.reset();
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
    if (this.own || !b || b.seed !== this.seed || b.dist < 400 || way !== here) return;
    const parked = { v: 0, state: 'parked', dir: 1, lane: 9, tl: 9, min: 9, seen: true };
    t.setType(g, 'hero', 1);
    Object.assign(g, parked, {
      s: b.dist,
      x: this.kit.track.sideR(b.dist) - 1.3,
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
    Object.assign(p, parked, { s: b.dist - 13, x: this.kit.track.sideR(b.dist - 13) - 1.2, yaw: -0.05, haz: 1 });
  }
  /** Старт с ходу: так начинаются повторный заезд и проверки */
  begin() {
    if (this.car.off) this.reset(this.seed);
    this.state = 'run';
    this.emit('start');
    if (this.car.vx < 22) this.car.start(this.car.x, this.car.s, 25);
  }

  // ---------- время
  /** Заезд стоит: пауза, мастерская или пролёт в меню */
  get halt() {
    return this.state === 'pause' || this.state === 'tour';
  }
  update(dt, inp) {
    if (this.halt) return;
    if (this.start.due) {
      this.start.due = false;
      this.start.enter(this);
    }
    const c = this.car,
      t = this.crashT;
    if (this.state === 'crash') {
      this.crashT += dt;
      this.ts = this.busted ? 1 : t < 0.16 ? 0.55 : t < 1.5 ? 0.3 : Math.min(1, this.ts + dt * 0.55);
    }
    if (this.ease < 1) {
      this.ease = Math.min(1, this.ease + dt / EASE);
      dt *= 0.12 + 0.88 * this.ease ** 2;
    }
    dt *= this.ts;
    this.dtS = dt;
    this.acc = Math.min(this.acc + dt, 0.05);
    while (this.acc >= H) {
      this.acc -= H;
      if (this.acc < H) this.between.mark();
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
    // на площадке можно вертеться как угодно: трасса от этого не разворачивается
    this.turnT = back && !(lotNear(c.s) && beyond(c.x)) ? this.turnT + dt : 0;
    if (this.turnT > 0.9 && this.state === 'run') {
      this.face = -this.face;
      this.turnT = 0;
    }
    this.tr.face = this.face;
  }
  /** Кто держит руль: игрок или никто */
  steerBy(inp) {
    const c = this.car,
      i = this.inp;
    if (this.state === 'run') Object.assign(i, inp);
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
    this.t += dt; // часы идут тактами, а не кадрами: заезд не должен зависеть от частоты экрана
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
    c.lost = T.astray(c.x, c.s);
    c.control(dt, this.inp, kappa, tn);
    tr.minds(dt);
    // экипажи едут по-настоящему и вдали от игрока, поэтому считаем всех до края потока
    const loose = tr.all.filter(o => o.state === 'loose' && Math.abs(o.body.s - c.s) < 700);
    advance(
      [{ body: c, kappa, vk: T.vcurv(c.s) }, ...loose.map(o => ({ body: o.body, kappa: T.curv(o.body.s), vk: 0 }))],
      dt,
      this.impact.log,
      (b, p) => this.timber.fell(this, b, p),
    );
    c.after();
    tr.follow();
    this.feel(dt);
    this.shove(dt);
    this.head.step(dt, this);
    if (!c.asleep) this.fit.step(dt);
    for (const o of loose) if (!o.body.asleep || (o.fit.open && o.body.still < 3)) o.fit.step(dt);
    this.impact.step(dt, loose);
    this.parts.step(dt, this.onPart);
    if (this.bag >= 0) this.bag += dt;
    if (run && this.state === 'run') points(this, dt);
    this.air(dt);
    if (this.state !== 'crash') photo(this, dt, run);
    for (const m of this.mods) m.after?.(this, dt);
  }
  /** Звуки подвески и коробки: колесо ударилось о край ямы, педаль сцепления, рычаг вошёл в передачу */
  feel(dt) {
    const c = this.car;
    this.line *= Math.exp(-dt / 0.045);
    if (c.wreck) return;
    for (const w of c.wheels) {
      w.hush = Math.max(0, (w.hush || 0) - dt);
      // краска — ступенька в несколько миллиметров: кузов её почти не замечает, а руль и руки чувствуют
      const coat = w.load ? this.kit.track.paint(c.p.x + (w.rx ?? 0), -(c.p.z + (w.rz ?? 0))) : 0,
        step = Math.abs(coat - (w.coat ?? 0)) / 0.004;
      w.coat = coat;
      if (step > 0.08 && w.front) this.line = Math.max(this.line, sat(step) * sat(c.vx / 14));
      if (step > 0.2 && coat > -0.001 && !w.hush && c.vx > 3) {
        w.hush = 0.09;
        this.emit('line', sat(step) * sat(c.vx / 25), w.side, w.front);
      }
      if (w.bump > 0.55 && !w.hush && w.load) {
        w.hush = 0.2;
        this.emit('bump', sat((w.bump - 0.4) / 1.7), w.side, w.front);
      }
    }
    const d = c.driver,
      run = this.state === 'run';
    if (run && d.shift && !this.shifting) this.emit('clutch');
    this.shifting = !!d.shift;
    if (c.ctl.gear !== this.was) {
      if (this.was !== undefined && run) this.emit('lever');
      this.was = c.ctl.gear;
    }
    // сцепление схватило: чем дальше обороты мотора от колёс, тем ощутимее толчок
    if (run && d.clutch > 0.4 && this.free)
      this.emit('bite', sat(0.25 + Math.abs(c.rpm - d.speedRpm(d.gear)) / 3200 + 0.35 * c.thr));
    this.free = d.clutch < 0.1 || (this.free && d.clutch <= 0.4);
    const held = c.ctl.hand > 0.5;
    if (held !== !!this.held && this.state === 'run') this.emit('handbrake', held);
    this.held = held;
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
  // ---------- воздух, вода и полоса: фура толкает бортом, обочина гудит
  air(dt) {
    const c = this.car,
      T = this.kit.track,
      dry = 1 - T.tunnelAt(c.s),
      v1 = sat((c.vS - 12) / 30);
    let g = 0;
    for (const o of this.tr.cars) {
      if (o.state !== 'drive' || !o.big) continue;
      const d = o.s - c.s,
        dx = o.x - c.x,
        ax = Math.abs(dx);
      if (d < -16 || d > 16 || ax > 5.4) continue;
      const u = -d / (o.L / 2),
        q = (3.6 / Math.max(2.6, ax)) ** 2 * v1,
        e = (a, w) => Math.exp(-(((u - a) / w) ** 2));
      g += Math.sign(dx) * q * (0.8 * e(0, 0.6) - 1.9 * e(1.1, 0.24) - 1.0 * e(-1.12, 0.25));
    }
    this.rain = clamp(T.rainAt(c.s), 0.1 * T.val('WET', c.s), 2);
    this.kit.lotFlood.rain = this.kit.flood.rain += this.rain * RAIN * dt;
    const kw = sat((c.vS - 9) / 30) * dry,
      w = c.wheels;
    c.wet = Math.max(w[0].wet, w[1].wet) * kw;
    const pw = Math.min(1, (w[0].wet + w[1].wet) * kw * 0.7);
    this.pud = damp(this.pud, pw, pw > this.pud ? 42 : 9, dt);
    if (pw > 0.6) this.shake = Math.max(this.shake, 0.06 * pw * kw);
    T.windAt(c.s, this.t, c.vS, this.wind);
    c.gust = this.state === 'run' ? g + this.wind.side : 0;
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
      dist = Math.max(0, c.s + this.past),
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
    r.record = r.score > (prev?.score || 0); // разбился ещё на стоянке — это не рекорд
    r.own = this.own; // по своей дороге ездят для себя: рекорд она не меняет
    if (r.own) r.record = false;
    if (r.record) {
      r.prev = prev?.score || 0;
      st.save({
        score: r.score,
        dist,
        seed: this.seed,
        way: this.kit.track.taken(this.car.s), // куда сворачивал на развилках
        yaw: clamp(c.wreck ? c.yaw() : 0, -0.6, 0.6),
        wreck: packWreck(c, this.fit),
        when: Date.now(),
      });
    }
    if (!r.own) {
      st.count();
      r.cash = Math.round(r.score * SHARE);
      st.earn(r.cash);
    }
    this.emit('over', r);
  }
  /** Что спрятано у своей машины: оторванное, а снаружи — подушки до аварии и руки после */
  get hidden() {
    return this.fit.hide | (this.bag < 0 ? 1 << BAG : 1 << ARMS);
  }
}
