// Заслон: машины поперёк рядов, красные фальшфейеры и лента с шипами. Проход есть всегда, но ведёт к нему
// другой ряд, чем кажется издалека: лента лежит как раз перед проходом.
import * as THREE from 'three';
import { Build } from '../road/build.js';
import { hash, sat } from '../rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  AHEAD = 640, // м: ставят там, где ещё не видно
  PASS = 3.5, // м: ширина прохода
  STRIP = 0.42; // м: ширина ленты вдоль дороги

/** Лента длиной метр по x: резиновое полотно и ряды шипов, на концах жёлтые колодки */
function strip() {
  const b = new Build(),
    K = [0.016, 0.016, 0.017, 0],
    S = [0.55, 0.56, 0.58, 1];
  b.box(0, 0.012, 0, 1, 0.02, STRIP, K);
  for (let i = 0; i < 30; i++)
    for (let j = 0; j < 4; j++) {
      const x = -0.49 + (i + (j % 2) * 0.5) * 0.0333,
        z = -0.15 + j * 0.1;
      b.tube(V(x, 0.02, z), V(x + 0.001, 0.062, z), 0.0016, 0.0002, S, 3);
    }
  return b;
}
function ends() {
  const b = new Build();
  b.box(0, 0.05, 0, 0.2, 0.1, STRIP + 0.06, [0.62, 0.42, 0.02, 0]);
  for (const x of [-0.055, 0.055]) b.box(x, 0.05, 0, 0.035, 0.103, STRIP + 0.063, [0.02, 0.02, 0.02, 0]);
  b.box(0, 0.05, STRIP / 2 + 0.035, 0.16, 0.05, 0.008, [1, 0.12, 0.05, 5]);
  return b;
}
function flare() {
  return new Build()
    .tube(V(-0.12, 0.018, 0), V(0.1, 0.018, 0), 0.015, 0.015, [0.35, 0.03, 0.02, 0], 6)
    .tube(V(0.1, 0.018, 0), V(0.15, 0.024, 0), 0.014, 0.004, [1, 0.16, 0.07, 25], 6);
}

