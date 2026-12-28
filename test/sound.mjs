// Звук без браузера: каждый синтезатор считается прямо здесь. node test/sound.mjs
// Проверяет, что ничего не разваливается, что громкость идёт за скоростью, водой и расстоянием, а музыка — за ездой.
import { Svf } from '../src/sound/dsp.js';
import { Motor } from '../src/sound/motor.js';
import { STRIKES } from '../src/sound/strikes.js';
import { Score } from '../src/sound/score.js';
import { World } from '../src/sound/world.js';

const SR = 48000,
  N = 128;
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? '  да ' : ' НЕТ ', n, x);
};
const dB = x => 20 * Math.log10(x + 1e-9);
/** Прогнать мир sec секунд; отдаёт громкость каждой пары выходов и пик */
function hear(now, { near, strike, sec = 1.2, skip = 0.4, only = null } = {}) {
  const w = new World(SR),
    out = Array.from({ length: 8 }, () => new Float32Array(N)),
    e = [0, 0, 0, 0];
  let peak = 0,
    n = 0;
  w.set({ only, ...now });
  if (near) w.near(near.map(o => ({ ...o, fresh: true })));
  for (let t = 0; t < sec * SR; t += N) {
    if (strike && t >= skip * SR && !n) w.strike(...strike);
    w.run(out, N);
    if (t < skip * SR) continue;
    for (let i = 0; i < N; i++)
      for (let k = 0; k < 4; k++)
        ((e[k] += (out[2 * k][i] ** 2 + out[2 * k + 1][i] ** 2) / 2), (peak = Math.max(peak, Math.abs(out[2 * k][i]))));
    n += N;
  }
  return { bed: dB(Math.sqrt(e[0] / n)), far: dB(Math.sqrt(e[1] / n)), ev: dB(Math.sqrt((e[2] + e[3]) / n)), peak };
}

// ---------- мир
const still = hear({ v: 0 });
ok('стоим сухой ночью — тишина', still.bed < -90 && still.far < -90, `${still.bed.toFixed(0)} дБ`);
const ride = [14, 28, 56].map(v => hear({ v }).bed);
ok(
  'быстрее — громче дорога и ветер',
  ride[1] > ride[0] + 3 && ride[2] > ride[1] + 3,
  ride.map(x => x.toFixed(0)).join(' → ') + ' дБ',
);
const wet = hear({ v: 22, film: 1 }).far - hear({ v: 22 }).far;
ok('на мокром шины шипят', wet > 3, `+${wet.toFixed(0)} дБ`);
const pool = hear({ v: 22, poolR: 1 }).far - hear({ v: 22 }).far;
ok('лужа под колесом слышна', pool > 6, `+${pool.toFixed(0)} дБ`);
const rain = hear({ rain: 0.8 }).bed,
  bridge = hear({ rain: 0.8, under: 1 }).bed;
ok(
  'под мостом дождь по крыше пропадает',
  rain > -40 && bridge < rain - 8,
  `${rain.toFixed(0)} → ${bridge.toFixed(0)} дБ`,
);
const calm = hear({ cab: 0, wood: 1, leaf: 0.6, wind: 1 }).far,
  gale = hear({ cab: 0, wood: 1, leaf: 0.6, wind: 12 }).far;
ok('лес шумит от ветра', gale > calm + 6, `${calm.toFixed(0)} → ${gale.toFixed(0)} дБ`);
const car = g => hear({ cab: 0 }, { near: [{ g, pan: 0, dop: 1, v: 25, rpm: 2600, big: 0, air: 6000, wet: 1 }] }).far;
ok('чужая машина тем громче, чем ближе', car(1) > car(0.1) + 12, `${car(0.1).toFixed(0)} → ${car(1).toFixed(0)} дБ`);

// ---------- шины и тормоза
/** Весь ровный звук одним куском: по нему видно, какие в нём частоты и чем он дышит */
function whole(now, sec = 1) {
  const w = new World(SR),
    out = Array.from({ length: 8 }, () => new Float32Array(N)),
    all = new Float32Array(Math.ceil((sec * SR) / N) * N);
  w.set({ only: 'brake', ...now });
  for (let t = -0.2 * SR; t < all.length; t += N) {
    w.run(out, N);
    if (t >= 0) for (let i = 0; i < N; i++) all[t + i] = out[0][i] + out[2][i];
  }
  return all;
}
const rms = x => dB(Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length));
const band = (x, f, q = 3) => {
  const s = new Svf(SR, f, q);
  return rms(x.map(v => s.band(v)));
};
/** Насколько громкость ходит вверх-вниз за окно в 12 мс */
const swing = x => {
  const w = (0.012 * SR) | 0,
    all = [];
  for (let i = w; i + w < x.length; i += w) all.push(rms(x.subarray(i, i + w)));
  all.sort((a, b) => a - b);
  return all[(all.length * 0.9) | 0] - all[(all.length * 0.1) | 0];
};
const skid = { only: 'tyre', v: 20, sk0: 0, sk1: 0, sk2: 1, sk3: 1, slide: 8 },
  roll = whole({ only: 'tyre', v: 20 }),
  dry = whole({ ...skid, dry: 1 }),
  soaked = whole({ ...skid, dry: 0, film: 1 }),
  tone = x => band(x, 1080) - band(x, 420);
