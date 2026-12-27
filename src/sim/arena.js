// Общий шаг всех «живых» машин: силы, взаимные удары, движение. Идут вровень, иначе удар одной
// машины о другую не давал бы равных и противоположных сил.
import { pair, post, world } from './contact.js';

export const SUB = 8;

/** cars — [{ body, kappa, vk }], log — кто кого и где ударил (для звука, искр и стёкол), fell — кто какое дерево сломал */
export function advance(cars, dt, log, fell) {
  const live = cars.filter(c => !c.body.asleep),
    h = dt / SUB,
    near = [];
  for (let i = 0; i < cars.length; i++)
    for (let j = i + 1; j < cars.length; j++) {
      const a = cars[i].body,
        b = cars[j].body;
      if (a.asleep && b.asleep) continue;
      const r = a.reach + b.reach + 0.6 + a.v.distanceTo(b.v) * dt;
      if (Math.hypot(a.p.x - b.p.x, a.p.z - b.p.z) < r) near.push([a, b]);
    }
  for (const c of live) {
    c.body.open();
    c.posts = c.body.surface.posts?.(c.body.s, c.body.reach + 1 + c.body.v.length() * dt, c.body.x);
  }
  for (let k = 0; k < SUB; k++) {
    for (const c of live) c.body.forces(h, c.vk || 0);
    for (const [a, b] of near) pair(a, b, h, log);
    for (const c of live) {
      world(c.body, h, log);
      if (c.posts) for (const p of c.posts) if (!p.gone && post(c.body, p, h, log)) fell?.(c.body, p);
      c.body.close(h, c.kappa || 0);
    }
  }
  for (const c of live) c.body.done(dt, SUB);
}

/** Ближе ли два прямоугольника на дороге, чем на запас m. Машина: x, s, yaw, W, L */
export function near(ax, as, ay, aw, al, bx, bs, by, bw, bl, m) {
  const dx = bx - ax,
    ds = bs - as,
    ca = Math.cos(ay),
    sa = Math.sin(ay),
    cb = Math.cos(by),
    sb = Math.sin(by),
    c = Math.abs(ca * cb + sa * sb),
    n = Math.abs(sa * cb - ca * sb);
  if (
    Math.abs(dx * ca - ds * sa) > aw / 2 + (bw / 2) * c + (bl / 2) * n + m ||
    Math.abs(dx * sa + ds * ca) > al / 2 + (bw / 2) * n + (bl / 2) * c + m
  )
    return false;
  return (
    Math.abs(dx * cb - ds * sb) <= bw / 2 + (aw / 2) * c + (al / 2) * n + m &&
    Math.abs(dx * sb + ds * cb) <= bl / 2 + (aw / 2) * n + (al / 2) * c + m
  );
}
