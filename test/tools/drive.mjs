// Езда без картинки: разгон, торможение, перестроения, занос, задний ход. Печатает числа, по которым видно характер машины.
import { readFileSync } from 'node:fs';
import { Car } from '../../src/game/car.js';
import { FEEL } from '../../src/sim/driver.js';
const deg = 57.2958,
  H = 1 / 120,
  meta = JSON.parse(readFileSync(new URL('../../assets/hero.json', import.meta.url))).meta,
  O = { steer: 0, thr: 0, brk: 0, hb: 0 };
for (const a of process.argv.slice(2)) {
  const [k, v] = a.split('=');
  if (k in FEEL) FEEL[k] = +v;
}
const make = (v, x = -1.8) => {
    const c = new Car(meta);
    c.free = true;
    c.start(x, 0, v);
    return c;
  },
  run = (c, sec, f, look) => {
    for (let i = 0; i < sec / H; i++) {
      const t = i * H;
      c.drive_(H, { ...O, ...f(t, c) }, 0, 0, 0);
      if (look?.(t, c) === false) return t;
    }
    return sec;
  };
const roll = c => Math.asin(c.R.elements[1]) * deg,
  pitch = c => Math.asin(c.R.elements[7]) * deg;
{
  const c = make(0),
    m = {};
  let p = 0,
    g = [];
  let last = 1;
  run(
    c,
    45,
    () => ({ thr: 1 }),
    (t, c) => {
      const k = c.vx * 3.6;
      p = Math.min(p, pitch(c));
      for (const q of [60, 100, 150, 200, 250]) if (k > q && !m[q]) m[q] = t;
      if (c.gear !== last) {
        g.push(`${last}→${c.gear} ${k.toFixed(0)}`);
        last = c.gear;
      }
    },
  );
  console.log(
    'разгон',
    Object.entries(m)
      .map(([k, t]) => `0–${k}: ${t.toFixed(1)}с`)
      .join(' '),
    '| максимум',
    (c.vx * 3.6).toFixed(0),
    '| присед',
    p.toFixed(1) + '°',
    '|',
    g.join(', '),
  );
}
{
  const c = make(200 / 3.6);
  let p = 0,
    s0 = c.s;
  const t = run(
    c,
    12,
    () => ({ brk: 1 }),
    (t, c) => {
      p = Math.max(p, pitch(c));
      return c.vx > 1;
    },
  );
  console.log(
    '200→0',
    (c.s - s0).toFixed(0) + ' м',
    t.toFixed(1) + ' с, клевок',
    p.toFixed(1) + '°, увело на',
    (c.x + 1.8).toFixed(2) + ' м',
  );
}
for (const k of [60, 100, 140, 180, 220]) {
  // держим клавишу, пока не пройдём половину ряда, потом отпускаем; потом в обратную
  const v = k / 3.6;
  let best = null;
  for (const hold of [0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4, 0.45, 0.5, 0.6, 0.7]) {
    const c = make(v);
    let ay = 0,
      rl = 0,
      ps = 0,
      sw = 0;
    run(
      c,
      4,
      t => ({ steer: t < hold ? 1 : 0, thr: 0.35 }),
      (t, c) => {
        ay = Math.max(ay, Math.abs(c.ay));
        rl = Math.max(rl, Math.abs(roll(c)));
        ps = Math.max(ps, Math.abs(c.psi));
        sw = Math.max(sw, Math.abs(c.driver.wheel));
      },
    );
    const dx = c.x + 1.8;
    if (!best || Math.abs(dx - 3.6) < Math.abs(best.dx - 3.6)) best = { hold, dx, ay, rl, ps, sw, end: c.psi };
  }
  // то же с встречным рулём: максимально быстрое перестроение
  let q = null;
  for (let h1 = 0.16; h1 < 1.3; h1 += 0.04) {
    const c = make(v);
    let tm = 0;
    run(
      c,
      3.5,
      t => ({ steer: t < h1 ? 1 : t < 1.75 * h1 ? -1 : 0, thr: 0.35 }),
      (t, c) => {
        if (!tm && c.x + 1.8 > 3.4) tm = t;
      },
    );
    if (tm && Math.abs(c.x + 1.8 - 3.6) < 1.1 && (!q || tm < q.tm)) q = { tm, h1, x: c.x + 1.8 };
  }
  console.log(
    `${k} км/ч: клавиша ${best.hold.toFixed(2)} с → сдвиг ${best.dx.toFixed(2)} м, ${(best.ay / 9.81).toFixed(2)} g, крен ${best.rl.toFixed(1)}°, нос ${(best.ps * deg).toFixed(1)}°, руль ${(best.sw * deg).toFixed(0)}°, в конце ${(best.end * deg).toFixed(2)}°`,
    q ? `| ряд за ${q.tm.toFixed(2)} с` : '| быстро не вышло',
  );
}
for (const k of [80, 140, 200]) {
  const c = make(k / 3.6);
  let mx = 0,
    back = 0,
    bs = 0;
  run(
    c,
    6,
    t => ({ steer: t < 0.7 ? 1 : 0, hb: t > 0.15 && t < 0.75 ? 1 : 0 }),
    (t, c) => {
      const b = Math.atan2(c.vy, Math.max(1, Math.abs(c.vx))) * deg;
      mx = Math.max(mx, Math.abs(c.psi * deg));
      bs = Math.max(bs, Math.abs(b));
      if (t > 0.8 && !back && Math.abs(b) < 2) back = t;
    },
  );
  console.log(
    `ручник на ${k}: нос ${mx.toFixed(0)}°, занос ${bs.toFixed(0)}°, поймал за ${back ? back.toFixed(1) + ' с' : '—'}, осталось ${(c.vx * 3.6).toFixed(0)} км/ч`,
  );
}
{
  const c = make(0);
  let g = 0,
    v = 0;
  run(
    c,
    6,
    t => ({ brk: 1, steer: t > 3 ? 1 : 0 }),
    (t, c) => {
      if (!g && c.gear < 0) g = t;
      v = Math.min(v, c.vx);
    },
  );
  console.log(
    'назад: передача через',
    g.toFixed(2),
    'с, скорость',
    (v * 3.6).toFixed(0),
    'км/ч, путь',
    c.s.toFixed(1),
    'м, нос',
    (c.psi * deg).toFixed(0) + '°',
  );
  run(c, 5, () => ({ thr: 1 }));
  console.log('   и снова вперёд:', (c.vx * 3.6).toFixed(0), 'км/ч, передача', c.gear);
}
{
  const c = make(40);
  const t0 = performance.now();
  run(c, 20, t => ({ thr: 1, steer: Math.sin(t) }));
  console.log('цена: ', ((performance.now() - t0) / 20 / 60).toFixed(3), 'мс на кадр');
}
