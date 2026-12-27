// Деревья, до которых дотянулась машина. Сломается ли ствол, решает расчёт удара (sim/contact.js), а здесь то, что из
// этого видно: ствол вздрагивает, с кроны летят листья и копившаяся в ней вода, переломленное дерево падает.
import { LEAFY } from '../road/grove.js';
import { clamp, sat } from '../rng.js';

const R = Math.random,
  HINGE = 0.45, // м: на этой высоте ломается ствол. То же число в шейдере леса
  /** Высота дерева обычного размера и где начинается крона, м */
  TALL = {
    pine: [19, 10],
    spruce: [15, 1],
    sapling: [2, 0.2],
    birch: [14.6, 4.5],
    arch: [4.4, 1.6],
    maple: [13.6, 3.8],
    linden: [14.8, 4],
    oak: [12.5, 3.2],
  };

export class Timber {
  constructor(kit) {
    this.kit = kit;
    this.live = [];
  }
  reset() {
    this.live = [];
  }
  /** Наклон дерева e: куда (угол в осях дороги) и как быстро */
  tip(e, dx, dz, w, down) {
    e.fall ??= { a: 0, w: 0, H: TALL[e.base][0] * e.size };
    Object.assign(e.fall, { dir: (Math.atan2(dz, dx) + Math.PI * 2) % (Math.PI * 2), down });
    e.fall.w += w;
    if (!this.live.includes(e)) this.live.push(e);
    return e.fall;
  }
  /** Машина b переломила ствол p */
  fell(G, b, p) {
    const e = p.tree,
      T = this.kit.track,
      v = Math.max(1, Math.hypot(b.v.x, b.v.z)),
      H = TALL[e.base][0] * e.size,
      side = e.x > T.laneX(2, e.s) ? 1 : -1,
      edge = side > 0 ? T.val('BR', e.s) : T.val('BL', e.s);
    let dx = b.v.x / v,
      dz = b.v.z / v;
    // толкнули к дороге — всё равно ложится вдоль неё: крона у опушки тяжелее со стороны леса
    if ((e.x + dx * H - edge) * side < 1) dx = side * clamp((side * (edge - e.x) + 1.5) / H, 0.12, 0.6);
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    const f = this.tip(e, dx, dz, 0.22 + 0.03 * Math.min(v, 30), true),
      reach = 0.62 * H,
      rise = T.ground(e.x + dx * reach, e.s - dz * reach) - e.y;
    f.end = Math.PI / 2 - Math.atan2(rise + 0.35 - HINGE, reach);
    f.x = e.x + dx * reach;
    f.s = e.s - dz * reach;
    this.kit.fx.earth(p.x, e.y + 0.5, -p.s, 26, b.v.x * 0.5, b.v.z * 0.5, true);
    this.rain(G, e, 60);
    G.emit('snap', sat(p.r / 0.13), e.x - G.car.x, Math.abs(e.s - G.car.s));
  }
  /** По стволу у точки (x, s) ударили: k — насколько сильно */
  shake(G, x, s, k) {
    let e = null,
      d = 1.4;
    for (let c = Math.floor((s - 2) / 32); c <= Math.floor((s + 2) / 32); c++)
      for (const p of this.kit.track.posts(c)) {
        const q = p.tree ? Math.hypot(p.x - x, p.s - s) : 9;
        if (q < d) ((d = q), (e = p.tree));
      }
    if (!e || e.fall?.down) return;
    const v = G.car.v,
      l = Math.hypot(v.x, v.z) || 1;
    this.tip(e, v.x / l, v.z / l, 0.012 * Math.min(k, 9), false);
    this.rain(G, e, 9 * k);
  }
  /** С кроны сыплется всё, что на ней держалось: n — сколько листьев; воды втрое больше */
  rain(G, e, n) {
    const { litter, splash, track: T } = this.kit,
      [H, from] = TALL[e.base],
      high = () => e.y + (from + (H - from) * 0.7 * R()) * e.size,
      wide = Math.min(3.4, 0.24 * H) * e.size,
      place = () => {
        const a = R() * 6.283,
          r = wide * Math.sqrt(R());
        return [e.x + r * Math.cos(a), e.s + r * Math.sin(a)];
      };
    if (Math.abs(e.s - G.car.s) > 90) return;
    if (LEAFY[e.base])
      for (let i = Math.min(110, n); i > 0; i--) {
        const [x, s] = place(),
          q = litter.put(litter.take(), LEAFY[e.base], x, high(), s, 2);
        q.vx = (R() - 0.5) * 2;
        q.vs = (R() - 0.5) * 2;
        q.vy = -R();
      }
    const wet = G.rain * (1 - T.tunnelAt(e.s));
    for (let i = Math.min(500, n * 4 * wet); i > 0; i--) {
      const [x, s] = place(),
        g = R() - 0.5;
      splash.put(x, high(), s, g, -R(), g * 0.7, 0.0011 + 0.0016 * R(), 2e-6, 0, 0);
    }
  }
  step(G, dt) {
    for (const e of this.live) {
      const f = e.fall;
      if (f.down) {
        // падает как стержень на шарнире; крона парусит
        f.w += ((1.5 * 9.81 * Math.sin(Math.max(f.a, 0.02))) / f.H - 0.3 * f.w * f.w) * dt;
        f.a += f.w * dt;
        if (f.a < f.end) continue;
        f.a = f.end;
        if (!f.hit) {
          f.hit = true;
          G.emit('timber', sat(f.H / 16), f.x - G.car.x, Math.abs(f.s - G.car.s));
          this.kit.fx.earth(f.x, e.y + 0.2, -f.s, 14, 0, 0, false);
        }
        f.w *= -0.14;
        if (Math.abs(f.w) < 0.03) f.done = true;
      } else {
        // устояло: ствол качнулся и затих
        f.w += (-46 * f.a - 1.9 * f.w) * dt;
        f.a += f.w * dt;
        if (Math.abs(f.a) + Math.abs(f.w) < 4e-4) ((f.done = true), (e.fall = null));
      }
    }
    if (this.live.some(e => !e.fall || e.fall.done)) {
      this.live = this.live.filter(e => e.fall && !e.fall.done);
      this.kit.world.woods.reset();
    }
  }
  draw() {
    if (this.live.length) this.kit.world.woods.reset(); // пока дерево движется, места в списках меняются каждый кадр
  }
}
