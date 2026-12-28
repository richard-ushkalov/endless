// Физика без браузера: node test/physics.mjs. Каждая строка сравнивает поведение машины с тем, как бывает на самом деле.
import { readFileSync } from 'node:fs';
import { Vector4 } from 'three';
import { Car } from '../src/game/car.js';
import { packWreck, unpackWreck } from '../src/game/save.js';
import { Road } from '../src/road/road.js';
import { HIGH, TRUNK } from '../src/road/grove.js';
import { GROW } from '../src/road/parts/wood.js';
import { advance } from '../src/sim/arena.js';
import { Fittings } from '../src/sim/fittings.js';
import { chassis } from '../src/sim/specs.js';
import { Surface } from '../src/sim/surface.js';
import { Vehicle } from '../src/sim/vehicle.js';

const STEP = 1 / 120;
const DEG = 180 / Math.PI;
const TYPES = ['hero', 'sedan', 'hatch', 'suv', 'old', 'van', 'truck', 'bus'];
const meta = t => JSON.parse(readFileSync(new URL(`../assets/${t}.json`, import.meta.url))).meta;

let failed = 0;
/** Число должно попасть в промежуток от lo до hi */
function between(name, value, lo, hi, unit = '') {
  const good = value >= lo && value <= hi;
  if (!good) failed++;
  console.log(`${good ? '  да ' : ' НЕТ '} ${name}: ${+value.toFixed(3)} ${unit} (ждём ${lo}…${hi})`);
}
function yes(name, good, note = '') {
  if (!good) failed++;
  console.log(`${good ? '  да ' : ' НЕТ '} ${name} ${note}`);
}

const body = (type, x, s, v, yaw = 0) => {
  const b = new Vehicle(chassis(type, meta(type)), 8);
  b.free = true;
  b.reset(x, s, yaw, v);
  return b;
};

// ---------- подвеска: стоит ровно, качается с частотой настоящей машины, кренится и тормозит как она
for (const type of TYPES) {
  const v = body(type, 0, 0, 0);
  const big = v.c.big;
  for (let i = 0; i < 240; i++) v.step(STEP);
  const sag = Math.abs(v.p.y - v.c.h) * 1000;

  v.reset(0, 0, 0, 0);
  v.v.y = 0.35;
  const cross = [];
  for (let i = 0, was = 0; i < 360; i++) {
    v.still = 0;
    v.step(STEP);
    const y = v.p.y - v.c.h;
    if (i && was > 0 !== y > 0) cross.push(i);
    was = y;
  }
  const hz = 60 / (cross[1] - cross[0]);

  v.reset(0, 0, 0, 27.78);
  v.ctl.brake = 1;
  const from = -v.p.z;
  for (let t = 0; t < 12 && v.vx > 0.3; t += STEP) v.step(STEP);
  const stop = -v.p.z - from;
  v.ctl.brake = 0;

  yes(
    `${type}: стоит ровно, качается, тормозит`,
    sag < 1 && hz > 0.9 && hz < 1.7 && stop > 34 && stop < (big ? 75 : 60),
    `(${sag.toFixed(1)} мм, ${hz.toFixed(2)} Гц, 100→0 за ${stop.toFixed(0)} м)`,
  );
}

