// Камеры: в салоне, на капоте, чужая с обочины — и та, что идёт к машине в начале заезда.
import * as THREE from 'three';
import { damp, sat, noise1 } from '../rng.js';
import { witness } from './witness.js';
import { Gaze } from './gaze.js';
import { setting } from '../game/settings.js';
import { IN } from '../game/start.js';
import { outside, settle } from './walk.js';

const V = () => new THREE.Vector3(),
  a = V(),
  m = new THREE.Matrix4(),
  dq = new THREE.Quaternion(),
  e = new THREE.Euler(0, 0, 0, 'YXZ');
export const CABIN = 0,
  HOOD = 1,
  WITNESS = 2,
  WALK = 3;
/** Авария изнутри длится столько секунд, потом показываем её с обочины */
export const INSIDE = 1.9;
const EYE = [-0.37, 1.135, 0.34];
/** Шея: камера сидит впереди оси, вокруг которой поворачивается голова, и при взгляде вбок уезжает туда же */
const NECK = 0.09;
/** Взгляд назад из салона: через правое плечо, корпус разворачивается к середине машины */
const OVER = 2.5;
const NOLOOK = { yaw: 0, pitch: 0, back: 0 },
  seat0 = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0 },
  seat = { ...seat0 };

setting({
  id: 'cam.view',
  at: 1,
  label: 'Вид',
  hint: 'С капота виднее дорога, из салона честнее скорость',
  kind: 'pick',
  options: [
    [CABIN, 'из салона'],
    [HOOD, 'с капота'],
  ],
  def: CABIN,
  on: (v, { G }) => {
    G.cam = v;
  },
});
/** Объективы: угол обзора по высоте из салона и с капота, градусы; bend — во сколько раз они гнут прямые к краям кадра */
const LENS = {
  flat: { cabin: 76, hood: 71, bend: 0.88 },
  fish: { cabin: 93, hood: 88, bend: 1.03 },
  bowl: { cabin: 106, hood: 101, bend: 1.05 },
};
setting({
  id: 'cam.lens',
  label: 'Объектив',
  hint: 'Рыбий глаз гнёт прямые линии у краёв и показывает больше',
  kind: 'pick',
  options: [
    ['flat', 'обычный'],
    ['fish', 'рыбий глаз'],
    ['bowl', 'сильный'],
  ],
  def: 'fish',
  on: (v, { G }) => {
    G.lens = LENS[v];
  },
});

/** Угол обзора считается по высоте кадра. На телефоне стоймя кадр узкий: раскрываем его, пока вбок не станет видно соседний ряд */
const SIDE = Math.tan((31 * Math.PI) / 180),
  tall = (fov, asp) => Math.min(Math.max(fov, (Math.atan(SIDE / asp) * 360) / Math.PI), Math.max(fov, 104));

