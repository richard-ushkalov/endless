// Камеры: нагрудная в салоне, на капоте, сзади на привязи и чужая с обочины.
import * as THREE from 'three';
import { clamp, damp, sat, smooth, noise1, TAU } from '../rng.js';
import { witness } from './witness.js';
import { setting } from '../game/settings.js';
import { SIDE } from '../road/plan.js';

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
/** Привязь камеры сзади: [до машины, высота, куда целится над дорогой], метры */
const LEASH = { near: [6.4, 1.46, 0.98], far: [8.6, 2.05, 1.0] };
const NOLOOK = { yaw: 0, pitch: 0, back: 0 };
/** Кратчайшая разница углов: машину может развернуть не один раз */
const wrap = x => x - TAU * Math.round(x / TAU);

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

/** Стены туннеля и скала у серпантина камеру сквозь себя не пускают */
function squeeze(T, eye) {
  T.locate(eye, a);
  const s = T.s - a.z,
    tn = T.tunnelAt(s) > 0.5,
    l = T.int('TL', s),
    r = T.int('TR', s),
    lo = tn || l === SIDE.CLIFF || (l === SIDE.MEDIAN && a.y < 1.2) ? T.wallL(s) + 0.3 : -1e3,
    hi = tn || r === SIDE.CLIFF ? T.wallR(s) - 0.15 : 1e3,
    x = clamp(a.x, lo, hi),
    y = tn ? Math.min(a.y, 5.1) : a.y;
  if (x !== a.x || y !== a.y) T.place(x, y, -a.z, eye);
}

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
  // куда игрок повернул камеру сам: после аварии уже не до того
  const L = G.state === 'run' || G.state === 'pause' ? G.look || NOLOOK : NOLOOK,
    wantY = L.back ? (mode === CABIN ? OVER : Math.PI) : L.yaw,
    flip = mode !== CABIN && !!L.back !== !!G.wasBack, // снаружи взгляд назад — это склейка, а не облёт машины
    kl = G.cut || flip ? 1e3 : L.back || Math.abs(G.ly || 0) > 2 ? 13 : 9;
  G.wasBack = !!L.back;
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
    eye.set(0, G.hoodY * (1 - rear) + 1.02 * rear, -0.98 + (c.c.L * 0.5 + 0.86) * rear).applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    turn(-0.075 + hx * 1.4 - G.head.jit * 0.0006 + lp * 0.6, hy * 1.4 - p.yaw * 0.25 - ly, hr);
  } else if (mode === CHASE) {
    const [D0, H0, T0] = LEASH[G.leash] || LEASH.near,
      sp = Math.hypot(c.v.x, c.v.z);
    // Камера держится за машину, а не за дорогу: встаёт за кормой, куда бы та ни смотрела. На ходу её тянет
    // к направлению движения, поэтому в заносе машину видно боком, а не всегда строго в корму.
    let goal = c.psi;
    if (sp > 4) {
      const slip = wrap(Math.atan2(c.v.x, -c.v.z) - c.psi);
      goal += slip * 0.62 * sat((sp - 4) / 10) * (1 - smooth(1.1, 1.9, Math.abs(slip))); // задним ходом — как на месте
    }
    G.cy = G.cut ? goal : G.cy + wrap(goal - G.cy) * (1 - Math.exp(-4.4 * ds));
    G.cx = G.cut ? c.x : damp(G.cx, c.x, 9, ds);
    // на разгоне машина уходит от камеры, на торможении камера её нагоняет
    const want = D0 + 0.8 * v01 + clamp(c.ax, -11, 7) * 0.05;
    G.cd = G.cut ? want : damp(G.cd || want, want, 3.4, ds);
    G.ch = G.cut ? 0 : damp(G.ch || 0, (c.p.y - c.cy) * 0.6, 5, ds);
    const yaw = G.cy + ly,
      sy = Math.sin(yaw),
      cs = Math.cos(yaw),
      back = sat((Math.abs(ly) - 1.6) / 1.2); // развернулись лицом к машине: целимся в неё саму
    eye.set(G.cx - sy * G.cd, Math.max(0.42, H0 + G.ch - lp * 2.2), cs * G.cd);
    squeeze(G.kit.track, eye);
    const ahead = 3.1 * (1 - back);
    a.set(c.x + sy * ahead, T0 + G.ch * 0.5 - 0.25 * back, -cs * ahead);
    q.setFromRotationMatrix(m.lookAt(eye, a, G.kit.track.up));
    turn(hx * 1.3, hy * 1.3, hr + clamp(c.ay * 0.0028, -0.035, 0.035));
    fov = 45 + 9 * v01;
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
