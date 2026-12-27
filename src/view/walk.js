// Камера до того, как игрок сел за руль: человек стоит у машины, подходит, тянет ручку, пригибается под крышу.
// Снизу в кадр попадает его собственное тело — та же фигура, что сидит в машине, только без головы.
import * as THREE from 'three';
import { clamp, lerp, noise1, sat, smooth } from '../rng.js';
import { OUT } from '../game/start.js';
import { KIT, look } from '../people/crowd.js';
import { B, STRIDE, stand, walk } from '../people/pose.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/**
 * Где у этой модели ручка, петли и сиденье. Всё берётся из её описания, поэтому новую машину, хоть с правым рулём,
 * достаточно положить в assets. Точки считаются для левой стороны, side переворачивает их для правой
 */
const spots = new Map();
function spot(meta) {
  let q = spots.get(meta);
  if (q) return q;
  const side = Math.sign(meta.seat[0]) || -1,
    d = meta.doors[side < 0 ? 17 : 18],
    x = Math.abs(d.latch[0]),
    [hx, hz] = [Math.abs(d.hinge[0]), d.hinge[1]],
    z = d.latch[1] - 0.13,
    h = V(side * (x + 0.025), 0.6 * meta.H, z),
    seat = V(side * (Math.abs(meta.seat[0]) - 0.03), meta.seat[1] + 0.07, meta.seat[2] - 0.03),
    at = (dx, y, dz) => V(side * dx, y, dz),
    end = at(x + 0.52, 1.57, z + 0.5);
  q = {
    side,
    handle: h,
    hinge: [side * hx, hz],
    seat,
    lever: V(-side * 0.12, 0.6, -0.4),
    // от места, где человек стоял, до двери
    path: new THREE.CatmullRomCurve3(
      [at(3.1, 1.57, 0.5 * meta.L + 2.6), at(2.62, 1.6, 0.5 * meta.L + 0.7), at(1.86, 1.6, z + 1.26), end],
      false,
      'centripetal',
    ),
    // и под крышу: в щель между дверью и стойкой
    bow: new THREE.CatmullRomCurve3(
      [end, at(x + 0.48, 1.5, z + 0.36), at(x + 0.18, 1.27, z + 0.06), at(0.72, meta.H - 0.3, z - 0.01)],
      false,
      'centripetal',
    ),
  };
  q.long = q.path.getLength();
  spots.set(meta, q);
  return q;
}
/** Игрок от первого лица: куртка без капюшона, и головы не видно */
export const ME = {
  ...look(7, 'drive'),
  woman: false,
  face: 1,
  k: 1.02,
  kit: (1 << KIT.SUIT) | (1 << KIT.SELF), // у куртки на плече шов с дырой: снаружи его не видно, а отсюда видно
  top: [0.62, 0.62, 0.66],
  low: [0.3, 0.3, 0.32],
  dim: 1,
};

const p = V(),
  t1 = V(),
  t2 = V(),
  aim = V(),
  old = V(),
  up = V(),
  m = new THREE.Matrix4(),
  dq = new THREE.Quaternion(),
  e = new THREE.Euler(0, 0, 0, 'YXZ'),
  now = { t: 0, way: 0, going: 0, duck: 0, foot: 0 };

/** Доля пути к моменту t: разогнался, идёт ровно, подошёл */
function gone(t) {
  const T = OUT.walk,
    a = 0.55,
    b = 0.7, // секунды разгона и остановки
    v = 1 / (T - (a + b) / 2);
  if (t <= 0) return 0;
  if (t < a) return (v * t * t) / (2 * a);
  if (t < T - b) return v * (t - a / 2);
  if (t < T) return 1 - (v * (T - t) ** 2) / (2 * b);
  return 1;
}

