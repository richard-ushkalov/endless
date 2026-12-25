// Скрытый патруль: обычный седан в потоке. Пролетел мимо быстрее 140 — маячок на крыше, сирена и погоня.
import * as THREE from 'three';
import { Build } from '../road/build.js';
import { clamp, damp, sat, hash } from '../rng.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  OVER = 140 / 3.6;
const DARK = [
  [0.01, 0.011, 0.013],
  [0.012, 0.02, 0.042],
  [0.045, 0.047, 0.05],
]; // чёрный, тёмно-синий, графит
// две синие вспышки, две красные; та же формула в шейдере (вид поверхности 18)
export const strobe = t => {
  const p = (((t * 1.9) % 1) + 1) % 1,
    q = (p * 2) % 1,
    on = q < 0.2 || (q > 0.34 && q < 0.54) ? 1 : 0;
  return p < 0.5 ? [0, on] : [on, 0];
}; // [красный, синий]

const GRIP = 9.4; // как тормозит патруль, м/с²
const LAG = GRIP * 0.25; // четверть секунды на реакцию
/** С какой скоростью можно ехать, чтобы остановиться за room метров, если передний на скорости v встанет колом (модель Гиппса) */
const safe = (room, v) => Math.sqrt(LAG * LAG + (v * v * GRIP) / 9.9 + 2 * GRIP * Math.max(0, room)) - LAG;
export class Cop {
  constructor(kit) {
    this.kit = kit;
    const B = [0.03, 0.15, 1, 18],
      R = [1, 0.025, 0.012, 18],
      K = [0.018, 0.018, 0.02, 0],
      W = [0.5, 0.52, 0.55, 1];
    // маячок на магните, вспышки в решётке и под задним стеклом
    this.mag = this.obj(
      new Build()
        .tube(V(-0.28, 1.415, -0.02), V(-0.28, 1.445, -0.02), 0.075, 0.072, K, 14)
        .tube(V(-0.28, 1.445, -0.02), V(-0.28, 1.525, -0.02), 0.062, 0.052, B, 14)
        .tube(V(-0.28, 1.525, -0.02), V(-0.28, 1.545, -0.02), 0.052, 0.008, B, 14)
        .box(-0.17, 0.6, -2.385, 0.15, 0.035, 0.02, B)
        .box(0.17, 0.6, -2.385, 0.15, 0.035, 0.02, R)
        .box(-0.2, 1.035, 1.62, 0.17, 0.035, 0.03, B)
        .box(0.2, 1.035, 1.62, 0.17, 0.035, 0.03, R),
    );
    // балка на крыше обычного экипажа ДПС
    this.bar = this.obj(
      new Build()
        .box(0, 1.45, -0.02, 1.16, 0.03, 0.24, K)
        .box(-0.36, 1.505, -0.02, 0.42, 0.085, 0.2, B)
        .box(0.36, 1.505, -0.02, 0.42, 0.085, 0.2, R)
        .box(0, 1.5, -0.02, 0.28, 0.075, 0.18, W),
    );
    this.reset(0);
  }
  obj(b) {
    const s = b.geo(),
      g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'col', 'uv']) g.setAttribute(k, s.attributes[k]);
    g.setIndex(s.index);
    const m = new THREE.Mesh(g, this.kit.world.mObj);
    m.frustumCulled = false;
    m.visible = false;
    m.matrixAutoUpdate = false;
    m.renderOrder = 2;
    this.kit.scene.add(m);
    return m;
  }
  reset(seed) {
    this.o = null;
    this.on = false;
    this.at = 2700 + 2300 * hash(seed, 31);
    this.n = 0;
    this.t = 0;
    this.lost = 0;
    this.hold = 0;
    this.vx = 0;
    this.rt = this.rv = 0;
    this.beep = 0;
    this.seed = seed;
    this.end = 0;
    if (this.mag) this.mag.visible = this.bar.visible = false;
  }
  drop(s) {
    if (this.o) this.o.cop = 0;
    this.o = null;
    this.on = false;
    this.n++;
    this.at = s + 3600 + 3400 * hash(this.seed, 32, this.n);
  }
  // ---------- правила погони
  step(dt, c, tr, G) {
    const T = this.kit.track,
      run = G.state === 'run',
      S = c.s;
    let o = this.o;
    if (o && (o.state === 'off' || !o.cop)) {
      this.drop(S);
      o = null;
    }
    if (!o) {
      if (!run || S + 480 < this.at) return;
      if (T.tunnelAt(S + 480) || T.tunnelAt(S + 200) || T.nearGas(S + 480, 80) || tr.block) {
        this.at = S + 560;
        return;
      }
      const L = 1 + ((hash(this.seed, 33, this.n) * 2) | 0),
        q =
          tr.cars.find(x => x.state === 'off') ||
          tr.cars.filter(x => x.state === 'drive' && x.s > S + 330).sort((a, b) => b.s - a.s)[0];
      if (!q || !tr.free(S + 480, L, 16)) {
        this.at = S + 500;
        return;
      }
      tr.spawn(q, S + 480, L);
      tr.setType(q, 'sedan', 700 + this.n * 13 + (this.seed % 97));
      q.view.livery(0, ...DARK[(hash(this.seed, 34, this.n) * 3) | 0]);
      q.view.u.uDirt.value = 0.35;
      q.v0 = q.v = (L === 1 ? 101 : 93) / 3.6;
      q.bold = 0.4;
      q.cop = 1;
      this.o = q;
      this.on = false;
      this.t = this.lost = this.hold = this.vx = 0;
      return;
    }
    const d = S - o.s,
      v = c.vS;
    if (!this.on) {
      // пока это просто машина: детектор ловит её радар
      if (!run) return;
      if (d < -12 && d > -290 && (this.beep -= dt) <= 0) {
        this.beep = 1.5 - 0.9 * sat(1 + d / 290);
        G.emit('det', 0.3 + 0.45 * sat(1 + d / 290));
      }
      if (o.state === 'loose') {
        this.start(G, true);
        return;
      }
      if (d > 5 && d < 130 && v > OVER) this.start(G);
      else if (d > 130) this.drop(S);
      return;
    }
    this.t += dt;
    if (o.state === 'loose' && o.mind.out) {
      if (!this.end) {
        this.end = 1;
        if (run) G.osd.say('ПАТРУЛЬ РАЗБИТ', 'погоня окончена');
      }
      if (d > 200) {
        this.end = 0;
        this.drop(S);
      }
      return;
    }
    if (!run) return;
    this.lost = d > 270 ? this.lost + dt : 0;
    if (this.lost > 1.2) {
      const p = Math.round((1200 + 45 * Math.min(90, this.t)) / 50) * 50;
      G.score += p;
      G.osd.say('ОТОРВАЛСЯ', '+' + p, true);
      G.emit('take', 12, true, 0);
      this.drop(S);
      return;
    }
    if (d > 0 && d < 26 && (this.kr = (this.kr ?? 2) - dt) < 0) {
      this.kr = 2.8 + 3.5 * Math.random();
      G.emit('quack');
    }
    this.hold = v < 11 && Math.abs(d) < 24 ? this.hold + dt : Math.max(0, this.hold - dt * 0.6);
    if (this.hold > 1.6) G.bust();
  }
  start(G, hit) {
    this.on = true;
    this.t = 0;
    this.rt = 0;
    this.end = 0;
    this.vx = this.rv = 0;
    const o = this.o;
    o.cop = 2;
    o.bl = 0;
    o.off = 0;
    if (o.k < 1) {
      o.k = 1;
    }
    G.osd.say('СКРЫТЫЙ ПАТРУЛЬ', hit ? 'это был он' : 'отрывайся: очки ×2');
    G.emit('cop');
  }
  get text() {
    return this.on && this.o && !this.end && this.gap !== undefined
      ? `ДПС ${Math.round(Math.abs(this.gap) / 5) * 5} м, очки ×2`
      : '';
  }
  // ---------- за рулём патруля
  drive(c, dt, p, tr) {
    const w = p.wreck,
      ps = w ? -w.p.z : p.s,
      px = w ? w.p.x : p.x,
      pv = w ? -w.v.z : p.vS,
      d = ps - c.s,
      B = tr.block;
    this.gap = d;
    const road = this.kit.track,
      LN = [0, 1, 2, 3].map(i => road.laneX(i, c.s)); // пятый ряд — обочина
    LN.push(road.wallR(c.s) - 1.43);
    const X = o => (o.state === 'loose' ? o.body.p.x : o.x),
      U = o => (o.state === 'loose' ? -o.body.v.z : o.v),
      all = [...tr.cars, tr.parked, tr.ghost, tr.police, tr.work];
    if (w && d < -10 && (c.v < 0.4 || this.rv > 0)) {
      // проскочил место аварии — сдаёт назад
      let free = 1e3;
      for (const o of all)
        if (o !== c && o.state !== 'off' && o.s < c.s && Math.abs(X(o) - c.x) < (o.W + c.W) / 2 + 0.2)
          free = Math.min(free, c.s - o.s - (o.L + c.L) / 2);
      const vt = Math.min(4.2, Math.max(0, -d - 9.6) * 0.5, Math.max(0, free - 1.6) * 0.6);
      this.rv = Math.max(0.01, damp(this.rv, vt, 1.6, dt));
      c.v = -this.rv;
      c.a = 0;
      c.s += c.v * dt;
      c.yaw = damp(c.yaw, 0, 2, dt);
      c.brk = vt < this.rv - 0.1 || this.rv < 0.2 ? 1 : 0;
      c.w = 0;
      c.hl = 0;
      return;
    }
    if ((this.rt -= dt) <= 0) {
      this.rt = 0.18;
      let best = -1e9,
        bl = c.tl; // ряд: где дальше ехать и ближе к беглецу
      for (let L = Math.max(0, c.lane - 1); L <= Math.min(4, c.lane + 1); L++) {
        let free = L === 4 ? 105 : 150,
          ok = true;
        for (const o of all) {
          if (o === c || o.state === 'off') continue;
          if (Math.abs(X(o) - LN[L]) > 2.25 && !(o.k < 1 && o.tl === L)) continue;
          const f = o.s > c.s,
            g = Math.abs(o.s - c.s) - (o.L + c.L) / 2,
            u = U(o);
          if (f) free = Math.min(free, Math.max(0, g) + clamp((u - c.v + 14) * 1.1, 0, 40));
          if (L !== c.lane && (f ? g < 1.2 + Math.max(0, c.v - u) * 0.45 : g < 1.2 + Math.max(0, u - c.v) * 0.8))
            ok = false;
        }
        if (L !== c.lane && Math.abs(px - LN[L]) < 2.1 && (Math.abs(d) < 6.5 || (d > 0 && c.v > safe(d - 6.5, pv))))
          ok = false; // под беглеца — только если успею затормозить
        if (B && L === B.lane && c.s > B.s0 - 170 && c.s < B.s1) free = Math.min(free, Math.max(0, B.s0 - c.s));
        if (!ok) continue;
        const q = free - 8 * Math.abs(L - c.lane) - (d < 80 ? 2.4 * Math.abs(LN[L] - px) : 0);
        if (q > best) {
          best = q;
          bl = L;
        }
      }
      c.tl = bl;
      for (const o of tr.cars) {
        const g = o.s - c.s;
        if (
          o !== c &&
          o.state === 'drive' &&
          g > 2 &&
          g < 120 &&
          (Math.abs(o.x - c.x) < 1.9 || o.lane === c.tl) &&
          o.fl <= 0 &&
          o.k >= 1 &&
          !o.bl
        ) {
          o.fl = 2.0;
          o.next = Math.min(o.next, 0.15 + 0.5 * tr.r.next());
        }
      }
    } // поток расступается перед сиреной
    const tx = LN[c.tl],
      xp = c.x;
    this.vx += ((tx - c.x) * 7.5 - this.vx * 4.7) * dt;
    this.vx = clamp(this.vx, -4.6, 4.6) * (c.v < 6 ? sat(c.v / 6) : 1);
    c.x += this.vx * dt;
    if (Math.abs(c.x - tx) < 1.7) c.lane = c.tl;
    c.k = 1;
    c.bl = 0;
    c.yaw = Math.atan2((c.x - xp) / dt, Math.max(c.v, 5));
    c.w = 0;
    let gap = 1e3,
      vL = 0;
    const see = (x, s, v, L, W) => {
      const q = s - c.s;
      if (q <= 0) return;
      const g = q - (L + c.L) / 2;
      if (g > 150 || g > gap) return;
      const w = (W + c.W) / 2 + 0.14;
      if (Math.abs(x - c.x) < w || Math.abs(x - tx) < w) {
        gap = g;
        vL = v;
      }
    };
    for (const o of all) if (o !== c && o.state !== 'off') see(X(o), o.s, U(o), o.L, o.W);
    see(px, ps, pv, p.L, p.W + 0.5);
    if (B && c.lane === B.lane) see(LN[B.lane], B.s0 + 4, 0, 4, 2);
    const vm = (c.x > 7.3 ? 0.86 : 1) * (62 - Math.min(21, Math.max(0, this.t - 28) * 0.3)),
      vt =
        p.wreck || tr.stop
          ? clamp((d - 14) * 0.55, 0, vm)
          : d < 4
            ? Math.max(pv - 5, 0)
            : clamp(Math.min(pv + (d - 15) * 0.34, safe(d - 5, pv)), 0, vm);
    let a = clamp(
      (vt - c.v) * 1.7,
      -8.5,
      Math.min(6.2, (this.t < 16 ? 190 : 135) / Math.max(c.v, 8)) - 0.0004 * c.v * c.v,
    );
    if (gap < 1e3) {
      const ss = 2.6 + 0.3 * c.v + Math.max(0, (c.v * (c.v - vL)) / 11.5);
      a = Math.min(a, 4.5 * (1 - (ss / Math.max(gap, 0.3)) ** 2));
      a = Math.min(a, (safe(gap - 1.8, vL) - c.v) * 4);
    }
    a = clamp(a, -9.9, 6.2);
    c.a += (a - c.a) * Math.min(1, dt * 9);
    c.v = Math.max(0, c.v + c.a * dt);
    c.s += c.v * dt;
    c.brk = c.a < -1 ? 1 : c.a > -0.4 ? 0 : c.brk;
    c.hl = d > 4 && d < 70 && this.t % 3.4 < 0.75 ? 1 : 0;
    for (const o of all)
      if (
        o !== c &&
        (o.state === 'drive' || o.state === 'parked') &&
        Math.abs(o.s - c.s) < (o.L + c.L) / 2 - 0.12 &&
        Math.abs(o.x - c.x) < (o.W + c.W) / 2 - 0.1
      ) {
        tr.loose(c);
        tr.loose(o);
        break;
      } // не вписался
  }
  // ---------- свет. Возвращает источник, если он рядом
  draw(sc, li, bd, t, tr) {
    const T = this.kit.track,
      [r, b] = strobe(t),
      g = tr.police;
    this.bar.visible = g.state !== 'off';
    if (this.bar.visible) this.put(this.bar, g);
    const o = this.o,
      act = this.on && o && o.state !== 'off';
    this.mag.visible = !!act;
    if (act) this.put(this.mag, o);
    let best = null;
    for (const q of [act ? o : null, g.state !== 'off' ? g : null]) {
      if (!q) continue;
      const d = q.s - sc;
      if (d < -70 || d > 540) continue;
      const up = q.state === 'loose' ? Math.max(0, q.body.p.y - q.body.cy) : 0;
      T.place(q.x + (q === g ? (r ? 0.36 : -0.36) : -0.28), 1.52 + up, d, bd);
      if (d > -4 && r + b > 0)
        li.push({
          x: bd.x,
          y: bd.y,
          z: bd.z,
          k: 0,
          r: 980 * r + 25 * b,
          g: 24 * r + 150 * b,
          b: 14 * r + 1150 * b,
          d: 0,
        });
      if (!best || Math.abs(d) < Math.abs(best.d)) best = { d, x: q.x, y: 1.75 + up, r, b, o: q };
    }
    return best;
  }
  put(m, o) {
    m.matrix.copy(o.view.mesh.matrix);
    m.matrixWorld.copy(m.matrix);
  }
}
