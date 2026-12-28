// Звук своего мотора: рядная шестёрка с турбиной, посчитанная как трубы и клапаны, а не собранная из записей.
// Каждый цилиндр в свой момент выпускает газ в коллектор, дальше давление бежит волнами по выпуску: турбина, труба,
// катализатор, глушитель, срез. Поэтому тембр сам меняется с оборотами и газом, а отсечка, пропуски и хлопки звучат
// как отсечка, пропуски и хлопки. Ничего не знает о браузере: живёт и в AudioWorklet, и в обычном Worker, и в Node.

const TWO = Math.PI * 2,
  ORDER = [0, 4, 2, 5, 1, 3], // порядок работы 1-5-3-6-2-4
  // такты в долях цикла (720°): выпускной клапан, впускной клапан
  EVO = 128 / 720,
  EVC = 372 / 720,
  IVO = 350 / 720,
  IVC = 592 / 720,
  VC = 0.067, // камера сгорания, л
  VD = 0.5, // рабочий объём цилиндра, л
  GAMMA = 1.32,
  VALVE = 430, // пропускная способность открытых клапанов, л/с
  Z1 = 0.0023, // волновое сопротивление приёмной трубы, бар на л/с
  FULL = 160, // поток, при котором струя через клапан уже ревёт, л/с
  STEEP = 0.8; // гребень волны бежит быстрее подошвы: под нагрузкой фронт обостряется, и звук становится злее

/** Линия задержки: волна в трубе в одну сторону */
class Pipe {
  constructor(sr, sec) {
    this.d = sec * sr;
    let n = 16;
    while (n < this.d * 1.4 + 8) n *= 2;
    this.b = new Float32Array(n);
    this.m = n - 1;
    this.i = 0;
  }
  put(v) {
    this.b[this.i] = v;
    this.i = (this.i + 1) & this.m;
  }
  /** Что дошло до конца; bend — насколько давление ускоряет собственный фронт */
  get(bend = 0) {
    const { b, m, i, d } = this,
      p = bend ? b[(i - (d | 0)) & m] : 0,
      q = d * (1 - Math.max(-0.12, Math.min(0.2, p * bend))),
      k = q | 0,
      f = q - k;
    return b[(i - k) & m] * (1 - f) + b[(i - k - 1) & m] * f;
  }
}
const pole = (hz, sr) => 1 - Math.exp((-TWO * hz) / sr);

/** Подстройка тембра. Числа подобраны по записям шестицилиндровых моторов, см. test/tools/motor.mjs */
export const TONE = {
  beat: 0.0004, // удар волны на срезе
  jet: 0.0013, // шипение струи на срезе
  rush: 0.003, // шум потока внутри трубы
  sport: 0.5, // сколько звука глушитель пропускает мимо ваты
  roar: 0.000022, // рёв впуска
  suck: 0.011, // шипение воздуха во впуске
  rasp: 1.1, // хрип: газ рвётся через щель клапана, и шумит каждая вспышка
  odd: 0.085, // разброс вспышек на полном газу; без него мотор звучит органом, а не железом
  idle: 0.2, // и на холостых, где смесь горит как придётся
  jerk: 0.011, // насколько сильная вспышка подталкивает вал
};

const LOUD = [0.62, 0.5],
  FLOOR = [3e-7, 4e-5];

