// Паспорт подвески: стоит ли машина ровно, частота хода, крен на 1 g, торможение, сцепление. Без картинки.
import { readFileSync } from 'node:fs';
import { chassis } from '../../src/sim/specs.js';
import { Vehicle } from '../../src/sim/vehicle.js';
const deg = 57.2958,
  meta = t => JSON.parse(readFileSync(new URL(`../../assets/${t}.json`, import.meta.url))).meta;
for (const t of ['hero', 'sedan', 'hatch', 'suv', 'old', 'van', 'truck', 'bus']) {
  const c = chassis(t, meta(t)),
    v = new Vehicle(c, 8),
    H = 1 / 120,
    pitch = () => Math.asin(v.R.elements[7]) * deg,
    roll = () => Math.asin(v.R.elements[1]) * deg;
  v.free = true;
  v.reset(0, 0, 0, 0);
  for (let i = 0; i < 240; i++) v.step(H);
  const y0 = v.p.y - c.h,
    vx0 = v.v.length();
  // толчок вверх: частота и затухание
  v.reset(0, 0, 0, 0);
  v.v.y = 0.35;
  const z = [];
  for (let i = 0; i < 360; i++) {
    v.still = 0;
    v.step(H);
    z.push(v.p.y - c.h);
  }
  const cr = [];
  for (let i = 1; i < z.length; i++) if (z[i - 1] > 0 !== z[i] > 0) cr.push(i);
  const f = cr.length > 1 ? 60 / (cr[1] - cr[0]) : 0,
    over = Math.abs(Math.min(...z)) / Math.max(...z);
  // наращиваю руль на 72 км/ч: крен на 1 g при 0.4 g и предел сцепления в повороте
  v.reset(0, 0, 0, 20);
  let g4 = 0,
    top = 0;
  for (let i = 0; i < 900; i++) {
    v.ctl.steer = (i / 900) * 0.16;
    const k = 20 / Math.max(5, v.vx);
    v.v.multiplyScalar(1 + (k - 1) * 0.05);
    v.step(H);
    const a = Math.abs(v.ay) / 9.81;
    if (!g4 && a > 0.4) g4 = Math.abs(roll()) / a;
    top = Math.max(top, a);
  }
  // торможение со 100
  v.reset(0, 0, 0, 27.78);
  v.ctl.steer = 0;
  v.ctl.brake = 1;
  let tb = 0,
    mp = 0;
  const s0 = -v.p.z;
  while (v.vx > 0.3 && tb < 12) {
    v.step(H);
    tb += H;
    mp = Math.max(mp, pitch());
  }
  v.ctl.brake = 0;
  console.log(
    t.padEnd(6),
    `стоит: ${(y0 * 1000).toFixed(1)} мм, ${vx0.toFixed(3)} м/с | ход ${f.toFixed(2)} Гц, отскок ${(over * 100).toFixed(0)}% | крен ${g4.toFixed(1)}°/g, предел ${top.toFixed(2)} g | 100→0: ${(-v.p.z - s0).toFixed(1)} м, ${tb.toFixed(2)} с, клевок ${mp.toFixed(1)}°`,
  );
}
