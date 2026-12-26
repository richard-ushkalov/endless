// Камера с обочины: кто-то остановился и снимает аварию. Место выбирается так, чтобы машину было видно
// и сейчас, и через секунду, и чтобы её не закрывали другие.
import * as THREE from 'three';
import { clamp, damp, lerp, sat, smooth, noise1 } from '../rng.js';

const a = new THREE.Vector3(),
  m = new THREE.Matrix4(),
  dq = new THREE.Quaternion(),
  e3 = new THREE.Euler(0, 0, 0, 'YXZ');

export function witness(G, dt, all) {
  const c = G.car,
    T = G.kit.track,
    sc = c.s,
    lim = (x, s, a, b) => clamp(x, T.wallL(s, c.x) + a, T.wallR(s, c.x) - b), // от стены до стены
    X = c.x,
    Y = c.p.y,
    va = Math.max(0, c.vS),
    wx = c.v.x,
    R = c.R.elements,
    eye = G.eye,
    q = G.q;
  let top = 0;
  // 1 — камера в чьей-то машине, 2 — обзор закрыт; t — через сколько секунд
  const busy = (x, y, s, t = 0) => {
    const j = t * Math.max(0.4, 1 - 0.28 * t),
      ss = sc + va * j,
      sx = lim(X + wx * j, ss, 0.9, 0.85);
    if (Math.hypot(x - sx, s - ss) < 3.1) {
      top = 2.6;
      return 1;
    }
    let r = 0;
    for (const u of all) {
      const b = u.state === 'loose' ? u.body : null,
        up = b ? Math.max(0, b.p.y - b.cy) : 0,
        g = b ? 1.5 : 0.7,
        ux = u.x + (b ? b.v.x * j : 0),
        us = u.s + (b ? b.vS * j : (u.v || 0) * t);
      if (Math.abs(x - ux) < u.W / 2 + g && Math.abs(s - us) < u.L / 2 + g && y < u.H + 0.5 + up) {
        top = u.H + 0.8 + up;
        return 1;
      }
      if (r) continue;
      for (let f = 0.12; f < 0.86; f += 0.09)
        if (
          Math.abs(lerp(x, sx, f) - ux) < u.W / 2 + 0.1 &&
          Math.abs(lerp(s, ss, f) - us) < u.L / 2 + 0.1 &&
          lerp(y, Y, f) < u.H * 0.95 + up
        ) {
          r = 2;
          break;
        }
    }
    return r;
  };
  const spot = () => {
    const right = R[4] < 0.72 && Math.abs(R[3]) > 0.35 ? R[3] > 0 : X < 1.5;
    let bk = 1e9,
      best = null,
      i = 0;
    for (const [sd, d] of [
      [right, 11 + va * 0.55],
      [right, 17 + va * 0.8],
      [!right, 11 + va * 0.55],
      [right, 5 + va * 0.45],
      [!right, 17 + va * 0.8],
      [right, -9],
      [!right, -9],
    ]) {
      for (const y of [1.35, 3.4]) {
        const x = sd ? Math.min(T.wallR(sc + d, X) - 0.65, 20) : Math.max(T.wallL(sc + d, X) + 0.4, -14);
        let k = i * 0.14 + (y > 2 ? 0.9 : 0);
        for (const [t, g] of [
          [0, 2],
          [0.35, 1.6],
          [0.8, 1.3],
          [1.4, 1],
        ]) {
          const b = busy(x, y, sc + d, t);
          k += b === 1 ? 9 * g : b ? 2 * g : 0;
        }
        if (k < bk) {
          bk = k;
          best = { x, s: sc + d, y, t: 0, hid: 0, up: 0 };
        }
      }
      i++;
    }
    G.cut = true;
    return best;
  };
  if (!G.xc || G.cut) {
    G.xc = spot();
    G.bel = G.belT = 0;
  }
  let o = G.xc;
  o.t += dt;
  {
    const k = busy(o.x, o.y + o.up, o.s);
    o.hid = k === 2 ? o.hid + dt : 0;
    o.up = damp(o.up, k === 2 ? 2.6 : 0, k === 2 ? 5.5 : 0.45, dt);
    if (o.t > 1.1 && (k === 1 || o.hid > (o.o ? 1.1 : 0.32))) o = G.xc = spot();
    if (busy(o.x, o.y, o.s) === 1) o.y = Math.max(o.y, top);
  }
  if (!G.cut) {
    const dx = o.x - X,
      dy = o.y - Y,
      dz = -(o.s - sc),
      n = (R[3] * dx + R[4] * dy + R[5] * dz) / (Math.hypot(dx, dy, dz) || 1);
    G.bel = n < -0.3 && R[4] < 0.72 ? G.bel + dt : 0;
    if (G.bel > 0.7 && G.crashT - G.belT > 1.5) {
      o = G.xc = spot();
      G.bel = 0;
      G.belT = G.crashT;
    }
  } // показываем не днище
  if (sc - o.s > 15) o = G.xc = spot();
  if (Math.hypot(c.v.x, c.v.z) < 2.2 || G.over) {
    // машина встала — медленно обходим её
    o.o = (o.o || 0) + dt;
    if (o.a0 === undefined) {
      o.a0 = Math.atan2(o.x - X, o.s - sc);
      o.d0 = Math.hypot(o.x - X, o.s - sc);
      o.y0 = o.y;
    }
    const an = o.a0 + o.o * 0.16,
      d = lerp(o.d0, 5.6, smooth(0, 5, o.o));
    o.s = sc + Math.cos(an) * d;
    o.x = lim(X + Math.sin(an) * d, o.s, 0.3, 0.15);
    o.y = lerp(o.y0, 1.75, smooth(0, 4, o.o));
  }
  const nz = (f, i) => noise1(G.t * f, i + 400),
    S = G.shake;
  T.place(o.x, o.y + o.up, o.s - sc, eye);
  a.set(X, Y + 0.15, 0);
  q.setFromRotationMatrix(m.lookAt(eye, a, T.up));
  const D = eye.distanceTo(a);
  G.witK = clamp((D * D) / 144, 0.13, 1);
  q.multiply(
    dq.setFromEuler(e3.set(0.004 * nz(1.7, 21) + 0.012 * S * nz(9, 22), 0.005 * nz(1.3, 23), 0.004 * nz(1.1, 24))),
  );
  const fov = clamp(2 * Math.atan(2.9 / D) * 57.3, 11, 62);
  return (G.fv = G.cut ? fov : damp(G.fv ?? fov, fov, 4, dt));
}