export class Block {
  constructor(kit, police) {
    this.kit = kit;
    this.P = police;
    const inst = (b, n) => kit.works.inst(b, n);
    this.mStrip = inst(strip(), 2);
    this.mEnds = inst(ends(), 4);
    this.mFlare = inst(flare(), 12);
    this.reset();
  }
  reset() {
    this.zone = null;
    this.k = 0;
    if (this.P.tr) this.P.tr.gate = null;
  }
  /** Можно ли перекрыть дорогу у метра s */
  fits(s) {
    const T = this.P.road,
      type = T.on(s).type,
      lanes = T.int('M', s);
    if ((type !== 'hw' && type !== 'bridge' && type !== 'avenue') || T.lanes(s).length < 3) return false;
    for (const d of [-150, -100, -50, 40, 90])
      if (T.int('M', s + d) !== lanes || T.on(s + d).type !== type) return false;
    if (!T.clear(s - 170, s + 60) || T.nearGas(s, 120) || T.nearBridge(s, 40)) return false;
    const w = T.nextWork(s - 200);
    if (w && s > w[0] - 320 && s < w[1] + 120) return false;
    if (type === 'avenue') {
      const a = T.nextCrossing(s),
        b = T.nextCrossing(s, -1);
      if ((a && a.s - s < 34) || (b && s - b.s < 44)) return false;
    }
    return Math.abs(T.curv(s)) < 0.003 && Math.abs(T.curv(s - 90)) < 0.003;
  }
  build(G) {
    const P = this.P,
      T = P.road,
      c = G.car,
      idle = P.units.filter(u => !u.live);
    let s = 0;
    for (let d = AHEAD; d < AHEAD + 200 && !s; d += 24) if (this.fits(c.s + d)) s = c.s + d;
    if (!s || idle.length < 3) return false;
    const k = ++this.k,
      h = i => hash(P.seed, 640 + i, k),
      lanes = T.lanes(s),
      gap = lanes[(h(0) * lanes.length) | 0],
      gx = T.laneX(gap, s),
      l = T.wallL(s),
      r = T.wallR(s),
      yaw = 1.02,
      A = Math.cos(yaw) * 1.82 + Math.sin(yaw) * 4.65,
      crew = [];
    for (const side of [-1, 1])
      for (
        let x = gx + side * (PASS / 2 + A / 2);
        side < 0 ? x - A / 2 > l - 0.9 : x + A / 2 < r + 0.9;
        x += side * (A + 0.2)
      )
        crew.push([x, side]);
    crew.sort((a, b) => Math.abs(a[0] - gx) - Math.abs(b[0] - gx));
    crew.length = Math.min(3, crew.length);
    crew.forEach(([x, side], i) => {
      const u = idle[i];
      u.park(
        P.level > 3 && i === 0 ? 'jeep' : 'patrol',
        s + (h(5 + i) - 0.5) * 2,
        x,
        side * (yaw + 0.16 * (h(8 + i) - 0.5)),
        'block',
      );
    });
    const Z = (this.zone = {
      s,
      gx,
      gap,
      crew: idle.slice(0, crew.length),
      strips: [],
      flares: [],
      t: 0,
      passed: false,
      first: s,
    });
    // лента перед проходом: обойти её можно только соседними рядами
    let way = gap;
    if (P.level > 3) {
      const free = lanes.filter(i => Math.abs(i - gap) > 1),
        to = free.length ? free[(h(1) * free.length) | 0] : lanes.find(i => i !== gap),
        side = Math.sign(gap - to),
        lw = T.val('LW', s),
        a = T.laneX(to, s) + side * lw * 0.55,
        edge = side > 0 ? r - 0.3 : l + 0.3,
        at = s - (P.level > 4 ? 52 : 64);
      way = to;
      Z.strips.push({ s: at, x0: Math.min(a, edge), x1: Math.max(a, edge) });
      Z.first = at;
    }
    for (let i = 0; i < 9; i++) {
      const e = (i % 3) / 2 - 0.5,
        x =
          way === gap
            ? i % 2
              ? l + 1 + 2.2 * h(20 + i)
              : r - 1 - 2.2 * h(20 + i)
            : (Z.strips[0].x0 + Z.strips[0].x1) / 2 + e * 5;
      if (Math.abs(x - T.laneX(way, s)) < 2.2) continue;
      Z.flares.push({ x, s: Z.first - 12 - 9 * ((i / 3) | 0) - 2 * h(30 + i), y: 0, a: h(40 + i) * 6 });
    }
    // поток придерживают, один ряд остаётся пустым
    P.tr.gate = { s: Z.first - 10, lane: way };
    // дальние машины успели проехать до перекрытия
    for (const o of P.tr.cars) if (o.state === 'drive' && o.dir > 0 && o.s > c.s + 330 && o.s < s + 40) P.tr.hide(o);
    P.say('block', true);
    return true;
  }
  /** Перекрытие снято */
  lift() {
    const Z = this.zone;
    if (!Z) return;
    this.P.tr.gate = null;
    for (const u of Z.crew)
      if (u.mode === 'block' && u.c.state === 'parked') {
        u.begin(this.P.on ? 'run' : 'home', 1);
        u.lights = this.P.on;
      }
    Z.gone = true;
  }

