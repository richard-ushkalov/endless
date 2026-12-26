// Счёт: обгоны, серия, множитель, камеры. G — заезд.
import { clamp, lerp, sat } from '../rng.js';

const NAMES = { 2: 'ВЗЯЛ ДВУХ', 3: 'ВЗЯЛ ТРЁХ', 4: 'ВЗЯЛ ЧЕТЫРЁХ', 5: 'ВЗЯЛ ПЯТЕРЫХ' };
export const zero = () => ({
  score: 0,
  combo: 0,
  mult: 1,
  left: 0,
  bestCombo: 0,
  taken: 0,
  top: 0,
  time: 0,
  side: 0,
  sideT: 0,
  fukT: 0,
  fines: 0,
  camS: -1,
  shotT: 0,
  shotX: 0,
  shotOk: false,
  detT: 0,
});

/** Очки за скорость и за каждого, кого обошли */
export function points(G, dt) {
  const c = G.car,
    kmh = c.vS * 3.6;
  if (c.s <= 0) return; // выезд с площадки ещё не заезд
  G.time += dt;
  G.top = Math.max(G.top, kmh);
  if (G.fukT > 0) G.fukT -= dt;
  if (G.sideT > 0) G.sideT -= dt;
  if (kmh > 90) G.score += (kmh / 100) ** 2 * 11 * G.mult * G.police.pay * dt;
  if (G.left > 0 && (G.left -= dt / 5) <= 0) {
    G.combo = 0;
    G.mult = 1;
    G.left = 0;
  }
  const e = Math.abs(Math.sin(c.psi)) * c.L * 0.3;
  for (const o of [...G.tr.cars, G.tr.parked]) {
    if (o.state === 'cross') {
      shave(G, o, kmh);
      continue;
    }
    if (o.state !== 'drive' && o.state !== 'parked') continue;
    const d = o.s - c.s,
      R = (o.L + c.L) / 2;
    if (d < R && d > -R) {
      const g = Math.abs(o.x - c.x) - (o.W + c.W) / 2 - e;
      if (g < o.min) {
        o.min = g;
        o.sd = Math.sign(o.x - c.x);
      }
    } else if (d <= -R && !o.seen) {
      o.seen = true;
      const rel = c.vS - o.v;
      if (rel < 4 || o.min > 3) continue;
      G.taken++;
      G.emit('pass', o.sd, rel, o.big, o.min);
      if (rel > 7 && o.min < 1.5) take(G, o, rel);
      else if (G.combo) G.left = Math.min(1, G.left + 0.12);
    } else if (d > R + 6) {
      o.min = 9;
      o.seen = false;
    }
  }
}
/** Проскочил перед носом или за кормой машины, которая едет поперёк */
function shave(G, o, kmh) {
  const c = G.car,
    d = o.s - c.s,
    R = (o.W + c.L) / 2;
  if (Math.abs(d) < R) o.min = Math.min(o.min, Math.abs(o.x - c.x) - (o.L + c.W) / 2);
  else if (d < -R && !o.seen) {
    o.seen = true;
    if (o.min > 2.2 || kmh < 60) return;
    G.taken++;
    o.sd = Math.sign(o.x - c.x);
    G.emit('pass', o.sd, c.vS, false, Math.max(0, o.min));
    take(G, o, c.vS * 0.8, o.min < 0.8 ? 'ПЕРЕД НОСОМ' : 'НА КРАСНЫЙ');
  }
}
function take(G, o, rel, name) {
  const g = o.min,
    n = ++G.combo;
  G.bestCombo = Math.max(G.bestCombo, n);
  G.left = 1;
  const zig = G.sideT > 0 && G.side && G.side !== o.sd;
  let pts = g < 0.35 ? 350 : g < 0.85 ? 200 : 100,
    t =
      n === 12 ? 'ДАМКА' : g < 0.35 ? 'В КРАСКУ' : g < 0.85 ? 'ВПРИТИРКУ' : NAMES[n] || (n > 5 ? `ВЗЯЛ ${n}` : 'ВЗЯЛ');
  if (name) {
    pts += 200;
    if (n !== 12) t = name;
  } else if (zig) {
    pts += 150;
    if (n !== 12 && g >= 0.35) t = G.sideT > 3 ? 'МЕЖДУ РЯДОВ' : 'ШАШКА';
    if (G.sideT > 3) pts += 150;
  }
  G.side = o.sd;
  G.sideT = 4;
  G.mult = Math.min(8, 1 + 0.25 * n) + (n >= 12 ? 2 : 0);
  pts = Math.round((pts * clamp(rel / 14, 0.7, 2.2) * G.mult * G.police.pay) / 10) * 10;
  G.score += pts;
  G.osd.say(t, '+' + pts, n === 12);
  G.emit('take', n, zig, g);
}
/** Задел кого-то — серия сгорела */
export function burn(G) {
  if (G.state !== 'run') return;
  if (G.combo >= 2 && G.fukT <= 0) {
    G.osd.say('ФУК', 'серия сгорела');
    G.emit('fuk');
  }
  G.combo = 0;
  G.mult = 1;
  G.left = 0;
  G.fukT = 1;
}

/** Рамка с камерами: детектор пищит заранее, быстрее 130 — вспышка и штраф */
export function photo(G, dt, run) {
  const c = G.car,
    T = G.kit.track;
  if (!(G.camS > c.s - 4)) {
    G.camS = G.tr.camS = T.nextCam(c.s);
    G.shotOk = false;
  }
  if (!run) return;
  const d = G.camS - c.s,
    v = c.vS * 3.6;
  if (d < 430 && d > 27 && v > 130) {
    if ((G.detT -= dt) <= 0) {
      G.detT = lerp(0.13, 1.2, sat(d / 430));
      G.emit('det', 1 - d / 430);
    }
  } else G.detT = 0.05;
  if (d <= 27 && !G.shotOk) {
    G.shotOk = true;
    if (v > 130) {
      G.fines++;
      G.shotT = 0.36;
      G.shotX = T.laneX(T.nearest(c.x, c.s), c.s);
      G.osd.say('КАМЕРА', `${Math.round(v)} при 110`);
      G.emit('shot');
    }
  }
}
