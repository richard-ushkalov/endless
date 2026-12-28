// Что слышит камера. Раз в кадр собирает из заезда то, что звучит само, и отдаёт синтезатору (world.js) числами: скорость,
// асфальт, глубину лужи под каждым колесом, дождь, лес, соседние машины. Стыки, трещины, стволы и столбы у дороги берутся
// из самой трассы: колесо стучит ровно там, где оно их переехало, и сперва переднее, потом заднее.
import { clamp, sat, smooth } from '../rng.js';
import { CELL as BIT, FORM } from '../sim/wear.js';
import { CELL as GLADE, plants } from '../road/grove.js';
import { KIND, LAMP_P } from '../road/plan.js';
import { LOT } from '../road/lot.js';
import { BUS } from './world.js';

const VOICES = 4, // столько соседних машин слышно по отдельности
  SPEED = 343, // звука, м/с
  FAR = 70,
  POST = 11.3, // правые фонари шоссе, x
  BLAST = 5.5, // дальше этого зазора чужая машина воздухом не бьёт, м
  TALL = new Set(['pine', 'spruce', 'larch', 'birch', 'arch', 'aspen', 'bare', 'maple', 'linden', 'oak', 'snag']);

/** Насколько слышно скользит колесо: у предела сцепления оно поёт, сорванное орёт, разгруженное молчит */
const cry = w =>
  Math.sqrt(sat(w.load / 5200)) * (0.4 * smooth(0.72, 1.15, w.rho ?? 0) + 0.6 * sat(((w.rho ?? 0) - 1.15) / 2.5));

export class Ear {
  /** @param send сообщение синтезатору; @param mx микшер: стены и группы для проверок */
  constructor(mx, send) {
    this.mx = mx;
    this.send = send;
    this.set = Array(VOICES).fill(null); // какая машина на каком голосе
    this.was = Array(VOICES).fill(0);
    this.wheels = [];
    this.met = new WeakMap(); // соседняя машина → где она была в прошлом кадре: впереди или уже сзади
    this.at = null; // где было ухо в прошлом кадре
    this.blade = null;
    this.chat = 0; // сколько ещё бормочет рация
    this.stuck = 0;
  }
  strike(name, k, pan = 0, bus = BUS.IN, o) {
    this.send({ strike: [name, k, clamp(pan, -1, 1), bus, o] });
  }

