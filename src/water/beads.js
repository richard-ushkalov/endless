// Капли на своей машине, все до одной: на лаке и на всех стёклах у них один список и одна физика. Капля села туда, куда
// упала. Пока мала, держится краем; выросла — срывается и бежит, куда тянут вес, разгон машины и воздух вдоль поверхности:
// на капоте назад, на лобовом вверх, на боковых стёклах вниз и назад, при боковом ветре вкось. По дороге собирает соседей
// и оставляет след. Рисуют их skin.js снаружи и panes.js на стёклах изнутри.
import { sat } from '../rng.js';
import { Q } from '../draw/quality.js';
import { CELL, FRONT, LEFT, PANE, REAR, RIGHT, TOP } from './hull.js';
import { WIPERS, blade } from './wipers.js';

const RUN = 2400, // бегущих капель разом
  LIE = 14000, // лежащих
  ALL = RUN + LIE,
  SHARE = 12, // лежачую проверяем раз в столько кадров
  NEAR = 0.02, // клетка поиска соседей, м
  AIR = 2.3e-5, // поток толкает каплю с ускорением AIR·v²/r
  HOLD = 3.4e-5, // край держит её до ускорения HOLD/r²
  BIG = 0.006, // больше не вырастает: лишнее стекает
  FINE = 0.00105, // мельче этого на стекле — точка на его карте, а не отдельная капля
  // капель в кубометре воздуха при силе дождя 1: столько их в дожде на пять миллиметров в час. На лаке мелкие не видны,
  // там хватает каждой третьей, а то, чего из-за руля не видно, копит воду совсем медленно
  FLUX = 330,
  SHARE_OF = [1, 0.35, 0.035],
  /** Сколько чисел у капли в буфере: место, радиус; нормаль, вытянутость; куда ползёт; карта и стекло; длина следа, м */
  FIELDS = 11,
  R = Math.random;

/** Радиус капли, растёкшейся по поверхности, из радиуса в полёте: край стоит под шестьдесят градусов */
const flat = r => r * 1.6;

export class Beads {
  /** panes — кто рисует воду на стёклах: mote, trace */
  constructor(hull, panes) {
    this.hull = hull;
    this.panes = panes;
    const f = () => new Float32Array(ALL);
    for (const k of ['u', 'v', 'r', 'vu', 'vv', 'trail', 'path', 'seed', 'x', 'y', 'z', 'nx', 'ny', 'nz'])
      this[k] = f();
    this.chart = new Uint8Array(ALL);
    this.pane = new Uint8Array(ALL);
    this.buf = new Float32Array(ALL * FIELDS);
    // соседей ищем по клеткам: у каждой карты своя сетка, в клетке — двусвязный список
    this.cell = new Int32Array(ALL).fill(-1);
    this.next = new Int32Array(ALL);
    this.prev = new Int32Array(ALL);
    let n = 0;
    this.grid = hull.map.map(m => {
      const w = Math.ceil((m.nu * CELL) / NEAR) + 3,
        g = { base: n, w, u0: m.u0, v0: m.v0 };
      n += w * (Math.ceil((m.nv * CELL) / NEAR) + 3);
      return g;
    });
    this.head = new Int32Array(n);
    this.free = new Int16Array(RUN);
    this.bend = null; // мятый металл сдвигает каплю вместе с собой
    this.fu = this.fv = this.pullF = 0;
    this.carry = [0, 0]; // сколько воды собрала каждая щётка
    this.reset();
  }
  reset() {
    this.r.fill(0);
    this.buf.fill(0);
    this.cell.fill(-1);
    this.head.fill(-1);
    for (let i = 0; i < RUN; i++) this.free[i] = RUN - 1 - i;
    this.spare = RUN; // свободных мест у бегущих
    this.cursor = RUN;
    this.turn = 0;
    this.last = 0; // длина прошлого кадра
    this.primed = false;
    this.carry.fill(0);
  }
  get end() {
    return RUN + Math.floor(LIE * Q.rain);
  }

