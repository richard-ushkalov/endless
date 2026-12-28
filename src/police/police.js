// Погоня. Розыск растёт, пока тебя видят: сначала один экипаж, потом пара, внедорожники и заслоны, борт с
// прожектором и лента с шипами, под конец перехватчики. Пропал из виду — ищут, и надо продержаться. Встал рядом
// с экипажем — задержан. Чем выше розыск, тем больше очков за каждый обгон.
import { Rng, damp, hash, lerp, sat } from '../rng.js';
import { Bars } from './bars.js';
import { Block } from './block.js';
import { Heli } from './heli.js';
import { LINES } from './radio.js';
import { Unit } from './unit.js';

const KM = 1 / 3.6;
/**
 * Пять ступеней розыска. crew — кого шлют, want — сколько экипажей разом, hands — сколько из них атакует, top —
 * предел скорости, м/с; bold — напор; rest — передышка между атаками, с; breath — на сколько секунд хватает
 * экипажа; at — с какой секунды погони; pay — множитель очков; hide — сколько секунд надо не попадаться на глаза
 */
const LAW = [
  {
    crew: ['patrol'],
    want: 1,
    hands: 1,
    top: 55,
    bold: 0.15,
    rest: 8,
    breath: 34,
    at: 0,
    pay: 1.5,
    hide: 5,
    moves: ['flank', 'front'],
  },
  {
    crew: ['patrol', 'patrol', 'mole'],
    want: 2,
    hands: 1,
    top: 59,
    bold: 0.4,
    rest: 6,
    breath: 40,
    at: 22,
    pay: 2,
    hide: 6,
    moves: ['flank', 'front', 'pit'],
  },
  {
    crew: ['patrol', 'jeep'],
    want: 3,
    hands: 1,
    top: 63,
    bold: 0.6,
    rest: 4.5,
    breath: 46,
    at: 55,
    pay: 2.5,
    hide: 7.5,
    moves: ['pit', 'ram', 'flank', 'front'],
  },
  {
    crew: ['patrol', 'jeep', 'mole'],
    want: 3,
    hands: 2,
    top: 67,
    bold: 0.8,
    rest: 3.6,
    breath: 52,
    at: 100,
    pay: 3,
    hide: 9,
    moves: ['pit', 'ram', 'flank', 'front'],
  },
  {
    crew: ['fast', 'jeep', 'fast'],
    want: 4,
    hands: 2,
    top: 74,
    bold: 1,
    rest: 2.8,
    breath: 60,
    at: 165,
    pay: 4,
    hide: 11,
    moves: ['pit', 'ram', 'front', 'flank'],
  },
];
const SPEEDING = { hw: 125, fork: 125, bridge: 125, ramp: 95, avenue: 95, touge: 95, field: 80 }; // км/ч: с какой скорости патруль срывается с места

export class Police {
  constructor(kit) {
    this.kit = kit;
    this.road = kit.track;
    this.bars = new Bars(kit, 9);
    this.heli = new Heli(kit, this);
    this.block = new Block(kit, this);
    this.units = [];
    this.law = LAW[0];
  }
  /** Поток с его машинами появляется раньше заезда: экипажи берут машины у него */
  bind(tr) {
    this.tr = tr;
    this.units = tr.units.map((c, i) => new Unit(this, c, i));
  }
  reset(G, seed) {
    this.G = G;
    if (!this.tr) this.bind(G.tr);
    for (const u of this.units) u.reset();
    this.r = new Rng(seed * 11 + 5);
    this.seed = seed;
    this.n = 0;
    this.on = false;
    this.level = 0;
    this.heat = 0;
    this.kept = 0; // сколько розыска осталось с прошлой погони
    this.time = 0;
    this.cool = this.hold = 0;
    this.search = false;
    this.beep = this.chirp = this.call = this.order = this.siren = 0;
    this.wall = this.frontal = 0;
    this.brakes = this.v0 = 0;
    this.at = 1500 + 900 * hash(seed, 31);
    this.said = {};
    this.line = null;
    this.zone = '';
    this.setLevel(1);
    this.block.reset();
    this.heli.reset();
  }
  setLevel(n) {
    this.level = n;
    this.law = LAW[n - 1];
  }
  /** Игрок свернул на другую дорогу: ось сместилась на dx */
  slide(dx) {
    for (const u of this.units) u.goal.x += dx;
    this.heli.slide(dx);
    this.block.reset();
  }
  /** Игрок ушёл полем на другую дорогу: экипажи остались на прежней */
  away() {
    for (const u of this.units) u.hide();
    this.heli.reset();
    this.block.reset();
    if (!this.on) return;
    if (!this.search) this.say('search');
    this.search = true;
    this.cool = Math.max(this.cool, 0.4);
  }
  /** Во сколько раз дороже обгоны */
  get pay() {
    return this.on ? this.law.pay : 1;
  }
  say(key, force) {
    const L = LINES[key];
    if (!L || (!force && this.line && this.line.t > 0.6)) return;
    const i = (this.said[key] = ((this.said[key] ?? (hash(this.seed, 36, L.length) * L.length) | 0) + 1) % L.length);
    this.line = { text: L[i], t: 1.6 + L[i].length * 0.055 };
    this.G.emit('radio', key, i);
  }