  step(G, dt) {
    const P = this.P,
      c = G.car;
    let Z = this.zone;
    if (!Z) {
      if (!P.on || P.level < 3 || P.search || G.state !== 'run' || G.face < 0) return;
      if ((P.wall -= dt) > 0) return;
      P.wall = this.build(G) ? 24 + 14 * P.r.next() : 3;
      return;
    }
    Z.t += dt;
    if (!Z.warn && Z.first - c.s < 330) {
      Z.warn = true;
      if (Z.strips.length) P.say('spikes', true);
    }
    for (const q of Z.strips) {
      this.prick(G, c, q);
      for (const o of P.tr.movers) if (o.state === 'loose' && Math.abs(o.s - q.s) < 9) this.prick(G, o.body, q);
    }
    if (!Z.passed && c.s > Z.s + 6) {
      Z.passed = Z.t;
      if (G.state === 'run') {
        const p = 500 * P.level;
        G.score += p;
        P.heat += 6;
        G.osd.say('ПРОШЁЛ ЗАСЛОН', '+' + p);
        P.say('passed', true);
      }
    }
    if (Z.passed && !Z.gone && Z.t - Z.passed > 1.2) this.lift();
    if (c.s > Z.s + 170 || c.s < Z.s - 1100) {
      if (!Z.gone) this.lift();
      this.zone = null;
    }
  }
  /** Колесо переехало ленту. Своих лента тоже не щадит */
  prick(G, b, q) {
    const mine = b === G.car;
    for (const w of b.wheels) {
      const x = b.p.x + w.rx,
        s = -(b.p.z + w.rz),
        was = w.at ?? s;
      w.at = s;
      if (!((was - q.s) * (s - q.s) < 0) || Math.abs(was - s) > 5 || x < q.x0 || x > q.x1 || w.hole || w.lost) continue;
      w.hole = true;
      if (!mine) continue;
      G.emit('puncture', w.side, w.front);
      if (!q.hit) {
        G.osd.say('ШИПЫ', 'колёса пробиты');
        this.P.say('hitSpikes', true);
      }
      q.hit = true;
    }
  }

  draw(G) {
    const Z = this.zone,
      W = this.kit.works;
    W.put(this.mStrip, Z ? Z.strips.map(q => [(q.x0 + q.x1) / 2, 0, q.s, 0, q.x1 - q.x0]) : []);
    W.put(
      this.mEnds,
      Z
        ? Z.strips.flatMap(q => [
            [q.x0, 0, q.s],
            [q.x1, 0, q.s],
          ])
        : [],
    );
    W.put(this.mFlare, Z ? Z.flares.map(f => [f.x, 0, f.s]) : []);
    if (!Z) return;
    const T = this.kit.track,
      sc = G.car.s,
      li = this.kit.pipe.lights,
      ds = G.state === 'pause' ? 0 : G.dtS || 0;
    Z.flares.forEach((f, i) => {
      const d = f.s - sc;
      if (d < -30 || d > 420) return;
      const k = 0.8 + 0.2 * Math.sin(G.t * 31 + i * 5) * Math.sin(G.t * 17 + i);
      T.place(f.x + 0.15, 0.06, d, G.bd);
      const far = 0.1 + 0.9 * sat((Math.abs(d) - 8) / 60);
      li.push({
        x: G.bd.x,
        y: G.bd.y,
        z: G.bd.z,
        k: 0,
        r: 230 * k * far,
        g: 26 * k * far,
        b: 14 * k * far,
        d: Math.abs(d) + 10,
      });
      if (i % 3 === 1 && d < 130) this.kit.spots.add(T, f.x, 0.35, d, 46 * k, 5 * k, 2.6 * k, 0.5);
      if (ds > 0 && d < 160 && Math.random() < ds * 26) {
        this.kit.fx.add({
          kind: 0,
          x: f.x + 0.15,
          y: 0.1,
          z: -f.s,
          vx: G.wind.x * 0.3 + (Math.random() - 0.5) * 0.5,
          vy: 0.9 + Math.random(),
          vz: G.wind.z * 0.3,
          size: 0.12,
          grow: 0.7,
          life: 1.3 + Math.random(),
          a: 0.16,
          r: 0.5,
          g: 0.46,
          b: 0.45,
          drag: 0.6,
        });
        if (Math.random() < 0.4) this.kit.fx.sparks(f.x + 0.15, 0.08, -f.s, 1, 0, 0, 0.35);
      }
    });
  }
}
