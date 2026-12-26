// Что слышно и как отдаёт в руки на каждое событие заезда. Игра о звуке не знает: она только объявляет события.
import { clamp } from '../rng.js';

const R = Math.random;
export function cues(G, snd, inp) {
  const f = snd.foley,
    /** Чужой гудок: у каждой машины свой голос */
    honk = (o, k, more) => f.horn({ n: o?.id ?? o?.i ?? (R() * 9) | 0, big: o?.big, g: 0.1 + 0.1 * k, ...more });
  let foot = 0;
  const on = {
    // посадка в машину
    unlock: () => f.unlock(),
    step: () => f.step(foot++),
    handle: () => f.relay(true),
    door: open => f.door(open),
    press: () => f.press(),
    crank: () => (snd.engine.crank = true),
    fire: () => (snd.engine.crank = false),
    start: () => f.rec(true),
    over: () => f.rec(false),
    // своя машина
    lever: () => f.lever(),
    pop: k => {
      snd.engine.bang(k);
      inp.rumble(0.1 * k, 0.25 * k, 40);
    },
    bump: (k, side, front) => {
      f.bump(front ? k : k * 0.75, side);
      inp.rumble(0.35 * k, 0.5 * k, 90);
    },
    puncture: side => f.puncture(side),
    handbrake: up => f.handbrake(up),
    // удары
    hit: (k, w) => {
      f.hit(k, w);
      inp.rumble(0.25 + k, 0.3 + k * 0.5, 110 + 260 * Math.min(1, k));
    },
    slam: k => f.slam(k),
    glass: k => f.glass(k),
    bag: () => f.bag(),
    crash: () => {
      f.wrecked();
      inp.rumble(1, 1, 650);
    },
    cone: () => {
      f.cone();
      inp.rumble(0.2, 0.5, 90);
    },
    // чужие машины
    pass: (sd, rel, big, g) => {
      f.pass(sd, rel, big, g);
      if (g < 0.8 && R() < 0.42)
        setTimeout(() => honk({ big }, 0.3, { pan: sd * 0.6, dur: 0.35 + R() * 0.6, dop: 0.94, dop2: 0.88 }), 160);
    },
    mad: (c, k) =>
      setTimeout(
        () => honk(c, k, { pan: clamp((c.x - G.car.x) * 0.22, -0.8, 0.8), dur: 0.4 + 1.1 * R() * k }),
        180 + 250 * R(),
      ),
    // вода и небо
    drip: k => f.drip(k),
    splash: (sd, k) => {
      f.splash(sd, k);
      inp.rumble(0.22 * k, 0.4 * k, 140);
    },
    thunder: near => f.thunder(near),
    // полиция, камеры, счёт
    quack: () => f.quack(),
    radio: () => f.chatter(1.1 + R() * 0.9),
    det: k => f.det(k),
    shot: () => f.photo(),
    take: (n, z) => f.tick(n, z),
    fuk: () => f.burnt(),
  };
  for (const n in on) G.on(n, on[n]);
}
