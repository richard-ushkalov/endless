// Люди у дороги: прохожие проспекта, пешеходы на зебре, очередь на остановке, посетители кафе у стартовой площадки,
// дорожники и инспекторы у заслона.
// На заезд они не влияют и под колёса не попадают: каждый следит за машиной и успевает отскочить.
import * as THREE from 'three';
import { clamp, damp, hash, sat, smooth } from '../rng.js';
import { BLOCK } from '../road/plan.js';
import { FACE, LINE, heart, metro, stopAt } from '../road/city.js';
import { beat, main } from '../road/signal.js';
import { FOLK, lotNear } from '../road/lot.js';
import { KIT, look } from './crowd.js';
import { STRIDE, baton, phone, pockets, sit, stand, umbrella, walk } from './pose.js';

const PI = Math.PI,
  AHEAD = 170,
  BEHIND = 45,
  KERB = 9.45, // край мостовой
  ZEBRA = 9.6, // от середины перекрёстка до зебры
  m = new THREE.Matrix4(),
  turn = a => a - 2 * PI * Math.round(a / (2 * PI));

/** Человек у дороги. to — куда идёт: { x, s, v }; без цели стоит лицом к face */
class Someone {
  constructor(seed, style, x, s, face, wet) {
    this.who = look(seed, style, wet);
    this.x = x;
    this.s = s;
    this.y = 0.15;
    this.yaw = this.face = face;
    this.v = 0;
    this.u = hash(seed, 7400);
    this.fear = 0; // испуг: 0 спокоен … 1 отпрыгнул
    this.head = 0;
    this.pace = 1.15 + 0.4 * hash(seed, 7401);
    this.lift = 0;
    this.seed = hash(seed, 7402);
    this.hands = hash(seed, 7403) < 0.55;
    this.act = null;
  }
}

/** Посетитель кафе у площадки */
function visitor(o, i) {
  const p = new Someone(8100 + i * 3, 'walk', o.x, o.s, o.yaw, o.wet),
    w = p.who,
    top = (1 << KIT.BROLLY) | (1 << KIT.HOOD) | (1 << KIT.PHONE);
  p.ground = o.y;
  p.in = !!o.in;
  p.sit = !!o.sit;
  w.kit &= ~top;
  w.umbrella = !!o.umbrella;
  w.phone = o.phone ? 0.05 : 0;
  if (o.umbrella) w.kit |= 1 << KIT.BROLLY;
  if (o.phone) w.kit |= 1 << KIT.PHONE;
  // за стойкой ни куртки с капюшоном, ни шапки: тёмная рубашка и волосы
  if (o.apron)
    Object.assign(w, { kit: (1 << KIT.SUIT) | (1 << KIT.HAIR_B), top: [0.25, 0.3, 0.27], low: [0.25, 0.25, 0.26] });
  if (o.sit) w.kit &= ~(1 << KIT.SKIRT); // полы плаща в сиденье не гнутся
  if (o.a) p.go = { dir: -1, a: o.a, b: o.b, back: true };
  return p;
}

export class Street {
  reset() {
    this.cells = new Map();
    this.block = null;
    this.men = [];
    this.wk = null;
    this.crew = [];
    this.folk = null;
  }

  draw(G, ds) {
    const T = G.kit.track,
      s = G.car.s;
    this.wet = sat(G.rain * 1.4);
    // проспект: кварталы и перекрёстки, которые скоро будут видны
    const a = Math.floor((s - BEHIND) / BLOCK) - 1,
      b = Math.floor((s + AHEAD) / BLOCK);
    for (const k of this.cells.keys()) if (k < a || k > b) this.cells.delete(k);
    for (let k = a; k <= b; k++) {
      if (!this.cells.has(k)) this.cells.set(k, this.people(T, k));
      for (const p of this.cells.get(k)) this.live(G, p, ds);
    }
    this.guards(G, ds);
    this.workers(G, ds);
    if (lotNear(s, 60)) for (const p of (this.folk ??= FOLK.map(visitor))) this.live(G, p, ds);
  }