// ---------- своя машина: разгон, перестроение, ручник, задний ход
const NOTHING = { steer: 0, thr: 0, brk: 0, hb: 0 };
const mine = v => {
  const c = new Car(meta('hero'));
  c.free = true;
  c.start(-1.8, 0, v);
  return c;
};
/** Ведёт машину sec секунд; input(t) — что нажато, look(t) может остановить, вернув false */
function drive(c, sec, input, look) {
  for (let t = 0; t < sec; t += STEP) {
    c.drive_(STEP, { ...NOTHING, ...input(t) }, 0, 0, 0);
    if (look?.(t) === false) return t;
  }
  return sec;
}
{
  const c = mine(0);
  between(
    'разгон 0–100',
    drive(
      c,
      20,
      () => ({ thr: 1 }),
      () => c.vx < 27.78,
    ),
    5,
    8,
    'с',
  );
  drive(c, 40, () => ({ thr: 1 }));
  between('максимальная скорость', c.vx * 3.6, 260, 320, 'км/ч');
}
for (const kmh of [80, 140, 200]) {
  const c = mine(kmh / 3.6);
  const t = drive(
    c,
    4,
    t => ({ steer: t < 0.6 ? 1 : 0, thr: 0.4 }),
    () => c.x < 1.0,
  );
  between(`на ${kmh} км/ч ряд меняется за`, t, 0.7, 1.7, 'с');
}
{
  const c = mine(140 / 3.6);
  let nose = 0;
  drive(
    c,
    6,
    t => ({ steer: t < 0.7 ? 1 : 0, hb: t > 0.15 && t < 0.75 ? 1 : 0 }),
    () => (nose = Math.max(nose, Math.abs(c.psi * DEG))) >= 0,
  );
  between('ручник на 140 разворачивает нос на', nose, 25, 80, '°');
}
{
  // занос: под газом с зажатой клавишей держится, без клавиши выравнивается, на перекладке не закручивает
  const slip = c => Math.atan2(c.vy, Math.max(0.5, c.vx)) * DEG;
  const slide = (steer, sec) => {
    const c = mine(65 / 3.6);
    let held = 0,
      top = 0;
    drive(
      c,
      sec,
      t => ({ steer: steer(t), hb: t > 0.12 && t < 0.45 ? 1 : 0, thr: t > 0.45 ? 1 : 0 }),
      () => {
        const b = Math.abs(slip(c));
        top = Math.max(top, b);
        if (b > 15 && b < 60) held += STEP;
        return true;
      },
    );
    return { held, top, end: Math.abs(slip(c)) };
  };
  between('под газом занос держится', slide(() => 1, 5).held, 3, 5, 'с');
  between('отпустил клавишу — остаточный занос', slide(t => (t < 0.5 ? 1 : 0), 3).end, 0, 5, '°');
  between('перекладка: самый большой угол', slide(t => (t < 1.6 ? 1 : t < 3.4 ? -1 : 0), 5.5).top, 25, 68, '°');
}
{
  const c = mine(0);
  let engaged = 0;
  drive(
    c,
    6,
    () => ({ brk: 1 }),
    t => (engaged ||= c.gear < 0 ? t : 0) >= 0,
  );
  between('задняя передача включается за', engaged, 0.3, 1.2, 'с');
  between('назад едет', c.vx * 3.6, -80, -25, 'км/ч');
  drive(c, 6, () => ({ thr: 1 }));
  yes('и снова вперёд', c.vx > 10 && c.gear > 0, `(${(c.vx * 3.6).toFixed(0)} км/ч, передача ${c.gear})`);
}
{
  const c = mine(200 / 3.6);
  c.driver.manual = true;
  yes('на 200 км/ч вторую не воткнуть', (c.driver.gear = 3) && c.driver.down() === 'rev');
}

