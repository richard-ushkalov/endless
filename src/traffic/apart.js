// Машины на второй дороге развилки. Проехал «нос» по чужой ветви — не исчезает, а едет дальше по ней: место на своей дороге
// он знает сам, а сюда оно пересчитано в оси дороги игрока, поэтому свет, звук и картинка о разнице не догадываются.
import { FORK } from '../road/fork.js';
import { hop } from '../road/join.js';

const GO = FORK.fan, // столько метров за «носом» за ними ещё следим
  NEAR = 60; // м за «носом», на которых машина решает, чья она

export class Apart {
  constructor(tr, side) {
    Object.assign(this, { tr, side });
  }
  get nose() {
    return this.side.nose;
  }
  /** Машина проехала «нос» не по той дороге, где игрок */
  passed(c) {
    const { nose } = this;
    if (nose === null || c.s < nose || c.s > nose + NEAR) return false;
    return this.side.turned ? c.x < FORK.gap - FORK.off : c.x > FORK.gap;
  }
  /** Уехал на вторую дорогу: дальше его место считает она */
  leave(c) {
    const o = this.side.turned ? 1 : -1;
    this.move(c, c.lane + o * FORK.slots, c.x + o * FORK.off);
    c.haz = c.bl = c.brk = 0;
  }
  /** Дальше место машины считает вторая дорога: ряд на ней и место поперёк неё */
  move(c, lane, x) {
    c.far = true;
    c.fs = c.s;
    c.ls = lane;
    c.fx = x - this.side.T.laneX(lane, c.s) - c.off; // начал перестраиваться — закончит уже там
    c.state = 'onc';
  }
  /** Встречный: на съезде его видно только там, где рядом главная дорога */
  oncoming(c) {
    c.far = true;
    c.fs = c.s;
  }
  /** Место поперёк второй дороги */
  x(c) {
    const R = this.side.T;
    return c.dir > 0 ? R.laneX(c.ls, c.fs) + c.off + c.fx : R.val('OX', c.fs) - 3.2 - c.k * 3.6 + c.off;
  }
  drive(c, dt) {
    const { tr, nose } = this,
      R = this.side.T;
    if (nose === null) return tr.hide(c);
    if (c.dir > 0) {
      // держит дистанцию до того, кто впереди в том же ряду
      let v = c.v0 * R.val('PACE', c.fs);
      for (const o of tr.cars)
        if (o !== c && o.far && o.dir > 0 && o.ls === c.ls && o.fs > c.fs && o.fs - c.fs < 12 + c.v)
          v = Math.min(v, o.v);
      c.v += Math.max(-4 * dt, Math.min(1.5 * dt, v - c.v));
      c.fx *= Math.exp(-1.1 * dt);
    }
    c.fs += c.v * dt;
    if (c.fs > nose + GO) return tr.hide(c);
    if (c.fs < nose) {
      // встречный проехал «нос»: дальше у дорог всё общее
      c.far = false;
      c.s = c.fs;
      c.y = 0;
      return tr.pass(c, 0);
    }
    this.place(c);
  }
  /** Место машины в осях дороги игрока */
  place(c) {
    const R = this.side.T,
      T = this.tr.road,
      p = hop(R, this.x(c), c.fs, T, c.s);
    c.s = p.s;
    c.x = p.x;
    c.y = R.val('Y', c.fs) - T.val('Y', p.s);
    c.yaw = p.turn + (c.dir > 0 ? 0 : Math.PI);
  }
  /**
   * Дороги поменялись местами. dx, n — на сколько сместились ось и номера рядов. Кто был за «носом» на прежней дороге,
   * остаётся на ней, кто ехал по второй — теперь на дороге игрока
   */
  swap(c, dx, n) {
    const { nose, tr } = this;
    if (c.far) {
      c.far = false;
      c.s = c.fs;
      c.y = 0;
      if (c.dir < 0) return tr.pass(c, 0);
      c.state = 'drive';
      c.lane = c.tl = c.ls;
      c.k = 1;
      c.look = c.scan = 0;
      c.yaw = 0;
      c.x = tr.road.laneX(c.lane, c.s) + c.off + tr.sway(c);
      return;
    }
    if (c.s < nose) return tr.slide(c, dx, n);
    if (c.dir > 0) this.move(c, c.lane, c.x);
    else this.oncoming(c);
    this.place(c);
  }
}
