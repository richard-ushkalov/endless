// Всё, что звучит само, пока едешь: ветер, шины, дождь по крыше, лужи, ребристая полоса, юз, дворники и ночь на стоянке.
import { clamp, sat, smooth } from '../rng.js';
import { LOT } from '../road/lot.js';

export class Road {
  constructor(mx, bank) {
    this.mx = mx;
    this.bank = bank;
    this.wipeWas = null;
    this.puddle = 0;
    this.under = 0;
  }
  async load() {
    const { mx, bank } = this,
      { ctx } = mx,
      get = (n, loop) => bank.get(ctx, n, loop),
      [pink, brown, drops, scrape] = await Promise.all(['pink', 'brn', 'drops', 'scr'].map(n => get(n))),
      [roof, glass, hum, wind, squeal, night, cafe, neon, w0, w1] = await Promise.all([
        ...['rainRoof', 'rainGlass', 'road', 'wind', 'skid', 'night', 'cafe', 'neon'].map(n => get(n, true)),
        get('wipe0'),
        get('wipe1'),
      ]);
    this.pink = pink;
    this.wipes = [w0, w1];
    const to = (buf, ...way) => {
      if (way.length > 1) mx.chain(...way);
      return mx.loop(buf, way[0]);
    };
    this.windF = mx.F('lowpass', 900, 0.5);
    this.wind = to(wind ?? pink, this.windF, mx.bed);
    this.hum = to(hum ?? brown, mx.F('lowpass', 1600, 0.5), mx.bed);
    this.tyre = to(pink, mx.F('bandpass', 2900, 0.45), mx.far);
    this.rumble = to(brown, mx.F('lowpass', 130, 0.8), mx.bed);
    this.roof = to(roof ?? drops, mx.F('highpass', 160, 0.5), mx.bed);
    this.glass = to(glass ?? pink, mx.F('highpass', 700, 0.5), mx.bed);
    this.drops = to(drops, mx.F('bandpass', 1500, 0.35), mx.bed);
    this.fall = to(pink, mx.F('highpass', 2400), mx.G(0.5), mx.bed); // дождь вокруг, когда камера снаружи
    this.waterF = mx.F('bandpass', 620, 0.5);
    this.water = to(pink, this.waterF, mx.G(1.5), mx.bed);
    this.steam = to(pink, mx.F('highpass', 3800), mx.G(0.6), mx.bed);
    this.slide = to(pink, mx.F('bandpass', 1150, 2.2), mx.far);
    this.squeal = squeal ? to(squeal, mx.F('peaking', 1100, 0.7, -3), mx.far) : null;
    this.scrape = to(scrape, mx.F('bandpass', 760, 1.1), mx.bed);
    this.night = night ? to(night, mx.bed) : null;
    this.cafe = cafe ? to(cafe, mx.F('lowpass', 1300, 0.6), mx.bed) : null; // голоса за стеклом
    this.neon = neon ? to(neon, mx.F('bandpass', 420, 0.8), mx.bed) : null;
    this.strip = mx.tone('sawtooth', 60, mx.chain(mx.F('lowpass', 620, 0.9), mx.bed));
    this.whine = mx.tone('triangle', 60, mx.chain(mx.F('lowpass', 1500, 0.7), mx.bed));
    // битое колесо: гул в такт оборотам
    const beat = mx.G(0);
    mx.loop(brown, mx.chain(mx.F('lowpass', 260, 1.1), beat, mx.bed), 1);
    this.wheel = { ...mx.tone('sine', 12, beat.gain), base: beat.gain };
    this.ok = true;
  }
  update(G, q) {
    if (!this.ok) return;
    const { mx } = this,
      { v, v1, cab, wreck, rain, tunnel } = q,
      set = (p, x, k) => mx.set(p, x, k),
      live = n => (q.pause || !mx.on(n) ? 0 : 1),
      car = G.car,
      walk = q.view === 'walk',
      jump = q.under !== this.under ? 0.022 : 0.25; // под мостом дождь пропадает разом
    this.under = q.under;

    set(this.wind.g, live('wind') * v1 ** 1.8 * (cab ? 1.05 : 1.7), 0.1);
    set(this.wind.r, 0.8 + 0.5 * v1, 0.1);
    set(this.windF.frequency, (cab ? 520 : 1300) + (cab ? 900 : 2600) * v1, 0.1);
    set(this.hum.g, live('tyre') * v1 ** 1.15 * (cab ? 1.15 : 0.35), 0.1);
    set(this.hum.r, 0.72 + 0.62 * v1, 0.1);
    set(this.tyre.g, live('tyre') * v1 * (0.36 + 0.92 * (1 - tunnel * 0.8)) * (cab ? 0.85 : 1.2), 0.1);
    set(this.rumble.g, live('rumble') * (0.02 + 0.08 * v1), 0.1);

    // дождь: по крыше он стучит всегда, в стекло бьёт тем сильнее, чем быстрее едешь
    const wet = live('rain') * rain;
    set(this.roof.g, wet * (cab ? 0.62 : 0), jump);
    set(this.glass.g, wet * (cab ? 0.16 + 0.75 * v1 : 0), jump);
    set(this.drops.g, wet * (cab ? 0.14 : 0.16), jump);
    set(this.fall.g, wet * (cab ? 0.12 : 0.9), jump);

    const p = wreck ? 0 : live('tyre') * (G.pud || 0) * sat((v - 8) / 34);
    set(this.water.g, p * p * (cab ? 0.6 : 0.55), p > this.puddle ? 0.012 : 0.07);
    set(this.waterF.frequency, 420 + 620 * p, 0.03);
    this.puddle = p;

    // юз: по мокрому шины шипят, визг прорезается на сильном скольжении и на сухом
    const slip = wreck ? sat(wreck.scr / 12) : sat(car.slip * 5),
      dry = 1 - sat(rain);
    set(this.slide.g, live('skid') * slip * 0.8, 0.03);
    if (this.squeal) {
      set(this.squeal.g, live('skid') * smooth(0.3, 0.85, slip) * sat(v / 9) * (0.22 + 0.5 * dry), 0.05);
      set(this.squeal.r, 0.82 + 0.2 * sat(v / 45) + 0.08 * slip, 0.08);
    }
    set(this.scrape.g, live('skid') * (G.sc > 0 ? 0.55 : 0), 0.03);
    set(this.steam.g, wreck ? live('skid') * 0.16 * sat(1.3 - wreck.v.length() / 14) : 0, 0.4);

    const shake = wreck ? 0 : live('tyre') * (G.hw || 0) * (cab ? 0.55 : 0.4);
    set(this.wheel.base, shake, 0.1);
    set(this.wheel.g, shake * 0.95, 0.1);
    set(this.wheel.f, clamp(v / 2.12, 3, 26), 0.06);
    // прямые зубья задней передачи воют тем выше, чем быстрее пятимся
    set(this.whine.f, clamp(v * 61, 60, 1500), 0.03);
    set(this.whine.g, !wreck && car.ctl.gear < 0 ? live('eng') * 0.075 * sat(v / 2.5) * (0.4 + 0.6 * car.thr) : 0);
    set(this.strip.f, clamp(v / 0.3, 20, 260), 0.02);
    set(this.strip.g, wreck ? 0 : live('tyre') * 0.3 * (G.rum || 0) * sat(v / 14), 0.02);

    // стоянка: мокрый город вдали, кафе за стеклом, гудение вывески
    const slow = 1 - sat((v - 2) / 16),
      eye = walk ? q.eye : car,
      far = Math.hypot(eye.x - LOT.cafe.x, eye.s - (LOT.cafe.s0 + LOT.cafe.s1) / 2),
      by = slow * sat(1.2 - far / 60);
    if (this.night) set(this.night.g, live('air') * slow * (cab ? 0.1 : 0.55) * (1 - tunnel), 0.3);
    if (this.cafe) set(this.cafe.g, (live('air') * by * (cab ? 0.1 : 0.7)) / (1 + (far / 16) ** 2), 0.2);
    if (this.neon) set(this.neon.g, (live('air') * by * (cab ? 0.01 : 0.12)) / (1 + (far / 9) ** 2), 0.2);

    // дворник: шорох по стеклу и стук в крайних точках
    if (cab && !q.pause) {
      const at = G.kit.cockpit.wipe,
        was = this.wipeWas ?? at,
        back = at >= 0.5;
      if (was > at || was >= 0.5 !== back) this.wipe(back ? 1 : 0, 0.13 + 0.09 * rain);
      this.wipeWas = at;
    }
  }
  wipe(n, g) {
    if (this.wipes[n]) return this.mx.shot(this.wipes[n], { g, rate: 1.05 + 0.08 * Math.random(), to: this.mx.bus });
    this.mx.puff(
      this.pink,
      [
        [0, g * 0.5],
        [0.05, g * 0.06],
        [0.3, g * 0.22],
        [0.55, 1e-4],
      ],
      {
        f: ['bandpass', 230, 0.9],
        sweep: [
          [0, 230],
          [0.3, 880],
          [0.55, 420],
        ],
        to: this.mx.bus,
      },
    );
  }
}
