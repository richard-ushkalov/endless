// Камеры: нагрудная в салоне, на капоте, сзади на привязи и чужая с обочины.
import * as THREE from 'three';
import { damp, sat, noise1 } from '../rng.js';
import { witness } from './witness.js';
import { Chase } from './chase.js';
import { setting } from '../game/settings.js';

const V = () => new THREE.Vector3(),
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
/** Шея: камера сидит впереди оси, вокруг которой поворачивается голова, и при взгляде вбок уезжает туда же */
const NECK = 0.09;
/** Взгляд назад из салона: через правое плечо, корпус разворачивается к середине машины */
const OVER = 2.5;
const NOLOOK = { yaw: 0, pitch: 0, back: 0 };

setting({
  id: 'cam.fov',
  label: 'Угол обзора из салона',
  hint: 'Шире — виднее зеркала и скорость, уже — ближе дорога',
  kind: 'range',
  min: 60,
  max: 92,
  step: 2,
  unit: '°',
  def: 76,
  on: (v, { G }) => {
    G.fov = v;
  },
});
setting({
  id: 'cam.leash',
  label: 'Камера сзади',
  kind: 'pick',
  options: [
    ['near', 'ближе'],
    ['far', 'дальше'],
  ],
  def: 'near',
  on: (v, { G }) => {
    G.leash = v;
  },
});

/** Ставит G.eye и G.q; возвращает { mode, fov, cabin, still } */
export function aim(G, dt, ds, all) {
  const c = G.car,
    eye = G.eye,
    q = G.q,
    body = G.kit.cockpit.car,
    t = G.t,
    v01 = sat(Math.abs(c.vS) / 65),
    mode = G.state === 'crash' && G.crashT > INSIDE ? WITNESS : G.cam;
  G.chase ??= new Chase();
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
  // куда игрок повернул камеру сам: после аварии уже не до того
  const run = G.state === 'run' || G.state === 'pause',
    L = run ? G.look || NOLOOK : NOLOOK;
  // сдаёт назад — смотрит назад: из салона через плечо, с капота — камерой на багажнике, снаружи — обходит машину
  G.revT = run && c.vx < -0.8 && c.driver.gear < 0 ? (G.revT || 0) + ds : 0;
  const rev = G.revT > 0.45 ? 1 : 0,
    over = L.back || (rev && mode !== CHASE),
    wantY = over ? (mode === CABIN ? OVER : Math.PI) + (L.back ? 0 : L.yaw * 0.5) : L.yaw,
    flip = mode !== CABIN && !!over !== !!G.wasBack, // снаружи взгляд назад — это склейка, а не облёт машины
    kl = G.cut || flip ? 1e3 : L.back ? 13 : rev || Math.abs(G.ly || 0) > 2 ? 6 : 9;
  G.wasBack = !!over;
  G.rev = G.cut ? rev : damp(G.rev || 0, rev, 3.4, ds);
  G.ly = damp(G.ly || 0, wantY, kl, ds || dt);
  G.lp = damp(G.lp || 0, L.back ? 0 : L.pitch, kl, ds || dt);
  const ly = G.ly,
    lp = G.lp;
  let fov = 71.5,
    cabin = false,
    still = false;
  if (mode === CABIN) {
    cabin = true;
    fov = G.fov ?? 76;
    const twist = sat((Math.abs(ly) - 1.1) / 1.3); // дальше плеча одной шеей не посмотреть: поворачивается корпус
    eye
      .set(
        EYE[0] + p.x + NECK * Math.sin(ly) + (ly > 0 ? 0.17 : -0.06) * twist,
        EYE[1] + p.y - 0.02 * twist,
        EYE[2] + p.z + NECK * (1 - Math.cos(ly)) - 0.05 * twist,
      )
      .applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    const fwd = Math.cos(Math.min(Math.abs(ly), Math.PI / 2)); // наклон к рулю нужен только при взгляде вперёд
    turn(-0.112 * fwd + p.pitch + hx + lp, -0.055 * fwd - p.yaw + hy - ly, -p.roll + hr);
  } else if (mode === HOOD) {
    G.hoodY = G.cut ? G.eyeY : damp(G.hoodY || 1, G.eyeY, 7, ds);
    const rear = Math.abs(ly) > 2.4 ? 1 : 0; // взгляд назад — уже камера на крышке багажника
    eye.set(0, G.hoodY * (1 - rear) + 1.02 * rear, -1.34 + (c.c.L * 0.5 + 1.22) * rear).applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    turn(-0.075 + hx * 1.4 - G.head.jit * 0.0006 + lp * 0.6, hy * 1.4 - p.yaw * 0.25 - ly, hr);
  } else if (mode === CHASE) {
    const o = G.chase.aim(G, ds, eye, q, { ly, lp, rev: G.rev, k: [hx, hy, hr], v01 });
    turn(o.pitch, o.yaw, o.roll);
    fov = o.fov;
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
    q.setFromRotationMatrix(m.lookAt(eye, a, G.kit.track.up));
    fov = g.fov || 40;
  }
  G.quake = S;
  if (flip) G.cut = true;
  return { mode, fov, cabin, still };
}