ok(
  'сухой юз визжит около килогерца, мокрый шипит',
  rms(dry) > rms(roll) + 8 && tone(dry) > 8 && tone(soaked) < tone(dry) - 4,
  `${rms(roll).toFixed(0)} → ${rms(dry).toFixed(0)} дБ, тон ${tone(dry).toFixed(0)} и ${tone(soaked).toFixed(0)} дБ`,
);
const press = [0, 0.3, 1].map(pad => rms(whole({ v: 25, pad })));
ok(
  'колодки слышно, и чем сильнее жмёшь, тем громче',
  press[1] > press[0] + 20 && press[2] > press[1] + 3,
  press.map(x => x.toFixed(0)).join(' → ') + ' дБ',
);
const smoothly = swing(whole({ v: 25, pad: 1 })),
  chatter = swing(whole({ v: 25, pad: 1, abs: 1 }));
ok('ABS стучит', chatter > smoothly + 1.5, `размах ${smoothly.toFixed(1)} → ${chatter.toFixed(1)} дБ`);

// ---------- мотор
/** Насколько один рабочий цикл похож на следующий: 1 — все вспышки одинаковые, выходит орган */
function alike(rpm, load) {
  const m = new Motor(SR),
    n = SR,
    x = new Float32Array(n),
    bay = new Float32Array(n);
  m.set({ rpm, load, boost: load, on: 1 });
  for (let k = 0; k < 2; k++)
    for (let i = 0; i + N <= n; i += N) m.run(x.subarray(i, i + N), bay.subarray(i, i + N), N);
  const low = new Svf(SR, 420, 0.7); // шум струи выше, а здесь важен сам ритм вспышек
  for (let i = 0; i < n; i++) x[i] = low.lo(x[i]);
  let best = 0;
  const lag = (120 / rpm) * SR;
  for (let d = Math.floor(lag * 0.97); d <= lag * 1.03; d++) {
    let ab = 0,
      a = 0,
      b = 0;
    for (let i = 0; i + d < n / 2; i++) ((ab += x[i] * x[i + d]), (a += x[i] ** 2), (b += x[i + d] ** 2));
    best = Math.max(best, ab / Math.sqrt(a * b));
  }
  return best;
}
const cycles = [alike(6000, 1), alike(2600, 0.3), alike(850, 0)];
ok(
  'каждая вспышка в моторе своя, но ритм держится',
  cycles.every(k => k > 0.25 && k < 0.97),
  cycles.map(k => k.toFixed(2)).join(' '),
);

// ---------- разовые звуки
const lost = [];
for (const name in STRIKES)
  for (const o of [{}, { big: 1 }, { own: 1 }, { wall: 1 }]) {
    const r = hear({}, { strike: [name, 1, 0, 2, o] });
    if (!(r.peak > 0.01 && r.peak < 5)) lost.push(`${name} ${r.peak}`);
  }
ok(`разовые звуки звучат (${Object.keys(STRIKES).length})`, !lost.length, lost.join(', '));

// ---------- музыка
/** Сыграть sec секунд; отдаёт громкость, пик и сами отсчёты */
function play(seed, now, sec, more) {
  const s = new Score(SR, seed),
    l = new Float32Array(N),
    r = new Float32Array(N),
    all = new Float32Array(Math.ceil((sec * SR) / N) * N);
  let peak = 0;
  s.set({ on: 1, ts: 1, ...now });
  for (let t = 0; t < all.length; t += N) {
    more?.(s, t / SR);
    s.run(l, r, N);
    for (let i = 0; i < N; i++) peak = Math.max(peak, Math.abs(l[i]), Math.abs(r[i]));
    all.set(l, t);
  }
  const loud = (a, b) => dB(Math.sqrt(all.slice(a * SR, b * SR).reduce((q, x) => q + x * x, 0) / ((b - a) * SR)));
  return { s, all, peak, loud };
}
const walk = play(34034, { e: 0.05 }, 9),
  race = play(34034, { e: 0.9 }, 14),
  cops = play(34034, { e: 0.9, heat: 0.9 }, 14);
ok(
  'на прогулке нет барабанов, на скорости есть',
  walk.s.beat === 0 && race.s.beat === 3,
  `${walk.s.beat}, ${race.s.beat}`,
);
ok('полиция меняет лад', race.s.mood === 'drive' && cops.s.mood === 'chase', `${race.s.mood}, ${cops.s.mood}`);
ok('без перегруза', Math.max(walk.peak, race.peak, cops.peak) < 1 && race.loud(8, 14) > -24, race.peak.toFixed(2));
const same = (a, b) => a.all.every((x, i) => x === b.all[i]);
ok(
  'один номер трассы — одна пьеса',
  same(walk, play(34034, { e: 0.05 }, 9)) && !same(walk, play(34035, { e: 0.05 }, 9)),
);
const halt = play(34034, { e: 0.9 }, 12, (s, t) => t > 8 && !s.halt && s.stop());
ok(
  'авария останавливает ленту',
  halt.loud(6, 8) > -24 && halt.loud(11, 12) < -60,
  `${halt.loud(6, 8).toFixed(0)} → ${halt.loud(11, 12).toFixed(0)} дБ`,
);
console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
process.exitCode = bad ? 1 : 0;
