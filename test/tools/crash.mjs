// Аварии без картинки: глубина смятия, перегрузка и длительность удара. Сверяю с краш-тестами: лоб в стену на 56 км/ч
// настоящая машина гасит за 90–120 мс, сминаясь на 50–70 см, пик 35–55 g.
import { readFileSync } from 'node:fs';
import { chassis } from '../../src/sim/specs.js';
import { Vehicle } from '../../src/sim/vehicle.js';
import { advance } from '../../src/sim/arena.js';
const deg = 57.2958,
  H = 1 / 120,
  meta = t => JSON.parse(readFileSync(new URL(`../../assets/${t}.json`, import.meta.url))).meta;
const make = (t, x, s, v, yaw = 0) => {
  const c = new Vehicle(chassis(t, meta(t)), 8);
  c.free = true;
  c.reset(x, s, yaw, v);
  return c;
};
const face = c => {
  const s = c.crush.shape;
  if (!s.nose) return '—';
  const o = [0, 0, 0],
    d = [0, 0, 0, 0, 0];
  for (let i = 0; i < 5; i++) {
    for (const y of [0.34, 0.52, 0.7]) {
      const x = [-0.86, -0.44, 0, 0.44, 0.86][i] * s.hx;
      c.crush.at(x, y, s.nose(x), o);
      d[i] += (o[2] / 3) * 100;
    }
  }
  return d.map(q => q.toFixed(0)).join(' ');
};
const show = (name, A, B, sec = 1.2, wall = false) => {
  const v0 = A.v.clone(),
    u0 = B?.v.clone();
  let peak = 0,
    pb = 0,
    t0 = 0,
    t1 = 0,
    cost = 0;
  if (wall) {
    B.m = 1e8;
    B.I = [1e9, 1e9, 1e9];
    B.crush.hard = 1e3;
  }
  for (let i = 0; i < sec / H; i++) {
    const q = performance.now();
    advance(B ? [{ body: A }, { body: B }] : [{ body: A }], H);
    cost = Math.max(cost, performance.now() - q);
    const g = Math.hypot(A.acc.x, A.acc.z) / 9.81;
    if (A.touchT < 0.009) {
      t0 ||= i * H;
      t1 = i * H;
      peak = Math.max(peak, g);
    }
    if (B) pb = Math.max(pb, Math.hypot(B.acc.x, B.acc.z) / 9.81);
  }
  const e = A.R.elements,
    line = c =>
      `вмятина ${(c.crush.worst * 100).toFixed(0)} см (нос ${face(c)}), работа ${(c.work / 1e3).toFixed(0)} кДж, скорость ${(Math.hypot(c.v.x, c.v.z) * 3.6).toFixed(0)}, разворот ${(c.yaw() * deg).toFixed(0)}°, высота ${c.p.y.toFixed(2)}, верх ${c.R.elements[4].toFixed(2)}`;
  console.log(
    `${name}\n   A: ${line(A)}; Δv ${A.v.clone().sub(v0).length().toFixed(1)} м/с, пик ${peak.toFixed(0)} g, ${((t1 - t0) * 1e3).toFixed(0)} мс` +
      (B && !wall
        ? `\n   B: ${line(B)}; Δv ${B.v.clone().sub(u0).length().toFixed(1)} м/с, пик ${pb.toFixed(0)} g`
        : '') +
      `\n   шаг до ${cost.toFixed(1)} мс`,
  );
};
show('лоб в «стену» (неподвижная фура) на 56 км/ч', make('hero', 0, 0, 15.6), make('bus', 0, 10, 0), 1.0, true);
show('лоб в стену на 100 км/ч', make('hero', 0, 0, 27.8), make('bus', 0, 11, 0), 1.0, true);
show('в стену на 8 км/ч', make('hero', 0, 0, 2.2), make('bus', 0, 9, 0), 1.0, true);
show('сзади в седан: 130 против 80', make('hero', 0, 0, 36), make('sedan', 0.3, 7, 22), 1.5);
show('угол в угол: 160 против 90, перекрытие 40 %', make('hero', 0, 0, 44.4), make('sedan', 1.1, 8, 25), 2);
show('под прицеп: 120 против 80', make('hero', 0, 0, 33), make('truck', 0, 13, 22), 1.5);
show('в бок на 60', make('hero', 0, 0, 16.7), make('sedan', 0, 6, 0, Math.PI / 2), 2);
{
  const a = make('hero', 0, 0, 40),
    b = make('sedan', 1.8, 2, 28);
  a.v.x = 1.2;
  show('притёрся боком: 144 против 100', a, b, 1.5);
}
{
  const a = make('hero', 7.5, 0, 45, 0.12);
  a.free = false;
  show('в отбойник под 7° на 160', a, null, 1.5);
}
{
  const a = make('hero', 7, 0, 45, 0.6);
  a.free = false;
  show('в отбойник под 34° на 160', a, null, 2.5);
}
// --- навеска: что отвалилось в каждой аварии
const { Fittings } = await import('../../src/sim/fittings.js');
const NAME = {
  1: 'капот',
  2: 'крышка',
  3: 'бампер п.',
  4: 'бампер з.',
  5: 'зеркало л.',
  6: 'зеркало п.',
  7: 'колесо ПЛ',
  8: 'колесо ПП',
  9: 'колесо ЗЛ',
  10: 'колесо ЗП',
  12: 'фара л.',
  21: 'фара п.',
  13: 'фонарь л.',
  22: 'фонарь п.',
  17: 'дверь ПЛ',
  18: 'дверь ПП',
  19: 'дверь ЗЛ',
  20: 'дверь ЗП',
};
console.log('\n--- навеска');
const parts = (name, list, sec = 2.5, seed = 5) => {
  const F = list.map((b, i) => {
    const f = new Fittings(b, meta(b.c.type));
    f.reset(seed + i);
    f.log = [];
    let t = 0;
    f.tick = () => (t += H);
    f.on = (k, o) => {
      if (k === 'drag' || k === 'slam') return;
      f.log.push(
        `${(t * 1e3).toFixed(0)}мс ${k === 'off' ? 'оторвало' : k === 'latch' ? 'открылось' : k === 'lamp' ? 'разбило' : k === 'crack' ? 'трещина' : 'осыпалось'} ${NAME[o.id] || (o.o.kind === 'front' ? 'лобовое' : o.o.kind === 'rear' ? 'заднее' : 'боковое ' + (NAME[o.o.part] || 'форточка'))}`,
      );
    };
    return f;
  });
  for (let i = 0; i < sec / H; i++) {
    advance(
      list.map(body => ({ body })),
      H,
    );
    for (const f of F) {
      f.tick();
      f.step(H);
    }
  }
  console.log(name);
  F.forEach((f, i) =>
    console.log(
      `   ${'AB'[i]}: ${f.log.join(', ') || 'цела'} | двери ${f.doors.map(d => (d ? (d.st === 2 ? 'нет' : (d.a * deg).toFixed(0) + '°') : '—')).join(' ')}, капот ${(f.hood.a * deg).toFixed(0)}°, крышка ${(f.trunk.a * deg).toFixed(0)}°`,
    ),
  );
};
parts('догнал 130 против 80', [make('hero', 0, 0, 36), make('sedan', 0.3, 7, 22)]);
parts('угол в угол 160 против 90', [make('hero', 0, 0, 44.4), make('sedan', 1.1, 8, 25)]);
parts('в бок на 60', [make('hero', 0, 0, 16.7), make('sedan', 0, 6, 0, Math.PI / 2)]);
parts('под прицеп 120 против 80', [make('hero', 0, 0, 33), make('truck', 0, 13, 22)]);
{
  const a = make('hero', 7, 0, 45, 0.6);
  a.free = false;
  parts('в отбойник под 34° на 160', [a]);
}
{
  const a = make('hero', 7.5, 0, 45, 0.12);
  a.free = false;
  parts('в отбойник под 7° на 160', [a]);
}
parts('лёгкий толчок 100 против 90', [make('hero', 0, 0, 27.8), make('sedan', 0, 5.4, 25)]);
{
  const a = make('hero', 0, 0, 40),
    b = make('sedan', 1.8, 2, 28);
  a.v.x = 1.2;
  parts('притёрся боком', [a, b]);
}
