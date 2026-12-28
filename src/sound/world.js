// Все звуки, кроме мотора и музыки, считаются здесь на ходу. Записей в игре нет: ветер — это шум, который срывается с
// зеркал и стоек, шорох шин — камешки под протектором, визг — резина, которая липнет и срывается, тормоза — колодка по
// дырчатому диску, дождь — отдельные удары капель по одной и той же железной крыше, чужая машина — вспышки в её цилиндрах
// и её шины. Поэтому каждый звук сам меняется от скорости, воды и расстояния и ни разу не повторяется. Ничего не знает о браузере: живёт и в AudioWorklet, и в Node. Разовые звуки — в strikes.js.
import { Body, Svf, TAU, TONE, Voice, wave } from './dsp.js';
import { STRIKES } from './strikes.js';

const sat = x => (x < 0 ? 0 : x > 1 ? 1 : x);
/** Куда упала капля */
export const PLACE = { ROOF: 0, GLASS: 1, HOOD: 2, POOL: 3 };
/** Куда идёт разовый звук: в салон или на улицу, за стекло */
export const BUS = { OUT: 1, IN: 2 };
const VOICES = 40;

/** Что происходит вокруг. Всё, чего игра не прислала, молчит */
const QUIET = {
  on: 1, // 0 — пауза
  cab: 1, // 1 — слушаем из салона
  ts: 1, // замедление времени
  v: 0, // скорость, м/с
  wind: 0, // ветер на улице, м/с
  grit: 0.5, // насколько груб асфальт
  film: 0, // вода на дороге, 0…1
  poolL: 0, // лужа под левыми колёсами
  poolR: 0,
  litter: 0, // листва под колёсами
  straw: 0, // рожь хлещет по кузову
  rain: 0,
  under: 0, // под мостом
  // насколько скользит каждое колесо: переднее левое, переднее правое, задние; 1 — в полном юзе под полным весом
  sk0: 0,
  sk1: 0,
  sk2: 0,
  sk3: 0,
  slide: 0, // с какой скоростью резина едет по асфальту, м/с
  bite: 0, // шины упёрлись: держат, но уже на пределе
  dry: 1,
  pad: 0, // колодки прижаты к дискам
  abs: 0, // тормоза сами отпускают и прижимают колесо
  side: 0, // воздух бьёт сбоку: −1 слева, 1 справа
  wake: 0, // впереди машина: её след треплет кузов
  strip: 0, // шумовая полоса у края
  scrape: 0, // кузов по отбойнику
  steam: 0,
  flat: 0, // битое колесо
  back: 0, // задняя передача
  mesh: 0, // нагрузка на шестерни: они поют под газом
  wood: 0, // лес вокруг
  leaf: 0, // листвы больше, чем хвои
  town: 0, // ночь на стоянке
  neon: 0,
  cafe: 0,
  heli: 0,
  heliPan: 0,
  wipe: 0, // скорость щётки по стеклу
  radio: 0, // рация бормочет
  stuck: 0, // сигнал заклинило
};

/** Машина рядом: мотор и шины, посчитанные по её скорости и оборотам */
class Car {
  constructor(sr) {
    this.to = { g: 0, pan: 0, dop: 1, v: 0, rpm: 0, big: 0, air: 6000, wet: 0 };
    this.now = { ...this.to };
    this.ph = Math.random();
    this.kick = this.pace = 1;
    this.far = this.sigh = 0;
    this.hiss = new Svf(sr);
    this.cut = new Svf(sr);
    this.roar = new Svf(sr);
    this.clat = new Svf(sr, 900, 0.7);
  }
}

/** Колесо в юзе. Протектор липнет к асфальту и срывается около тысячи раз в секунду: на записях это полоса в 200 Гц
 *  вокруг основного тона и вторая, на октаву выше, вдесятеро слабее */
class Skid {
  constructor(sr, k) {
    this.k = k;
    this.ph = k / 4;
    this.j = this.e = 0;
    this.one = new Svf(sr);
    this.two = new Svf(sr);
    this.wet = new Svf(sr);
    this.g = this.h = this.f = 0;
    this.heat = 0; // резина разогрелась: первый взвизг выше, дальше тон сползает
    this.l = k & 1 ? 0.35 : 1; // левое слышно слева
    this.r = k & 1 ? 1 : 0.35;
  }
}
const HOLES = 17.9; // отверстий диска проходит под колодкой на каждый метр пути

