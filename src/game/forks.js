// Развилка на ходу. Пока игрок к ней подъезжает, понемногу строится вторая ветвь; скрылся в трубе — дороги меняются
// местами, и всё живое в тот же такт переезжает на новую ось. Снаружи этого не видно, а изнутри видна только труба.
import { FORK } from '../road/fork.js';

const IN = 14, // м от «носа»: глубже в трубе уже и камера за машиной
  OUT = 10, // сдал назад досюда — снова главная дорога
  SOON = 1150; // м: за сколько до «носа» начинаем строить

export class Forks {
  constructor(kit) {
    this.road = kit.track;
    this.kit = kit;
  }
  reset() {
    this.twin = null; // вторая ветвь ближайшей развилки
    this.q = null; // чья она
    this.jobs = null;
  }
  after(G) {
    const T = this.road,
      { x, s } = G.car,
      back = T.cut && T.from && s < T.cut.s + OUT;
    if (back) return this.turn(G, T.from, T.cut.s, 1);
    const q = T.forkNear(s, SOON);
    if (!q || T.cut?.s === q.nose) return;
    if (s > q.nose + IN && T.inPipe(x, s)) {
      this.plan(q);
      this.twin.from = this.twin; // после обмена в этом объекте лежит дорога, с которой свернули
      return this.turn(G, this.twin, q.nose, -1);
    }
    // прямо — тоже выбор: его помнит рекорд
    if (s > q.nose + IN !== !!q.past) {
      q.past = !q.past;
      T.way = T.way.slice(0, q.f).padEnd(q.f, '0') + (q.past ? '0' : '');
    }
  }
  /** Вторая ветвь развилки q */
  plan(q) {
    if (this.q === q && this.twin) return;
    this.q = q;
    this.twin = this.road.twin(q);
    this.jobs = this.twin.jobs(q.nose - 260, q.nose + 1150);
  }
  /** Раз в кадр — кусочек второй ветви, чтобы поворот не дёрнул картинку */
  draw(G) {
    const T = this.road,
      q = T.forkNear(G.car.s, SOON);
    if (q && !q.past && T.cut?.s !== q.nose) this.plan(q);
    if (this.jobs?.next().done) this.jobs = null;
  }

  /** Дорога становится дорогой to. dir: −1 — свернули направо, 1 — вернулись */
  turn(G, to, F, dir) {
    const k = this.kit,
      T = this.road,
      { tr, police } = G,
      dx = dir * FORK.off,
      n = dir * FORK.slots,
      // остаётся на прежней дороге: проехал мимо съезда или, наоборот, уже далеко на нём
      gone = (x, s) => s > F - 1 && (dir < 0 ? x < FORK.gap : s > F + FORK.tube - 1);
    T.swap(to);
    this.twin = dir > 0 ? to : null;
    this.q = dir > 0 ? T.forkNear(F, 9) : null;
    this.jobs = null;
    G.car.p.x += dx;
    G.pl += n;
    for (const o of tr.all) {
      if (o.state === 'off') continue;
      if (gone(o.x, o.s)) {
        if (o.unit) o.unit.hide();
        else tr.hide(o);
      } else tr.slide(o, dx, n);
    }
    tr.settle();
    police.slide(dx);
    G.parts.slide(dx, gone);
    G.clutter.slide(dx, gone);
    for (const p of k.fx.p) p.x += dx;
    G.tracks.slide(dx);
    G.trample.reset(G);
    if (G.chase?.x != null) G.chase.x += dx;
    if (G.xc) G.xc.x += dx;
    G.camS = -1;
    k.world.reset();
    for (const o of [tr.ghost, tr.guard]) tr.hide(o);
    G.placeGhost();
  }
}
