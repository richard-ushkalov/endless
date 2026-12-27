// Три синтезатора игры и сообщения, которые они понимают. Одни и те же и в потоке звука (worklet.js), и без него
// (node.js): каждый отдаёт { run(буферы, n), post(сообщение) }.
import { Motor } from './motor.js';
import { Score } from './score.js';
import { World } from './world.js';

export const SYNTHS = {
  /** Свой мотор: слева срез трубы, справа моторный отсек */
  motor(sr) {
    const m = new Motor(sr);
    return { run: (b, n) => m.run(b[0], b[1], n), post: ({ bang, ...o }) => (bang ? m.bang(bang) : m.set(o)) };
  },
  /** Всё вокруг: четыре стереовыхода, см. World.run */
  world(sr) {
    const w = new World(sr);
    return {
      run: (b, n) => w.run(b, n),
      post({ now, near, hits, strike }) {
        if (now) w.set(now);
        if (near) w.near(near);
        if (hits) w.hits(hits);
        if (strike) w.strike(...strike);
      },
    };
  },
  /** Музыка */
  score(sr) {
    const s = new Score(sr);
    return {
      run: (b, n) => s.run(b[0], b[1], n),
      post({ start, now, take, burn, stop }) {
        if (start !== undefined) s.start(start);
        if (now) s.set(now);
        if (take) s.take(...take);
        if (burn) s.burn();
        if (stop) s.stop();
      },
    };
  },
};