export class World {
  constructor(sr, seed = 11) {
    this.sr = sr;
    this.seed = seed | 1;
    this.to = { ...QUIET };
    this.now = { ...QUIET };
    this.f = {}; // фильтры по именам
    for (const n of 'windLow windL windR hissL hissR whistle tyreL tyreR cavL cavR low wetL wetR poolL poolR litL litR strawL strawR pad creak cry abs scrape rub flat leafL leafR pineL pineR heli slap'.split(
      ' ',
    ))
      this.f[n] = new Svf(sr);
    for (const [n, f, q] of [
      ['fall', 3600, 0.6],
      ['steam', 4200, 0.6],
      ['town', 72, 0.9],
      ['road', 650, 0.45],
      ['cafeA', 500, 5],
      ['cafeB', 1300, 6],
      ['cafe', 900, 0.5],
      ['copA', 500, 5],
      ['copB', 1300, 6],
      ['cop', 1500, 0.8],
      ['horn', 2600, 1.2],
    ])
      this.f[n] = new Svf(sr, f, q);
    // крыша над головой: лист стали с мягкой обивкой. Капля будит одни и те же частоты, оттого дождь и узнаётся
    this.roof = new Body(sr, [
      [118, 0.09, 0.28, -0.2],
      [176, 0.085, 0.4, 0.3],
      [243, 0.08, 0.6, -0.4],
      [331, 0.07, 0.75, 0.4],
      [447, 0.06, 0.85, 0],
      [602, 0.05, 0.85, -0.5],
      [815, 0.04, 0.8, 0.5],
      [1120, 0.03, 0.7, -0.3],
      [1640, 0.02, 0.6, 0.3],
      [2500, 0.012, 0.5, 0],
    ]);
    this.glass = new Body(sr, [
      [310, 0.04, 0.3, 0],
      [640, 0.035, 0.5, -0.3],
      [1180, 0.025, 0.6, 0.3],
      [1930, 0.018, 0.55, -0.2],
      [2870, 0.013, 0.45, 0.2],
      [4100, 0.009, 0.32, 0],
      [5900, 0.006, 0.22, 0.1],
    ]);
    this.hood = new Body(sr, [
      [156, 0.09, 0.5, -0.2],
      [284, 0.07, 0.7, 0.2],
      [498, 0.05, 0.6, 0],
      [905, 0.03, 0.4, 0.1],
    ]);
    this.voices = Array.from({ length: VOICES }, () => new Voice(sr));
    this.cars = Array.from({ length: 4 }, () => new Car(sr));
    this.skids = [0, 1, 2, 3].map(k => new Skid(sr, k));
    this.stop = { on: 0, cry: 0, f: 2500 }; // это торможение: свистнут ли колодки под конец и на какой ноте
    this.queue = []; // удары капель, которые игра насчитала за кадр
    this.gust = { a: 0, b: 0, c: 0, d: 0, l: 0, r: 0 }; // медленные случайные величины: порывы
    this.ph = {}; // фазы тонов
    for (const n of [
      'disc',
      'creak',
      'cry',
      'abs',
      'pump',
      'strip',
      'back',
      'mesh',
      'neon',
      'heli',
      'tail',
      'flat',
      'cafe',
      'cop',
      'wipe',
      'h1',
      'h2',
    ])
      this.ph[n] = 0;
    this.who = { cafe: { t: 0, g: 0, to: 0, f: 130, who: 130 }, cop: { t: 0, g: 0, to: 0, f: 118, who: 118 } };
    this.bub = Array.from({ length: 10 }, () => ({ t: 9, f: 0, ph: 0, g: 0, d: 0.02, l: 0, r: 0 }));
    this.p1 = this.p2 = this.p3 = this.br = this.drop = this.bumpy = this.beat = 0;
  }
  rnd() {
    let s = this.seed;
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    this.seed = s;
    return (s >>> 0) / 4294967296;
  }
  /** only — в проверках: слышна одна группа (wind, tyre, rain или near) */
  set({ only, ...o }) {
    this.only = only ?? null;
    Object.assign(this.to, o);
  }
  /** Машины рядом: до четырёх, у каждой свой голос */
  near(list) {
    this.cars.forEach((c, i) => {
      const o = list[i];
      if (!o) return void (c.to.g = 0);
      if (o.fresh) Object.assign(c.now, o, { g: 0 }); // новая машина на этом голосе: без скольжения тона от прошлой
      Object.assign(c.to, o);
    });
  }
  /** Капли, которые упали за кадр: место, сила, сторона. Удары раскладываем по длине кадра */
  hits(a, sec = 0.016) {
    for (let i = 0; i < a.length && this.queue.length < 600; i += 3)
      this.queue.push({ t: this.rnd() * sec * this.sr, p: a[i], k: a[i + 1], x: a[i + 2] });
  }
  /** Разовый звук: name — из STRIKES, k — сила, pan — сторона, o — прочее; o.at — через сколько секунд */
  strike(name, k = 1, pan = 0, bus = BUS.IN, o = {}) {
    const make = STRIKES[name];
    if (!make) return;
    for (const q of make(k, () => this.rnd(), o)) {
      const v =
        this.voices.find(v => !v.on) ??
        this.voices.reduce((a, b) => (a.age / (a.end + 1) > b.age / (b.end + 1) ? a : b)); // уступает тот, кто почти отзвучал
      v.play(
        o.at && name !== 'beep' ? { ...q, at: (q.at ?? 0) + o.at } : q,
        1,
        Math.max(-1, Math.min(1, pan + (q.pan ?? 0))),
        bus,
      );
    }
  }

