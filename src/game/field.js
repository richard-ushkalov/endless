// Открытое поле. Съехал с дороги в рожь — стены нет: рожь выше машины, и что за ней, не видно. Пока игрок едет вслепую,
// впереди, поперёк его хода, строится новая дорога в другом месте. Когда от прежней он уже далеко, меняются оси, в которых
// записан мир, а машина, колея и сама рожь остаются на месте. Проскочил мимо или передумал — дорога найдётся и там.
// Всё считается в тактах: на каком такте дорога готова, не зависит от того, сколько кадров нарисовали.
import { Road } from '../road/road.js';
import { SHAPE } from '../road/plan.js';
import { Shift, hop } from '../road/hop.js';
import { clamp, hash, lerp } from '../rng.js';
import { across } from './across.js';

const OUT = 4, // м от кромки: съехал всерьёз, пора строить
  GONE = 10, // отсюда прежней дороги не видно, и земля у обеих дорог одна
  LATE = 9, // с: если до дороги дальше, значит, едет мимо
  WORK = 2, // кусочков новой дороги за такт
  KINDS = ['grove', 'alley', 'hw'],
  MOODS = { grove: 'grove', alley: 'alley', hw: 'forest' },
  mod = (a, n) => ((a % n) + n) % n;

/** Где кончается асфальт у дороги такого вида */
const brink = (type, side) => {
  const S = SHAPE[type],
    n = side > 0 ? 32 - Math.clz32(S.open) : 31 - Math.clz32(S.open & -S.open);
  return S.l0 + S.lw * n + (side > 0 ? S.ar : -S.al);
};

export class Field {
  constructor(kit) {
    this.kit = kit;
    this.road = kit.track;
    this.spare = new Road(kit.track.seed, kit.track.only); // здесь строится новая дорога и ждёт прежняя
  }
  reset() {
    this.jobs = null;
    this.has = ''; // что лежит в запасной: ничего, план или прежняя дорога
    this.lose = 0;
    this.n = 0; // сколько дорог уже построено
    this.last = '';
  }

  after(G, dt) {
    const T = this.road,
      c = G.car,
      q = this.way(T, c.x, c.s, c.v.x, c.vS);
    if (G.state !== 'run' || !q || q.out < OUT) {
      // на дороге: недостроенная не нужна, а прежнюю помним
      if (this.has === 'plan' && (!q || q.out < 0)) this.has = '';
      this.lose = 0;
      return;
    }
    if (this.jobs && this.has === 'plan')
      for (let i = 0; i < WORK && this.jobs; i++) if (this.jobs.next().done) this.jobs = null;
    if (Math.hypot(c.v.x, c.v.z) < 2) return;
    this.lose = q.meets ? 0 : this.lose + dt;
    if (this.lose < (T.from ? 0.8 : 0.1)) return;
    if (this.has !== 'plan') {
      if (this.has === 'old' && q.out > GONE && this.meets(G)) return this.cross(G);
      return this.plan(G);
    }
    if (this.jobs || q.out < GONE) return;
    if (this.meets(G) || q.out > 260) this.cross(G);
    else this.plan(G); // пока строили, свернул в другую сторону
  }
  /** Что впереди у того, кто едет по ржи вдоль дороги T: сколько до кромки и выедет ли он на неё. null — он не в поле */
  way(T, x, s, vx, vs) {
    const side = x > 0 ? 1 : -1;
    if (T.rye(side, s) < 0.5 || T.deep(side, s) < 300) return null;
    const out = side > 0 ? x - T.val('BR', s) : T.val('BL', s) - x,
      t = side * vx < -0.5 ? out / (-side * vx) : 1e3,
      at = s + vs * t,
      F = T.from,
      q = T.on(s),
      last = F && s < F.until ? F.until - 60 : q.s1 - 90,
      first = F && s < F.until ? F.base * 512 + 400 : q.s0 + 90;
    return { side, out, t, meets: t < LATE && at < last && at > first };
  }
  /** Приведёт ли нынешний ход к дороге, которая лежит в запасной */
  meets(G) {
    const { x, s, v, vS } = G.car,
      p = hop(this.road, x, s, this.spare, this.near(s)),
      c = Math.cos(p.turn),
      n = Math.sin(p.turn),
      q = this.way(this.spare, p.x, p.s, v.x * c + vS * n, vS * c - v.x * n);
    return !!q && q.meets && q.out > GONE && q.t > 1.2;
  }
  /** Из ржи выезжают вслепую: к этому времени на дороге напротив не должно быть никого */
  clear(G) {
    const c = G.car,
      q = this.way(this.road, c.x, c.s, c.v.x, c.vS);
    if (!q) return;
    const t = Math.min(q.t, LATE),
      at = c.s + c.vS * t;
    for (const o of G.tr.cars) {
      if (o.state === 'off') continue;
      const a = o.s + o.v * (t - 2),
        b = o.s + o.v * (t + 4);
      if (Math.max(a, b) > at - 40 && Math.min(a, b) < at + 90) G.tr.hide(o);
    }
  }
  near(s) {
    return this.has === 'old' ? this.left : s;
  }

  /** Новая дорога: ляжет поперёк хода машины, до неё пять секунд езды */
  plan(G) {
    const T = this.road,
      c = G.car,
      n = ++this.n,
      h = k => hash(G.seed, 9100 + k, n),
      kinds = KINDS.filter(k => k !== (this.last || T.on(c.s).type)),
      type = kinds[(h(1) * kinds.length) | 0],
      // на шоссе можно выехать только справа: слева у него отбойник и встречные
      side = type === 'hw' || h(2) < 0.6 ? 1 : -1,
      v = Math.hypot(c.v.x, c.v.z),
      course = T.val('H', c.s) + Math.atan2(c.v.x, c.vS),
      a = 0.36 + 0.24 * h(3), // под таким углом он к ней подъедет
      H = course + side * a,
      L = clamp(v * 5, 85, 180),
      x = brink(type, side) + side * L * Math.sin(a),
      cos = Math.cos(H),
      sin = Math.sin(H),
      base = Math.floor((c.s - 700) / 512),
      back = c.s - base * 512,
      p = T.spot(c.x, c.s, {}),
      at = Math.round(c.s + L * Math.cos(a)),
      f = T.taken(c.s).length + 1;
    this.type = type;
    this.has = 'plan';
    this.lose = 0;
    this.spare.start(G.seed, T.only, T.taken(c.s) + 'x', {
      base,
      pose: [H, p.x - cos * x - sin * back, T.level(T.on(c.s)), p.z - sin * x + cos * back],
      at,
      until: at + Math.round(lerp(150, 280, h(4))),
      ...{ side, type, f, mood: MOODS[type] },
      key: mod((G.seed ^ (n * 0x9e3779b1)) | 0, 0x7fffffff),
    });
    this.jobs = this.spare.jobs(c.s - 210, c.s + 1160);
  }
  /** Запасная дорога становится своей, а своя — запасной */
  cross(G) {
    const { road: T, spare } = this,
      c = G.car,
      M = new Shift(T, c.x, c.s, spare, this.near(c.s)),
      left = c.s,
      fresh = this.has === 'plan';
    across(G, M, () => T.swap(spare));
    this.clear(G);
    this.left = left;
    this.has = 'old';
    this.lose = 0;
    this.last = fresh ? this.type : '';
  }
}
