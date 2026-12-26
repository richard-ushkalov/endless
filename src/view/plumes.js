// Вода, которую колесо выбило из лужи: летит комом от этого колеса и попадает — или не попадает — в наше стекло.
// Лобовое и боковые проверяются в осях машины, поэтому сторона, место и момент удара получаются сами.
import { sat } from '../rng.js';

const R = Math.random,
  MANY = 72;

/** Колесо машины ударило в лужу: x, s — где, sd — с какой стороны, v — скорость, k — глубина, h — размах колеса */
export function burst(G, x, s, sd, v, k, h, dirt) {
  const L = (G.plumes ??= []);
  if (L.length >= MANY) return;
  const u = R();
  L.push({
    x,
    y: 0.15,
    s,
    vx: sd * (1.4 + 4.6 * u) * h,
    vy: (2.4 + 3.6 * R()) * (0.6 + 0.4 * h),
    vs: v * (0.2 + 0.45 * R()), // вода в луже стояла: колесо толкает её вбок, а вперёд увлекает лишь частью
    w: 0.16 * h,
    t: 0,
    k: k * sat((Math.abs(v) - 7) / 20) * h * 1.8,
    dirt,
    f: null, // где ком был относительно стёкол в прошлом кадре
    a: null,
  });
}
/** Обдало целиком: кромка путепровода, гидрант, волна из-под отбойника */
export function douse(G, force, dirt = 0) {
  const w = G.kit.cockpit.water;
  for (const x of [-0.42, 0.02, 0.44])
    w.hit(0, x + (R() - 0.5) * 0.16, 0.36 + 0.2 * R(), 0.3, 0.26, force * (0.7 + 0.4 * R()), dirt, 0, 1);
  for (const e of [-1, 1]) w.hit(e, 0.3 + 0.3 * R(), 1.2, 0.3, 0.14, force * 0.6, dirt, -1, -0.4);
}
/** Комья одной волны бьют чередой: слышно один удар, а не дробь */
function slap(G, side, q) {
  if (Math.abs(G.t - (G.slapT ?? -9)) < 0.16 && q < (G.slapQ || 0) * 1.6) return;
  G.slapT = G.t;
  G.slapQ = q;
  G.emit('splash', side, q);
}
export function plumes(G, ds) {
  const L = (G.plumes ??= []);
  if (G.cut) L.length = 0;
  if (ds <= 0 || !L.length) return;
  const c = G.car,
    w = G.kit.cockpit.water,
    sn = Math.sin(c.psi),
    cs = Math.cos(c.psi),
    slow = Math.exp(-0.9 * ds);
  for (let i = L.length - 1; i >= 0; i--) {
    const p = L[i];
    p.t += ds;
    p.vy -= 9.8 * ds;
    p.vx *= slow;
    p.vs *= slow;
    p.x += p.vx * ds;
    p.y += p.vy * ds;
    p.s += p.vs * ds;
    p.w += ds * 1.5;
    const dx = p.x - c.x,
      dz = p.s - c.s,
      f = dx * sn + dz * cs, // вперёд от середины машины
      a = dx * cs - dz * sn, // вбок
      y = p.y - (c.p.y - c.cy),
      f0 = p.f ?? f,
      a0 = p.a ?? a;
    p.f = f;
    p.a = a;
    let dead = p.y < 0.03 || p.t > 1.1 || dz < -14;
    if (!dead && !c.wreck && y > 0.8 - p.w * 0.6 && y < 1.5 + p.w) {
      const thin = p.k * Math.exp(-p.t * 1.5) * Math.min(1, 0.55 / p.w),
        up = Math.min(1.33, Math.max(1.0, y)),
        at = 0.27 + (1.354 - up) * 1.66; // лобовое наклонено: чем ниже, тем оно дальше вперёд
      if (f0 > at && f <= at && Math.abs(a) < 0.7 + p.w * 0.8) {
        const x = Math.max(-0.66, Math.min(0.66, a)),
          far = Math.max(0, Math.abs(a) - 0.66) / p.w,
          q = sat(thin * (1 - 0.7 * far));
        if (q > 0.08) {
          w.hit(
            0,
            x,
            (up - 0.972) / 0.533,
            Math.min(0.42, 0.1 + p.w * 0.6),
            Math.min(0.3, 0.09 + p.w * 0.5),
            q,
            p.dirt,
            p.vx * 0.12,
            1,
          );
          slap(G, Math.sign(a), q);
        }
        dead = true;
      } else if (Math.abs(a0) > 0.8 && Math.abs(a) <= 0.8 && a0 * a > 0 && f > -0.35 - p.w && f < 0.85 + p.w) {
        const q = sat(thin * 1.1);
        if (q > 0.08) {
          w.hit(
            Math.sign(a),
            Math.max(-0.1, Math.min(0.72, f)),
            up,
            0.1 + p.w * 0.6,
            0.08 + p.w * 0.3,
            q,
            p.dirt,
            (p.vs - c.vS) * 0.2,
            0.3,
          );
          slap(G, Math.sign(a), q);
        }
        dead = true;
      }
    }
    if (dead) {
      L[i] = L[L.length - 1];
      L.pop();
    }
  }
}
