// Спущенные и оторванные колёса: диск или голая ступица скребёт по асфальту и искрит, от клочьев резины идёт дым.
import { sat } from '../rng.js';

export function flats(G, ds, all) {
  if (ds <= 0) return;
  one(G, G.car, ds, 1);
  for (const o of all) if (o.state === 'loose' && Math.abs(o.s - G.car.s) < 120) one(G, o.body, ds, 0);
}
function one(G, b, ds, mine) {
  const fx = G.kit.fx,
    v = Math.hypot(b.v.x, b.v.z);
  if (v < 1.5) return;
  for (const w of b.wheels) {
    const x = b.p.x + w.rx,
      z = b.p.z + w.rz;
    if (w.lost) {
      if (w.load < 300) continue; // угол в воздухе
      if (Math.random() < ds * 50 * sat(v / 14)) fx.sparks(x, 0.03, z, 3, b.v.x * 0.8, b.v.z * 0.8, 0.8);
      if (mine) G.sc = Math.max(G.sc, 0.12);
      continue;
    }
    if (w.flat < 0.8 || v < 6) continue;
    const k = sat((v - 6) / 34) * (1 - 0.6 * G.rain * 0.5);
    if (Math.random() < ds * 60 * k) fx.sparks(x, 0.03, z, 2, b.v.x * 0.8, b.v.z * 0.8, 0.8);
    if (Math.random() < ds * 12 * k) fx.smoke(x, 0.12, z, 1, b.v.x * 0.35, b.v.z * 0.35);
    if (!mine) continue;
    G.shake = Math.max(G.shake, 0.06 + 0.12 * k);
    w.thud = (w.thud || 0) + (v * ds) / 2.05; // одно хлопанье на оборот
    if (w.thud > 1) {
      w.thud %= 1;
      G.emit('bump', 0.16 + 0.3 * k, w.side, w.front);
    }
  }
}
