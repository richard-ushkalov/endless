// Музыка в машине: смотрит на заезд и говорит композитору (score.js), насколько быстро, опасно и гонится ли полиция.
// Чем быстрее едешь, тем громче она играет; снаружи доходят одни басы.
import { sat, smooth } from '../rng.js';
import { setting } from '../game/settings.js';
import { swell } from './ear.js';
import { synth } from './node.js';

setting({
  id: 'snd.music',
  label: 'Музыка',
  hint: 'Чем быстрее едешь, тем громче она играет',
  kind: 'range',
  min: 0,
  max: 100,
  step: 5,
  unit: '%',
  def: 50,
  on: (v, { snd }) => (snd.music.tune = v / 100),
});

export class Music {
  constructor(mx) {
    this.mx = mx;
    this.tune = 0.7;
    this.level = 0;
    this.seed = null;
    this.live = false; // играет ли пьеса
  }
  async load() {
    const { mx } = this;
    this.m = await synth(mx.ctx, 'score');
    this.tone = mx.F('lowpass', 9000, 0.6);
    this.bass = mx.F('lowshelf', 120, 0.7, 3);
    this.g = mx.G(0);
    mx.chain(this.m.outs[0], this.tone, this.bass, this.g, mx.bus);
  }
  send(o) {
    this.m?.send(o);
  }
  /** Обгон: нота в ритм. n — который в серии */
  take(n, zig) {
    this.send({ take: [n, zig] });
  }
  burn() {
    this.send({ burn: 1 });
  }
  update(G, q) {
    if (!this.m) return;
    const { mx } = this,
      P = G.police,
      power = q.tour || (G.start.power > 0 && !G.start.outside && G.state !== 'menu'),
      wreck = !!q.wreck;
    // питание появилось — новая пьеса, у каждой трассы своя; машину разбил — лента встала
    if (power && !wreck && !this.live) {
      this.live = true;
      this.send({ start: G.seed });
    }
    if (this.live && (wreck || !power)) {
      this.live = false;
      this.send({ stop: 1 });
    }
    const chase = P.level > 0,
      e = q.tour ? 0.18 : sat(0.95 * smooth(4, 60, q.v) + 0.02 * Math.min(8, G.combo)), // в меню играет вполголоса
      heat = !chase ? 0 : P.search ? 0.3 : 0.4 + 0.12 * P.level;
    this.send({ now: { on: this.live ? 1 : 0, e: q.pause ? 0.05 : e, heat, ts: q.ts, room: q.tunnel } });
    const k = swell(q.v),
      place = q.tour ? 0.4 : q.view === 'cab' ? 0.34 + 0.66 * k : q.view === 'hood' ? 0.14 + 0.32 * k : 0.05 + 0.14 * k,
      calm = (q.pause ? 0.35 : 1) * (1 - 0.8 * (q.duck || 0));
    this.level = mx.on('mus') ? 0.62 * this.tune * place * calm : 0;
    mx.set(this.g.gain, this.level, 0.14);
    G.vol = this.live ? Math.round(12 * this.tune * (0.25 + 0.75 * k)) : 0; // столбики на экране торпедо
    mx.set(this.tone.frequency, q.cab ? 3000 + 7500 * k : q.tour ? 5000 : 420, 0.15);
    mx.set(this.bass.gain, q.cab ? 2 + 2.5 * k : q.tour ? 3 : 7, 0.2);
  }
}
