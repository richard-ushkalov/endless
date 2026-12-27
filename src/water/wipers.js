// Дворники: где их оси, как они ходят и когда останавливаются. Щётку рисует cabin/glass.js, воду под ней сгоняет beads.js.

/** Ось, внешний и внутренний радиус в метрах на лобовом */
export const WIPERS = [
  { x: -0.44, y: -0.05, r1: 0.615, r0: 0.115 },
  { x: 0.14, y: -0.055, r1: 0.5, r0: 0.1 },
];
/** Размах, радианы */
export const A0 = 0.045,
  A1 = 1.83;
/** Угол щётки: t — доля хода туда и обратно */
export const blade = t => A0 + (A1 - A0) * (0.5 - 0.5 * Math.cos(2 * Math.PI * t));

export class Wipers {
  constructor() {
    this.period = 1.25;
    this.reset();
  }
  reset() {
    this.on = true;
    this.phase = this.from = 0; // доля хода сейчас и в прошлом кадре
    this.quiet = 0; // сколько секунд щётки стоят
    this.dry = 0;
  }
  /** rain — сколько воды летит в стекло, dead — мотор не заведён */
  step(dt, rain, dead) {
    this.period += ((rain > 1.05 ? 0.78 : rain < 0.45 ? 1.7 : 1.25) - this.period) * Math.min(1, dt * 1.5);
    this.dry = rain < 0.05 ? this.dry + dt : 0;
    this.from = this.phase;
    if (!this.on) {
      this.quiet += dt;
      if (this.dry < 0.1 && !dead) this.on = true;
      return;
    }
    this.quiet = 0;
    this.phase += dt / this.period;
    if (this.phase < 1) return;
    this.phase %= 1;
    // останавливаются внизу, когда воды нет, и сразу просыпаются с дождём
    if (this.dry > 2.2 || dead) {
      this.on = false;
      this.phase = 0;
    }
  }
}