  // ---------- кто где стоит
  /** Жители клетки k: квартал и перекрёсток, который в ней начинается */
  people(T, k) {
    const o = [],
      b = T.blockCell(k),
      c = T.crossCell(k);
    if (b) {
      const { q, i, s } = b,
        hot = heart(q, i),
        h = (a, n) => hash(q.seed + i * 37, 7500 + a, n),
        t = metro(q, i);
      for (const side of [-1, 1]) {
        const n = Math.round((1.4 + 4.6 * hot) * (0.6 + 0.8 * h(0, side + 1)));
        for (let j = 0; j < n; j++) {
          const r = a => h(10 + a + side * 3, j),
            at = s + LINE + 2 + 71 * r(0),
            p = new Someone(q.seed * 7 + i * 131 + j * 17 + side, 'walk', side * (12.3 + 1.3 * r(1)), at, 0, this.wet);
          if (r(2) < 0.24) {
            // стоит у стены: курит, ждёт, прячется от дождя
            p.x = side * (FACE - 0.55);
            p.face = p.yaw = side * -PI * 0.5 + (r(3) - 0.5) * 0.9;
          } else
            p.go = {
              dir: r(4) < 0.5 ? -1 : 1,
              a: s + LINE,
              b: s + BLOCK - LINE,
              side,
              stairs: t?.side === side ? t.s : 0,
            };
          o.push(p);
        }
        const st = stopAt(q, i, side);
        if (st)
          for (let j = 0; j < 1 + ((h(1, side + 1) * 3.4) | 0); j++) {
            const p = new Someone(
              q.seed * 3 + i * 53 + j * 7 + side,
              'walk',
              side * (11.05 + 0.5 * h(2, j)),
              0,
              0,
              0.2,
            );
            p.s = st - 1.5 + j * 1.05 + 0.3 * h(3, j);
            p.face = p.yaw = side * -PI * 0.5 + (h(4, j) - 0.5) * 0.8;
            o.push(p);
          }
      }
    }
    if (c) {
      const { q, i, s } = c,
        h = (a, n) => hash(q.seed + i * 41, 7600 + a, n),
        n = 2 + Math.round(5 * heart(q, i) * h(0, 0) + 2 * h(1, 0));
      for (let j = 0; j < n; j++) {
        const side = h(2, j) < 0.5 ? -1 : 1,
          z = h(3, j) < 0.62 ? -ZEBRA : ZEBRA,
          p = new Someone(
            q.seed * 5 + i * 211 + j * 29,
            'walk',
            side * (10.1 + 0.9 * h(4, j)),
            0,
            -side * PI * 0.5,
            this.wet,
          );
        p.s = s + z - 1.35 + 2.7 * h(5, j);
        p.cross = { c, side, late: 2.2 * h(6, j), skip: h(7, j) < 0.25 };
        p.pace = 1.95 + 0.35 * h(8, j);
        o.push(p);
      }
    }
    return o;
  }

  /** Инспекторы за машинами заслона */
  guards(G, ds) {
    const Z = G.police.block?.zone;
    if (Z !== this.block) {
      this.block = Z;
      this.men = [];
      if (Z)
        Z.crew.forEach((u, i) => {
          for (let j = 0; j < (i ? 1 : 2); j++) {
            const x = u.c.x + (j ? 1.6 : -0.7),
              p = new Someone(Z.s * 3 + i * 7 + j, 'cop', x, u.c.s + 2.6 + j * 0.7, PI, 1);
            p.y = 0;
            p.act = i === 0 && j === 0 ? 'stop' : j ? 'stand' : 'ready';
            this.men.push(p);
          }
        });
    }
    if (Z && !Z.gone) for (const p of this.men) this.live(G, p, ds);
  }
  /** Рабочие за конусами: один машет жезлом, остальные заняты */
  workers(G, ds) {
    const W = G.kit.works,
      z = W.zone;
    if (z !== this.wk) {
      this.wk = z;
      this.crew = [];
      if (z) {
        const sg = W.sg,
          at = z[0] + (z[1] - z[0]) * 0.55;
        for (const [j, dx, d, yaw, act] of [
          [0, 5.6, -14, PI, 'stop'],
          [1, 5.2, -3, sg * -1.2, 'stand'],
          [2, 6.4, -2.1, sg * 1.9, 'stand'],
          [3, 5.9, 9, 0.6, 'walk'],
        ]) {
          const p = new Someone(z[0] * 3 + j, 'work', sg * dx, at + d, yaw, 1);
          p.y = 0;
          p.act = act;
          if (act === 'stop') p.who.kit |= 1 << KIT.ROD;
          if (act === 'walk') p.go = { dir: 1, a: at + 5, b: at + 24, back: true };
          this.crew.push(p);
        }
      }
    }
    if (z) for (const p of this.crew) this.live(G, p, ds);
  }