  update(G, q) {
    const { mx } = this,
      { v, wreck, rain, tunnel, cab, eye } = q,
      kit = G.kit,
      T = kit.track,
      c = G.car,
      s = q.tour ? eye.s : c.s,
      only = DEV ? mx.solo : null,
      quiet = q.pause,
      pool = (x, y) => (wreck || quiet ? 0 : kit.pud(x, y)),
      W = c.wheels ?? [],
      at = W.map(w => [c.p.x + (w.rx ?? 0), -(c.p.z + (w.rz ?? 0)), w.load > 0]),
      deep = side => at.reduce((m, [x, y, on], i) => (W[i].rx > 0 === side > 0 && on ? Math.max(m, pool(x, y)) : m), 0);
    this.chat = Math.max(0, this.chat - q.dt);
    if (!wreck) this.stuck = 0;

    // стоянка: мокрый город вдали, кафе за стеклом, гудение вывески
    const slow = 1 - sat((v - 2) / 16),
      far = Math.hypot(eye.x - LOT.cafe.x, eye.s - (LOT.cafe.s0 + LOT.cafe.s1) / 2),
      by = slow * sat(1.2 - far / 60),
      wood = T.val('wood', s) * (1 - tunnel),
      leaf = T.val('LEAF', s),
      kind = T.int('KIND', s),
      edge = Math.min(c.x - T.val('EL', s), T.val('ER', s) - c.x),
      H = G.police.heli,
      D = Math.hypot(H.p.x - c.x, H.p.y, H.p.z - s),
      wind = Math.hypot(G.wind.x, G.wind.z);
    this.send({
      now: {
        only,
        on: quiet ? 0 : 1,
        cab: cab ? 1 - sat(G.start.door * 1.6) * 0.7 : 0,
        ts: 0.4 + 0.6 * q.ts,
        v: wreck ? 0 : v,
        wind: wind * (1 - tunnel),
        grit: (kind === KIND.OLD ? 0.75 : tunnel ? 0.25 : 0.45) + 0.25 * (kit.flood.wear.age(s) - 0.5),
        film: kit.shared.uWet.value * (1 - 0.85 * tunnel),
        poolL: deep(-1),
        poolR: deep(1),
        // на обочине листвы больше, чем на полосе: её туда сдувает
        litter: wreck ? 0 : leaf * (1 - 0.6 * kit.shared.uWet.value) * (0.12 + 0.88 * sat(1.1 - edge)),
        straw: wreck ? 0 : (c.straw ?? 0),
        rain,
        under: q.under,
        ...this.tyres(c, W, wreck),
        ...this.air(G, c, v, wreck),
        dry: 1 - sat(kit.shared.uWet.value * (1 - 0.9 * tunnel)),
        strip: wreck ? 0 : G.rum || 0,
        scrape: G.sc > 0 ? 0.8 : 0,
        steam: wreck ? sat(1.3 - wreck.v.length() / 14) : 0,
        flat: wreck ? 0 : G.hw || 0,
        back: !wreck && c.ctl.gear < 0 ? 0.4 + 0.6 * c.thr : 0,
        mesh: wreck || c.ctl.gear < 1 ? 0 : 0.25 + 0.75 * sat(c.ctl.throttle ?? 0),
        wood: wood * (kind === KIND.CITY ? 0 : 1),
        leaf: sat(leaf * 1.4 + 0.25),
        town: slow * (1 - tunnel) * (0.35 + 0.65 * T.val('town', s)),
        neon: by / (1 + (far / 9) ** 2),
        cafe: by / (1 + (far / 14) ** 2),
        heli: H.on && !G.over ? (1 - 0.75 * sat(T.tunNear(0))) / (1 + (D / 48) ** 2) : 0,
        heliPan: clamp((H.p.x - c.x) * 0.03, -0.7, 0.7),
        wipe: this.wipe(G, q),
        radio: this.chat > 0 ? 1 : 0,
        stuck: this.stuck,
      },
      near: this.near(G, q),
      hits: this.drops(kit),
    });
    if (quiet) return;
    if (!wreck) this.joints(kit.flood.wear, at, W, v, q.dt);
    this.blasts(G, q);
    this.trunks(T, eye, v);
    this.at = { x: eye.x, s: eye.s };
    // стены: бетон, отбойник, скала — и борт машины рядом
    const L = eye.x - T.wallL(s),
      R = T.wallR(s) - eye.x,
      open = q.view === 'walk' ? 0 : sat(v / 8);
    let dl = L > 0 ? L : 0.5,
      dr = R > 0 ? R : 0.5;
    for (const o of G.tr.movers) {
      if (o.state === 'off' || Math.abs(o.s - eye.s) > o.L / 2 + 0.4) continue;
      const gap = Math.abs(o.x - eye.x) - o.W / 2;
      if (gap > 0) o.x < eye.x ? (dl = Math.min(dl, gap)) : (dr = Math.min(dr, gap));
    }
    mx.wall(0, dl, open);
    mx.wall(1, dr, open);
  }

