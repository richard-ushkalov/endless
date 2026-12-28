// Развилка на ходу. Пока игрок к ней подъезжает, понемногу строится вторая дорога; к тому месту, где справа открываются
// лишние ряды, она готова. Перестроился в них — дороги меняются местами, и всё живое в тот же такт переходит на новую ось;
// вернулся — меняются обратно. До «носа» асфальт у дорог общий, поэтому на картинке ничего не сдвигается.
import { FORK, GORE } from '../road/fork.js';

const EDGE = 0.4, // м от середины клина: чтобы на ней дороги не менялись туда и обратно
  WIDE = 1.7, // то же до клина: там по этой середине идёт обычный ряд
  OPEN = 400, // за столько метров до «носа» открыт первый лишний ряд
  SOON = 1150; // м: за сколько до «носа» начинаем строить

export class Forks {
  constructor(kit) {
    this.kit = kit;
    this.road = kit.track;
    this.side = kit.side;
  }
  reset() {
    this.q = null; // чья вторая дорога построена
    this.jobs = null;
    this.side.clear();
  }
  after(G) {
    const T = this.road,
      { x, s } = G.car;
    if (T.cut && this.side.turned) {
      const d = s - T.cut.s;
      if (d < 0 && (d < -OPEN - 2 || x < FORK.gap - FORK.off - (d < -GORE ? WIDE : EDGE)))
        return this.turn(G, T.cut.s, 1);
    }
    const q = T.forkNear(s, SOON);
    if (!q || T.cut?.s === q.nose) return;
    const d = s - q.nose;
    if (this.q !== q) {
      if (d > 0) return; // начали заезд уже за ней
      this.plan(q);
    }
    if (d >= -OPEN && d < 0 && x > FORK.gap + (d < -GORE ? WIDE : EDGE)) return this.turn(G, q.nose, -1);
    // прямо — тоже выбор: его помнит рекорд
    if (d > 0 !== !!q.past) {
      q.past = !q.past;
      T.way = T.way.slice(0, q.f).padEnd(q.f, '0') + (q.past ? '0' : '');
    }
  }
  /** Вторая ветвь развилки q */
  plan(q) {
    this.q = q;
    this.side.plan(q);
    this.jobs = this.side.jobs();
  }
  /** Раз в кадр — кусочек второй дороги, чтобы поворот не дёрнул картинку */
  draw() {
    if (this.jobs?.next().done) this.jobs = null;
  }

  /** Дороги меняются местами. dir: −1 — свернули направо, 1 — вернулись */
  turn(G, F, dir) {
    const { kit: k, road: T, side } = this,
      { tr, police } = G,
      dx = dir * FORK.off,
      n = dir * FORK.slots,
      gone = (x, s) => s > F - 1; // уже уехал по дороге, с которой мы свернули
    T.swap(side.T);
    side.fresh();
    this.jobs = null;
    G.car.p.x += dx;
    G.pl += n;
    for (const o of tr.all) {
      if (o.state === 'off') continue;
      if (!o.unit && (o.state === 'drive' || o.state === 'onc')) tr.apart.swap(o, dx, n);
      else if (!gone(o.x, o.s)) tr.slide(o, dx, n);
      else if (o.unit) o.unit.hide();
      else tr.hide(o);
    }
    tr.settle();
    police.slide(dx);
    G.parts.slide(dx, gone);
    G.clutter.slide(dx, gone);
    k.splash.slide(dx);
    k.litter.slide(dx);
    k.contact.slide(dx);
    for (const p of k.fx.p) p.x += dx;
    G.tracks.slide(dx);
    G.trample.reset(G);
    if (G.xc) G.xc.x += dx;
    G.camS = -1;
    k.tarmac.slide(dx);
    k.world.reset();
    for (const o of [tr.ghost, tr.guard]) tr.hide(o);
    G.placeGhost();
  }
}