  // ---------- места и соседи
  link(i) {
    const g = this.grid[this.chart[i]],
      k = g.base + (Math.floor((this.v[i] - g.v0) / NEAR) + 1) * g.w + Math.floor((this.u[i] - g.u0) / NEAR) + 1,
      j = this.head[k];
    this.cell[i] = k;
    this.next[i] = j;
    this.prev[i] = -1;
    if (j >= 0) this.prev[j] = i;
    this.head[k] = i;
  }
  unlink(i) {
    const k = this.cell[i];
    if (k < 0) return;
    const n = this.next[i],
      p = this.prev[i];
    if (p >= 0) this.next[p] = n;
    else this.head[k] = n;
    if (n >= 0) this.prev[n] = p;
    this.cell[i] = -1;
  }
  /** Капля, которой касается круг r вокруг точки u, v карты c; skip — кроме этой */
  touch(c, u, v, r, skip) {
    const g = this.grid[c],
      k = g.base + (Math.floor((v - g.v0) / NEAR) + 1) * g.w + Math.floor((u - g.u0) / NEAR) + 1,
      { head, next } = this;
    for (let b = -g.w; b <= g.w; b += g.w)
      for (let a = -1; a <= 1; a++)
        for (let j = head[k + a + b]; j >= 0; j = next[j]) {
          if (j === skip) continue;
          const x = this.u[j] - u,
            y = this.v[j] - v,
            s = (this.r[j] + r) * 0.9;
          if (x * x + y * y < s * s) return j;
        }
    return -1;
  }
  /** Записать капле место: высота, наклон и стекло берутся из карты. false — здесь она не удержится */
  seat(i, c, u, v) {
    const q = this.hull;
    if (!q.at(c, u, v)) return false;
    const { h, gu, gv } = q,
      k = 1 / Math.sqrt(1 + gu * gu + gv * gv);
    this.chart[i] = c;
    this.pane[i] = q.pane;
    this.u[i] = u;
    this.v[i] = v;
    if (c === TOP) {
      this.x[i] = u;
      this.y[i] = h;
      this.z[i] = v;
      this.nx[i] = -gu * k;
      this.ny[i] = k;
      this.nz[i] = -gv * k;
    } else if (c === LEFT || c === RIGHT) {
      const s = c === LEFT ? -1 : 1;
      this.x[i] = s * h;
      this.y[i] = v;
      this.z[i] = u;
      this.nx[i] = s * k;
      this.ny[i] = -gv * k;
      this.nz[i] = -gu * k;
    } else {
      const s = c === FRONT ? -1 : 1;
      this.x[i] = u;
      this.y[i] = v;
      this.z[i] = s * h;
      this.nx[i] = -gu * k;
      this.ny[i] = -gv * k;
      this.nz[i] = s * k;
    }
    return true;
  }
  /** Отдать каплю на рисование */
  show(i) {
    const A = this.buf,
      k = i * FIELDS,
      c = this.chart[i],
      s = Math.sqrt(this.vu[i] * this.vu[i] + this.vv[i] * this.vv[i]),
      hang = c !== TOP; // на отвесном капля чуть отвисает
    A[k] = this.x[i];
    A[k + 1] = this.y[i];
    A[k + 2] = this.z[i];
    if (this.bend) this.bend(A, k);
    A[k + 3] = this.r[i];
    A[k + 4] = this.nx[i];
    A[k + 5] = this.ny[i];
    A[k + 6] = this.nz[i];
    A[k + 7] = s > 0.01 ? 1 + Math.min(1.6, s * 3) : hang ? 1 + 60 * this.r[i] : 1.04;
    A[k + 8] = s > 0.01 ? Math.atan2(this.vv[i], this.vu[i]) : hang ? -1.5708 : this.seed[i] * 6.28;
    A[k + 9] = c + (this.pane[i] ? 8 : 0);
    A[k + 10] = s > 0.02 ? Math.min(0.13, s * 0.45, this.path[i]) : 0; // след не длиннее пройденного
  }
  kill(i) {
    this.unlink(i);
    this.r[i] = 0;
    this.buf[i * FIELDS + 3] = 0;
    if (i < RUN) this.free[this.spare++] = i;
  }
  /** Место для лежачей. Мест нет — уступает та, что мельче */
  slot(r) {
    const end = this.end;
    for (let k = 0; k < 24; k++) {
      if (++this.cursor >= end) this.cursor = RUN;
      if (!(this.r[this.cursor] > 0)) return this.cursor;
    }
    if (this.r[this.cursor] > r) return -1;
    this.kill(this.cursor);
    return this.cursor;
  }
  /** Капля радиуса r села на карту c в точке u, v. Коснулась другой — слилась с ней */
  add(c, u, v, r, vu = 0, vv = 0) {
    const j = this.touch(c, u, v, r, -1);
    if (j >= 0) return this.grow(j, r);
    const moving = vu !== 0 || vv !== 0,
      i = moving && this.spare ? this.free[--this.spare] : this.slot(r);
    if (i < 0) return;
    this.seed[i] = R();
    this.trail[i] = 0.02 * R();
    this.path[i] = 0;
    this.vu[i] = i < RUN ? vu : 0;
    this.vv[i] = i < RUN ? vv : 0;
    if (!this.seat(i, c, u, v)) {
      if (i < RUN) this.free[this.spare++] = i;
      return;
    }
    this.r[i] = r;
    this.link(i);
    this.show(i);
  }
  grow(j, r) {
    const q = this.r[j];
    this.r[j] = Math.min(BIG, Math.cbrt(q * q * q + r * r * r));
    this.buf[j * FIELDS + 3] = this.r[j];
    if (j >= RUN) this.wake(j);
  }
  /** Лежачую потянуло сильнее, чем держит край: побежала */
  wake(j) {
    if (!this.spare) return;
    this.pull(j);
    if (this.pullF < this.grip(j)) return;
    const i = this.free[--this.spare];
    if (!this.seat(i, this.chart[j], this.u[j], this.v[j])) {
      this.free[this.spare++] = i;
      return this.kill(j);
    }
    this.r[i] = this.r[j];
    this.seed[i] = this.seed[j];
    this.trail[i] = 0.01;
    this.path[i] = 0;
    this.vu[i] = this.vv[i] = 0;
    this.kill(j);
    this.link(i);
    this.show(i);
  }
  grip(i) {
    const r = this.r[i];
    return (HOLD / (r * r)) * (0.7 + 0.6 * this.seed[i]) * (this.pane[i] ? 0.85 : 1);
  }