  /** out: пары L, R — фон салона, фон улицы, события в салоне, события снаружи; n отсчётов */
  run(out, n) {
    const { sr, now, to, f, gust: g, ph } = this,
      dt = 1 / sr,
      sec = n * dt,
      ease = 1 - Math.exp(-sec / 0.045);
    for (const k in to) now[k] += (to[k] - now[k]) * ease;
    const { v, cab, on, ts } = now,
      v1 = sat(v / 70),
      inside = cab > 0.5;
    for (const k in g) g[k] += (this.rnd() * 2 - 1 - g[k]) * (1 - Math.exp(-sec * (k === 'l' || k === 'r' ? 3 : 9)));

    // ---------- раз в блок: куда смотрят фильтры. Замедленное время опускает все тона, как лента
    f.windLow.set((165 + 1.1 * v) * ts, 1.1);
    f.windL.set((300 + 5 * v) * (1 + 0.25 * g.a) * ts, 0.6);
    f.windR.set((330 + 5 * v) * (1 + 0.2 * g.c) * ts, 0.6);
    f.hissL.set((900 + 26 * v) * (1 + 0.3 * g.b) * ts, 0.6);
    f.hissR.set((980 + 25 * v) * (1 + 0.3 * g.d) * ts, 0.6);
    f.whistle.set((1250 + 7 * v) * (1 + 0.05 * g.b) * ts, 14);
    const tread = (520 + 13 * v) * (1.12 - 0.3 * now.grit) * ts;
    f.tyreL.set(tread, 0.55);
    f.tyreR.set(tread * 1.05, 0.55);
    f.cavL.set(206 * ts, 6); // воздух в шине гудит на своей частоте
    f.cavR.set(213 * ts, 6);
    f.low.set((92 + 0.9 * v) * ts, 1.3);
    f.wetL.set((3300 + 26 * v) * ts, 0.55);
    f.wetR.set((3500 + 26 * v) * ts, 0.55);
    f.poolL.set((420 + 620 * now.poolL) * ts, 0.6);
    f.poolR.set((430 + 620 * now.poolR) * ts, 0.6);
    f.litL.set((2400 + 40 * v) * ts, 0.7);
    f.litR.set((2700 + 40 * v) * ts, 0.7);
    f.strawL.set((1500 + 45 * v) * (1 + 0.2 * g.a) * ts, 0.6);
    f.strawR.set((1750 + 45 * v) * (1 + 0.2 * g.c) * ts, 0.6);
    f.pad.set((330 + 15 * v) * ts, 0.6);
    f.creak.set(230 * ts, 5);
    f.abs.set(310 * ts, 2.5);
    f.scrape.set((620 + 500 * now.scrape) * ts, 1.4);
    f.rub.set(165 + 90 * now.wipe, 1.6);
    f.leafL.set(3300 + 900 * g.l, 0.5);
    f.leafR.set(3500 + 900 * g.r, 0.5);
    f.pineL.set(520 + 160 * g.l, 0.6);
    f.pineR.set(560 + 160 * g.r, 0.6);
    f.heli.set(inside ? 520 : 1150, 0.8);
    f.slap.set(260, 1);
    f.flat.set(190, 1);

    // ---------- раз в блок: кто насколько громок
    const has = g => (!this.only || this.only === g ? on : 0),
      A = this.only ? 0 : on,
      aw = has('wind'),
      at = has('tyre'),
      ar = has('rain'),
      an = has('near'),
      ab = has('brake'),
      roll = v1 ** 1.25,
      blow = v1 ** 2.6, // шум ветра растёт быстрее всего остального
      gWindLow = aw * blow * (inside ? 0.62 : 0.4) * (1 + 0.35 * g.a),
      gWind = aw * blow * (inside ? 0.52 : 0.8),
      gHiss = aw * v1 ** 3 * (inside ? 0.2 : 0.42),
      gWhis = aw * v1 ** 4 * 0.05 * cab * Math.max(0, g.c + 0.2),
      grip = 1 + 0.9 * now.bite, // нагруженная шина трётся о зерно сильнее
      gTyre = at * roll * (0.3 + 0.32 * now.grit) * grip,
      gCav = at * roll * 0.13,
      gLow = at * roll * (0.35 + 0.65 * now.grit) * 1.5,
      gWet = at * now.film * v1 ** 1.35 * 0.55,
      wade = sat((v - 1) / 16) * 1.1 * at,
      pL = now.poolL ** 1.5 * wade,
      pR = now.poolR ** 1.5 * wade,
      gLit = at * now.litter * sat(v / 9) * 0.5,
      gStraw = at * now.straw * sat(v / 14) ** 1.3 * 0.75,
      // колодки: шорох по диску, гул отверстий, скрип перед самой остановкой, тонкий свист
      press = ab * sat(now.pad) ** 0.7,
      gPad = press * sat(v / 2.5) * (0.06 + 0.14 * v1),
      gDisc = press * sat(v / 5) * (0.011 + 0.025 * v1),
      gCreak = press * sat(v / 0.25) * sat(1 - v / 2) * 0.09,
      gCry = press * this.stop.cry * sat(v / 0.5) * sat(1.2 - v / 6) * 0.022,
      gAbs = ab * now.abs * sat(v / 2.5),
      // воздух бьёт сбоку: у этой стойки шумит сильнее, за кузовом тише
      airL = 1 + 0.8 * Math.max(0, -now.side) - 0.35 * Math.max(0, now.side),
      airR = 1 + 0.8 * Math.max(0, now.side) - 0.35 * Math.max(0, -now.side),
      gStrip = at * now.strip * sat(v / 12) * 0.5,
      gScr = at * now.scrape * 0.7,
      gSteam = A * now.steam * 0.12,
      gFlat = at * now.flat * 1.4,
      gBack = A * now.back * 0.06 * sat(v / 2.5),
      gMesh = at * now.mesh * 0.022 * sat(v / 8),
      fine = ar * now.rain * (1 - 0.95 * now.under), // мелкие капли, которых игра не считает
      gFall = fine * (inside ? 0.02 : 0.1),
      roofRate = (fine * cab * 260) / sr,
      glassRate = (fine * cab * (70 + 9 * v)) / sr,
      poolRate = (fine * (0.25 + 0.75 * (1 - cab)) * 26 * Math.max(0, 1 - v1 * 3)) / sr,
      gustL = 0.35 + 0.65 * sat(0.5 + g.l),
      gustR = 0.35 + 0.65 * sat(0.5 + g.r),
      air = sat((now.wind + v * 0.25) / 14),
      gLeaf = A * now.wood * now.leaf * air * 0.3,
      gPine = A * now.wood * (1 - 0.5 * now.leaf) * air * 0.28,
      gTown = A * now.town * 0.3,
      gNeon = A * now.neon * 0.05,
      gCafe = A * now.cafe * 1.1,
      gRub = A * Math.min(1, now.wipe) * cab * 0.3,
      gHeli = A * now.heli,
      gCop = A * now.radio * 0.2,
      gStuck = A * now.stuck * 0.1;
    // нажали на тормоз — решаем, засвистят ли колодки в этот раз: мокрые и холодные свистят чаще
    if (now.pad > 0.12 && !this.stop.on)
      this.stop = { on: 1, cry: this.rnd() < 0.2 + 0.25 * now.film ? 1 : 0, f: 2100 + 1100 * this.rnd() };
    if (now.pad < 0.05) this.stop.on = 0;
    let screech = false;
    for (const w of this.skids) {
      const a = at * now['sk' + w.k] * sat(v / 3 + now.slide / 4);
      w.heat += ((a > 0.1 ? 1 : 0) - w.heat) * (1 - Math.exp((-n / sr) * (a > 0.1 ? 2.2 : 5)));
      w.f = ((1310 - 310 * w.heat + 13 * Math.min(18, now.slide)) * (1 + 0.045 * (w.k - 1.5)) * ts) / sr;
      w.g = a * now.dry ** 2 * sat((a - 0.12) / 0.35) * 0.5; // на мокром резина не липнет и только шипит
      w.h = a * (0.3 + 0.45 * now.film);
      if (a < 1e-3) continue;
      screech = true;
      w.one.set(w.f * sr, 5);
      w.two.set(w.f * sr * 2.08, 5);
      w.wet.set((900 + 1500 * now.film) * ts, 0.7);
    }
    const [bL, bR, oL, oR, eL, eR, fL, fR] = out,
      active = this.voices.filter(v => v.on),
      kj = 1 - Math.exp((-TAU * 130) / sr),
      ke = 1 - Math.exp((-TAU * 45) / sr),
      kb = 1 - Math.exp((-TAU * 7) / sr);

    for (let i = 0; i < n; i++) {
      const n1 = this.rnd() * 2 - 1,
        n2 = this.rnd() * 2 - 1,
        n3 = this.rnd() * 2 - 1;
      // розовый и коричневый шум из белого
      this.p1 = 0.997 * this.p1 + 0.029 * n1;
      this.p2 = 0.985 * this.p2 + 0.032 * n1;
      this.p3 = 0.95 * this.p3 + 0.048 * n1;
      this.br = this.br * 0.995 + n2 * 0.09;
      const pink = (this.p1 + this.p2 + this.p3 + n1 * 0.05) * 1.6,
        brown = this.br;
      let l = 0,
        r = 0, // салон
        x = 0,
        y = 0; // улица

      // ---------- ветер: гул срывов, шелест у стоек, шипение уплотнителя. В следе чужой машины он хлопает
      if (blow > 1e-4) {
        this.beat += (n3 * 6 - this.beat) * kb;
        const flap = Math.max(0.15, 1 + 1.5 * now.wake * this.beat),
          low = f.windLow.band(pink) * gWindLow * (1 + 1.4 * now.wake) * flap,
          a = (f.windL.band(pink * 1.4 + n2 * 0.2) * gWind + f.hissL.band(n1) * gHiss) * airL * flap,
          b = (f.windR.band(pink * 0.5 + n3 * 0.5) * gWind + f.hissR.band(n2) * gHiss) * airR * flap;
        l += low + a + 0.3 * b + (gWhis > 1e-4 ? f.whistle.band(n3) * gWhis : 0);
        r += low + b + 0.3 * a;
      }
      // ---------- шины: зерно асфальта, гул воздуха в шине, дрожь кузова, вода
      if (v > 0.3) {
        this.bumpy += (n3 * 0.5 - this.bumpy) * Math.min(1, v * dt * 9); // дорога неровна и по громкости
        const m = 1 + 1.2 * this.bumpy,
          a = f.tyreL.band(n1) * gTyre * m + f.cavL.band(n2) * gCav,
          b = f.tyreR.band(n2) * gTyre * m + f.cavR.band(n3) * gCav,
          low = f.low.band(brown * 0.55 + pink * 0.6) * gLow;
        x += a;
        y += b;
        l += low + a * 0.14;
        r += low + b * 0.14;
        if (gWet > 1e-4) {
          x += f.wetL.band(n2) * gWet;
          y += f.wetR.band(n1) * gWet;
        }
        if (pL + pR > 1e-4) {
          const wl = f.poolL.band(n3 + 0.4 * brown) * pL,
            wr = f.poolR.band(n1 + 0.4 * brown) * pR;
          l += wl * 0.9;
          r += wr * 0.9;
          x += wl;
          y += wr;
        }
        if (gLit > 1e-4) {
          // сухой лист ломается с треском: редкие толчки разной силы
          const p = (22 + 14 * v) * dt,
            a = f.litL.band(this.rnd() < p ? (this.rnd() * 2 - 1) * 9 : n1 * 0.25) * gLit,
            b = f.litR.band(this.rnd() < p ? (this.rnd() * 2 - 1) * 9 : n2 * 0.25) * gLit;
          x += a;
          y += b;
          l += a * 0.2;
          r += b * 0.2;
        }
        if (gStraw > 1e-4) {
          // стебель бьёт по бамперу коротко и сухо, но их сотни в секунду: выходит хруст. Толстые пучки гулко лупят по капоту
          const p = (40 + 60 * v) * dt,
            a = f.strawL.band(this.rnd() < p ? (this.rnd() * 2 - 1) * 5 : n1 * 0.3) * gStraw * gustL,
            b = f.strawR.band(this.rnd() < p ? (this.rnd() * 2 - 1) * 5 : n2 * 0.3) * gStraw * gustR;
          l += a * 0.6;
          r += b * 0.6;
          x += a;
          y += b;
          if (this.rnd() < v * 1.4 * dt)
            this.queue.push({ t: 0, p: PLACE.HOOD, k: gStraw * (0.5 + 4 * this.rnd() ** 3), x: 0 });
        }
        if (gStrip > 1e-4) {
          ph.strip = (ph.strip + (v / 0.3) * dt * ts) % 1;
          const s = (ph.strip < 0.35 ? Math.sin((ph.strip / 0.35) * Math.PI) - 0.32 : -0.32) * gStrip * (1 + 0.3 * n1);
          l += s;
          r += s;
        }
        if (gFlat > 1e-4) {
          ph.flat = (ph.flat + (v / 2.12) * dt * ts) % 1;
          const s = f.flat.band(brown + 0.3 * n1) * gFlat * Math.exp(-ph.flat * 7);
          l += s;
          r += s;
        }
        if (gBack > 1e-4) {
          ph.back = (ph.back + v * 61 * dt * ts) % 1; // у задней передачи прямые зубья, они воют
          const s = (Math.sin(ph.back * TAU) + 0.35 * Math.sin(ph.back * 2 * TAU)) * gBack;
          l += s;
          r += s;
        }
        if (gMesh > 1e-5) {
          ph.mesh = (ph.mesh + v * 21.7 * dt * ts) % 1; // главная пара: тон идёт за скоростью, а не за оборотами
          const s = (Math.sin(ph.mesh * TAU) + 0.4 * Math.sin(ph.mesh * 2 * TAU + 1)) * gMesh * (1 + 0.5 * g.b);
          l += s;
          r += s;
        }
        if (gScr > 1e-4) {
          const s = f.scrape.band(n1 * (this.rnd() < 0.5 ? 1.6 : 0.3)) * gScr;
          l += s * 0.6;
          r += s;
        }
      }
      // ---------- юз: у каждого колеса свой голос
      let grab = 1;
      if (gAbs > 1e-3) {
        // блок ABS отпускает и снова прижимает колесо тринадцать раз в секунду: клапан стучит, насос жужжит, шина чирикает
        const was = ph.abs;
        ph.abs = (ph.abs + 13 * (1 + 0.2 * g.a) * dt * ts) % 1;
        ph.pump = (ph.pump + 118 * dt * ts) % 1;
        const knock = ph.abs < was ? 110 : 0,
          s = f.abs.band(knock + (ph.pump < 0.4 ? 0.5 : -0.33) + n2 * 0.25) * gAbs * 0.42;
        l += s;
        r += s * 0.8;
        grab = 1 - 0.75 * gAbs * Math.exp(-ph.abs * 5);
      }
      if (screech)
        for (const w of this.skids) {
          if (w.g + w.h < 1e-4) continue;
          const z = this.rnd() * 2 - 1;
          w.j += (z - w.j) * kj;
          w.e += (Math.abs(z) - 0.5 - w.e) * ke;
          w.ph += w.f * (1 + 1.5 * w.j);
          if (w.ph >= 1) w.ph -= 1;
          const p = w.ph < 0.76 ? w.ph / 0.76 : (1 - w.ph) / 0.24, // тянется медленно, срывается быстро
            q = p * 2 - 1,
            s = ((w.one.band(q) + 0.55 * w.two.band(q) + 0.1 * z) * w.g * (1 + 9 * w.e) + w.wet.band(z) * w.h) * grab;
          x += s * w.l;
          y += s * w.r;
        }
      // ---------- тормоза: колодка шуршит, отверстия диска гудят, и тон падает вместе со скоростью
      if (press > 1e-3 && v > 0.05) {
        ph.disc = (ph.disc + v * HOLES * dt * ts) % 1;
        const a = ph.disc * TAU,
          rub = f.pad.band(pink * 0.8 + n1 * 0.5) * gPad,
          hum = (Math.sin(a) + 0.45 * Math.sin(2 * a + 0.7) + 0.2 * Math.sin(3 * a)) * gDisc * (1 + 0.5 * n3);
        let s = rub + hum;
        if (gCreak > 1e-4) {
          ph.creak = (ph.creak + (150 + 60 * v) * (1 + 0.3 * n2) * dt * ts) % 1;
          s += f.creak.band(ph.creak < 0.7 ? ph.creak / 0.7 - 0.5 : 0.5 - (ph.creak - 0.7) / 0.3) * gCreak * 3;
        }
        if (gCry > 1e-5) {
          ph.cry = (ph.cry + this.stop.f * (1 + 0.004 * v) * dt * ts) % 1;
          s += (Math.sin(ph.cry * TAU) + 0.3 * Math.sin(2 * ph.cry * TAU)) * gCry;
        }
        l += s;
        r += s * 0.9;
        x += s * 0.8;
        y += s * 0.8;
      }
      if (gSteam > 1e-4) {
        const s = f.steam.hi(n2) * gSteam;
        x += s;
        y += s;
      }

      // ---------- дождь: каждая капля — толчок по крыше, стеклу или воде
      if (fine > 1e-3 || this.queue.length) {
        let kr = 0,
          kg = 0,
          kh = 0;
        if (this.rnd() < roofRate) kr += 0.05 + 0.3 * this.rnd() ** 5;
        if (this.rnd() < glassRate) kg += 0.04 + 0.26 * this.rnd() ** 4;
        if (this.rnd() < poolRate) this.bubble(0.25 + 0.75 * this.rnd() ** 2, this.rnd() * 1.6 - 0.8);
        for (let q = this.queue.length - 1; q >= 0; q--) {
          const d = this.queue[q];
          if (--d.t > 0) continue;
          if (d.p === PLACE.ROOF) kr += d.k;
          else if (d.p === PLACE.GLASS) kg += d.k;
          else if (d.p === PLACE.HOOD) kh += d.k;
          else this.bubble(d.k, d.x);
          this.queue[q] = this.queue[this.queue.length - 1];
          this.queue.pop();
        }
        this.drop += (kr - this.drop) * 0.3; // касание мягкой капли длится десятую долю миллисекунды, а не мгновение
        this.roof.run(this.drop);
        this.glass.run(kg);
        this.hood.run(kh);
        const k = 0.25 + 0.75 * cab;
        l += (this.roof.l * 0.5 + this.glass.l * 0.16 + this.hood.l * 0.08) * k;
        r += (this.roof.r * 0.5 + this.glass.r * 0.16 + this.hood.r * 0.08) * k;
        x += f.fall.hi(n3) * gFall;
        y += f.fall.hi(n1) * gFall * 0.98;
      }
      for (const b of this.bub) {
        if (b.t >= 1) continue;
        b.ph = (b.ph + b.f * (1 + 0.35 * b.t) * dt) % 1; // пузырёк всплывает, и тон чуть растёт
        const s = Math.sin(b.ph * TAU) * Math.exp(-b.t * 5) * b.g;
        b.t += dt / b.d;
        x += s * b.l;
        y += s * b.r;
      }

      // ---------- лес: листва шуршит, хвоя гудит
      if (gLeaf + gPine > 1e-4) {
        x += f.leafL.band(n2) * gLeaf * gustL + f.pineL.band(pink * 1.3) * gPine * gustL;
        y += f.leafR.band(n3) * gLeaf * gustR + f.pineR.band(pink * 0.9 + n2 * 0.25) * gPine * gustR;
      }
      // ---------- стоянка: далёкий город, вывеска, голоса за стеклом
      if (gTown > 1e-4) {
        const s = f.town.band(brown) * gTown,
          far = f.road.band(pink) * gTown * 0.8; // шины далёкого шоссе
        x += s + far * gustL;
        y += s + far * gustR;
      }
      if (gNeon > 1e-5) {
        ph.neon = (ph.neon + 100 * dt) % 1;
        const a = ph.neon * TAU,
          s =
            (0.2 * Math.sin(a) +
              0.35 * Math.sin(3 * a) +
              0.9 * Math.sin(5 * a) +
              0.7 * Math.sin(6 * a) +
              0.3 * Math.sin(9 * a) +
              0.12 * Math.sin(31 * a) +
              (n1 > 0.996 ? 0.8 : 0)) *
            gNeon;
        x += s * 0.6;
        y += s;
      }
      if (gCafe > 1e-4) y += f.cafe.band(this.talk(dt, n1, 'cafe')) * gCafe;
      // ---------- дворник: резина по стеклу
      if (gRub > 1e-4) {
        ph.wipe = (ph.wipe + (70 + 90 * now.wipe) * (1 + 0.05 * n2) * dt) % 1;
        const s = f.rub.band(pink + n1 * 0.15 + (ph.wipe < 0.5 ? 0.35 : -0.35) * now.wipe) * gRub;
        l += s;
        r += s * 0.8;
      }
      // ---------- вертолёт: лопасть бьёт по воздуху, под ней шумит поток
      if (gHeli > 1e-4) {
        ph.heli = (ph.heli + 13.4 * dt * ts) % 1;
        ph.tail = (ph.tail + 94 * dt * ts) % 1;
        const e = Math.exp(-ph.heli * 8),
          s =
            (f.heli.lo(n1) * (0.55 + 3.4 * e) +
              f.slap.band(pink + n2 * 0.2) * 2 * e +
              (ph.tail * 2 - 1) * 0.04 +
              Math.sin(ph.tail * 25 * TAU) * 0.01) *
            gHeli;
        x += s * (0.7 - 0.5 * now.heliPan);
        y += s * (0.7 + 0.5 * now.heliPan);
      }

      // ---------- чужие машины
      for (const c of this.cars) {
        const q = c.now,
          a = c.to;
        if (q.g < 1e-5 && a.g < 1e-5) continue;
        const big = q.big > 0.5;
        if (!(i & 31)) {
          for (const k in a) q[k] += (a[k] - q[k]) * 0.045;
          const fast = sat(q.v / 40);
          c.hiss.set((780 + 420 * fast + 250 * q.wet) * q.dop, 0.55); // у настоящих шин горб около килогерца
          c.cut.set((1150 + 800 * fast + 2300 * q.wet) * q.dop, 0.7); // выше спад, на мокром — брызги
          c.roar.set((big ? 420 : 330) * q.dop * (1 + 0.6 * fast), 0.8);
          c.kt = (0.12 + 1.5 * fast) * fast * (1 + 0.55 * q.wet) * (big ? 1.5 : 1);
          c.kf = 1 - Math.exp((-TAU * q.air) / sr);
          c.pl = Math.cos(((q.pan + 1) * Math.PI) / 4);
          c.pr = Math.sin(((q.pan + 1) * Math.PI) / 4);
          c.idle = big ? 0.95 - 0.35 * fast : 0.34 - 0.12 * fast; // на ходу шины громче мотора, у фуры — вровень
        }
        c.ph += ((q.rpm / 60) * (big ? 3 : 2) * q.dop * ts * c.pace) / sr;
        if (c.ph >= 1) {
          c.ph -= 1;
          // вспышки разные и по силе, и по времени: ровный ряд звучал бы гудком
          c.kick = 1 + 0.7 * (this.rnd() - 0.5) * (big ? 1.4 : 1);
          c.pace = 1 + 0.2 * (this.rnd() - 0.5);
        }
        // вспышка в цилиндре: крутой фронт и спад; дизель при этом ещё и стучит
        const p = (c.ph < 0.12 ? c.ph / 0.12 : Math.exp(-(c.ph - 0.12) * (big ? 4 : 3))) * c.kick - 0.38;
        let s = c.roar.lo(p) * c.idle;
        if (big) s = s * 0.8 + c.clat.lo(n2) * (0.2 + Math.max(0, p)) * 2.2;
        s += c.cut.lo(c.hiss.band(n3)) * c.kt * 1.6;
        c.far += (s - c.far) * c.kf;
        const z = c.far * q.g * an;
        x += z * c.pl;
        y += z * c.pr;
      }

      // ---------- разовые звуки
      let ex = 0,
        ey = 0,
        fx = 0,
        fy = 0;
      for (const q of active) {
        if (!q.on) continue;
        const s = q.next(n1);
        if (q.bus === BUS.OUT) {
          fx += s * q.l;
          fy += s * q.r;
        } else {
          ex += s * q.l;
          ey += s * q.r;
        }
      }
      if (gCop > 1e-4) {
        const s = Math.tanh(f.cop.band(this.talk(dt, n2, 'cop') * 3 + n3 * 0.05) * 2) * gCop; // динамик рации: узкая полоса и хрип
        ex += s * 0.6;
        ey += s;
      }
      if (gStuck > 1e-4) {
        ph.h1 = (ph.h1 + 415 * dt * ts) % 1;
        ph.h2 = (ph.h2 + 518 * dt * ts) % 1;
        const q = wave(TONE.HORN, ph.h1 * TAU) + wave(TONE.HORN, ph.h2 * TAU),
          s = (0.3 * q + 1.5 * f.horn.band(q)) * gStuck * (0.9 + 0.1 * g.a);
        ex += s;
        ey += s;
      }
      bL[i] = l;
      bR[i] = r;
      oL[i] = x;
      oR[i] = y;
      eL[i] = ex;
      eR[i] = ey;
      fL[i] = fx;
      fR[i] = fy;
    }
  }
  /** Капля утащила под воду пузырёк: он звенит на частоте своего размера */
  bubble(k, pan) {
    const b = this.bub.reduce((a, b) => (a.t > b.t ? a : b));
    b.t = 0;
    b.f = 900 + 3400 * (1 - k) ** 1.5 * (0.7 + 0.6 * this.rnd());
    b.d = 0.02 + 0.03 * k;
    b.g = 0.012 + 0.05 * k * k;
    b.ph = 0;
    b.l = Math.sqrt(0.5 * (1 - pan));
    b.r = Math.sqrt(0.5 * (1 + pan));
  }
  /** Речь слог за слогом, слов не разобрать: who — cafe (много голосов) или cop (один диспетчер) */
  talk(dt, white, who) {
    const s = this.who[who],
      A = this.f[who + 'A'],
      B = this.f[who + 'B'],
      cop = who === 'cop';
    s.t -= dt;
    if (s.t < 0) {
      const say = this.rnd() > (cop ? 0.16 : 0.28);
      s.t = 0.07 + 0.14 * this.rnd() + (say ? 0 : 0.3 * this.rnd());
      s.to = say ? 0.4 + 0.6 * this.rnd() : 0;
      if (!cop) {
        if (this.rnd() < 0.15) s.who = 95 + 130 * this.rnd();
        if (this.rnd() < 0.02) this.strike('cup', (0.3 + 0.4 * this.rnd()) * this.now.cafe, 0.5, BUS.OUT);
      }
      s.f = s.who * (0.88 + 0.28 * this.rnd());
      A.set(300 + 460 * this.rnd(), 5);
      B.set(850 + 1200 * this.rnd(), 6);
    }
    s.g += (s.to - s.g) * dt * 26;
    this.ph[who] = (this.ph[who] + s.f * dt) % 1;
    const q = (1 - 2 * this.ph[who]) * 0.6 + white * 0.08;
    return (A.band(q) + 0.8 * B.band(q)) * s.g * 0.35;
  }
}
