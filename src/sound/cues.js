// Что слышно и как отдаёт в руки на каждое событие заезда. Игра о звуке не знает: она только объявляет события.
import { clamp, sat } from '../rng.js';

const R = Math.random;
export function cues(G, snd, inp) {
  const hear = (name, k, pan, o) => snd.strike(name, k, pan, o),
    /** Снаружи, за стеклом */
    away = (name, k, pan, o) => snd.strike(name, k, pan, o, true),
    beep = (f, len, at = 0, k = 1) => hear('beep', k, 0, { f, len, at }),
    /** Чужой гудок: у каждой машины свой голос */
    honk = (o, k, more = {}) =>
      away('horn', 0.35 + 0.5 * k, more.pan ?? 0, {
        n: o?.id ?? o?.i ?? (R() * 9) | 0,
        big: o?.big,
        dur: 0.45,
        ...more,
      }),
    side = () => (R() - 0.5) * 0.7;
  let foot = 0;
  const on = {
    // посадка в машину
    unlock: () => {
      hear('lock', 1, 0.15);
      beep(2300, 0.05);
    },
    step: () => hear('step', 0.7 + 0.4 * R(), foot++ & 1 ? 0.12 : -0.12),
    handle: () => hear('button', 1),
    door: open => (open ? hear('doorOpen', 1) : hear('doorShut', 1, -0.25)),
    press: () => {
      hear('button', 1);
      beep(1240, 0.09, 0.12);
    },
    lights: () => hear('relayOn', 0.8, -0.2),
    crank: () => (snd.engine.crank = true),
    fire: () => (snd.engine.crank = false),
    // камера на груди: один писк — запись пошла, три — кончилась
    start: () => beep(2090, 0.07),
    over: () => [0, 0.16, 0.32].forEach(at => beep(2090, 0.07, at)),
    // своя машина
    clutch: () => hear('clutch', 1, -0.15),
    lever: () => hear('lever', 1, 0.12),
    bite: k => hear('bite', k),
    pop: k => {
      snd.engine.bang(k);
      inp.rumble(0.1 * k, 0.25 * k, 40);
    },
    bump: (k, side, front) => {
      hear('bump', (0.2 + 0.8 * k) * (front ? 1 : 0.75), side * 0.4);
      inp.rumble(0.35 * k, 0.5 * k, 90);
    },
    // колесо поднялось на слой краски или сошло с него
    line: (k, side, front) => {
      hear('seam', (front ? 0.42 : 0.34) * k, side * 0.35);
      inp.rumble(0, 0.3 * k, 35);
    },
    puncture: side => hear('puncture', 1, 0.5 * side),
    handbrake: up => hear('handbrake', up ? 1 : 0, 0.1),
    // удары
    hit: (k, what) => {
      inp.rumble(0.25 + k, 0.3 + k * 0.5, 110 + 260 * Math.min(1, k));
      if (k < 0.04) return;
      const pan = side();
      if (what === 'part') {
        away('part', Math.min(1, 0.3 + k), pan * 1.3);
        if (k > 0.15) away('plastic', Math.min(1, 0.25 + k), pan);
        return;
      }
      const a = Math.min(1, k * 1.15);
      if (what === 'soil') {
        hear('soil', 0.2 + 0.8 * a, pan);
        return;
      }
      if (what === 'tree') hear('trunk', 0.25 + 0.75 * a, pan);
      hear('metal', (0.2 + 0.8 * a) * (what === 'tree' ? 0.7 : 1), pan, { wall: what !== 'car' });
      if (k > 0.2) hear('plastic', a, -pan, { at: 0.02 });
      if (k > 0.45) hear('glass', a * 0.6, side());
      if (k > 0.5) snd.duck = 1;
    },
    // дерево: ствол переломился; через пару секунд крона ложится на землю
    snap: (k, x, d) => away('crack', (0.4 + 0.6 * k) * Math.exp(-d / 40), clamp(x * 0.2, -0.9, 0.9)),
    timber: (k, x, d) => away('crown', (0.4 + 0.6 * k) * Math.exp(-d / 40), clamp(x * 0.15, -0.9, 0.9)),
    slam: k => k > 0.05 && hear('slam', 0.25 + 0.75 * Math.min(1, k), side()),
    glass: k => hear('glass', Math.min(1, 0.2 + 0.8 * k), side()),
    bag: () => {
      hear('bag', 1);
      hear('ring', 1);
      snd.duck = 1;
    },
    crash: () => {
      if (R() < 0.4) snd.ear.stuck = 1; // сигнал заклинило: гудит, пока не начнут заново
      inp.rumble(1, 1, 650);
    },
    cone: () => {
      hear('cone', 1);
      inp.rumble(0.2, 0.5, 90);
    },
    // чужие машины: g — зазор в метрах, rel — разница скоростей
    pass: (sd, rel, big, g) => {
      const k = sat(1.25 - g / 3) * clamp(rel / 26, 0.25, 1.4);
      away('gust', k, sd * 0.75, { big, dt: (big ? 14 : 5) / Math.max(6, rel) });
      if (g < 0.8 && R() < 0.42)
        setTimeout(() => honk({ big }, 0.3, { pan: sd * 0.6, dur: 0.35 + R() * 0.6, dop: 0.94, dop2: 0.88 }), 160);
    },
    mad: (c, k) =>
      setTimeout(
        () => honk(c, k, { pan: clamp((c.x - G.car.x) * 0.22, -0.8, 0.8), dur: 0.4 + 1.1 * R() * k }),
        180 + 250 * R(),
      ),
    // вода и небо
    drip: k => hear('drip', k),
    splash: (sd, k) => {
      hear('splash', k, sd * 0.55);
      inp.rumble(0.22 * k, 0.4 * k, 140);
    },
    thunder: (near = 0.3) =>
      away('thunder', 0.1 + 0.9 * sat(near), side(), { at: 0.15 + 3.4 * (1 - sat(near)) * (0.7 + 0.6 * R()) }),
    // полиция, камеры, счёт
    quack: () => away('quack', 1),
    radio: () => (snd.ear.chat = 1.1 + R() * 0.9),
    det: k => {
      for (const at of k < 0.8 ? [0, 0.085] : [0])
        hear('beep', 0.6 + 0.45 * k, 0, { f: 1980, len: 0.045, at, sharp: 1 });
    },
    shot: () => hear('photo', 1),
    take: (n, zig) => {
      hear('tick', 0.55, 0, { n, zig });
      snd.music.take(n, zig);
    },
    fuk: () => {
      hear('burnt', 0.8);
      snd.music.burn();
    },
  };
  for (const n in on) G.on(n, on[n]);
}
