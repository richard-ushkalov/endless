// Вторая дорога в кадре: та, на которой игрока сейчас нет. У неё своя ось и свой облегчённый мир в той же сцене.
// У развилки это другая ветвь, и начинается она там, где дороги расходятся: до «носа» асфальт у них общий, его рисует
// дорога игрока. Когда её строить и когда меняться местами, решает game/forks.js.
// На развязке это другой виток той же дороги: он рядом в пространстве, но дальше по трассе, чем достаёт окно.
import * as THREE from 'three';
import { clamp } from '../rng.js';
import { FORK } from './fork.js';
import { hop } from './hop.js';
import { Track } from './track.js';
import { World } from './world.js';
import { Flood, PAGE } from '../sim/flood.js';
import { Surface } from '../sim/surface.js';

const F = v => ({ value: v }),
  AHEAD = 900, // м до «носа»: раньше расхождения не разглядеть
  LONG = FORK.fan + 20, // столько метров второй дороги за «носом» мы показываем: дальше её закрывает лес
  FORE = 880, // м: на столько вперёд и назад тянутся полосы дороги, см. LINES в strip.js
  AFT = 176,
  NEAR = 300, // м вперёд: ближе своя сетка подробная и второе окно не нужно
  SEEN = 420, // м: дальше другой виток ночью не виден
  mod = (a, b) => ((a % b) + b) % b;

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
      uS: F(0),
      uFace: F(1),
      uSheetOn: F(new THREE.Vector4()), // полотно с мелкими подробностями напечатано вокруг игрока
      uPool: F(new THREE.Vector2()),
    };
    this.at = 0; // метр второй дороги, вокруг которого она нарисована
    this.W = new World(this.group, this.sh, { ...tex, woods: kit.world.woods }, 'fork');
    this.W.sky.visible = false;
    this.me = {}; // своя машина в осях этой дороги
    // вода на ней: в тот миг, когда игрок свернёт, глубина луж под колёсами уже должна быть известна
    this.flood = new Flood(new Surface(this.T));
    this.flood.store = kit.flood.store;
    this.flood.wear.store = kit.flood.wear.store;
    this.clear();
  }
  clear() {
    this.nose = this.fig = null;
    this.wake = 0;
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
  /** Другой виток развязки: дорога та же самая, поэтому страницы и участки общие, своё только окно */
  again(s, face, wide) {
    const M = this.kit.track,
      q = M.on(s),
      { T, W, sh } = this;
    if (q.fig && (this.key !== s >> 2 || this.fig !== q.fig || this.wide !== wide)) {
      this.key = s >> 2;
      this.fig = q.fig;
      this.wide = wide;
      const i = Math.round(s - q.s0),
        [back, fore] = face > 0 ? [AFT, NEAR] : [NEAR, AFT];
      this.other = !wide
        ? q.fig.again(i, back, fore, SEEN)
        : i + FORE < q.fig.len && !q.fig.closed
          ? { m: Math.min(i + FORE + AFT, q.fig.len - 8), dir: 1 }
          : null;
    }
    const o = q.fig ? this.other : null;
    this.group.visible = this.on = !!o && this.wake > 0;
    if (!o) {
      this.wake = 0;
      return;
    }
    const at = (this.at = Math.max(q.s0 - AFT, Math.round(q.s0 + o.m))),
      way = o.dir * face;
    const need = Math.floor((at + 1200) / 512);
    if (M.last < need) {
      M.page(M.last + 1); // по странице за кадр, чтобы он не дёрнулся
      this.group.visible = this.on = false;
      return;
    }
    if (T.sections !== M.sections) this.fresh();
    T.share(M);
    T.clearAir = M.clearAir;
    T.face(way);
    T.update(at, M, s);
    // стык двух окон: до него дорогу рисует свой мир, после — этот. Вдали своя сетка грубая, а здесь другой виток
    // близко, поэтому и стык ближе к нам
    const ahead = at > s,
      lead = way > 0 === ahead ? 100 : 500, // сколько метров перед другим витком достаётся ему же
      [a, b] = face > 0 ? [s - AFT, s + FORE] : [s - FORE, s + AFT],
      cut = Math.round(
        wide ? (ahead ? b : a) : ahead ? clamp(at - lead, s + NEAR - 50, b) : clamp(at + lead, a, s - NEAR + 50),
      ),
      own = this.kit.shared.uSpan.value;
    sh.uFork.value.set(1e6, 0, 0, 0);
    sh.uSpan.value.set(ahead ? cut - at : -1e6, ahead ? Math.min(1e6, M.stop - at) : cut - at);
    if (this.wake) own[ahead ? 'y' : 'x'] = cut - s;
    sh.uXoff.value = T.xoff;
    sh.uS.value = mod(at, 4096);
    sh.uFace.value = way;
    sh.uSheetOn.value.set(0, 0, 0, 0);
    sh.uPool.value.set(0, 0);
    sh.uMe.value.set(1e4, 0);
    if (!this.wake++) return;
    W.me = Object.assign(this.me, { s: at, x: 60 });
    W.span = ahead ? [cut - 32, M.stop] : [M.only?.base ? M.base * 512 : -1e9, cut + 32];
    W.update(T, at, way);
  }
  /** Раз в кадр: x, s — своя машина, face — куда она смотрит. wide — показать как можно больше дороги, для вида сверху */
  update(x, s, face, wide = false) {
    if (this.nose === null) return this.again(s, face, wide);
    this.at = s;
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
    for (const n of ['uS', 'uFace', 'uSheetOn', 'uPool']) {
      const v = this.kit.shared[n].value;
      if (typeof v === 'number') sh[n].value = v;
      else sh[n].value.copy(v);
    }
    if (!this.wake++) return; // первый раз — в два кадра: сначала ось, потом всё, что вдоль неё
    // деревья у неё подробны вокруг того места, напротив которого стоит машина
    const at = d > 0 ? Object.assign(this.me, { s, x: x + (this.turned ? FORK.off : -FORK.off) }) : hop(M, x, s, T, s);
    sh.uMe.value.set(at.x, s - at.s);
    W.me = at;
    W.span = [nose, nose + LONG];
    W.update(T, s, face);
  }
}
