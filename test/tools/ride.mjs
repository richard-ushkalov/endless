// Подвеска машин потока (упрощённая, на четверть машины): крен, клевок, цена шага и передача в полный расчёт.
import { readFileSync } from 'node:fs';
import { chassis } from '../../src/sim/specs.js';
import { Vehicle } from '../../src/sim/vehicle.js';
import { Ride } from '../../src/sim/ride.js';
import { Surface } from '../../src/sim/surface.js';
const meta = t => JSON.parse(readFileSync(new URL(`../../assets/${t}.json`, import.meta.url))).meta,
  D = 57.3,
  H = 1 / 120;
const sf = new Surface({ seed: 5, tunnelAt: () => false });
for (const t of ['sedan', 'truck', 'old', 'van']) {
  const c = chassis(t, meta(t)),
    r = new Ride();
  r.reset(c);
  let x = 1.8,
    s = 600,
    v = 25,
    mp = 0,
    mr = 0,
    my = 0,
    mc = 0,
    t0 = performance.now();
  for (let i = 0; i < 1200; i++) {
    const tm = i * H,
      ax = tm > 5 && tm < 7 ? -6 : 0;
    v = Math.max(0, v + ax * H);
    s += v * H;
    const k = Math.min(1, Math.max(0, (tm - 1) / 2.5));
    const xx = x + 3.6 * k * k * k * (k * (k * 6 - 15) + 10);
    r.step(H, sf, xx, s, 0, v, ax, 0, true);
    if (tm < 4.5) {
      mr = Math.max(mr, Math.abs(r.roll));
      my = Math.max(my, Math.abs(r.y));
    } else mp = Math.max(mp, Math.abs(r.pitch));
    mc = Math.max(mc, ...r.comp.map(Math.abs));
    if (i === 700) {
      const e = r.matrix(0.1, []);
      const b = new Vehicle(c, 8);
      b.surface = sf;
      b.adopt(xx, s, 0.1, v, r);
      b.ctl.brake = 0;
      const y0 = b.p.y,
        a0 = [];
      let m = 0;
      for (let j = 0; j < 30; j++) {
        b.step(H, 0, 0);
        m = Math.max(m, Math.abs(b.p.y - y0));
      }
      console.log(
        '  передача в Vehicle: подъём за .25 с',
        (m * 1000).toFixed(0),
        'мм, крен',
        (Math.asin(b.R.elements[1]) * D).toFixed(2),
        'клевок',
        (Math.asin(-b.R.elements[7]) * D).toFixed(2),
        'было',
        (r.pitch * D).toFixed(2),
      );
    }
  }
  console.log(
    t,
    'крен',
    (mr * D).toFixed(2) + '°',
    'клевок',
    (mp * D).toFixed(2) + '°',
    'качка',
    (my * 1e3).toFixed(0) + ' мм',
    'ход',
    (mc * 1e3).toFixed(0) + ' мм',
    (((performance.now() - t0) / 1200) * 1e3).toFixed(1) + ' мкс/шаг',
  );
}