// ---------- аварии. Лоб в стену на 56 км/ч настоящая машина гасит за 90–120 мс, сминаясь на 50–70 см
/** Сталкивает машины; возвращает пик перегрузки первой, длительность удара и отчёты навески */
function collide(list, sec) {
  const fits = list.map((b, i) => {
    const f = new Fittings(b, meta(b.c.type));
    f.reset(5 + i);
    f.lost = [];
    f.on = (kind, o) => kind !== 'drag' && kind !== 'slam' && f.lost.push(`${kind} ${o.id ?? o.o?.kind ?? ''}`);
    return f;
  });
  let peak = 0;
  let first = 0;
  let last = 0;
  for (let t = STEP; t < sec; t += STEP) {
    advance(
      list.map(b => ({ body: b })),
      STEP,
    );
    for (const f of fits) f.step(STEP);
    const a = list[0];
    if (a.touchT < 0.009) {
      first ||= t;
      last = t;
      peak = Math.max(peak, Math.hypot(a.acc.x, a.acc.z) / 9.81);
    }
  }
  return { peak, ms: (last - first) * 1000, fits };
}
const wall = s => Object.assign(body('bus', 0, s, 0), { m: 1e8, I: [1e9, 1e9, 1e9] });
{
  const a = body('hero', 0, 0, 15.6);
  const w = wall(10);
  w.crush.hard = 1e3;
  const r = collide([a, w], 0.9);
  between('лоб в стену на 56 км/ч: вмятина', a.crush.worst * 100, 35, 85, 'см');
  between('   удар длится', r.ms, 50, 200, 'мс');
  between('   перегрузка', r.peak, 15, 75, 'g');
}
{
  const a = body('hero', 0, 0, 2.2);
  const w = wall(9);
  w.crush.hard = 1e3;
  const r = collide([a, w], 1);
  between('в стену на 8 км/ч: вмятина', a.crush.worst * 100, 0, 9, 'см');
  yes('   ничего не отвалилось', !r.fits[0].lost.length, r.fits[0].lost.join(', '));
}
{
  const a = body('hero', 0, 0, 36);
  const b = body('sedan', 0.3, 7, 22);
  const before = a.m * a.v.z + b.m * b.v.z;
  let t = 0;
  while (t < 1 && a.touchT > 0.01) (advance([{ body: a }, { body: b }], STEP), (t += STEP));
  for (let i = 0; i < 14; i++) advance([{ body: a }, { body: b }], STEP);
  between('импульс двух машин до и после удара', (a.m * a.v.z + b.m * b.v.z) / before, 0.96, 1.01);
}
{
  const r = collide([body('hero', 0, 0, 36), body('sedan', 0.3, 7, 22)], 2.5);
  yes(
    'догнал 130 против 80: у обеих что-то сломалось',
    r.fits[0].lost.length > 1 && r.fits[1].lost.length > 1,
    `(${r.fits.map(f => f.lost.length).join(' и ')} поломок)`,
  );
}
{
  const r = collide([body('hero', 0, 0, 27.8), body('sedan', 0, 5.4, 25)], 2);
  yes(
    'лёгкий толчок 100 против 90: обе целы',
    r.fits.every(f => !f.lost.length),
    r.fits.map(f => f.lost.join(', ')).join(' | '),
  );
}

// ---------- оторвало колесо: угол ложится на ступицу, а не проваливается
for (const i of [0, 3]) {
  const v = body('hero', 0, 0, 20);
  v.wheels[i].lost = true;
  let t = 0;
  for (; t < 60 && !v.asleep; t += STEP) v.step(STEP);
  between(`без колеса ${i}: наклон`, Math.acos(v.R.elements[4]) * DEG, 0.5, 8, '°');
  between('   с 72 км/ч без тормоза ступица остановила через', -v.p.z, 100, 400, 'м');
}

// ---------- место рекорда: разбитая машина сохраняется и возвращается такой же
{
  const a = body('hero', 7, 0, 45, 0.6);
  a.free = false;
  const { fits } = collide([a], 2);
  const saved = JSON.parse(JSON.stringify(packWreck(a, fits[0])));
  const b = body('hero', 0, 0, 0);
  const g = new Fittings(b, meta('hero'));
  g.reset(5);
  yes('разбитая машина читается из рекорда', unpackWreck(saved, b, g, Vector4));
  let off = 0;
  for (let i = 0; i < a.crush.D.length; i++) off = Math.max(off, Math.abs(a.crush.D[i] - b.crush.D[i]));
  between('   вмятины совпали с точностью', off * 1000, 0, 0.6, 'мм');
  yes(
    '   оторвано и открыто то же самое',
    g.hide === fits[0].hide && g.doors.every((d, i) => !d || d.st === fits[0].doors[i].st),
  );
}

