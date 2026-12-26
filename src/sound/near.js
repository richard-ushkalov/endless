// Голоса ближайших машин: шорох мокрых шин и мотор. Громче тот, кто ближе; тон сдвигает встречная скорость.
import { clamp, sat } from '../rng.js';

const VOICES = 4,
  SOUND = 343,
  FAR = 70;

export class Near {
  constructor(mx, bank) {
    this.mx = mx;
    this.bank = bank;
    this.voices = [];
  }
  async load() {
    const { mx, bank } = this,
      pink = await bank.get(mx.ctx, 'pink'),
      diesel = (await bank.get(mx.ctx, 'truck', true)) ?? (await bank.get(mx.ctx, 'brn'));
    this.brake = await bank.get(mx.ctx, 'airbrake');
    for (let i = 0; i < VOICES; i++) {
      const pan = mx.P(),
        all = mx.G(0),
        air = mx.F('lowpass', 6000, 0.5), // дальние звуки глуше
        hiss = mx.F('bandpass', 1500, 0.4);
      mx.chain(air, all, pan, mx.far);
      hiss.connect(air);
      this.voices.push({
        o: null,
        off: 0,
        v: 0,
        pan: pan.pan,
        g: all.gain,
        air: air.frequency,
        hiss: hiss.frequency,
        tyre: mx.loop(pink, hiss),
        truck: mx.loop(diesel, air),
        car: mx.tone('sawtooth', 70, mx.chain(mx.F('lowpass', 260, 0.8), air)),
      });
    }
  }
  /** Самые слышные вокруг: ближе, быстрее, тяжелее */
  loudest(G, ear) {
    const list = [];
    for (const o of G.tr.movers) {
      if (o.state === 'off' || o.dark) continue;
      const D = Math.hypot(o.s - ear.s, o.x - ear.x);
      if (D < FAR) list.push([((o.big ? 2 : 1) * (0.25 + Math.abs(o.v) / 40)) / (D + 4), o]);
    }
    return list
      .sort((a, b) => b[0] - a[0])
      .slice(0, VOICES)
      .map(q => q[1]);
  }
  update(G, q) {
    const { mx } = this,
      ear = q.eye,
      mine = q.view === 'walk' ? 0 : G.car.vS || 0,
      quiet = q.pause || !mx.on('near'),
      near = this.loudest(G, ear);
    for (const z of this.voices) if (z.o && !near.includes(z.o)) z.o = null;
    for (const o of near) {
      if (this.voices.some(z => z.o === o)) continue;
      const free = this.voices.find(z => !z.o && z.off > 0.2);
      if (free) Object.assign(free, { o, off: 0, v: Math.abs(o.v), fresh: true });
    }
    for (const z of this.voices) {
      const { o } = z;
      if (!o) {
        z.off += q.dt;
        mx.set(z.g, 0, 0.06);
        continue;
      }
      const ds = o.s - ear.s,
        dx = o.x - ear.x,
        D = Math.hypot(ds, dx, 1.5),
        speed = o.v * (o.dir || 1),
        closing = clamp(((mine - speed) * ds) / D, -70, 70), // плюс — сближаемся
        dop = SOUND / (SOUND - closing),
        v = Math.abs(o.v),
        k = z.fresh ? 0.004 : 0.05,
        fast = sat(v / 40);
      z.fresh = false;
      mx.set(z.g, quiet ? 0 : (1.7 * q.ts) / (1 + (D / 8) ** 1.6), 0.05);
      mx.set(z.pan, clamp(dx / (Math.abs(ds) * 0.7 + 3.4), -0.9, 0.9), k);
      mx.set(z.air, clamp(9000 / (1 + D / 14), 700, 8000), 0.08);
      mx.set(z.hiss, (700 + 1500 * fast) * dop, k);
      mx.set(z.tyre.g, (0.08 + 1.5 * fast) * fast * (0.4 + 0.6 * sat(G.rain)) * (o.big ? 1.6 : 1), 0.08);
      mx.set(z.tyre.r, dop * (0.8 + 0.35 * fast), k);
      // мотор: у фуры дизель, у легковой ровное гудение четвёрки
      const gear = 34 + ((v * 3.3) % 26) + v * 0.7;
      mx.set(z.truck.g, o.big ? 0.75 : 0, 0.08);
      mx.set(z.truck.r, clamp((0.72 + 0.4 * fast) * dop, 0.5, 1.7), k);
      mx.set(z.car.g, o.big ? 0 : 0.1 + 0.12 * fast, 0.08);
      mx.set(z.car.f, gear * dop, k);
      // остановилась фура — выдохнули тормоза
      if (o.big && z.v > 0.6 && v <= 0.6 && !quiet)
        mx.shot(this.brake, { g: 0.7 / (1 + D / 9), pan: clamp(dx * 0.1, -0.8, 0.8), to: mx.out, at: 0.2 });
      z.v = v;
    }
  }
}