  // ---------- физика
  /** Что тянет каплю i вдоль поверхности: ускорение по осям её карты — fu и fv, всего — pullF */
  pull(i) {
    const { g, air, speed } = this.o,
      nx = this.nx[i],
      ny = this.ny[i],
      nz = this.nz[i],
      gn = g.x * nx + g.y * ny + g.z * nz,
      an = air.x * nx + air.y * ny + air.z * nz,
      wx = air.x - nx * an,
      wy = air.y - ny * an,
      wz = air.z - nz * an,
      // с подветренной стороны поток сорван, там почти тихо
      lee = an > 0 ? Math.max(0.12, 1 - (1.5 * an) / (speed + 0.01)) : 1,
      c = this.chart[i],
      // вдоль борта поток обтекает стойку и идёт быстрее самой машины
      k =
        (AIR * (c === LEFT || c === RIGHT ? 1.6 : 1) * Math.sqrt(wx * wx + wy * wy + wz * wz) * lee * lee) / this.r[i],
      fx = g.x - nx * gn + wx * k,
      fy = g.y - ny * gn + wy * k,
      fz = g.z - nz * gn + wz * k;
    this.fu = c === LEFT || c === RIGHT ? fz : fx;
    this.fv = c === TOP ? fz : fy;
    this.pullF = Math.sqrt(fx * fx + fy * fy + fz * fz);
  }
  /**
   * o, векторы в осях кузова: g — вес и разгон машины, air — воздух относительно неё и его скорость speed, fall и fallen —
   * то же для дождя; rain — сила дождя, mist — водяная пыль от машин впереди; all — машину видно со всех сторон;
   * wipers — щётки; drip(x, y, z, r) — капля сорвалась с кромки
   */
  step(dt, o) {
    this.o = o;
    if (!this.primed && o.rain > 0.05) this.prime(Math.min(1, o.rain));
    if (dt <= 0) return;
    this.primed ||= o.dry;
    this.drizzle(dt, o);
    // лежачие: по очереди смотрим, не пора ли бежать, и сушим
    const end = this.end,
      dry = o.rain < 0.05 ? dt * SHARE * 0.000008 : 0;
    this.turn = (this.turn + 1) % SHARE;
    for (let i = RUN + this.turn; i < end; i += SHARE) {
      if (!(this.r[i] > 0)) continue;
      if (dry && (this.r[i] -= dry) < 0.0006) {
        this.kill(i);
        continue;
      }
      this.wake(i);
    }
    // быструю каплю двигаем каждый кадр, медленную — через кадр, зато сразу на два
    const two = Math.min(0.05, dt + this.last),
      odd = this.turn & 1,
      e1 = 1 - Math.exp(-dt * 13),
      e2 = 1 - Math.exp(-two * 13);
    this.last = dt;
    for (let i = 0; i < RUN; i++) {
      if (!(this.r[i] > 0)) continue;
      const s = this.vu[i] * this.vu[i] + this.vv[i] * this.vv[i];
      if (s > 0.03) this.run(i, dt, e1, (i & 1) === odd);
      else if ((i & 1) === odd) this.run(i, two, e2, true);
    }
    this.wipe(o.wipers, dt);
  }
  /** Шаг бегущей капли. look — искать ли соседей: через кадр хватает */
  run(i, dt, ease, look) {
    this.pull(i);
    const r = this.r[i],
      F = this.pullF,
      hold = this.grip(i) * 0.5, // сдвинулась — держится вдвое слабее
      pane = this.pane[i],
      c0 = this.chart[i];
    let su = 0,
      sv = 0;
    if (F > hold) {
      // дорожка виляет: стекло и лак держат каплю не везде одинаково
      const w = Math.sin(this.v[i] * 57 + this.u[i] * 43 + this.seed[i] * 9) * 0.4 * Math.exp(-F * 0.06),
        cs = Math.cos(w),
        sn = Math.sin(w),
        s = Math.min(1.7, (F - hold * 0.5) * 5200 * r * r) / F;
      su = (this.fu * cs - this.fv * sn) * s;
      sv = (this.fu * sn + this.fv * cs) * s;
    }
    const vu = (this.vu[i] += (su - this.vu[i]) * ease),
      vv = (this.vv[i] += (sv - this.vv[i]) * ease),
      speed = Math.sqrt(vu * vu + vv * vv),
      way = speed * dt;
    if (F < hold * 0.8 && speed < 0.004) return this.settle(i);
    this.unlink(i);
    if (!this.seat(i, c0, this.u[i] + vu * dt, this.v[i] + vv * dt) && !this.over(i, dt)) {
      if (r > 0.0015) this.o.drip?.(this.x[i], this.y[i], this.z[i], r);
      this.r[i] = 0;
      this.buf[i * FIELDS + 3] = 0;
      this.free[this.spare++] = i;
      return;
    }
    this.link(i);
    if (way > 1e-5) this.leave(i, way, speed, pane);
    if (look) this.gather(i);
    this.show(i);
  }
  /** Карта кончилась: ищем, какая ведёт дальше. Скорость переносим в её оси */
  over(i, dt) {
    const c = this.chart[i],
      u = this.vu[i],
      v = this.vv[i],
      nx = this.nx[i],
      ny = this.ny[i],
      nz = this.nz[i];
    // скорость в осях машины: недостающую ось даёт то, что капля не отрывается от поверхности
    let x, y, z;
    if (c === TOP) {
      x = u;
      z = v;
      y = -(nx * x + nz * z) / ny;
    } else if (c === LEFT || c === RIGHT) {
      z = u;
      y = v;
      x = -(ny * y + nz * z) / nx;
    } else {
      x = u;
      y = v;
      z = -(nx * x + ny * y) / nz;
    }
    const q = this.hull,
      l = 0.012 / (Math.hypot(x, y, z) + 1e-6); // заглядываем на сантиметр за край
    if (
      !q.nearest(
        this.x[i] + x * Math.max(dt, l),
        this.y[i] + y * Math.max(dt, l),
        this.z[i] + z * Math.max(dt, l),
        0.03,
      )
    )
      return false;
    const d = q.c;
    if (d === c && q.u === this.u[i] && q.v === this.v[i]) return false;
    this.vu[i] = d === LEFT || d === RIGHT ? z : x;
    this.vv[i] = d === TOP ? z : y;
    return this.seat(i, d, q.u, q.v);
  }
  settle(i) {
    const { chart, u, v, r, seed } = this,
      c = chart[i],
      a = u[i],
      b = v[i],
      q = r[i],
      s = seed[i];
    this.kill(i);
    const j = this.slot(q);
    if (j < 0) return;
    this.seed[j] = s;
    this.trail[j] = this.vu[j] = this.vv[j] = 0;
    this.seat(j, c, a, b);
    this.r[j] = q;
    this.link(j);
    this.show(j);
  }
  /** Мокрая дорожка за каплей: на лаке — цепочка мелких, на стекле — ещё и чистая полоса среди мороси */
  leave(i, way, speed, pane) {
    const r = this.r[i],
      fast = sat(speed / 0.5),
      lu = this.vu[i] / speed,
      lv = this.vv[i] / speed;
    if (pane) {
      this.spot(i);
      const [du, dv] = this.along(i);
      this.panes.trace(pane, this.gu, this.gv, du * (way / speed), dv * (way / speed), r);
    }
    this.trail[i] -= way;
    this.path[i] += way;
    if (this.trail[i] > 0) return;
    this.trail[i] = pane ? (0.004 + 0.01 * R()) * (1 + 1.5 * fast) : 0.008 + 0.02 * R();
    const q = r * (0.2 + 0.24 * R()),
      side = (R() - 0.5) * r * 0.7;
    this.r[i] = Math.max(0.0009, Math.cbrt(Math.max(0, r * r * r - q * q * q * 1.6)));
    if (pane) {
      const [du, dv] = this.along(i),
        b = r * 1.15;
      this.panes.mote(
        pane,
        this.gu - (du / speed) * b - (dv / speed) * side,
        this.gv - (dv / speed) * b + (du / speed) * side,
        q,
        1.1 + 1.6 * fast,
        Math.atan2(dv, du),
        0.35 * fast,
      );
    } else if (q > 0.0006) {
      const j = this.slot(q);
      if (j < 0) return;
      this.seed[j] = R();
      this.vu[j] = this.vv[j] = 0;
      if (!this.seat(j, this.chart[i], this.u[i] - lu * r * 1.6 - lv * side, this.v[i] - lv * r * 1.6 + lu * side))
        return;
      this.r[j] = q;
      this.link(j);
      this.show(j);
    }
  }
  /** Забрать всех, кого коснулась */
  gather(i) {
    for (let n = 0; n < 6; n++) {
      const j = this.touch(this.chart[i], this.u[i], this.v[i], this.r[i], i);
      if (j < 0) return;
      const a = this.r[i],
        b = this.r[j];
      this.r[i] = Math.min(BIG, Math.cbrt(a * a * a + b * b * b));
      this.kill(j);
    }
  }
  /** Место капли на карте стекла, м: gu, gv */
  spot(i) {
    const p = this.pane[i];
    this.gu = p === PANE.LEFT || p === PANE.RIGHT ? -this.z[i] : this.x[i];
    this.gv = p === PANE.FRONT ? (this.y[i] - 0.972) / 0.533 : p === PANE.REAR ? this.z[i] : this.y[i];
  }
  /** Скорость капли в осях карты стекла */
  along(i) {
    const p = this.pane[i];
    TWO[0] = p === PANE.LEFT || p === PANE.RIGHT ? -this.vu[i] : this.vu[i];
    TWO[1] = p === PANE.FRONT ? this.vv[i] * 1.15 : this.vv[i];
    return TWO;
  }