export class Motor {
  constructor(sr, seed = 7) {
    this.sr = sr;
    this.seed = seed;
    this.a = 0; // угол коленвала в долях цикла
    const P = sec => new Pipe(sr, sec);
    const run = ORDER.map(() => 0.00047 + 0.00005 * this.rnd()); // длина патрубка от клапана до сборника, с
    this.cyl = ORDER.map((n, k) => ({
      at: k / 6,
      side: n < 3 ? 0 : 1, // передние три и задние три цилиндра дуют в разные улитки турбины
      p: 1,
      was: 0,
      power: 0,
      gain: 1 + 0.045 * (this.rnd() - 0.5), // одинаковых цилиндров не бывает
      draw: 1 + 0.3 * (this.rnd() - 0.5),
      far: n * 0.00021 * 0.0083, // дальние от дросселя цилиндры слышны позже: 0,2 мс на цилиндр, в долях цикла на оборот
      knock: 1 + 0.7 * (this.rnd() - 0.5),
      mood: 0, // цилиндр несколько циклов подряд горит чуть богаче или беднее соседей
      odd: 1,
      gulp: 1, // сколько воздуха досталось в этот раз
      out: P(run[k]),
      back: P(run[k]),
      flow: 0,
    }));
    // две группы цилиндров приходят к турбине по разным трубам: задняя короче и громче. От этой разницы и рык
    this.scroll = [P(0.00016), P(0.00074)].map((pipe, s) => ({ b: 0, lp: 0, pipe, k: s ? 0.72 : 1.28 }));
    this.A = [P(0.0026), P(0.0026)]; // от турбины до катализатора, туда и обратно
    this.B = [P(0.0049), P(0.0049)]; // под полом до глушителя
    this.C = [P(0.00098), P(0.00098)]; // камера глушителя
    this.D = [P(0.0011), P(0.0011)]; // хвостовая труба
    this.duct = [P(0.0024), P(0.0024)]; // впуск от фильтра до дросселя
    this.f = {}; // состояния однополюсных фильтров
    for (const k of [
      'cat',
      'catB',
      'wool',
      'woolB',
      'end',
      'n1',
      'n2',
      'n3',
      'n4',
      'plen',
      'mouth',
      'air',
      'dc',
      'lip',
      'tick',
      'knk',
      'tq',
      'tq2',
    ])
      this.f[k] = 0;
    this.k = {
      wheel: pole(1500, sr),
      cat: pole(3400, sr),
      wool: pole(1150, sr),
      end: pole(4200, sr),
      lo: pole(420, sr),
      hi: pole(6200, sr),
      turb: pole(800, sr),
      hum: pole(90, sr),
      jerk: pole(5, sr),
      plen: pole(700, sr),
      tq: pole(150, sr),
      ctl: pole(26, sr),
      fast: pole(90, sr),
      air: pole(2600, sr),
      dc: pole(22, sr),
      memo: pole(0.5, sr),
      agc: pole(2.2, sr),
      lip: pole(3800, sr),
    };
    // что приходит от машины (цель) и что звучит сейчас
    this.to = { rpm: 0, load: 0, boost: 0, cut: 0, dead: 0, open: 0, on: 0, crank: 0 };
    this.now = { ...this.to };
    this.last = 0;
    this.spin = 0; // насколько раскручен стартёр
    this.pace = 0; // вал то забегает, то отстаёт: доля оборотов
    this.spool = 0;
    this.pop = { t: 1, k: 0, q: 0 };
    this.due = 0; // хлопок, заказанный игрой
    this.bov = { t: 9, k: 0 };
    this.heat = 0; // сколько несгоревшего топлива догорает в выпуске
    this.ph = { whine: 0, wis: 0, mesh: 0, arm: 0, mo: 0, flut: 0 };
    this.res = [0, 0, 0, 0];
    this.env = [1e-3, 1e-3];
    this.mean = 0;
  }
  rnd() {
    this.seed = (this.seed + 0x6d2b79f5) | 0;
    let t = Math.imul(this.seed ^ (this.seed >>> 15), 1 | this.seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  set(o) {
    Object.assign(this.to, o);
  }
  /** Случайное с колоколом вокруг нуля, разброс 1 */
  bell() {
    return (this.rnd() + this.rnd() + this.rnd() - 1.5) * 2;
  }
  /** Хлопок в выпуске: сила 0…1 */
  bang(k) {
    this.due = Math.max(this.due, k);
  }

  /**
   * Между холостым ходом и отсечкой в жизни 45 дБ, ни один микрофон камеры столько не запишет: он сам прибавляет тихое.
   * Каждые два децибела превращаются в один. Быстрые толчки и хлопки остаются как есть.
   */
  even(n, v) {
    const e = (this.env[n] += (v * v - this.env[n]) * this.k.agc);
    return (v * LOUD[n]) / Math.sqrt(Math.sqrt(e + FLOOR[n]));
  }

  /** n отсчётов: out — срез выпускной трубы, bay — моторный отсек */
  run(out, bay, n) {
    const { sr, cyl, scroll, A, B, C, D, duct, f, k, to, now, ph, pop, bov, res } = this,
      dt = 1 / sr;
    for (let i = 0; i < n; i++) {
      now.rpm += (to.rpm - now.rpm) * k.fast;
      now.load += (to.load - now.load) * k.fast;
      now.boost += (to.boost - now.boost) * k.ctl;
      now.open += (to.open - now.open) * k.ctl;
      const on = to.on,
        crank = to.crank,
        load = now.load,
        white = this.rnd() * 2 - 1;
      // стартёр крутит рывками: каждое сжатие притормаживает вал
      this.pace -= this.pace * k.jerk;
      const turn = now.rpm * (crank ? 1 - 0.2 * Math.cos(this.a * 6 * TWO) : 1 + this.pace),
        da = (turn / 120) * dt;
      this.a += da;
      if (this.a >= 1) this.a -= 1;
      const rpm = turn,
        fire = on && !to.cut && (load > 0.03 || rpm < 1350),
        map = 0.32 + 0.68 * Math.pow(load, 0.7) + 1.15 * now.boost * load + (crank ? 0.35 : 0);
      if (on && load < 0.05 && this.last > 0.45 && rpm > 2600)
        this.heat = Math.max(this.heat, Math.min(1, this.last * 1.1));
      this.heat -= this.heat * dt * 1.4;
      // сбросили газ под наддувом: перепускной клапан
      if (this.last > 0.5 && load < 0.3 && now.boost > 0.3 && bov.t > 0.7) {
        bov.t = 0;
        bov.k = now.boost;
      }
      this.last += (load - this.last) * (load > this.last ? k.ctl : k.memo); // педаль помнится треть секунды

      f.n3 += (white - f.n3) * k.turb;
      f.n4 += (f.n3 - f.n4) * k.hum;
      const turb = f.n3 - f.n4;

      // ---------- цилиндры
      let suction = 0,
        tick = 0,
        push = 0;
      const sum = [0, 0];
      for (const c of cyl) {
        let x = this.a + c.at;
        if (x >= 1) x -= 1;
        if (x >= EVO && c.was < EVO) {
          // клапан пошёл: в цилиндре то, что осталось от вспышки, или разрежение, если её не было
          const dead = to.dead > 0 && c.at < to.dead,
            lit = fire && !dead && !(crank && this.rnd() < 0.7);
          // одинаковых вспышек не бывает: от цикла к циклу давление гуляет, и тем сильнее, чем меньше газа
          const odd = TONE.odd + (TONE.idle - TONE.odd) * (1 - load) ** 2;
          c.mood += (this.bell() - c.mood) * 0.2;
          c.odd = Math.max(0.3, 1 + odd * (0.8 * this.bell() + 1.8 * c.mood));
          c.gulp = 1 + 0.09 * this.bell();
          c.p = (lit ? 3.5 * map * c.gain * c.odd : 1.06 * map) + 0.02;
          c.power = lit ? map * c.odd : 0;
          this.pace += lit ? TONE.jerk * (c.odd - 1) * (1 + 1.5 * (1 - load)) : 0;
          if (on && !lit && (to.cut || dead) && this.rnd() < 0.3)
            this.due = Math.max(this.due, 0.35 + 0.4 * this.rnd());
        }
        if ((x >= IVC && c.was < IVC) || (x >= EVC && c.was < EVC)) tick += 0.6 + 0.4 * this.rnd();
        const b = c.back.get();
        let q = 0;
        if (x > EVO && x < EVC) {
          const u = Math.sin((Math.PI * (x - EVO)) / (EVC - EVO)),
            lift = Math.min(1, 1.6 * Math.pow(u, 1.6)),
            th = x * 2 * TWO,
            V = VC + 0.5 * VD * (1 - Math.cos(th)),
            dV = 0.5 * VD * Math.sin(th) * 2 * TWO * da,
            // поток сам меняет давление по обе стороны клапана. Если взять давления с прошлого отсчёта, он
            // дребезжит, поэтому q находится сразу из квадратного уравнения: q² = K²·(Δ − Z·q)
            pc = Math.max(0.15, c.p - (GAMMA * c.p * dV) / V),
            p0 = Math.max(0.2, 1 + 2 * b),
            D = pc - p0,
            Z = Z1 + (GAMMA * dt) / V,
            K = VALVE * lift * 0.823,
            KK = K * K * 2 * Math.min(pc, p0),
            free = 0.5 * (Math.sqrt(KK * KK * Z * Z + 4 * KK * Math.abs(D)) - KK * Z),
            sonic = VALVE * lift * 0.58 * Math.max(pc, p0); // быстрее звука газ через щель не идёт
          q = Math.min(free, sonic) * (D < 0 ? -1 : 1);
          c.p = pc - (GAMMA * q * dt) / V;
        }
        c.flow = q;
        c.out.put(b * 0.94 + Z1 * q * (1 + Math.min(1.2, Math.abs(q) / FULL) * TONE.rasp * turb));
        c.was = x;
        // впуск: поршень тянет воздух, клапан его отмеряет
        const xi = x - c.far * rpm;
        if (xi > IVO && xi < IVC) {
          const u = Math.sin((Math.PI * (xi - IVO)) / (IVC - IVO));
          suction += u * u * Math.max(-0.2, Math.sin((xi - 0.5) * 2 * TWO)) * map * c.draw * c.gulp;
        }
        // толчок вспышки по блоку
        if (x < 0.12) push += c.power * c.knock * Math.sin((x / 0.12) * Math.PI);
        sum[c.side] += c.fw = c.out.get(STEEP);
      }

      // ---------- коллектор и турбина: две улитки по три цилиндра
      let into = 0;
      for (let s = 0; s < 2; s++) {
        const t = scroll[s],
          pj = (2 * (sum[s] + 1.3 * t.b)) / 4.3;
        for (const c of cyl) if (c.side === s) c.back.put((pj - c.fw) * 0.95);
        const w = pj - t.b;
        t.lp += (w - t.lp) * k.wheel;
        t.b = 0.42 * w;
        t.pipe.put(0.7 * t.lp + 0.3 * w);
        into += t.pipe.get(STEEP) * t.k;
      }
      into *= 0.26 + 0.1 * now.boost + 0.5 * now.open;

      // ---------- хлопок: топливо догорело в трубе
      if (this.heat > 0.04 && rpm > 2200 && this.rnd() < this.heat * this.heat * 13 * dt)
        this.due = 0.08 + 0.3 * this.rnd() * this.rnd();
      if (this.due > 0) {
        pop.t = 0;
        pop.k = this.due;
        pop.q = 0.003 + 0.004 * this.rnd();
        this.due = 0;
      }
      if (pop.t < 0.09) {
        // удар в пару миллисекунд, за ним рвётся струя
        const e = pop.t < pop.q ? Math.sin((pop.t / pop.q) * Math.PI) : 0;
        into += pop.k * (0.55 * e + 0.36 * white * Math.exp(-pop.t * 62));
        pop.t += dt;
      }

      // ---------- труба до катализатора, катализатор, труба под полом
      const flow = (0.12 + 0.88 * map) * (rpm / 7000);
      this.mean += (flow - this.mean) * k.ctl;
      const hiss = this.mean * this.mean;
      f.n1 += (white - f.n1) * k.hi;
      f.n2 += (f.n1 - f.n2) * k.lo;
      const wind = f.n1 - f.n2;
      const a1 = A[0].get(STEEP),
        a2 = A[1].get();
      A[0].put(into + 0.55 * a2);
      f.cat += (a1 * (0.8 + 0.2 * now.open) - f.cat) * k.cat;
      const b2 = B[1].get();
      A[1].put(0.18 * a1 + 0.62 * b2);
      B[0].put(f.cat + 0.12 * b2 + TONE.rush * wind * hiss * (1 + 3 * Math.max(-0.3, f.cat)));

      // ---------- глушитель: расширение, вата, сужение
      const b1 = B[0].get(STEEP),
        c2 = C[1].get(),
        rin = -0.7 * (1 - 0.8 * now.open),
        rout = 0.66 * (1 - 0.8 * now.open);
      f.woolB += (c2 - f.woolB) * k.wool;
      const cb = c2 * 0.35 + f.woolB * 0.55;
      B[1].put(rin * b1 + (1 - rin) * cb * 0.5);
      C[0].put((1 + rin) * b1 * 1.4 - rin * cb);
      const c1 = C[0].get();
      f.wool += (c1 - f.wool) * k.wool;
      const cf = c1 * (TONE.sport + 0.3 * now.open) + f.wool * (0.95 - TONE.sport),
        d2 = D[1].get();
      C[1].put(rout * cf + (1 - rout) * d2 * 0.6);
      D[0].put((1 + rout) * cf - rout * d2);

      // ---------- срез: наружу уходит скорость изменения потока и шум струи
      const d1 = D[0].get();
      f.end += (d1 - f.end) * k.end;
      const refl = -0.62 * f.end;
      D[1].put(refl);
      const u = d1 - refl,
        du = (u - (this.u0 ?? 0)) * sr;
      this.u0 = u;
      // шум струи дышит вместе с выхлопом, оттого он и слышится хрипом, а не шипением
      const jet = Math.max(0, 0.6 * this.mean + u);
      f.air += (wind * jet * Math.sqrt(jet) - f.air) * k.air;
      const raw = du * TONE.beat + f.air * TONE.jet;
      f.dc += (raw - f.dc) * k.dc;
      f.lip += (raw - f.dc - f.lip) * k.lip;
      out[i] = this.even(0, f.lip);

      // ---------- моторный отсек: рокот впуска, клапаны, блок, турбина
      f.plen += (suction - f.plen) * k.plen;
      const i2 = duct[1].get();
      const draught = Math.max(0, f.plen);
      duct[0].put(f.plen * (0.1 + 0.9 * load) * (1 + 0.5 * wind + 2.2 * turb) + 0.5 * i2);
      const i1 = duct[0].get();
      f.mouth += (i1 - f.mouth) * k.end;
      duct[1].put(-0.8 * f.mouth);
      const roar = (i1 + 0.8 * f.mouth - (this.r0 ?? 0)) * sr;
      this.r0 = i1 + 0.8 * f.mouth;
      // блок звенит от вспышек, клапаны и форсунки цокают
      f.tick += (tick * (0.5 + 0.5 * this.rnd()) - f.tick) * 0.35;
      const hit = f.tick * white + push * 0.02 * (push - (this.p0 ?? 0)) * sr * 0.02;
      this.p0 = push;
      const w1 = TWO * 1450 * dt,
        w2 = TWO * 2900 * dt;
      res[0] += w1 * res[1];
      res[1] += -w1 * res[0] - 0.07 * res[1] + hit * 0.12;
      res[2] += w2 * res[3];
      res[3] += -w2 * res[2] - 0.12 * res[3] + hit * 0.14;
      f.tq += (push - f.tq) * k.tq;
      f.tq2 += (f.tq - f.tq2) * pole20(sr);
      // турбина: свист поднимается за наддувом, при сбросе воздух уходит через клапан
      this.spool += ((now.boost * 0.85 + 0.15 * load) * Math.min(1, rpm / 2600) - this.spool) * dt * 5;
      const sp = this.spool;
      ph.wis = (ph.wis + (1700 + 6900 * sp) * dt) % 1;
      const whistle = Math.sin(ph.wis * TWO) * sp * sp * 0.022 + (white - f.n1) * sp * sp * 0.012;
      let psh = 0;
      if (bov.t < 0.6) {
        const e = Math.exp(-bov.t * 7) * Math.min(1, bov.t * 160);
        ph.flut = (ph.flut + (24 - 16 * bov.t) * dt) % 1;
        psh = wind * e * bov.k * (0.55 + 0.45 * Math.sin(ph.flut * TWO)) * 0.55;
        bov.t += dt;
      } else bov.t += dt;
      // шестерни привода и генератор: тихий тон, который идёт за оборотами
      ph.whine = (ph.whine + (rpm / 60) * 21 * dt) % 1;
      ph.mo = (ph.mo + (rpm / 60) * 36.5 * dt) % 1;
      const gear = (Math.sin(ph.whine * TWO) + 0.5 * Math.sin(ph.mo * TWO)) * 0.0035 * Math.min(1, rpm / 3000);
      // стартёр: зуб шестерни по венцу маховика, шестерни его редуктора и щётки. На каждом сжатии он тужится и воет ниже,
      // а когда мотор подхватил, выходит из венца и сам сбегает вниз
      let start = 0;
      this.spin += ((crank ? 1 : 0) - this.spin) * dt * (crank ? 15 : 11);
      if (this.spin > 0.02) {
        const at = ((crank ? rpm : 240) * this.spin) / 60;
        ph.mesh = (ph.mesh + at * 132 * dt) % 1;
        ph.arm = (ph.arm + at * 311 * dt) % 1;
        const a = ph.mesh * TWO,
          heave = crank ? 0.6 + 0.4 * Math.cos(this.a * 6 * TWO + 0.6) : 0.35;
        start =
          ((0.25 * Math.sin(a) + 0.7 * Math.sin(2 * a + 1) + 0.6 * Math.sin(3 * a + 2) + 0.5 * Math.sin(ph.arm * TWO)) *
            0.05 *
            (1 + 2.5 * turb) +
            (turb * 0.16 + wind * 0.018)) *
          heave *
          this.spin;
      }
      const block = (res[0] + 0.7 * res[2]) * (0.35 + 0.65 * Math.min(1, rpm / 4000)) + (f.tq - f.tq2) * 0.16;
      bay[i] = this.even(
        1,
        roar * TONE.roar * (0.35 + 0.65 * load) +
          wind * draught * TONE.suck * (0.2 + 0.8 * load) +
          block +
          whistle +
          psh +
          gear +
          start,
      );
    }
  }
}
const cache = new Map();
/** Коэффициент фильтра 20 Гц: отрезает постоянную составляющую */
function pole20(sr) {
  let v = cache.get(sr);
  if (!v) cache.set(sr, (v = pole(20, sr)));
  return v;
}
