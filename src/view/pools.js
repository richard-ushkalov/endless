// Вода на дороге в кадре: где чьи колёса, какой уклон и сколько льёт. Считает всё water/flow.js на видеокарте.
import { GRADE } from '../sim/flood.js';
import { Q } from '../draw/quality.js';
import { RING } from '../water/flow.js';
import { beyond, lotNear } from '../road/lot.js';

const mod = (a, b) => ((a % b) + b) % b;

export function pools(G, ds, all, rain, bare) {
  const k = G.kit,
    T = k.track,
    c = G.car,
    sc = G.at,
    lot = lotNear(sc) && beyond(c.x),
    top = lot ? k.lot : k.tarmac,
    F = (k.flow = top.flow),
    on = Q.flow && T.val('WET', sc) > 0.02;
  k.shared.uPool.value.set(on && !lot ? 1 : 0, mod(sc / RING, 1));
  k.lot.pool.value.set(on && lot ? 1 : 0, mod(sc / RING, 1));
  if (!on) return;
  F.begin(top.from);
  if (!bare && (!c.wreck || c.v.lengthSq() > 1))
    F.wheels(
      c,
      c.wheels.map(w => [c.p.x + w.rx, -(c.p.z + w.rz), w.load > 0 ? 1 : 0]),
      c.v.x,
      -c.v.z,
      0.1,
    );
  for (const o of all) {
    if (Math.abs(o.s - sc) > 34 || o.state === 'parked') continue;
    const b = o.state === 'loose' ? o.body : null,
      yaw = b ? b.psi : o.yaw,
      sn = Math.sin(yaw),
      cs = Math.cos(yaw),
      v = b ? null : o.v * (o.dir < 0 ? -1 : 1),
      m = o.view.meta,
      t = m.track ?? o.W * 0.42,
      at = [];
    for (const f of [-m.axle_f, -m.axle_r].map(z => (Number.isFinite(z) ? -z : o.L * 0.3)))
      for (const e of [-1, 1]) at.push([o.x + e * t * cs + f * sn, o.s - e * t * sn + f * cs, 1]);
    F.wheels(o, at, b ? b.v.x : v * sn * (o.dir < 0 ? -1 : 1), b ? -b.v.z : v, o.big ? 0.16 : 0.1);
  }
  F.step(ds, T.grade(sc) * GRADE, rain);
}