  // ---------- как он живёт
  live(G, p, ds) {
    const c = G.car,
      d = p.s - c.s;
    if (d < -BEHIND || d > AHEAD) return;
    const x0 = p.x,
      s0 = p.s;
    let vx = 0,
      vs = 0,
      run = 0;
    if (ds > 0) {
      if (p.cross) vx = this.crossing(G, p, ds);
      else if (p.go) {
        const g = p.go;
        vs = g.dir * p.pace;
        if (p.s > g.b || p.s < g.a) {
          // у перехода через улицу ждёт, пока её машинам красный
          if (g.back || !this.mayPass(G, p)) {
            if (g.back) g.dir = p.s > g.b ? -1 : 1;
            vs = g.back ? g.dir * p.pace : 0;
          }
        }
        if (g.stairs && Math.abs(p.s + g.dir * 1.2 - g.stairs) < 4) vx = (g.side * 13.55 - p.x) * 1.6;
        else if (g.side) vx = (g.side * clamp(Math.abs(p.x), 12.3, 13.5) - p.x) * 0.8;
      }
      p.x += vx * ds;
      p.s += vs * ds;
      run = p.in ? 0 : this.escape(G, p, ds);
    }
    const mx = p.x - x0,
      ms = p.s - s0,
      sp = ds > 0 ? Math.min(7, Math.hypot(mx, ms) / ds) : p.v;
    p.v = ds > 0 ? damp(p.v, sp, 9, ds) : p.v;
    p.run = damp(p.run || 0, Math.max(run, sat((p.v - 2.3) / 1.6)), 8, ds);
    if (p.v > 0.35 && ds > 0) p.yaw += turn(Math.atan2(mx, ms) - p.yaw) * Math.min(1, ds * 8);
    else p.yaw += turn(p.face - p.yaw) * Math.min(1, ds * 3);
    p.y = p.ground ?? (p.who.kit & (1 << KIT.VEST) ? 0 : 0.15 * sat((Math.abs(p.x) - KERB + 0.15) / 0.3));
    this.show(G, p, ds, d);
  }

  /** Можно ли идти дальше через поперечную улицу: её машинам горит красный */
  mayPass(G, p) {
    const T = G.kit.track,
      n = T.nextCrossing(p.s - LINE * 1.4 * p.go.dir, p.go.dir);
    if (!n || Math.abs(n.s - p.s) > LINE + 3) return false;
    const u = beat(n, G.t),
      ok = u < 6 || Math.abs(n.s - p.s) < LINE - 2;
    if (Math.abs(p.s - n.s) < LINE) {
      p.go.a = Math.min(p.go.a, n.s - BLOCK);
      p.go.b = Math.max(p.go.b, n.s + BLOCK);
    }
    return ok;
  }

  /** Зебра через проспект: пошёл на красный машинам, пропустил того, кто не тормозит */
  crossing(G, p) {
    const c = G.car,
      q = p.cross,
      u = beat(q.c, G.t),
      dz = p.s - c.s,
      v = c.vS,
      eta = v * dz > 0 && Math.abs(v) > 2.5 ? Math.max(0, Math.abs(dz) - 2.4) / Math.abs(v) : 99,
      road = Math.abs(p.x) < KERB + 0.1;
    if (!q.on) {
      p.face = -q.side * PI * 0.5;
      const n = Math.floor((G.t + 1e-6) / 25);
      if (main(u) === 0 && u < 17.4 + q.late && u > 15.7 + q.late * 0.6 && eta > 5.5 && q.n !== n) {
        q.n = n;
        if (!q.skip || hash(p.seed * 1e6, n) < 0.5) q.on = true;
      }
      return (q.side * 10.3 - p.x) * 0.4;
    }
    const dir = -q.side,
      left = q.side * dir * -1; // куда идти: к другой стороне
    if (p.x * dir > 10.2) {
      q.on = false;
      q.side = -q.side;
      return 0;
    }
    let w = p.pace * (left ? 1 : 1);
    if (main(u) !== 0 && u < 14) w = 3.6; // машинам уже дали зелёный
    if (road && eta < 3) {
      const gap = (c.x + c.v.x * Math.min(eta, 1) - p.x) * dir; // сколько до следа машины впереди
      if (gap > 1.7) w = gap < 2.7 ? -1.6 : gap < 3.8 ? 0 : w;
      else if (gap > -2.4) w = gap > 0.3 ? -5.5 : 5.5;
    }
    return dir * w;
  }

