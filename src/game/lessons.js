// Подсказки первых заездов: одна короткая строка внизу кадра, в тот момент, когда она нужна. Правила не пересказываем
// в меню: человек узнаёт их по дороге. После третьего заезда подсказки молчат.
import { beyond } from '../road/lot.js';

const RUNS = 3;

export class Lessons {
  reset() {
    this.done = 0; // сколько раз уже брал шашку в этом заезде
    this.away = 0; // сколько секунд едет прочь от рекорда
  }
  step(G, dt) {
    this.away = G.state === 'run' && G.face < 0 && G.car.sdot < -6 ? this.away + dt : 0;
  }
  /** Что сказать прямо сейчас */
  line(G) {
    const c = G.car,
      touch = G.touch; // чем рулят пальцы: tilt, tap или ''
    if (G.start.phase === 'walk' || (G.start.phase === 'in' && G.start.t < 1.2))
      return touch ? 'коснись — сразу за руль' : 'Enter — сразу за руль';
    if (this.away > 3 && this.away < 9) return 'рекорд в другой стороне';
    if (G.state !== 'run' || G.store.d.runs >= RUNS) return '';
    if (c.s < 0 && beyond(c.x)) {
      if (touch && G.time < 5)
        return touch === 'tilt'
          ? 'наклоняй телефон — это руль, коснись — тормоз'
          : 'руль — по краям экрана, тормоз внизу';
      return touch ? 'выезд впереди слева' : '↑ — газ, выезд впереди слева';
    }
    this.done = Math.max(this.done, G.combo);
    if (!this.done && c.s > 40 && c.s < 2500) return 'обгоняй вплотную: чем ближе, тем дороже';
    if (G.combo && this.done < 3) return 'ещё одного, пока полоса не кончилась';
    return '';
  }
  hud(h, G) {
    if (h.line) return;
    const q = this.line(G);
    if (q) h.line = q;
  }
}
