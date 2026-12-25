// Камеры: глаза водителя, капот, сзади и чужая с обочины.
import * as THREE from 'three';
import { clamp, damp, sat, noise1 } from '../rng.js';
import { witness } from './witness.js';

const V = () => new THREE.Vector3(),
  UP = new THREE.Vector3(0, 1, 0),
  a = V(),
  m = new THREE.Matrix4(),
  dq = new THREE.Quaternion(),
  e = new THREE.Euler(0, 0, 0, 'YXZ');
export const CABIN = 0,
  HOOD = 1,
  CHASE = 2,
  WITNESS = 3;
/** Авария изнутри длится столько секунд, потом показываем её с обочины */
export const INSIDE = 1.9;
const EYE = [-0.37, 1.135, 0.34];

/** Ставит G.eye и G.q; возвращает { mode, fov, cabin, still } */
export function aim(G, dt, ds, all) {
  const c = G.car,
    eye = G.eye,
    q = G.q,
    body = G.kit.cockpit.car,
    t = G.t,
    v01 = sat(Math.abs(c.vS) / 65),
    mode = G.state === 'crash' && G.crashT > INSIDE ? WITNESS : G.cam;
  if (mode !== G.view) {
    G.view = mode;
    G.cut = true;
  }
  G.shake = Math.max(0, G.shake - G.shake * 3.1 * ds - 0.05 * ds);
  const S = G.shake * (0.35 + 0.65 * (G.sway ?? 1)) + 0.1 * G.rum + Math.min(0.08, Math.abs(c.gust) * 0.03),
    nz = (f, i) => noise1(t * f, i + 400),
    hx = S * 0.034 * nz(17, 3),
    hy = S * 0.028 * nz(15, 6),
    hr = S * 0.04 * nz(13, 8),
    p = G.head.pose(v01, G.sway ?? 1);
  const turn = (pitch, yaw, roll) => q.multiply(dq.setFromEuler(e.set(pitch, yaw, roll)));
  let fov = 71.5,
    cabin = false,
    still = false;
  if (mode === CABIN) {
    cabin = true;
    fov = G.fov ?? 76;
    eye.set(EYE[0] + p.x, EYE[1] + p.y, EYE[2] + p.z).applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    turn(-0.112 + p.pitch + hx, -0.055 - p.yaw + hy, -p.roll + hr);
  } else if (mode === HOOD) {
    G.hoodY = G.cut ? G.eyeY : damp(G.hoodY || 1, G.eyeY, 7, ds);
    eye.set(0, G.hoodY, -0.98).applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    turn(-0.075 + hx * 1.4 - G.head.jit * 0.0006, hy * 1.4 - p.yaw * 0.25, hr);
  } else if (mode === CHASE) {
    const back = c.vx < -1 ? 1 : 0;
    G.cy = G.cut ? c.psi * 0.5 : damp(G.cy, c.psi * 0.55, 4.5, ds);
    G.cx = G.cut ? c.x : damp(G.cx, c.x, 7.5, ds);
    G.cd = damp(G.cd || 5.6, 5.5 - c.ax * 0.055 + v01 * 0.6 + back, 4, ds);
    G.ch = damp(G.ch || 0, (c.p.y - c.cy) * 0.5, 5, ds);
    eye.set(G.cx - Math.sin(G.cy) * G.cd, 1.78 + G.ch, Math.cos(G.cy) * G.cd);
    a.set(c.x + Math.sin(c.psi) * 5, 0.95, -6);
    q.setFromRotationMatrix(m.lookAt(eye, a, UP));
    turn(hx * 1.3, hy * 1.3, hr);
    fov = 60 + 13 * v01;
  } else {
    still = true;
    fov = witness(G, dt, all);
  }
  if (G.dbg) {
    const g = G.dbg;
    cabin = !!g.cabin;
    still = !!g.still;
    eye.set(...g.p);
    a.set(...g.l);
    if (cabin) {
      eye.applyMatrix4(body);
      a.applyMatrix4(body);
    }
    q.setFromRotationMatrix(m.lookAt(eye, a, UP));
    fov = g.fov || 40;
  }
  G.quake = S;
  return { mode, fov, cabin, still };
}