/** Ставит eye и q; возвращает угол обзора. asp — ширина кадра к высоте */
export function outside(G, ds, eye, q, body, asp) {
  const S = G.start,
    A = spot(G.hero.meta),
    t = S.phase === 'walk' ? S.t : 0,
    k = gone(t),
    way = k * A.long,
    T = G.t,
    sway = 0.35 + 0.65 * (G.sway ?? 1),
    n = (f, i) => noise1(T * f, 700 + i),
    step = (way / (STRIDE * 0.5)) * Math.PI, // за каждый шаг голова один раз приседает
    going = smooth(0, 0.25, t) * (1 - smooth(OUT.walk - 0.35, OUT.walk, t)),
    duck = smooth(OUT.open - 0.12, OUT.under, t);
  A.path.getPointAt(k, p);
  if (duck > 0) A.bow.getPointAt(duck, p);
  // узкий кадр: машина не влезает, поэтому человек стоит дальше и смотрит прямо на неё
  const tall = sat((1.25 - asp) / 0.7) * (1 - k);
  p.x += A.side * 0.5 * tall;
  p.z += 1.5 * tall;
  // дыхание, вес с ноги на ногу, шаги
  const br = Math.sin(T * 1.5);
  p.x += (0.022 * n(0.13, 1) + going * 0.016 * Math.sin(step)) * sway;
  p.y += (0.004 * br - going * 0.021 * Math.cos(step * 2)) * sway;
  p.z += 0.016 * n(0.11, 2) * sway;
  eye.copy(p).applyMatrix4(body);
  // куда смотрит: сначала на площадку, на ходу — на дверь, у двери — на ручку, потом в салон
  t1.set(-A.side * lerp(7.4, 1.1, tall), lerp(1.12, 0.9, tall), lerp(-15.6, -1.4, tall));
  aim.copy(t1).applyMatrix4(body).sub(eye).normalize();
  const to = (v, w) => w > 0 && aim.lerp(t2.copy(v).applyMatrix4(body).sub(eye).normalize(), w).normalize();
  to(A.handle, smooth(0.15, 1.5, t));
  to(A.seat, smooth(OUT.pull + 0.1, OUT.open + 0.1, t));
  to(A.lever, smooth(OUT.open + 0.15, OUT.under, t));
  up.set(0, 1, 0);
  q.setFromRotationMatrix(m.lookAt(t1.set(0, 0, 0), aim, up));
  const calm = 1 - smooth(0.2, 1.2, t);
  dq.setFromEuler(
    e.set(
      (0.0042 * br + 0.011 * n(0.17, 3) * calm + 0.004 * n(0.9, 4) - going * 0.007 * Math.cos(step * 2 + 0.6)) * sway,
      (0.02 * n(0.12, 5) * calm + 0.005 * n(0.8, 6) + going * 0.008 * Math.sin(step)) * sway,
      (0.006 * n(0.15, 7) + going * 0.009 * Math.sin(step)) * sway + A.side * 0.2 * duck * (1 - 0.4 * duck),
    ),
  );
  q.multiply(dq);
  // шаги самой камеры тоже размывают кадр и сносят капли дождя
  const w = (G.walkV ??= V());
  if (G.cut || ds <= 0) w.set(0, 0, 0);
  else w.subVectors(eye, old).divideScalar(ds);
  old.copy(eye);
  const foot = Math.floor(step / Math.PI + 0.3);
  if (foot > now.foot && going > 0.05) G.emit('step');
  Object.assign(now, { t, way, going, duck, foot });
  return lerp(66, G.lens.cabin, smooth(0.6, OUT.walk, t)); // к двери обзор уже такой же, как в салоне
}

/** Собственное тело: ноги под камерой, рука тянется к ручке. Зовут, когда толпа этого кадра уже начата */
export function self(G) {
  const { t, way, going, duck } = now,
    body = G.kit.cockpit.car,
    A = spot(G.hero.meta),
    C = G.kit.crowd,
    P = C.pose(ME),
    // корпус смотрит туда, куда идёт, у двери поворачивается к ней
    yaw = -A.side * (lerp(0.42, 1.0, smooth(OUT.walk - 0.7, OUT.walk + 0.1, t)) + 0.35 * duck),
    reach = smooth(OUT.walk - 0.3, OUT.walk + 0.12, t) * (1 - smooth(OUT.open - 0.1, OUT.open + 0.25, t)),
    s = Math.sin(yaw),
    k = Math.cos(yaw);
  if (duck > 0.55) return;
  if (going > 0.02) walk(P, way / (STRIDE * ME.k), { size: 0.35 + 0.6 * going, arms: 1 - reach });
  else stand(P, G.t, 0.31);
  // голова фигуры — чуть позади камеры
  const hx = P.p[B.HEAD].x * ME.k,
    hz = P.p[B.HEAD].z * ME.k - 0.1,
    x = G.eye.x - (k * hx - s * hz),
    z = G.eye.z - (s * hx + k * hz);
  m.set(k, 0, -s, x, 0, 1, 0, 0, s, 0, k, 0, 0, 0, 0, 1);
  if (reach > 0) {
    // точка ручки в осях фигуры; дверь открывается — рука идёт за ней
    const a = G.start.door,
      [ax, az] = A.hinge,
      l = A.handle.z - az,
      left = A.side < 0;
    p.set(
      ax + (A.handle.x - ax) * Math.cos(a) + A.side * l * Math.sin(a),
      A.handle.y,
      az + l * Math.cos(a),
    ).applyMatrix4(body);
    p.x -= x;
    p.z -= z;
    t2.set(k * p.x + s * p.z, p.y, -s * p.x + k * p.z).divideScalar(ME.k);
    t2.lerpVectors(P.p[left ? B.HAND_L : B.HAND_R], t2, reach);
    P.limb(left ? B.ARM_L : B.ARM_R, t2, t1.set(A.side * 0.7, -0.8, 0.4));
    P.hand(left ? 'L' : 'R', p.set(-A.side * 0.25, 0.1 - 0.5 * (1 - reach), -0.95), up.set(A.side * 0.2, 0.95, 0.15));
  }
  ME.v = 0;
  C.put(ME, P, m, -z, 1, 1);
}

/** Место на ручке двери в пространстве кадра: за него держится подпись на стоянке */
export const onDoor = G => t1.copy(spot(G.hero.meta).handle).applyMatrix4(G.kit.cockpit.car);

/** Внутри, пока игрок усаживается: сдвиг глаз и поворот головы относительно обычной посадки */
export function settle(S, IN, o) {
  const t = S.t,
    k = 1 - smooth(0, IN.shut + 0.5, t),
    w = k * k,
    look = smooth(IN.shut + 0.35, IN.reach + 0.1, t) * (1 - smooth(IN.press + 0.1, IN.crank + 0.35, t)); // взгляд на кнопку
  o.x = -0.3 * w;
  o.y = -0.05 * k + 0.012 * Math.sin(Math.PI * k);
  o.z = -0.27 * w;
  o.yaw = 0.62 * k + 0.17 * look;
  o.pitch = -0.52 * k - 0.24 * look;
  o.roll = -0.2 * w;
  return o;
}