  // ---------- откуда берётся вода
  /**
   * Морось и мелкие капли, которых в воздухе не разглядеть. Куда попадёт такая капля, решает поток: на площадку,
   * повёрнутую к нему, их набегает больше, а за крышей и кормой сухо
   */
  drizzle(dt, o) {
    const { hull } = this;
    if (o.rain + o.mist < 0.02) return;
    const ax = o.fall.x / o.fallen,
      ay = o.fall.y / o.fallen,
      az = o.fall.z / o.fallen,
      sum = dt * FLUX * Q.rain * o.fallen * CELL * CELL * 1.43;
    for (let w = 0; w < 3; w++) {
      const list = hull.skin[w],
        rest = w === 2,
        each = sum * (rest && o.all ? 0.35 : SHARE_OF[w]) * Math.min(2.4, o.rain + (rest ? 0 : o.mist)); // пыль из-под чужих колёс бьёт в лоб
      for (let n = (each * list.length) / 2; n > R(); n--) {
        const k = Math.floor((R() * list.length) / 2) * 2,
          c = list[k],
          node = list[k + 1],
          m = hull.map[c],
          gu = m.gu[node],
          gv = m.gv[node];
        // нормаль без нормировки: её длина — это и есть лишняя площадь наклонной клетки
        const s = c === TOP || c === RIGHT || c === REAR ? 1 : -1,
          d =
            c === TOP
              ? ay - gu * ax - gv * az
              : c === LEFT || c === RIGHT
                ? s * ax - gv * ay - gu * az
                : s * az - gu * ax - gv * ay;
        if (-d < R() * 1.43) continue;
        const u = m.u0 + ((node % m.nu) + R() - 0.5) * CELL,
          v = m.v0 + (Math.floor(node / m.nu) + R() - 0.5) * CELL;
        if (!hull.at(c, u, v)) continue;
        if (rest && this.hidden(c, u, v, ax, ay, az)) continue;
        this.land(c, u, v, (0.4 - Math.log(1 - R() * 0.999) / 2.6) * 0.0008, hull.pane);
      }
    }
  }
  /** Закрыто ли место кузовом от летящего дождя */
  hidden(c, u, v, ax, ay, az) {
    const { h } = this.hull,
      x = c === TOP || c >= FRONT ? u : c === LEFT ? -h : h,
      y = c === TOP ? h : v,
      z = c === TOP ? v : c === FRONT ? -h : c === REAR ? h : u;
    for (const l of [0.16, 0.45, 1]) if (this.hull.inside(x - ax * l, y - ay * l, z - az * l)) return true;
    return false;
  }
  /** Капля легла: r — радиус пятна. Мелочь на стекле остаётся точкой, на лаке чаще всего впитывается в соседей */
  land(c, u, v, r, pane) {
    if (r > FINE || (!pane && r > 0.0009)) return this.add(c, u, v, r);
    if (pane) {
      const j = this.touch(c, u, v, r, -1);
      if (j >= 0) return this.grow(j, r);
      this.glassAt(c, u, v, pane);
      return this.panes.mote(pane, this.gu, this.gv, r, 1, 0, 0);
    }
    const j = this.touch(c, u, v, r, -1);
    if (j >= 0) this.grow(j, r);
    else if (R() < 0.22) this.add(c, u, v, 0.0009);
  }
  /** То же, что spot(), для точки, где капли ещё нет */
  glassAt(c, u, v, pane) {
    const { h } = this.hull;
    if (pane === PANE.FRONT) {
      this.gu = u;
      this.gv = ((c === TOP ? h : v) - 0.972) / 0.533;
    } else if (pane === PANE.REAR) {
      this.gu = u;
      this.gv = c === TOP ? v : h;
    } else {
      this.gu = c === TOP ? -v : -u;
      this.gv = c === TOP ? h : v;
    }
  }
  /**
   * Капля радиуса r летела из a в b (оси машины). 0 — мимо, 1 — ударила и сползла, 2 — осталась: где — в hull.x, y, z и
   * hull.kind
   */
  catch(ax, ay, az, bx, by, bz, r) {
    const q = this.hull,
      got = q.hit(ax, ay, az, bx, by, bz);
    if (got < 2) return got;
    const { c, u, v, kind } = q,
      f = flat(r);
    this.add(c, u, v, f);
    // удар дробит каплю: рядом остаются брызги
    for (let n = 0; n < 3; n++) {
      const a = 6.2832 * R(),
        l = f * 2 + 0.012 * R();
      if (q.at(c, u + Math.cos(a) * l, v + Math.sin(a) * l))
        this.land(c, u + Math.cos(a) * l, v + Math.sin(a) * l, f * (0.25 + 0.3 * R()), kind && q.pane);
    }
    q.kind = kind;
    return 2;
  }
  /** Машина давно под дождём: капли на ней уже есть */
  prime(k) {
    this.primed = true;
    const { skin, map } = this.hull,
      all = skin.reduce((n, l) => n + l.length, 0);
    for (const list of skin)
      for (let n = (LIE * 0.9 * k * Q.rain * list.length) / all; n > 0; n--) {
        const j = Math.floor((R() * list.length) / 2) * 2,
          m = map[list[j]],
          node = list[j + 1];
        this.add(
          list[j],
          m.u0 + ((node % m.nu) + R() - 0.5) * CELL,
          m.v0 + (Math.floor(node / m.nu) + R() - 0.5) * CELL,
          0.0009 + 0.0022 * R() ** 2,
        );
      }
  }

