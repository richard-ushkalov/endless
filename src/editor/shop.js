// Мастерская: своя дорога рисуется на плане, по ней летают, её сравнивают с другим вариантом и по ней ездят.
// Дорога игры в это время лежит в стороне целиком, поэтому выход возвращает в ту же секунду заезда. Если по своей дороге
// успели проехать, прерванный заезд собирается заново: место, скорость, счёт и вмятины те же, поток вокруг новый.
import { MOOD } from '../road/plan.js';
import { Road } from '../road/road.js';
import { faults, marks, trace } from '../road/line.js';
import { circle, PIECES, walk } from '../road/pieces.js';
import { packWreck, unpackWreck } from '../game/save.js';
import { Vector4 } from 'three';
import { Plan } from './plan.js';

const BASE = 8, // страница, с которой начинается своя дорога: подальше от стартовой площадки
  WAIT = 0.16, // с после правки до новой картинки
  MENU = 330, // точек экрана: столько слева занимает меню
  LOOKS = {
    white: { t: 'КАД, белый свет', shape: 'knot', mood: MOOD.knot },
    warm: { t: 'КАД, жёлтый свет', shape: 'knot', mood: MOOD.warm },
    dark: { t: 'КАД без фонарей', shape: 'knot', mood: MOOD.forest },
    two: { t: 'КАД со встречкой', shape: 'hw', mood: MOOD.warm },
    grove: { t: 'сосны', shape: 'grove', mood: MOOD.grove },
    alley: { t: 'аллея', shape: 'alley', mood: MOOD.alley },
  },
  // что из заезда нужно, чтобы продолжить его после поездки по своей дороге
  SUMS = [
    'score',
    'combo',
    'bestCombo',
    'taken',
    'top',
    'time',
    'fines',
    'past',
    't',
    'rain',
    'mud',
    'lamps',
    'turned',
  ],
  copy = o => JSON.parse(JSON.stringify(o)),
  num = (v, n = 0) => v.toFixed(n).replace('.', ',').replace('-', '−');

const blank = (P = [], closed = false) => ({ P, closed, look: 'white', dry: false, then: 'hw' }),
  first = () => [blank([[0, 0, 0], ...walk(PIECES.tier.list)]), blank(circle(), true)];

export class Shop {
  constructor({ G, kit, ui, store, fly, go }) {
    Object.assign(this, { G, kit, ui, store, fly, go });
    this.on = false; // дорога игры отложена, в мире — своя
    this.ride = false; // по ней едут
    this.kept = null;
    this.hid = [];
    const d = store.d.shop;
    this.roads = d?.roads?.length === 2 ? d.roads : first();
    this.at = d?.at ? 1 : 0;
    this.past = []; // для «отменить»
    this.sel = -1;
    this.plan = new Plan(fly, kit.pipe, {
      put: p => this.edit(r => r.P.push(p)),
      draw: P => this.drawn(P),
      insert: (i, p) => {
        this.edit(r => r.P.splice(i, 0, p));
        this.sel = i;
      },
      move: (i, p, start) => {
        if (start) this.save();
        this.road.P[i] = p;
        this.trace();
      },
      pick: i => (this.sel = i),
      done: () => this.later(),
    });
  }
  get road() {
    return this.roads[this.at];
  }
  get look() {
    return LOOKS[this.road.look] ?? LOOKS.white;
  }