  step(G, dt) {
    const c = G.car,
      run = G.state === 'run';
    if (this.line && (this.line.t -= dt) <= 0) this.line = null;
    // как резко тормозит беглец: экипажи видят его стоп-сигналы
    this.brakes = damp(
      this.brakes,
      Math.max(0, ((this.v0 - Math.abs(c.vS)) / dt) * (Math.abs(c.vS) > 2 ? 1 : 0)),
      9,
      dt,
    );
    this.v0 = Math.abs(c.vS);
    // задели стоящего — он включается
    for (const u of this.units)
      if (u.waits && u.c.state === 'loose') {
        u.begin(run ? 'run' : 'home', 1);
        if (run && !this.on) this.start(G, 'start');
      }
    if (run) {
      if (!this.on) this.patrol(G, dt);
      else this.chase(G, dt);
    }
    for (const u of this.units) if (u.live) u.step(dt, c);
    this.clear(dt);
    this.sweep(c);
    this.block.step(G, dt);
    this.heli.step(G, dt);
  }

  /** Поток слышит сирену и уходит с дороги */
  clear(dt) {
    if ((this.siren -= dt) > 0) return;
    this.siren = 0.4;
    for (const u of this.units) if (u.hunts && u.dir > 0 && u.c.v > 14) this.tr.flow.ask(u.c, 95);
  }

  // ---------- патрули до погони
  patrol(G, dt) {
    const c = G.car,
      kmh = c.vS * 3.6,
      fast = kmh > SPEEDING[this.road.on(c.s).type],
      u = this.units.find(q => q.mode === 'wait' || q.mode === 'cruise');
    if (!u) return this.post(c, G.face);
    const d = u.c.s - c.s;
    if (u.mode === 'cruise') {
      // едет в потоке без надписей: выдаст себя, когда его обойдут
      if (d < 3 && d > -30 && fast) {
        u.mode = 'run';
        u.lights = true;
        u.rest = 4;
        this.start(G, 'mole');
      } else if (d < -60 || d > 700) {
        u.hide();
        this.next(c.s);
      }
      return;
    }
    if (d > 0 && d < 380 && (this.beep -= dt) <= 0) {
      // антирадар ловит луч заранее: есть время сбросить
      this.beep = lerp(0.16, 1.4, sat(d / 380));
      G.emit('det', 1 - d / 380);
    }
    if (d < 95 && d > -60 && fast) {
      u.begin('run');
      this.start(G, 'start');
    } else if (d < -90 || d > 900) {
      u.hide();
      this.next(c.s);
    }
  }
  /** Поставить следующий экипаж: с радаром на обочине или без надписей в потоке */
  post(c, face) {
    const T = this.road,
      s = c.s + 520,
      free = this.units.find(q => !q.live);
    if (face < 0 || s < this.at || !free) return;
    this.at = c.s + 700;
    const x = this.shoulder(s);
    if (x !== null && hash(this.seed, 33, ++this.n) < 0.6) return free.park('patrol', s, x, 0.02, 'wait');
    const lanes = T.lanes(s),
      l = lanes[lanes.length - 1];
    if (
      !['hw', 'bridge', 'avenue', 'touge', 'knot'].includes(T.on(s).type) ||
      T.tunnelAt(s) ||
      this.tr.block ||
      !this.tr.free(s, l, 14)
    )
      return;
    free.send('mole', s, T.laneX(l, s), 21, 1, 'cruise');
    free.lights = false;
  }
  /** Место на обочине, где можно поставить машину у метра s, или null */
  shoulder(s) {
    const T = this.road,
      type = T.on(s).type;
    if (type === 'field' || type === 'touge' || T.tunnelAt(s) || this.tr.block) return null;
    if (type === 'avenue' || type === 'fork' || type === 'ramp') return null;
    const w = T.nextWork(s - 60);
    if (w && s > w[0] - 260 && s < w[1] + 30) return null;
    if (T.sideR(s) - T.val('ER', s) < 2.3) return null;
    const p = this.tr.parked;
    if (p.state !== 'off' && Math.abs(p.s - s) < 40) return null;
    return T.sideR(s) - 1.35;
  }
  next(s) {
    this.at = s + 1500 + 2400 * hash(this.seed, 32, ++this.n);
  }

