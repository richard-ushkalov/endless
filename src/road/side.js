// Вторая дорога развилки в кадре: та, на которой игрока сейчас нет. У неё своя ось и свой облегчённый мир в той же сцене,
// и начинается она там, где дороги расходятся: до «носа» асфальт у них общий, его рисует дорога игрока.
// Когда её строить и когда меняться местами, решает game/forks.js.
import * as THREE from 'three';
import { FORK } from './fork.js';
import { hop } from './join.js';
import { Track } from './track.js';
import { World } from './world.js';
import { Flood, PAGE } from '../sim/flood.js';
import { Surface } from '../sim/surface.js';

const F = v => ({ value: v }),
  AHEAD = 900, // м до «носа»: раньше расхождения не разглядеть
  LONG = FORK.fan + 20; // столько метров второй дороги за «носом» мы показываем: дальше её закрывает лес

export class Side {
  constructor(kit, tex) {
    const M = kit.track;
    this.kit = kit;
    this.T = new Track(M.seed, M.only);
    this.T.late = true; // от этой дороги нужно только то, что за «носом»
    this.group = new THREE.Group();
    this.group.visible = false;
    kit.scene.add(this.group);
    this.sh = {
      ...kit.shared,
      tRoad: F(this.T.tex),
      tRel: F(this.T.rel),
      uRd: F(this.T.rd),
      uTun: F(new THREE.Vector2(1e6, 1e6)),
      uFork: F(new THREE.Vector4(1e6, 0, 0, 0)),
      uSpan: F(new THREE.Vector2(0, 0)),
      uDeck: F(new THREE.Vector2(1e6, 1e6)),
      uOver: F(new THREE.Vector2(1e6, 0)),
      uCross: F(new THREE.Vector4()),
      uShot: F(new THREE.Vector4()),
      uMe: F(new THREE.Vector2()),
      uXoff: F(0),
    };
    this.W = new World(this.group, this.sh, { ...tex, woods: kit.world.woods }, 'fork');
    this.W.sky.visible = false;
    this.at = {}; // своя машина в осях этой дороги
    // вода на ней: в тот миг, когда игрок свернёт, глубина луж под колёсами уже должна быть известна
    this.flood = new Flood(new Surface(this.T));
    this.flood.store = kit.flood.store;
    this.flood.wear.store = kit.flood.wear.store;
    this.clear();
  }
  clear() {
    this.nose = null;
    this.on = false;
    this.group.visible = false;
  }
  /** Построить вторую ветвь развилки q */
  plan(q) {
    this.T.branch(this.kit.track, q);
    this.nose = q.nose;
    this.turn = q.turn;
    this.wake = 0;
    this.fresh();
  }
  /** Подготовить её заранее, по кусочку за раз */
  *jobs() {
    const F = this.nose;
    yield* this.T.jobs(F - 310, F + 1150);
    for (let k = Math.floor((F - 420) / PAGE); k <= Math.floor((F + 160) / PAGE); k++) {
      while (this.flood.work(k, 6)) yield;
      this.flood.page(k);
      yield;
    }
  }
  /** Содержимое дороги сменилось */
  fresh() {
    this.T.first = this.T.r0 = null;
    this.W.reset();
  }
  /** Едет ли игрок по съезду: тогда вторая дорога — главная */
  get turned() {
    return this.nose !== null && this.kit.track.cut?.s === this.nose;
  }
  /** Раз в кадр: x, s — своя машина, face — куда она смотрит */
  update(x, s, face) {
    const M = this.kit.track,
      { T, W, sh, nose } = this,
      d = nose === null ? 1e9 : nose - s,
      near = d < AHEAD && d > -LONG - 60;
    this.group.visible = this.on = near && this.wake > 0;
    if (!near) return;
    T.face(face);
    T.update(s, M, s);
    sh.uFork.value.set(d, 1, this.turned ? 0 : FORK.off, this.turn);
    sh.uSpan.value.set(d, d + LONG);
    sh.uXoff.value = T.xoff;
    if (!this.wake++) return; // первый раз — в два кадра: сначала ось, потом всё, что вдоль неё
    // деревья у неё подробны вокруг того места, напротив которого стоит машина
    const at = d > 0 ? Object.assign(this.at, { s, x: x + (this.turned ? FORK.off : -FORK.off) }) : hop(M, x, s, T, s);
    sh.uMe.value.set(at.x, s - at.s);
    W.me = at;
    W.span = [nose, nose + LONG];
    W.update(T, s, face);
  }
}
