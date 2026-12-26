// Сирены и вертолёт: до трёх ближайших экипажей сразу. Вдалеке протяжный вой, вплотную частый; тон сдвигает
// встречная скорость, громкость и глухоту — расстояние и стекло салона.
import { clamp, sat } from '../rng.js';

const VOICES = 3,
  SOUND = 343;

export class Sirens {
  /** au — микшер: контекст, общий выход и реверберация */
  constructor(au) {
    this.au = au;
    this.set = Array.from({ length: VOICES }, () => ({ o: null, n: null, ph: 0, off: 0 }));
    this.rotor = null;
  }
  voice(z, i) {
    const { au } = this,
      c = au.ctx,
      a = c.createOscillator(),
      b = c.createOscillator(),
      f = au.F('bandpass', 1050, 0.65),
      l = au.F('lowpass', 3000, 0.6),
      g = au.G(0),
      m = au.G(0.4),
      p = c.createStereoPanner();
    a.type = 'sawtooth';
    b.type = 'square';
    a.connect(f);
    b.connect(m).connect(f);
    f.connect(l).connect(g).connect(p);
    p.connect(au.bus);
    p.connect(au.rv);
    a.start();
    b.start();
    z.n = { a, b, l, g: g.gain, p: p.pan };
    z.ph = i * 0.31;
  }
  update(dt, G, v, pz) {
    const t = this.au.ctx.currentTime,
      c = G.car,
      cab = G.view === 0,
      quiet = pz || G.over,
      far = o => Math.hypot(o.s - c.s, o.x - c.x),
      near = G.police.units
        .filter(u => u.lights && u.live && u.mode !== 'block' && !quiet && far(u.c) < 450)
        .sort((p, q) => far(p.c) - far(q.c))
        .slice(0, VOICES)
        .map(u => u.c);
    // голос держится за свою машину, пока она среди ближайших
    for (const z of this.set) if (!near.includes(z.o)) z.o = null;
    for (const o of near) if (!this.set.some(z => z.o === o)) (this.set.find(z => !z.o) || {}).o = o;
    this.set.forEach((z, i) => {
      const o = z.o;
      if (o && !z.n) this.voice(z, i);
      if (!z.n) return;
      if (!o) {
        z.off += dt;
        z.n.g.setTargetAtTime(0, t, 0.12);
        if (z.off > 1.5) {
          z.n.a.stop();
          z.n.b.stop();
          z.n = null;
        }
        return;
      }
      z.off = 0;
      const D = far(o),
        close = D < 60;
      z.ph += dt * (close ? 2.7 + 0.23 * i : 0.25 + 0.04 * i);
      const m = 0.5 - 0.5 * Math.cos(z.ph * 6.28318),
        sv = o.v || 0,
        // приближается — выше, удаляется — ниже
        dop = o.s < c.s ? (SOUND - clamp(v, 0, 80)) / (SOUND - clamp(sv, 0, 80)) : (SOUND + v) / (SOUND + sv),
        f = (close ? 660 + 780 * m : 580 + 860 * m) * dop * (1 + 0.02 * i);
      z.n.a.frequency.setTargetAtTime(f, t, 0.015);
      z.n.b.frequency.setTargetAtTime(f * 1.004, t, 0.015);
      z.n.l.frequency.setTargetAtTime((cab ? 1500 : 4200) / (1 + D / 260), t, 0.1);
      z.n.g.setTargetAtTime(((cab ? 0.5 : 0.58) / (1 + (D / 30) ** 1.4)) * (i ? 0.6 : 1), t, 0.06);
      z.n.p.setTargetAtTime(clamp((o.x - c.x) * 0.16, -0.8, 0.8), t, 0.1);
    });
    this.heli(dt, G, quiet, cab);
  }
  /** Лопасти: низкие хлопки двадцать раз в секунду и свист турбины */
  heli(dt, G, quiet, cab) {
    const H = G.police.heli,
      { au } = this,
      c = au.ctx,
      t = c.currentTime;
    if (H.on && !this.rotor) {
      const s = c.createBufferSource(),
        l = au.F('lowpass', 210, 0.9),
        g = au.G(0),
        chop = c.createOscillator(),
        deep = au.G(0.5),
        cut = au.G(0.5),
        w = c.createOscillator(),
        wg = au.G(0),
        p = c.createStereoPanner();
      s.buffer = au.brn;
      s.loop = true;
      chop.type = 'sawtooth';
      chop.frequency.value = 19;
      chop.connect(deep).connect(cut.gain);
      s.connect(l).connect(cut).connect(g).connect(p);
      w.type = 'triangle';
      w.frequency.value = 2350;
      w.connect(wg).connect(p);
      p.connect(au.bus);
      p.connect(au.rv);
      s.start();
      chop.start();
      w.start();
      this.rotor = { s, w, chop, l, g: g.gain, wg: wg.gain, p: p.pan };
    }
    const r = this.rotor;
    if (!r) return;
    if (!H.on) {
      for (const n of [r.s, r.w, r.chop]) n.stop(t + 0.4);
      r.g.setTargetAtTime(0, t, 0.1);
      r.wg.setTargetAtTime(0, t, 0.1);
      this.rotor = null;
      return;
    }
    const D = Math.hypot(H.p.x - G.car.x, H.p.y, H.p.z - G.car.s),
      k = quiet ? 0 : (1 - 0.75 * sat(G.kit.track.tunNear(0))) / (1 + (D / 48) ** 2);
    r.l.frequency.setTargetAtTime(cab ? 150 : 260, t, 0.1);
    r.g.setTargetAtTime(k * (cab ? 1.9 : 2.3), t, 0.15);
    r.wg.setTargetAtTime(k * (cab ? 0.004 : 0.014), t, 0.15);
    r.p.setTargetAtTime(clamp((H.p.x - G.car.x) * 0.03, -0.7, 0.7), t, 0.2);
  }
}