  // ---------- вход и выход
  open(from) {
    const { G, kit } = this,
      T = kit.track;
    if (!this.on) {
      this.kept = { from, only: T.only, road: new Road(G.seed, T.only), run: this.run() };
      T.swap(this.kept.road);
      this.on = true;
    }
    this.ride = false;
    G.own = false;
    G.state = 'pause';
    this.trace();
    this.build();
    this.sheet();
  }
  /** Всё, что надо, чтобы собрать заезд заново */
  run() {
    const { G } = this,
      c = G.car,
      r = { seed: G.seed, x: c.x, s: c.s, yaw: c.psi, v: c.vS, wreck: packWreck(c, G.fit), dmg: c.dmg, sums: {} };
    for (const k of SUMS) r.sums[k] = G[k];
    return r;
  }
  /** Вернуть дорогу игры. Отвечает, на какую страницу возвращаться */
  leave() {
    const { G, kit, kept } = this,
      T = kit.track,
      driven = this.driven;
    this.shut();
    this.show();
    G.fly = null;
    G.own = this.ride = this.on = this.driven = false;
    T.only = kept.only;
    T.stop = 1e9;
    this.kept = null;
    if (driven) {
      if (kept.from === 'menu' || kept.from === 'crash') return 'menu';
      const { run } = kept;
      G.reset(run.seed);
      T.swap(kept.road);
      G.begin();
      this.place(run);
    } else {
      T.swap(kept.road);
      G.rain = kept.run.sums.rain;
    }
    G.forks.reset();
    this.renew();
    G.cut = true;
    return driven ? 'pause' : kept.from;
  }
  place(run) {
    const { G } = this,
      c = G.car;
    c.reset(run.x, run.s, run.yaw, run.v);
    unpackWreck(run.wreck, c, G.fit, Vector4);
    c.dmg = run.dmg;
    Object.assign(G, run.sums);
    G.at = c.s;
    G.face = Math.cos(c.psi) < 0 ? -1 : 1;
    G.pl = this.kit.track.nearest(c.x, c.s);
    G.tr.settle();
    for (const o of G.tr.all) G.tr.hide(o);
    G.tr.fill(c, true);
    G.tracks.reset(G);
    G.camS = -1;
    G.between.reset();
  }

  // ---------- мир под своей дорогой
  /** Поставить нарисованную дорогу в игру */
  build() {
    const { G, kit } = this,
      T = kit.track,
      r = this.road,
      { shape, mood } = this.look;
    this.wait = 0;
    T.only = {
      list: { P: r.P, closed: r.closed },
      shape,
      mood: r.dry ? { ...mood, dry: 1 } : mood,
      base: BASE,
      then: r.then,
    };
    T.start(G.seed, T.only);
    this.renew();
    this.hide();
    G.rain = r.dry || mood.dry ? 0 : 0.8;
  }
  /** Дорога сменилась: всё, что на ней стояло, строится заново */
  renew() {
    const { track, tarmac, world, side, litter } = this.kit;
    track.first = track.r0 = null;
    tarmac.renew();
    world.reset();
    side.clear();
    litter.reset();
    this.G.at = this.fly.s = Math.max(this.fly.s, track.home);
  }
  /** На своей дороге пусто: машины и всё, что относится к заезду, убираем со сцены и помним, что вернуть */
  hide() {
    const { scene, world, side, rain } = this.kit,
      keep = new Set([...world.own, side.group, rain.mesh]);
    for (const o of scene.children)
      if (!keep.has(o) && o.visible) {
        o.visible = false;
        this.hid.push(o);
      }
  }
  show() {
    for (const o of this.hid) o.visible = true;
    this.hid.length = 0;
  }

