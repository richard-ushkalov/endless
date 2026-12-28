// Дороги поменялись местами посреди мира. Своя машина и всё, что летит и лежит рядом с ней, остаются на месте, поворачиваются
// только оси, в которых это записано. Остальное было на прежней дороге и пропадает вместе с ней.
import { Quaternion, Vector3 } from 'three';
import { swing } from '../road/hop.js';

const UP = new Vector3(0, 1, 0),
  dq = new Quaternion(),
  all = () => true;

/** M — переход с дороги на дорогу (road/hop.js), swap — сам обмен */
export function across(G, M, swap) {
  const { kit: k, car: c, tr, police } = G,
    { litter, fx, splash, contact, world } = k,
    was = c.s;
  dq.setFromAxisAngle(UP, -M.turn);
  const [x, s] = M.at(c.p.x, -c.p.z);
  c.p.set(x, c.p.y + M.up, -s);
  for (const w of c.wheels) w.y += M.up;
  c.q.premultiply(dq);
  for (const v of [c.v, c.w, c.acc]) swing(v, M.turn);
  G.pq.premultiply(dq);
  for (const l of litter.all) {
    if (!l.on) continue;
    [l.x, l.s] = M.at(l.x, l.s);
    l.y += M.up;
    l.yaw -= M.turn;
    const { vx, vs } = l;
    l.vx = vx * M.cos + vs * M.sin;
    l.vs = vs * M.cos - vx * M.sin;
  }
  for (const p of fx.p) {
    const [px, ps] = M.at(p.x, -p.z);
    p.x = px;
    p.y += M.up;
    p.z = -ps;
    swing(p, M.turn, 'vx', 'vz');
  }
  splash.turn(M);
  contact.known = false; // где кузов был кадр назад, теперь не сравнить
  swap();
  c.sync();
  c.read();
  G.past += was - c.s; // счёт километров продолжается
  G.face = tr.face = Math.cos(c.psi) < 0 ? -1 : 1;
  G.turnT = 0;
  litter.k = Math.floor(c.s / 16);
  G.parts.slide(0, all);
  G.clutter.slide(0, all);
  G.timber.reset();
  k.works.reset();
  police.away();
  for (const o of tr.all) tr.hide(o);
  tr.settle();
  G.pl = k.track.nearest(c.x, c.s);
  G.camS = -1;
  G.xc?.set?.(c.x);
  G.tracks.reset(G);
  G.forks.reset();
  k.tarmac.renew();
  tr.fill(c, true);
  world.reset(true);
  G.turned++;
  G.placeGhost();
}