/** Ставит G.eye и G.q; возвращает { mode, fov, bend, cabin, still } */
export function aim(G, dt, ds, all) {
  const c = G.car,
    eye = G.eye,
    q = G.q,
    body = G.kit.cockpit.car,
    t = G.t,
    v01 = sat(Math.abs(c.vS) / 65),
    S = G.start,
    mode = S.outside ? WALK : S.inside ? CABIN : G.state === 'crash' && G.crashT > INSIDE ? WITNESS : G.cam;
  G.gaze ??= new Gaze();
  if (mode !== G.view) {
    G.view = mode;
    G.cut = true;
  }
  G.shake = Math.max(0, G.shake - G.shake * 3.1 * ds - 0.05 * ds);
  // на голову переходит только удар: дрожь от дороги остаётся салону, см. gaze.js
  const K = G.shake * (0.35 + 0.65 * (G.sway ?? 1)) * (c.wreck ? 1 : 0.45),
    nz = (f, i) => noise1(t * f, i + 400),
    hx = K * 0.034 * nz(17, 3),
    hy = K * 0.028 * nz(15, 6),
    hr = K * 0.04 * nz(13, 8),
    p = G.head.pose(v01, G.sway ?? 1);
  const turn = (pitch, yaw, roll) => q.multiply(dq.setFromEuler(e.set(pitch, yaw, roll)));
  // куда игрок повернул камеру сам: после аварии уже не до того
  const run = G.state === 'run' || G.state === 'pause',
    L = run ? G.look || NOLOOK : NOLOOK;
  // сдаёт назад — смотрит назад: из салона через плечо, с капота — камерой на багажнике, снаружи — обходит машину
  G.revT = run && c.vx < -0.8 && c.driver.gear < 0 ? (G.revT || 0) + ds : 0;
  const rev = G.revT > 0.45 ? 1 : 0,
    over = L.back || rev,
    wantY = over ? (mode === CABIN ? OVER : Math.PI) + (L.back ? 0 : L.yaw * 0.5) : L.yaw,
    flip = mode !== CABIN && !!over !== !!G.wasBack, // снаружи взгляд назад — это склейка, а не облёт машины
    kl = G.cut || flip ? 1e3 : L.back ? 13 : rev || Math.abs(G.ly || 0) > 2 ? 6 : 9;
  G.wasBack = !!over;
  G.rev = G.cut ? rev : damp(G.rev || 0, rev, 3.4, ds);
  G.ly = damp(G.ly || 0, wantY, kl, ds || dt);
  G.lp = damp(G.lp || 0, L.back ? 0 : L.pitch, kl, ds || dt);
  const ly = G.ly,
    lp = G.lp;
  const lens = (G.lens ??= LENS.fish);
  let fov = lens.hood,
    cabin = false,
    still = false;
  if (mode === CABIN) {
    cabin = true;
    fov = lens.cabin;
    const o = S.inside ? settle(S, IN, seat) : seat0;
    const twist = sat((Math.abs(ly) - 1.1) / 1.3); // дальше плеча одной шеей не посмотреть: поворачивается корпус
    eye
      .set(
        EYE[0] + p.x + o.x + NECK * Math.sin(ly) + (ly > 0 ? 0.17 : -0.06) * twist,
        EYE[1] + p.y + o.y - 0.02 * twist,
        EYE[2] + p.z + o.z + NECK * (1 - Math.cos(ly)) - 0.05 * twist,
      )
      .applyMatrix4(body);
    const fwd = Math.cos(Math.min(Math.abs(ly), Math.PI / 2)); // наклон к рулю нужен только при взгляде вперёд
    G.gaze.aim(G, ds, body, eye, q, p, ly);
    turn(-0.112 * fwd + hx + lp + o.pitch, -0.055 * fwd + hy - ly - o.yaw, hr + o.roll);
  } else if (mode === HOOD) {
    G.hoodY = G.cut ? G.eyeY : damp(G.hoodY || 1, G.eyeY, 7, ds);
    const rear = Math.abs(ly) > 2.4 ? 1 : 0; // взгляд назад — уже камера на крышке багажника
    eye.set(0, G.hoodY * (1 - rear) + 1.02 * rear, -1.34 + (c.c.L * 0.5 + 1.22) * rear).applyMatrix4(body);
    q.setFromRotationMatrix(body).normalize();
    turn(-0.075 + hx * 1.4 - G.head.jit * 0.0003 + lp * 0.6, hy * 1.4 - ly, hr);
  } else if (mode === WALK) fov = outside(G, ds, eye, q, body, G.kit.pipe.cam.aspect);
  else {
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
  if (!G.dbg) fov = tall(fov, G.kit.pipe.cam.aspect);
  G.quake = K;
  if (flip) G.cut = true;
  // широкий объектив не держит прямые прямыми: равные углы ложатся на равные отрезки кадра
  const bend = lens.bend * Math.atan(Math.tan((fov * Math.PI) / 360) * Math.hypot(G.kit.pipe.cam.aspect, 1));
  return { mode, fov, bend, cabin, still };
}