  // ---------- правки
  save() {
    this.past.push(copy([this.at, this.road]));
    if (this.past.length > 60) this.past.shift();
  }
  edit(f) {
    this.save();
    f(this.road);
    this.sel = -1;
    this.changed();
  }
  changed() {
    this.trace();
    this.later();
    this.ui.list?.show();
  }
  later() {
    this.wait = WAIT;
    this.store.set('shop', { at: this.at, roads: this.roads });
  }
  undo() {
    const l = this.past.pop();
    if (!l) return;
    [this.at] = l;
    this.roads[this.at] = l[1];
    this.sel = -1;
    this.changed();
  }
  /** Линия от руки продолжает дорогу. Пришла к началу — дорога замкнулась */
  drawn(P) {
    this.edit(r => {
      if (r.closed) {
        r.closed = false;
        r.P = [];
      }
      r.P.push(...P);
      const a = r.P[0],
        b = r.P[r.P.length - 1];
      if (r.P.length > 4 && Math.hypot(a[0] - b[0], a[1] - b[1]) < 26) {
        r.P.pop();
        r.closed = true;
      }
    });
  }
  /** Приставить к концу готовый кусок */
  add(name) {
    this.edit(r => {
      if (r.closed) {
        r.closed = false;
        r.P = [];
      }
      if (!r.P.length) r.P.push([0, 0, 0]);
      const e = r.P[r.P.length - 1],
        L = r.P.length > 1 ? trace(r.P) : null;
      r.P.push(...walk(PIECES[name].list, [L ? L.H[L.len] : 0, ...e]));
    });
    this.plan.fit(this.L?.q, MENU);
  }
  trace() {
    const r = this.road;
    this.L = trace(r.P, r.closed);
    this.marks = this.L ? marks(this.L, r.P) : [];
    this.bad = this.L ? faults(this.L, r.look === 'two') : [];
    const n = this.ui.node?.querySelector('.facts');
    if (n) n.textContent = this.facts();
  }
  facts() {
    const { L, bad } = this;
    if (!L) return 'веди мышью по плану';
    let R = 1e9,
      top = 0,
      up = 0;
    for (let i = 0; i + 10 < L.q.length; i += 5) {
      R = Math.min(R, 10 / Math.max(1e-9, Math.abs(L.H[i + 10] - L.H[i])));
      up = Math.max(up, Math.abs(L.q[i + 10][2] - L.q[i][2]) * 10);
      top = Math.max(top, L.q[i][2]);
    }
    return [
      L.len < 1000 ? `${num(L.len)} м` : `${num(L.len / 1000, 2)} км`,
      R < 3000 ? `радиус от ${num(R)} м` : 'прямая',
      top > 0.5 ? `высота до ${num(top)} м, уклон до ${num(up, 1)} %` : 'ровная',
      bad.length ? `ошибок ${bad.length}` : 'ошибок нет',
    ].join(' · ');
  }

  /** Дорога из буфера обмена */
  put(d) {
    const P = d.P.filter(p => Array.isArray(p) && p.length === 3 && p.every(Number.isFinite));
    this.edit(
      () => (this.roads[this.at] = { ...blank(P, !!d.closed), look: LOOKS[d.look] ? d.look : 'white', dry: !!d.dry }),
    );
    this.plan.fit(this.L?.q, MENU);
  }