  // ---------- щётки
  /** Щётка сгребает всё, что под ней, и вываливает на краю */
  wipe(w, dt) {
    if (!w.on) return;
    const a0 = blade(w.from),
      a1 = blade(w.phase),
      lo = Math.min(a0, a1) - 0.012,
      hi = Math.max(a0, a1) + 0.012,
      end = this.end,
      way = Math.sign(a1 - a0) || 1;
    for (let i = 0; i < end; i++) {
      if (this.pane[i] !== PANE.FRONT || !(this.r[i] > 0)) continue;
      this.spot(i);
      for (let k = 0; k < 2; k++) {
        const q = WIPERS[k],
          x = this.gu - q.x,
          y = this.gv - q.y,
          l = Math.hypot(x, y);
        if (l < q.r0 || l > q.r1) continue;
        const a = Math.atan2(y, x);
        if (a < lo || a > hi) continue;
        this.carry[k] += (this.r[i] / 0.003) ** 3;
        this.kill(i);
        break;
      }
    }
    const turned = (blade(w.phase + 1e-3) - a1) * (a1 - a0) < 0;
    for (let k = 0; k < 2; k++) {
      const q = WIPERS[k];
      this.carry[k] += dt * this.o.rain * 30; // морось с карты стекла тоже идёт в валик
      // собранная вода выходит за конец щётки
      for (let n = Math.min(3, this.carry[k] * dt * 7); n > R(); n--) {
        const l = q.r1 + 0.002 + 0.02 * R() * R(),
          a = a1 + (a0 - a1) * 2.5 * R(); // щётка плюётся неровно, иначе капли встают рядком через равные промежутки
        this.onGlass(q.x + Math.cos(a) * l, q.y + Math.sin(a) * l, 0.0009 + 0.0024 * R() * R());
        this.carry[k] = Math.max(0, this.carry[k] - 1);
      }
      if (!turned) continue;
      for (let n = Math.min(16, 2 + this.carry[k] * 0.5); n > 0; n--) {
        const l = q.r0 + (q.r1 - q.r0) * (0.25 + 0.75 * Math.sqrt(R())),
          a = a1 + way * (0.012 + 0.02 * R());
        this.onGlass(q.x + Math.cos(a) * l, q.y + Math.sin(a) * l, 0.0015 + 0.0022 * R() * R());
      }
      this.carry[k] = 0;
    }
  }
  /** Капля на лобовом в точке карты стекла: ищем, где это на кузове */
  onGlass(u, v, r, vu = 0, vv = 0) {
    const q = this.hull;
    let z = -0.91 + 0.87 * v;
    for (let k = 0; k < 3; k++) {
      if (!q.at(TOP, u, z)) return;
      z += (v - (q.h - 0.972) / 0.533) * 0.8;
    }
    if (q.at(TOP, u, z) && q.pane === PANE.FRONT) this.add(TOP, u, z, r, vu, vv);
  }
  /** Металл сдвинулся или деталь оторвало: капли стоят на новом месте, а с пропавших деталей слетают */
  reseat() {
    for (let i = 0; i < ALL; i++)
      if (this.r[i] > 0) {
        if (this.seat(i, this.chart[i], this.u[i], this.v[i])) this.show(i);
        else this.kill(i);
      }
  }
}
const TWO = [0, 0];
export { FIELDS };
