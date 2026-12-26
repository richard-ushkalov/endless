// Что слышно и как отдаёт в руки на каждое событие заезда. Игра о звуке не знает: она только объявляет события.
import { clamp } from '../rng.js';

const R = Math.random;
export function cues(G, snd, inp) {
  const on = {
    hit: (k, w) => {
      snd.hit(k, w);
      inp.rumble(0.25 + k, 0.3 + k * 0.5, 110 + 260 * Math.min(1, k));
    },
    pass: (sd, rel, big, g) => {
      snd.pass(sd, rel, big, g);
      if (g < 0.8 && R() < 0.42)
        setTimeout(
          () =>
            snd.horn({ pan: sd * 0.6, g: 0.13, dur: 0.35 + R() * 0.6, f: 350 + R() * 130, dop: 0.94, dop2: 0.88, big }),
          160,
        );
    },
    mad: (c, k) =>
      setTimeout(
        () =>
          snd.horn({
            pan: clamp((c.x - G.car.x) * 0.22, -0.8, 0.8),
            g: 0.1 + 0.1 * k,
            dur: 0.4 + 1.1 * R() * k,
            f: 340 + ((c.id * 37) % 130),
            big: c.big,
          }),
        180 + 250 * R(),
      ),
    take: (n, z) => snd.tick(n, z),
    bag: () => snd.bag(),
    crash: () => {
      snd.wrecked();
      inp.rumble(1, 1, 650);
    },
    drip: k => snd.drip(k),
    glass: k => snd.shot(snd.hits?.[2], k * 0.7, 1),
    thunder: () => snd.thunder(),
    puncture: side => snd.puncture(side),
    det: k => snd.det(k),
    shot: () => snd.photo(),
    quack: () => snd.quack(),
    splash: (sd, k) => {
      snd.splash(sd, k);
      inp.rumble(0.22 * k, 0.4 * k, 140);
    },
    slam: k => snd.slam(k),
    lever: () => snd.lever(),
    bump: (k, side, front) => {
      snd.bump(front ? k : k * 0.75, side);
      inp.rumble(0.35 * k, 0.5 * k, 90);
    },
    cone: () => {
      snd.cone();
      inp.rumble(0.2, 0.5, 90);
    },
  };
  for (const n in on) G.on(n, on[n]);
}