  // ---------- план
  /** Страница мастерской */
  sheet() {
    const { G, ui, fly, plan } = this,
      pick = o => () => this.edit(r => (r.look = o[(o.indexOf(r.look) + 1) % o.length])),
      looks = Object.keys(LOOKS);
    G.fly = fly;
    fly.bare = fly.wide = true;
    ui.page('shop', {
      label: 'Мастерская',
      cls: 'shop',
      top: '<h2>МАСТЕРСКАЯ</h2><p class="facts" role="status"></p>',
      back: () => this.go.home(),
      rows: [
        {
          t: 'дорога',
          v: () => LOOKS[this.road.look]?.t,
          a: 'look',
          go: pick(looks),
          hint: 'Веди мышью — дорога продолжится. Щелчок ставит точку, точку можно тащить. Правая кнопка двигает план, колесо приближает',
        },
        {
          t: 'погода',
          v: () => (this.road.dry ? 'сухо' : 'дождь'),
          a: 'dry',
          go: () => this.edit(r => (r.dry = !r.dry)),
        },
        {
          t: 'вариант',
          v: () => (this.at ? '2' : '1'),
          key: '1 2',
          a: 'var',
          go: () => this.turn(1 - this.at),
          hint: 'Две дороги рядом: сравнивай их из одной точки',
        },
        { head: 'приставить к концу' },
        ...Object.entries(PIECES).map(([n, p]) => ({ t: p.t, a: `bit-${n}`, go: () => this.add(n) })),
        {
          t: 'круг',
          a: 'bit-ring',
          go: () => {
            this.edit(r => Object.assign(r, { P: circle(), closed: true }));
            plan.fit(this.L.q, MENU);
          },
          hint: 'Замкнутая дорога вместо нарисованной: едешь круг за кругом',
        },
        {
          t: 'развилка',
          v: () => (this.road.then === 'fork' ? 'есть' : ''),
          a: 'bit-fork',
          go: () => this.edit(r => (r.then = r.then === 'fork' ? 'hw' : 'fork')),
          hint: 'За концом твоей дороги шоссе разделится на две',
        },
        { head: ' ' },
        { t: 'посмотреть', key: 'G', a: 'see', go: () => this.see() },
        { t: 'проехать', a: 'drive', go: () => this.drive() },
        { t: 'отменить', key: 'Z', a: 'undo', go: () => this.undo() },
        { t: 'стереть всё', a: 'wipe', go: () => this.edit(r => Object.assign(r, { P: [], closed: false })) },
        { t: 'назад в игру', key: 'Esc', a: 'home', go: () => this.go.home() },
      ],
    });
    ui.node.before(plan.node);
    ui.node.querySelector('.facts').textContent = this.facts();
    plan.aim();
    if (!this.seen) plan.fit(this.L?.q, MENU);
    this.seen = true;
    plan.aim();
    G.cut = true;
  }
  turn(i) {
    if (i === this.at) return;
    this.at = i;
    this.sel = -1;
    this.trace();
    this.store.set('shop', { at: i, roads: this.roads });
    this.build();
    this.ui.list?.show();
    // в полёте камера стоит: варианты сравнивают из одной точки. Но если вторая дорога совсем в другом месте, летим к ней
    if (this.fly.wide) this.plan.fit(this.L?.q, MENU);
    else if (this.L && !this.L.q.some(([x, z]) => Math.hypot(x - this.fly.p.x, z - this.fly.p.z) < 60)) this.stand();
    this.G.cut = true;
  }
  shut() {
    this.plan.node.remove();
    this.ui.hide();
  }
  /** Полетать над своей дорогой: с выбранной точки или с начала */
  see() {
    if (!this.L) return this.ui.toast('дороги ещё нет: проведи линию');
    if (this.wait) this.build();
    this.shut();
    this.fly.wide = false;
    this.kit.track.stop = 1e9;
    this.stand();
    this.G.cut = true;
    this.go.look();
  }
  /** Камера — на место водителя: посреди второго ряда у выбранной точки или в начале */
  stand() {
    const T = this.kit.track,
      s = T.sections[0].s0 + (this.L.closed ? this.L.len : 0) + Math.max(12, this.marks[this.sel] ?? 0);
    this.fly.stand(T, s, T.laneX(T.nearest(0, s), s), 1.35);
    this.fly.lamp = this.look.mood.lamp ? 1 : 2; // без фонарей водитель включил бы дальний
  }
  /** Проехать по своей дороге. Рекорд здесь не считается */
  drive() {
    const { G, kit } = this;
    if (!this.L) return this.ui.toast('дороги ещё нет: проведи линию');
    this.go.ride();
    this.shut();
    this.build();
    this.show();
    kit.track.stop = 1e9;
    G.fly = null;
    G.own = this.ride = this.driven = true;
    G.reset(G.seed);
    G.begin();
    G.ease = 0;
  }
  /** Клавиша на плане. true — забрали */
  key(c) {
    if (c === 'KeyZ') this.undo();
    else if (c === 'KeyG') this.see();
    else if (c === 'Digit1' || c === 'Digit2') this.turn(+(c === 'Digit2'));
    else if ((c === 'Delete' || c === 'Backspace') && this.sel >= 0) this.edit(r => r.P.splice(this.sel, 1));
    else if (c === 'KeyE' || c === 'KeyQ') {
      if (this.sel < 0) return false;
      if (!this.lift) this.save();
      this.lift = c === 'KeyE' ? 1 : -1;
    } else return false;
    return true;
  }
  keyUp(c) {
    if (this.lift && (c === 'KeyE' || c === 'KeyQ')) {
      this.lift = 0;
      this.later();
    }
  }
  /** Раз в кадр, пока открыт план */
  step(dt) {
    const T = this.kit.track,
      p = this.road.P[this.sel];
    if (this.lift && p) {
      p[2] = Math.max(0, p[2] + this.lift * 6 * dt);
      this.trace();
    }
    if (this.wait && !this.plan.act && (this.wait -= dt) <= 0) this.build();
    T.stop = this.L ? T.sections[0].s1 : -1e9;
    this.fly.fill = this.look.mood.lamp ? 0 : 7;
    this.fly.t += dt;
    this.plan.aim();
    this.plan.draw({ P: this.road.P, L: this.L, marks: this.marks, bad: this.bad, sel: this.sel });
  }
}