  /** Что делают колёса и тормоза */
  tyres(c, W, wreck) {
    if (wreck) {
      const k = 0.7 * sat(wreck.scr / 12);
      return { sk0: k, sk1: k, sk2: k, sk3: k, slide: 12, bite: 0, pad: 0, abs: 0 };
    }
    const n = W.length || 1,
      sum = f => W.reduce((a, w) => a + f(w), 0) / n;
    return {
      sk0: W[0] ? cry(W[0]) : 0,
      sk1: W[1] ? cry(W[1]) : 0,
      sk2: W[2] ? cry(W[2]) : 0,
      sk3: W[3] ? cry(W[3]) : 0,
      slide: W.reduce((a, w) => Math.max(a, (w.rho ?? 0) > 0.7 ? (w.slide ?? 0) : 0), 0),
      bite: sum(w => smooth(0.2, 0.9, w.rho ?? 0)),
      pad: Math.max(c.ctl.brake ?? 0, 0.5 * (c.ctl.hand ?? 0)),
      abs: sum(w => (w.abs ? 1 : 0)),
    };
  }
  /** Откуда бьёт воздух: ветер и занос дают шум с одной стороны, машина впереди — порывы */
  air(G, c, v, wreck) {
    if (wreck || v < 4) return { side: 0, wake: 0 };
    let wake = 0;
    for (const o of G.tr.movers) {
      if (o.state === 'off' || o.s < c.s) continue;
      const gap = o.s - c.s - (o.L + c.L) / 2,
        reach = o.big ? 36 : 18;
      if (gap < reach && gap > 0)
        wake = Math.max(wake, (o.big ? 1 : 0.4) * (1 - gap / reach) * sat(1.4 - Math.abs(o.x - c.x) / 1.7));
    }
    return { side: clamp((3 * (c.vy ?? 0) - 1.4 * G.wind.x) / Math.max(v, 12), -1, 1), wake: wake * sat(v / 24) };
  }
  /** Чужая машина прошла мимо: удар воздуха. Он тем сильнее, чем быстрее разошлись и чем ближе; встречные бьют втрое */
  blasts(G, q) {
    const { eye } = q,
      mine = q.view === 'walk' ? 0 : (G.car.vS ?? 0);
    for (const o of G.tr.movers) {
      if (o.state === 'off') continue;
      const ds = o.s - eye.s,
        was = this.met.get(o);
      this.met.set(o, ds);
      if (was === undefined || was * ds > 0 || Math.abs(was - ds) > 6) continue;
      const gap = Math.abs(o.x - eye.x) - o.W / 2 - 0.5,
        rel = Math.abs(mine - o.v * (o.dir || 1));
      if (gap > BLAST || rel < 6) continue;
      const k = (rel / 42) ** 1.6 * (1.15 / (0.75 + Math.max(0, gap))) * (o.big ? 1.5 : 1);
      if (k > 0.04)
        this.strike('gust', Math.min(1.5, k), clamp((o.x - eye.x) * 0.4, -0.85, 0.85), BUS.OUT, {
          big: o.big,
          dt: o.L / rel,
        });
    }
  }
  /** Щётка: как быстро она идёт по стеклу; в крайних точках стучит */
  wipe(G, q) {
    if (!q.cab || q.pause) return ((this.blade = null), 0);
    const at = G.kit.wipers.phase,
      was = this.blade ?? at,
      place = x => 1 - Math.abs(2 * x - 1);
    this.blade = at;
    if (was > at || was >= 0.5 !== at >= 0.5) this.strike('wipeEnd', 0.8, at >= 0.5 ? 0.3 : -0.3);
    return Math.min(1.2, Math.abs(place(at) - place(was)) / Math.max(q.dt, 1e-3) / 2.4);
  }
  /** Капли, которые в этом кадре ударили по машине: их считает water/contact.js */
  drops(kit) {
    const a = kit.contact.say;
    if (!a.length) return undefined;
    const out = Float32Array.from(a);
    a.length = 0;
    return out;
  }