  /** Машина рядом: отскочить. Возвращает, насколько это похоже на бег */
  escape(G, p, ds) {
    const c = G.car;
    let run = this.dodge(p, c.x, c.s, c.psi || 0, c.L, c.W, c.v.x, c.vS, ds);
    for (const o of G.tr.movers)
      if (o.state !== 'off' && Math.abs(o.s - p.s) < 9 && Math.abs(o.x - p.x) < 7 && (o.state === 'loose' || o.unit)) {
        const b = o.body;
        run = Math.max(run, this.dodge(p, o.x, o.s, b ? b.psi : o.yaw, o.L, o.W, b ? b.v.x : 0, b ? b.vS : o.v, ds));
      }
    p.fear = Math.max(run, p.fear - ds * 0.55);
    return run;
  }
  dodge(p, x, s, psi, L, W, vx, vs, ds) {
    const v = Math.hypot(vx, vs);
    if (v < 1.5) return this.push(p, x, s, psi, L, W);
    const dx = p.x - x,
      dz = p.s - s,
      t = clamp((dx * vx + dz * vs) / (v * v), 0, 1.5), // когда машина окажется ближе всего
      cx = x + vx * t - p.x,
      cz = s + vs * t - p.s,
      miss = Math.hypot(cx, cz),
      safe = W / 2 + 0.95;
    let run = 0;
    if (miss < safe + 0.35 && t > 0) {
      // уходит поперёк следа машины, в ту сторону, где он уже стоит
      let nx = vs / v,
        nz = -vx / v;
      const k = Math.sign(-(cx * nx + cz * nz)) || (p.seed < 0.5 ? 1 : -1),
        go = Math.min(6.5, (safe + 0.4 - miss) / Math.max(t - 0.12, 0.12));
      nx *= k;
      nz *= k;
      p.x += nx * go * ds;
      p.s += nz * go * ds;
      run = sat(go / 3);
    }
    return Math.max(run, this.push(p, x, s, psi, L, W));
  }
  /** Последняя страховка: внутри машины человек не окажется никогда */
  push(p, x, s, psi, L, W) {
    const ca = Math.cos(psi),
      sa = Math.sin(psi),
      dx = p.x - x,
      dz = p.s - s,
      lx = dx * ca - dz * sa,
      lz = dx * sa + dz * ca,
      hx = W / 2 + 0.42,
      hz = L / 2 + 0.4;
    if (Math.abs(lx) >= hx || Math.abs(lz) >= hz) return 0;
    const k = (hx - Math.abs(lx)) * (Math.sign(lx) || 1);
    p.x += ca * k;
    p.s -= sa * k;
    return 1;
  }

  show(G, p, ds, d) {
    const c = G.car,
      C = G.kit.crowd,
      w = p.who,
      P = C.pose(w),
      dist = Math.hypot(d + (G.eye?.z || 0), p.x - c.x),
      brella = w.umbrella && p.fear < 0.7;
    // быстрая машина притягивает взгляд
    const seen = dist < 38 && Math.abs(c.vS) > 9 ? turn(Math.atan2(c.x - p.x, c.s - p.s) - p.yaw) : 0,
      want = Math.abs(seen) < 2 ? clamp(seen, -1.25, 1.25) : 0.25 * Math.sin(G.t * 0.4 + p.seed * 30);
    p.head = damp(p.head, want, 5, ds);
    const reading = w.kit & (1 << KIT.PHONE) && !(dist < 16 && Math.abs(c.vS) > 9) ? 1 : 0;
    if (p.sit) {
      const q = (G.t * 0.09 + p.seed * 9) % 1; // раз в одиннадцать секунд — глоток
      sit(P, {
        look: p.head * 0.7,
        nod: reading * 0.5,
        cup: reading ? 0 : smooth(0.7, 0.78, q) * smooth(0.96, 0.88, q),
        lean: 0.35 + 0.3 * Math.sin(G.t * 0.11 + p.seed * 40),
      });
    } else if (p.v > 0.2 || p.run > 0.15) {
      const size = clamp(p.v / 1.42, 0.35, 1.2) * (1 + 0.1 * p.run);
      p.u += (p.v * ds) / (STRIDE * size * (1 + 0.75 * p.run) * w.k);
      walk(P, p.u, { size, run: p.run, arms: 1, turn: p.head, nod: reading * 0.5 + 0.1 * this.wet });
    } else {
      stand(P, G.t, p.seed, { turn: p.head, nod: reading * 0.55 });
      if (p.fear > 0.05) {
        // отпрянул
        P.bend(1, 0, 0, 0);
      }
      if (p.hands && !brella && !p.act && !reading) pockets(P);
    }
    if (brella) umbrella(P, G.wind.x * 0.02);
    if (reading) phone(P);
    if (p.act === 'stop') baton(P, sat(1.4 - Math.max(0, d) / 110) * (1 - p.run), G.t);
    const s = Math.sin(p.yaw),
      k = Math.cos(p.yaw);
    m.set(k, 0, -s, p.x, 0, 1, 0, p.y, s, 0, k, 0, 0, 0, 0, 1);
    w.v = k * p.v;
    C.put(w, P, m, d, dist, 1);
  }
}
