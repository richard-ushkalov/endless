// Соперник из таблицы рекордов. Когда до чужого рекорда остаётся несколько тысяч очков, на дорогу выезжает машина, на
// которой его поставили: нагоняет сзади или трогается с обочины и шашкует рядом. Рекорд взят — она либо отстаёт, либо,
// пытаясь отыграться, разбивается. Всё считается в тактах: одна трасса и одна таблица дают один и тот же заезд.
import { Rng, clamp, hash, lerp, sat } from '../rng.js';
import { Racer } from '../traffic/racer.js';
import { TABLE } from './table.js';

const NEAR = 3000, // за сколько очков до рекорда выезжает; ещё до MORE сверху — у каждого по-своему
  MORE = 2000,
  BACK = 100, // появляется в стольких метрах позади
  TOP = 92, // м/с: быстрее не едет
  THINK = 0.08,
  SHOW = 4; // сколько секунд видна строка о том, чем кончилось

export class Rival extends Racer {
  constructor(G) {
    super(G.tr.duel);
    this.G = G;
    this.wall = 1.75;
    this.reset(G, G.seed);
  }
  get tr() {
    return this.G.tr;
  }
  get brakes() {
    return this.G.police.brakes;
  }
  reset(G, seed) {
    this.r = new Rng(seed * 13 + 7);
    this.k = TABLE.length - 1; // чей рекорд следующий: снизу вверх
    this.mode = 'off'; // stand — ждёт на обочине, race — едет рядом, push — рвётся вперёд, slip — не видит машину впереди, spin — сорвался, home — отстаёт, dead — разбит
    this.t = this.think = this.flip = this.wave = 0;
    this.rest = 6; // передышка до следующего, с
    this.side = 1;
    this.prey = null;
    this.news = null; // { who, text, t } — чем кончилось с прошлым
    this.c.unit = this;
    this.pilot.reset();
  }
  /** Игрок свернул на другую дорогу: ось сместилась на dx */
  slide(dx) {
    this.goal.x += dx;
  }
  hide() {
    this.tr.hide(this.c);
    this.mode = 'off';
    this.prey = null;
  }
  get live() {
    return this.mode !== 'off' && this.mode !== 'dead';
  }

  step(G, dt) {
    const me = G.car,
      c = this.c;
    if (this.news && (this.news.t -= dt) <= 0) this.news = null;
    if (G.state === 'run' && !G.own) this.queue(G, dt);
    if (this.mode === 'off') return;
    this.t += dt;
    const d = (this.gap = me.s - c.s); // больше нуля — игрок впереди
    if (this.mode === 'stand') {
      if (c.state === 'loose' || d > -(90 + me.vS * 1.1)) this.go('race');
      return;
    }
    const b = c.body;
    if (!b) return this.hide();
    if (c.mind.out && this.mode !== 'dead') {
      if (Math.abs(d) < 260) this.tell(this.who, 'авария');
      this.mode = 'dead';
      this.t = 0;
    }
    if (d > (this.mode === 'race' ? 420 : 170) || d < -640 || G.tr.apart.passed(c)) return this.hide();
    if (this.mode === 'dead') return;
    if ((this.think -= dt) <= 0) {
      this.think = THINK;
      this.plan(me, d);
    }
    c.haz = this.mode === 'home' && this.t < 1.7 ? 1 : 0; // «спасибо» аварийкой
    c.hl = this.wave > 0 ? 1 : 0;
    this.wave -= dt;
    if (this.mode === 'spin') return this.skid(b, dt);
    const g = this.goal;
    this.pilot.step(
      dt,
      b,
      g.x,
      Math.min(g.v, TOP),
      this.road.curv(b.s),
      1,
      290 * (1 + 1.1 * sat((d - 20) / 70)),
      this.mode === 'home' ? 1 : 1.3,
    );
    c.brk = b.ctl.brake > 0.12 ? 1 : 0;
    c.lane = c.tl = this.road.nearest(c.x, c.s);
  }

  // ---------- кто следующий
  queue(G, dt) {
    const who = TABLE[this.k];
    if (!who) return;
    const left = who.score - G.score;
    if (left <= 0) return this.beat(G, who);
    if (this.mode !== 'off' || (this.rest -= dt) > 0 || left > NEAR + MORE * hash(G.seed, 71, this.k)) return;
    this.enter(G, who);
  }
  /** Выезжает: трогается с обочины впереди или нагоняет сзади. Если сейчас негде — попробует чуть позже */
  enter(G, who) {
    const T = this.road,
      { tr, c } = this,
      me = G.car,
      ahead = me.s + 420,
      back = me.s - BACK;
    this.rest = 1.5;
    if (G.face < 0 || me.vS < 17 || T.on(me.s).type === 'field' || T.on(ahead).type === 'field' || me.lost > 0) return;
    const x = this.r.next() < 0.45 ? tr.shoulder(ahead) : null,
      lane = [...T.lanes(back)].find(l => tr.free(back, l, 11));
    if (x === null && (lane === undefined || back < T.home + 30 || T.tunnelAt(back) !== T.tunnelAt(me.s))) return;
    this.who = who;
    tr.setType(c, who.car, 4000 + this.k);
    c.view.livery(0, ...who.paint);
    c.view.u.uDirt.value = 0.35;
    Object.assign(c, { bl: 0, brk: 0, haz: 0, hl: 0, k: 1, off: 0, w: 0, min: 9, seen: true, dir: 1, a: 0 });
    c.id = 9900 + this.k;
    c.fl = c.slow = c.mad = 0;
    if (x !== null) {
      Object.assign(c, { s: ahead, x, yaw: 0.02, v: 0, state: 'parked', lane: 9, tl: 9 });
      this.mode = 'stand';
      this.t = 0;
      c.haz = 1;
    } else {
      Object.assign(c, { s: back, x: T.laneX(lane, back), yaw: 0, v: me.vS + 14, state: 'drive', lane, tl: lane });
      this.go('race');
    }
    G.emit('rival', who);
  }
  /** Тронулся: машину берёт физика */
  go(mode) {
    const c = this.c,
      b = c.state === 'loose' ? c.body : this.tr.loose(c);
    b.grip = 0.95;
    b.ctl.hand = 0;
    c.mind.reset(0.4, true);
    c.haz = 0;
    this.mode = mode;
    this.t = this.think = 0;
    this.pilot.reset();
  }
  /** Рекорд взят */
  beat(G, who) {
    const place = this.k + 1;
    this.k--;
    this.rest = 5;
    this.tell(who, `позади, ты ${place}-й`, true);
    G.emit('beat', place);
    if (this.mode === 'stand') return this.hide();
    if (this.mode !== 'race') return;
    this.mode = this.r.next() < 0.5 ? 'push' : 'home';
    this.t = 0;
  }
  tell(who, text, won) {
    this.news = { who, text, won, t: SHOW };
  }