  // ---------- погоня
  start(G, line) {
    this.on = true;
    this.search = false;
    this.time = 0;
    this.heat = this.kept;
    this.cool = this.hold = 0;
    this.call = 7;
    this.order = 5;
    this.wall = 14;
    this.frontal = 25;
    this.kept = 0;
    let n = 1;
    while (n < LAW.length && this.heat >= LAW[n].at) n++;
    this.setLevel(n);
    this.say(line, true);
    G.osd.say('ПОГОНЯ', `очки ×${String(this.law.pay).replace('.', ',')}`);
    G.emit('cop');
  }
  chase(G, dt) {
    const c = G.car,
      L = this.law,
      hunters = this.units.filter(u => u.hunts);
    this.time += dt;
    // видит ли его хоть кто-нибудь
    let near = 1e9,
      close = 0;
    for (const u of hunters) {
      const d = Math.abs(u.c.s - c.s);
      near = Math.min(near, d);
      if (d < 15 && Math.abs(u.c.x - c.x) < 9) close++;
    }
    this.near = near;
    // первые секунды экипаж ещё разгоняется, но огни беглеца видит
    const seen = near < this.sight(c.s) * (this.time < 14 ? 2.2 : 1) || this.heli.sees;
    if (seen) {
      if (this.search) this.say('found');
      this.search = false;
      this.cool = Math.max(0, this.cool - dt * 0.7);
      this.heat += dt;
    } else {
      this.cool += dt / L.hide;
      if (!this.search && this.cool > 0.12) {
        this.search = true;
        this.say('search');
      }
      if (this.cool >= 1) return this.escape(G);
    }
    if (this.level < LAW.length && this.heat >= LAW[this.level].at) {
      this.setLevel(this.level + 1);
      this.say('level' + this.level, true);
      G.osd.say(`РОЗЫСК ${this.level}`, `очки ×${String(this.law.pay).replace('.', ',')}`);
      G.emit('heat', this.level);
      this.call = Math.min(this.call, 1.5);
    }
    // прижали: стоит рядом с экипажем
    const v = c.v.length();
    this.hold = v < 8 && close ? this.hold + dt * (0.3 + 0.13 * close) : Math.max(0, this.hold - dt * 0.7);
    if (this.hold >= 1) {
      this.say('bust', true);
      return G.bust();
    }
    if (near < 26 && (this.chirp -= dt) < 0) {
      this.chirp = 3 + 4 * this.r.next();
      G.emit('quack');
    }
    this.places(c);
    this.send(G, dt, hunters);
    this.charge(G, dt);
    this.command(G, dt, hunters);
  }
  /** Как далеко видно беглеца: на серпантине до поворота, в тумане до стены, во ржи — только вблизи */
  sight(s) {
    const T = this.road,
      type = T.on(s).type;
    if (this.G.car.lost > 0.5) return 24;
    return (
      (type === 'touge' ? 85 : type === 'field' ? 130 : type === 'avenue' ? 170 : 210) *
      (1 - 0.45 * sat(T.val('fog', s) * 110 - 0.4)) *
      (this.G.lamps ? 1 : 0.55)
    );
  }
  /** Подмога */
  send(G, dt, hunters) {
    const coming = this.units.filter(u => u.mode === 'ready').length;
    if (hunters.length + coming >= this.law.want || (this.call -= dt) > 0 || this.search) return;
    this.call = 5 + 4 * this.r.next();
    const u = this.units.find(q => !q.live),
      c = G.car,
      T = this.road,
      f = G.face;
    if (!u) return;
    const kind = this.law.crew[this.r.int(this.law.crew.length)],
      ahead = this.r.next() < 0.45,
      s1 = c.s + 540 * f,
      x = ahead && f > 0 ? this.shoulder(s1) : null;
    if (x !== null) u.park(kind, s1, x, 0.02, 'ready');
    else {
      const s = c.s - 215 * f;
      if (s < 40 || T.tunnelAt(s) !== T.tunnelAt(c.s)) return;
      const lane = [...T.lanes(s)].reverse().find(l => this.tr.free(s, l, 12));
      if (lane === undefined) return;
      u.send(kind, s, T.laneX(lane, s), Math.min(this.law.top, Math.max(24, c.vS * f + 9)), f);
    }
    if (hunters.length) this.say('backup');
  }
  /** Тяжёлый внедорожник навстречу по нашей стороне: успей уйти в другой ряд */
  charge(G, dt) {
    if (this.level < 4 || this.search || (this.frontal -= dt) > 0) return;
    this.frontal = 5;
    const c = G.car,
      T = this.road,
      s = c.s + 560,
      u = this.units.find(q => !q.live),
      lanes = T.lanes(s);
    if (
      !u ||
      G.face < 0 ||
      c.vS < 20 ||
      lanes.length < 3 ||
      T.on(s).type === 'fork' ||
      T.tunnelAt(s) ||
      this.block.zone ||
      this.tr.block
    )
      return;
    const l = lanes[lanes.length - 1 - this.r.int(2)];
    if (!this.tr.free(s, l, 16)) return;
    u.send('jeep', s, T.laneX(l, s), 20, -1, 'ram');
    this.frontal = 26 + 16 * this.r.next();
    this.say('ram', true);
  }
  /** Кому и когда атаковать */
  command(G, dt, hunters) {
    for (const u of this.units)
      if (u.mode === 'ready') {
        const d = (u.c.s - G.car.s) * G.face;
        if (d < 120 + G.car.vS * 0.9) u.begin('run', G.face);
      }
    if ((this.order -= dt) > 0 || this.search) return;
    this.order = 0.3;
    if (hunters.filter(u => u.busy).length >= this.law.hands) return;
    const c = G.car,
      T = this.road,
      set = hunters.filter(u => u.mode === 'run' && u.role === 'tail' && u.rest <= 0 && u.gapNow < 24);
    if (!set.length || c.vS * G.face < 9) return;
    const u = set[this.r.int(set.length)],
      M = this.law.moves,
      wide = T.lanes(c.s).length > 1;
    let role = M[this.r.int(M.length)];
    if (!wide && (role === 'front' || role === 'flank')) role = this.level > 1 ? 'pit' : 'ram';
    // с какой стороны больше места
    const l = c.x - T.sideL(c.s, c.x),
      r = T.sideR(c.s, c.x) - c.x,
      side = l < 3.2 ? 1 : r < 3.2 ? -1 : this.r.next() < r / (l + r) ? 1 : -1;
    u.attack(role, side);
  }
  /** Очередь у места остановки: кто ближе, тот и встаёт первым */
  places(c) {
    this.rank = this.units
      .filter(u => u.mode === 'run')
      .sort((a, b) => Math.abs(a.c.s - c.s) - Math.abs(b.c.s - c.s) || a.i - b.i);
  }
  place(u) {
    return this.rank ? Math.max(0, this.rank.indexOf(u)) : 0;
  }
  /** Экипаж разбит */
  lost(u) {
    if (!this.on) return;
    this.heat += 9;
    const G = this.G;
    if (G.state === 'run' && Math.abs(u.c.s - G.car.s) < 220) {
      const p = 400 * this.level;
      G.score += p;
      G.osd.say('МИНУС ЭКИПАЖ', '+' + p);
    }
    this.say('down', true);
  }
  escape(G) {
    const p = Math.round(((600 + 28 * Math.min(200, this.time)) * this.law.pay) / 50) * 50;
    G.score += p;
    G.osd.say('ОТОРВАЛСЯ', '+' + p, true);
    G.emit('take', 12, true, 0);
    this.say('escape', true);
    this.on = this.search = false;
    this.cool = this.hold = 0;
    this.kept = this.heat * 0.45;
    this.next(G.car.s);
    this.block.lift();
    for (const u of this.units) {
      if (u.hunts) {
        u.mode = 'home';
        u.lights = false;
      } else if (u.mode === 'ready') u.mode = 'wait';
    }
  }
  /** Убрать тех, кого уже не видно */
  sweep(c) {
    const f = this.G.face;
    for (const u of this.units) {
      if (!u.live) continue;
      const d = (u.c.s - c.s) * f;
      if (
        this.tr.apart.passed(u.c) || // проскочил развилку по другой дороге
        d < (u.mode === 'dead' || u.mode === 'wait' || u.mode === 'block' ? -160 : u.mode === 'home' ? -170 : -330) ||
        d > 860
      )
        u.hide();
      else if (u.mode === 'run' && u.tired > 1 && d < -170) u.hide();
    }
  }

  // ---------- картинка и надписи
  /** Маячки. Возвращает ближайший горящий: он светит в салон и в зеркала */
  draw(G) {
    const B = this.bars,
      g = this.tr.guard;
    B.begin();
    for (const u of this.units) if (u.live && u.c.state !== 'off') B.put(G, u.c, u.i, u.lights, u.kind.hidden);
    if (g.state !== 'off') B.put(G, g, 8, true, false);
    this.heli.draw(G);
    this.block.draw(G);
    return B.best;
  }
  hud(h) {
    if (this.line) h.line = this.line.text;
    if (!this.on) return;
    h.chase = {
      level: this.level,
      search: this.search,
      cool: sat(this.cool),
      hold: sat(this.hold),
      near: this.near,
    };
  }
}