// ---------- лес: стволы держат удар или ломаются по толщине, а не по тому, что это дерево
/** Радиус ствола на высоте y: первая труба сетки — он и есть, её кольца записаны подряд */
function girth(M, y) {
  const rings = [];
  for (let v = 0; v < M.count; v++) {
    const len = M.u[v * 3 + 1],
      last = rings.at(-1);
    if (last && len < last.len) break;
    if (last?.len !== len) rings.push({ len, p: [] });
    rings.at(-1).p.push([0, 1, 2].map(k => M.p[v * 3 + k]));
  }
  let low = null;
  for (const { p } of rings) {
    p.pop(); // шов: первая точка кольца повторяется
    const c = [0, 1, 2].map(k => p.reduce((a, q) => a + q[k], 0) / p.length),
      r = p.reduce((a, q) => a + Math.hypot(q[0] - c[0], q[1] - c[1], q[2] - c[2]), 0) / p.length;
    if (c[1] >= y && low) return low.r + ((r - low.r) * (y - low.y)) / (c[1] - low.y);
    low = { y: c[1], r };
  }
  return 0;
}
{
  let off = 0,
    high = 0,
    who = '';
  for (const [kind, list] of Object.entries(TRUNK))
    list.forEach((r, i) => {
      const M = GROW[kind].make(i, 0),
        d = Math.abs(girth(M, 0.55) / r - 1);
      if (d > off) ((off = d), (who = kind + i));
      let top = 0;
      for (let v = 0; v < M.count; v++) top = Math.max(top, M.p[v * 3 + 1]);
      high = Math.max(high, Math.abs(top / HIGH[kind][i] - 1));
    });
  between('толщина стволов в таблице и в сетке расходится на', off * 100, 0, 6, `% (${who})`);
  between('рост деревьев в таблице и в сетке расходится на', high * 100, 0, 2, '%');
}
{
  const T = new Road(34034, 'grove'),
    ground = new Surface(T),
    /** Дерево породы kind толщиной от lo до hi у обочины; соседние убираем: проверяем одно */
    find = (kind, lo, hi) => {
      for (let k = 46; k < 100; k++) {
        const p = T.posts(k).find(q => q.tree?.base === kind && q.r > lo && q.r < hi && q.x > 0 && q.x < 13);
        if (!p) continue;
        for (const c of [k - 1, k, k + 1]) for (const q of T.posts(c)) q.gone = q !== p;
        return p;
      }
    },
    /** Въезжает в дерево на скорости v; возвращает машину и сломалось ли оно */
    hit = (p, v) => {
      const b = body('hero', p.x, p.s - 10, v);
      b.surface = ground;
      b.p.y += T.ground(p.x, p.s - 10);
      let down = false;
      p.bend = p.bx = p.bz = 0;
      p.gone = false;
      for (let t = 0; t < 1.2; t += STEP) advance([{ body: b }], STEP, null, (_, q) => (down ||= q === p));
      return { b, down, v: Math.hypot(b.v.x, b.v.z) };
    };
  {
    const r = hit(find('pine', 0.18, 0.24), 16.7);
    yes('сосна на 60 км/ч устояла, машина встала', !r.down && r.v < 3, `(${(r.v * 3.6).toFixed(0)} км/ч)`);
    between('   нос обернулся вокруг ствола на', r.b.crush.worst * 100, 40, 110, 'см');
  }
  {
    const r = hit(find('birch', 0.06, 0.1), 22);
    yes('тонкая берёза на 80 км/ч переломилась', r.down);
    between('   и забрала скорости', 79.2 - r.v * 3.6, 2, 45, 'км/ч');
  }
  {
    const r = hit(find('sapling', 0, 0.04), 16.7);
    yes(
      'подрост машину не держит',
      r.down && r.b.crush.worst < 0.12,
      `(вмятина ${(r.b.crush.worst * 100).toFixed(0)} см)`,
    );
  }
  {
    // за обочиной лес, а не стена: с дороги можно съехать и вернуться
    let out = 0;
    for (let s = 1500; s < 3000; s += 25)
      for (const x of [T.val('BR', s) + 6, T.val('BL', s) - 6])
        if (ground.left(s, x) > x || ground.right(s, x) < x) out++;
    yes('в шести метрах за обочиной нет невидимой стены', !out, `(мест со стеной: ${out})`);
  }
}

// ---------- один и тот же заезд дважды даёт одно и то же
{
  const once = () => {
    const c = mine(40);
    drive(c, 5, t => ({ steer: Math.sin(t * 3), thr: 1 }));
    return [c.p.x, c.p.y, c.p.z, c.rpm].join();
  };
  yes('повтор совпадает до последнего знака', once() === once());
}

console.log(failed ? `НЕ ПРОШЛО: ${failed}` : 'всё прошло');
process.exitCode = failed ? 1 : 0;
