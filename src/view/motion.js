// Чья это скорость: для каждой машины рядом — куда и как быстро она движется и крутится в пространстве кадра.
// Берём разницу положений за кадр, поэтому перестроение, занос и кувырок попадают в смаз сами.
import * as THREE from 'three';
import { MOVERS } from '../draw/post/motion.js';

const M = new THREE.Matrix4(),
  X = new THREE.Vector3(),
  Y = new THREE.Vector3(),
  Z = new THREE.Vector3();

export function movers(G, all, sc) {
  const u = G.kit.pipe.motion.vel.u,
    e = G.eye;
  let n = 0;
  /** o — чья история, view — что нарисовано; дальше место на дороге, размеры и угловая скорость, если её знает физика */
  const put = (o, view, x, y, s, yaw, W, L, H, w) => {
    const q = (o._m ??= { t: -1 }),
      dt = G.t - q.t;
    if (dt !== 0) {
      // машину переставили или прошло слишком много времени — скорость по разнице положений соврёт
      q.ok = dt > 0 && dt < 0.12 && !G.cut && Math.abs(s - q.s) < 95 * dt + 0.4 && Math.abs(x - q.x) < 30 * dt + 0.2;
      if (q.ok) {
        q.vx = (x - q.x) / dt;
        q.vy = (y - q.y) / dt;
        q.vs = (s - q.s) / dt;
        const a = yaw - q.yaw;
        q.r = (a - Math.round(a / (2 * Math.PI)) * 2 * Math.PI) / dt;
      }
      q.x = x;
      q.y = y;
      q.s = s;
      q.yaw = yaw;
      q.t = G.t;
    }
    if (!q.ok || n >= MOVERS) return;
    const F = view.u.uFr.value,
      m = M.multiplyMatrices(F, view.mesh.matrix).elements,
      h = H / 2;
    F.extractBasis(X, Y, Z); // Z рамки смотрит назад по дороге
    u.uV.value[n].set(
      X.x * q.vx + Y.x * q.vy - Z.x * q.vs,
      X.y * q.vx + Y.y * q.vy - Z.y * q.vs,
      X.z * q.vx + Y.z * q.vy - Z.z * q.vs,
      h,
    );
    u.uC.value[n].set(m[12] - e.x + m[4] * h, m[13] - e.y + m[5] * h, m[14] - e.z + m[6] * h, W / 2);
    u.uF.value[n].set(-m[8], -m[9], -m[10], L / 2);
    const o3 = u.uW.value[n];
    if (w) o3.set(0, 0, 0).addScaledVector(X, w.x).addScaledVector(Y, w.y).addScaledVector(Z, w.z);
    else o3.copy(Y).multiplyScalar(-q.r);
    n++;
  };
  const c = G.car;
  put(c, G.hero, c.x, c.p.y, c.s, c.psi, 1.8, c.c.L, 1.45, c.w);
  for (const o of all) {
    if (n >= MOVERS) break;
    if (Math.abs(o.s - sc) > 130 || o.state === 'parked' || !o.view.mesh.visible) continue;
    const b = o.state === 'loose' ? o.body : null;
    if (b) put(o, o.view, b.x, b.p.y, b.s, b.psi, o.W, o.L, o.H, b.w);
    else put(o, o.view, o.x, 0, o.s, o.yaw, o.W, o.L, o.H, null);
  }
  u.uN.value = n;
}