  // ---------- решение
  plan(me, d) {
    const { goal: g, c } = this,
      T = this.road,
      pv = me.vS - 0.4 * this.brakes;
    g.x = c.x;
    this.brake = lerp(2.3, 3.2, sat((d - 25) / 45)); // отстал — рискует больше
    if (this.mode === 'home') {
      const L = T.lanes(c.s);
      g.x = T.laneX(L[L.length - 1], c.s);
      g.v = this.t > 25 ? 60 : Math.min(24, Math.max(14, me.vS - 6));
      return this.pick(me, false);
    }
    if (this.mode === 'push') {
      // уходит вперёд, чтобы не ронять игрока вместе с собой, и только там ошибается
      g.v = pv + 16;
      if (d < -62 || this.t > 7) {
        this.mode = 'slip';
        this.t = 0;
      }
      return this.pick(me, false, q => this.weave(q, me, d));
    }
    if (this.mode === 'slip') return this.slip(me, pv);
    // шашкует: то борт о борт, то на пару корпусов впереди
    const lead = 17 + 13 * Math.sin(this.t * 0.26 + 1.1);
    if ((this.flip -= THINK) <= 0) {
      this.flip = 1.8 + 2.6 * this.r.next();
      this.side = -this.side;
    }
    g.v = d > 40 ? pv + 8 + 0.09 * d : pv + clamp((d + lead) * 0.42, -8, 11);
    if (pv < 14) g.v = Math.max(g.v, d < -90 ? 12 : 21); // игрок встал: далеко не уезжает, но и не ждёт колом
    if (d > 7 && d < 45 && Math.abs(c.x - me.x) < 1.6 && this.wave < -1.4) this.wave = 0.7; // моргает: пусти
    this.pick(me, false, q => this.weave(q, me, d));
  }
  /** На развилке остаётся на главной дороге: кто свернул, тот поехал один */
  lines(want) {
    const T = this.road,
      s = this.c.s,
      all = super.lines(want),
      fork = T.forkNear(s + 220, 230);
    if (!fork || T.cut?.s === fork.nose) return all;
    const last = T.laneX(3, s) + 0.4;
    return all.filter(x => x < last);
  }
  /** Чем хороша линия q: не перед самым носом у игрока и в ту сторону, куда его сейчас несёт */
  weave(q, me, d) {
    return (Math.abs(q - me.x) < 2.5 && d > -24 ? -4 : 0) + (this.side * (q - this.c.x) > 1 ? 1.6 : 0);
  }
  /** Смотрит в зеркало, а не вперёд: выбирает ряд с машиной и не успевает затормозить */
  slip(me, pv) {
    const { goal: g, c } = this;
    let q = this.prey;
    if (!q || q.state !== 'drive' || q.s < c.s) {
      q = null;
      for (const o of this.tr.cars) {
        const far = o.s - c.s;
        if (o.state === 'drive' && o.dir > 0 && far > 22 && far < 130 && (!q || o.s < q.s)) q = o;
      }
      this.prey = q;
    }
    if (q) {
      g.x = q.x + 0.45 * this.side;
      g.v = Math.min(pv + 14, q.v + 27);
    } else {
      g.v = pv + 6;
      this.pick(me, false);
    }
    if (this.t > 6) {
      this.mode = 'spin';
      this.t = 0;
    }
  }
  /** Дёрнул ручник на полном ходу */
  skid(b, dt) {
    const u = b.ctl;
    this.pilot.turn(dt, 0.5 * this.side);
    u.steer = this.pilot.steer;
    u.brake = 0;
    u.hand = this.t < 0.9 ? 1 : 0;
    b.tow = 0;
    if (this.t > 1.1) {
      this.mode = 'home';
      this.t = 2;
    }
  }

  /** Строка наверху кадра: кто едет рядом и сколько очков до него осталось */
  hud(h, G) {
    if (this.news) h.rival = { who: this.news.who, text: this.news.text, k: this.news.won ? 1 : 0 };
    else if (this.live && this.who === TABLE[this.k]) {
      const left = Math.max(0, this.who.score - G.score);
      h.rival = { who: this.who, left, k: sat(1 - left / (NEAR + MORE)) };
    }
  }
}