  /** Каждое колесо, переехавшее трещину, край заплатки или выбоину, стучит в свой миг */
  joints(wear, at, W, v, dt) {
    at.forEach(([x, s, on], i) => {
      const a = this.wheels[i];
      this.wheels[i] = s;
      if (a === undefined || !on || v < 1.5 || s <= a || s - a > 5) return;
      const done = new Set(),
        hit = (where, h) => {
          if (where <= a || where > s) return;
          const k = Math.min(1, 0.6 * (h / 0.009) ** 1.4 * (v / 25) ** 0.7);
          if (k > 0.04)
            this.strike('seam', k * (i < 2 ? 1 : 0.8), W[i].rx > 0 ? 0.35 : -0.35, BUS.IN, {
              at: ((where - a) / (s - a)) * dt,
            });
        };
      for (let k = Math.floor(a / BIT); k <= Math.floor(s / BIT); k++)
        for (const f of wear.around(k)) {
          if (done.has(f)) continue;
          done.add(f);
          if (f.form === 9) {
            if (x > f.xa && x < f.xb) hit(f.run(x), f.lift);
          } else if (Math.abs(x - f.x) < f.rx) {
            if (f.form === FORM.PATCH) {
              hit(f.s - f.rs, Math.abs(f.amp) * 0.9);
              hit(f.s + f.rs, Math.abs(f.amp) * 0.9);
            } else if (f.form === FORM.PIT) hit(f.s, -f.amp * 0.45);
          }
        }
    });
  }
  /** Ствол или столб у самой дороги на миг возвращает наш собственный шум: на скорости это слышно как «фш-фш» */
  trunks(T, eye, v) {
    const from = this.at?.s,
      s = eye.s;
    if (from === undefined || v < 8 || s <= from || s - from > 6) return;
    const pass = (x, gain) => {
      const d = Math.max(1, Math.abs(x - eye.x)),
        k = gain * sat((v - 6) / 34) * (2.6 / d) ** 1.4;
      if (k > 0.05) this.strike('swish', Math.min(1, k), clamp((x - eye.x) * 0.25, -0.9, 0.9), BUS.OUT);
    };
    for (let k = Math.floor(from / GLADE); k <= Math.floor(s / GLADE); k++) {
      const trunks = T.once('trunks', k, () => plants(T, k).all.filter(e => TALL.has(e.base)));
      for (const e of trunks) if (e.s > from && e.s <= s && Math.abs(e.x - eye.x) < 9) pass(e.x, 1);
    }
    const post = (Math.floor(s / LAMP_P - 0.5) + 0.5) * LAMP_P;
    if (post > from && T.int('KIND', s) === KIND.ROAD && T.val('lamp', s) > 0.02) pass(POST, 0.7);
  }

  /** Самые слышные вокруг: ближе, быстрее, тяжелее */
  loudest(G, ear) {
    const list = [];
    for (const o of G.tr.movers) {
      if (o.state === 'off' || o.dark) continue;
      const D = Math.hypot(o.s - ear.s, o.x - ear.x);
      if (D < FAR) list.push([((o.big ? 2 : 1) * (0.25 + Math.abs(o.v) / 40)) / (D + 4), o]);
    }
    return list
      .sort((a, b) => b[0] - a[0])
      .slice(0, VOICES)
      .map(q => q[1]);
  }
  /** Соседние машины: громкость и глухота от расстояния, тон от встречной скорости, обороты от передачи */
  near(G, q) {
    const ear = q.eye,
      mine = q.view === 'walk' ? 0 : G.car.vS || 0,
      near = this.loudest(G, ear),
      { set, was } = this,
      wet = sat(G.kit.shared.uWet.value);
    set.forEach((o, i) => o && !near.includes(o) && (set[i] = null));
    return set.map((o, i) => {
      let fresh = false;
      if (!o) {
        o = near.find(n => !set.includes(n));
        if (!o) return null;
        set[i] = o;
        was[i] = Math.abs(o.v);
        fresh = true;
      }
      const ds = o.s - ear.s,
        dx = o.x - ear.x,
        D = Math.hypot(ds, dx, 1.5),
        closing = clamp(((mine - o.v * (o.dir || 1)) * ds) / D, -70, 70), // плюс — сближаемся
        v = Math.abs(o.v),
        pan = clamp(dx / (Math.abs(ds) * 0.7 + 3.4), -0.9, 0.9);
      // остановилась фура — выдохнули тормоза
      if (o.big && was[i] > 0.6 && v <= 0.6 && !q.pause)
        this.strike('airbrake', 0.6 / (1 + D / 9), pan, BUS.OUT, { at: 0.2 });
      was[i] = v;
      const gear = o.big ? 9.5 : 11, // м/с на передачу
        rpm = o.big ? 850 + 900 * ((v % gear) / gear) * sat(v / 4) : 900 + 1500 * ((v % gear) / gear) + 22 * v;
      return {
        g: (1.25 * q.ts) / (1 + (D / 8) ** 1.6),
        pan,
        dop: SPEED / (SPEED - closing),
        v,
        rpm,
        big: o.big ? 1 : 0,
        air: clamp(9000 / (1 + D / 14), 700, 8000),
        wet,
        fresh,
      };
    });
  }
}
/** Скорость → громкость музыки: кривая общая для магнитолы и проверок */
export const swell = v => {
  const k = sat(v / 62); // на этой скорости, м/с, музыка в полный голос
  return smooth(0, 1, k) * 0.62 + k * 0.38;
};
