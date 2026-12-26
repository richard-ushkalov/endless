// Руки водителя: держат руль, перехватывают его в крутых поворотах, правая уходит к рычагу, к ручнику
// и к кнопке запуска.
// Мир рук: ноль по x — ось руля, для левой руки x отражён, поэтому обе решаются как правая.
import { Matrix4, Quaternion, Vector3, Vector4 } from 'three';
import { clamp, damp, lerp, noise1, sat, smooth } from '../rng.js';
import { Rig, HAND, IX, LT, MD, RG, TH } from './rig.js';
import { OPEN, barSdf, close, knobSdf, pose, press, rimSdf } from './grasp.js';
import { Loose } from './loose.js';
import { Walls } from './walls.js';

const RAD = Math.PI / 180,
  V = (a = 0, b = 0, c = 0) => new Vector3(a, b, c),
  ease = k => k * k * k * (k * (k * 6 - 15) + 10);
const HOME = 66 * RAD,
  LOW = -28 * RAD,
  HIGH = 142 * RAD; // где руке удобно держать обод: от верхней точки, по часовой для правой
const SHOULDER = [0.185, 0.9, 0.235]; // плечо относительно оси руля
/** Наклон кисти на ободе, градусы, и точка хвата в ладони */
export const GRIP = {
  tilt: 44,
  roll: -6,
  yaw: 0,
  at: [0.004, 0.07, -0.034],
  knob: [0.006, 0.066, -0.04],
  bar: [0.004, 0.072, -0.034],
};
/** Кнопка запуска на торпедо справа от руля: середина и куда смотрит */
export const BUTTON = { at: [-0.147, 0.826, -0.4735], n: [0.1, 0.0, 0.995] };
export const LEVER = { fore: 0.128, side: 0.114, pull: 0.42 }; // на сколько радиан ходят рычаг и ручник

const P = V(),
  Y = V(),
  Z = V(),
  X = V(),
  Q = new Quaternion(),
  Qb = new Quaternion(),
  M = new Matrix4(),
  a1 = V(),
  a2 = V(),
  S = V(),
  one = V(1, 1, 1),
  UP = V(0, 1, 0);

export class Hands {
  constructor(armMeta, cock) {
    const c = cock,
      bl = v => V(v[0], v[2], -v[1]);
    this.C = bl(c.wheel_c);
    this.x0 = this.C.x;
    this.A = bl(c.wheel_ax).normalize();
    this.U = bl(c.wheel_up).normalize();
    this.R = c.wheel_r;
    this.walls = new Walls(this.C.clone(), this.A, this.U, this.R);
    this.C.x = 0;
    this.pivot = bl(c.pivot);
    this.knob = bl(c.knob);
    this.brake = bl(c.hbrake);
    for (const p of [this.pivot, this.knob, this.brake]) p.x -= this.x0;
    this.toWheel = new Matrix4()
      .makeBasis(V(1, 0, 0), this.U, this.A)
      .setPosition(this.C)
      .invert();
    this.lever = new Matrix4();
    this.leverCar = new Matrix4();
    this.wheel = 0;
    this.t = 0;
    this.hb = 0;
    this.capA = [0, 1, 2, 3].map(() => new Vector4());
    this.capB = [0, 1, 2, 3].map(() => new Vector4());
    this.lean = V();
    this.fling = V();
    this.arms = [1, -1].map(side => {
      const a = {
        side,
        rig: new Rig(armMeta),
        th: HOME,
        fly: 1,
        from: null,
        to: 0,
        H: new Matrix4(),
        pos: V(),
        quat: new Quaternion(),
        ang: new Float32Array(44),
      };
      a.loose = new Loose(a, this.walls, this.x0);
      return a;
    });
    this.fit();
    this.reset();
  }
  /** Позы хвата считаются один раз: ладонь ложится на предмет, пальцы сжимаются до касания */
  fit() {
    const r = this.arms[0].rig;
    {
      const H = this.rimHand(HOME, new Matrix4()),
        sdf = rimSdf(this.R, this.toWheel);
      this.radial(HOME, a1);
      press(r, H, a1.negate(), sdf);
      this.toRim(HOME, V().setFromMatrixPosition(H).sub(this.rimPoint(HOME, a2)));
      this.rimAng = close(r, H, sdf, { stop: { [TH]: 34, [TH + 1]: 34, [TH + 2]: 30 }, from: thumb([2, 20, 4, 6]) });
    }
    {
      this.setLever(0, 0);
      const K = this.knobMat(new Matrix4()),
        H = this.aim(V(-0.2, -0.12, -1), V(0.52, 0.82, 0.1), this.knob, GRIP.knob),
        sdf = knobSdf(K.clone().invert());
      a1.set(0, -1, 0).transformDirection(K);
      press(r, H, a1, sdf, 0.003);
      this.knobRel = K.clone().invert().multiply(H);
      this.knobAng = close(r, H, sdf, {
        from: thumb([10, 8, 10, 14]),
        stop: { [TH]: 40, [TH + 1]: 40, [TH + 2]: 40, [IX]: 50, [IX + 1]: 60, [IX + 2]: 34 },
      });
    }
    {
      const d = (this.barDir = V(0, 0.022, -0.205).normalize()),
        at = this.brake.clone().addScaledVector(d, 0.138),
        H = this.aim(V(0.8, -0.26, -0.54), V(0.1, 0.97, -0.2), at, GRIP.bar),
        sdf = barSdf(this.brake, d);
      press(r, H, V(0, -1, 0), sdf, 0.004);
      this.barRel = this.barMat(0, new Matrix4()).invert().multiply(H);
      this.barAng = close(r, H, sdf, { from: thumb([4, 16, 6, 6]) });
    }
    this.press = this.finger(new Matrix4());
  }
  /** Кисть с вытянутым указательным: его кончик ровно на кнопке, k — насколько он ещё не дошёл до неё */
  finger(H) {
    const r = this.arms[0].rig;
    this.pushAng = pose({
      [TH]: [14, 6],
      [TH + 1]: [26, 0],
      [TH + 2]: [34, 0],
      [IX]: [16, 0],
      [IX + 1]: [14, 0],
      [IX + 2]: [8, 0],
      [MD]: [54, 0],
      [MD + 1]: [74, 0],
      [MD + 2]: [40, 0],
      [RG]: [60, 0],
      [RG + 1]: [80, 0],
      [RG + 2]: [42, 0],
      [LT]: [62, 0],
      [LT + 1]: [80, 0],
      [LT + 2]: [42, 0],
    });
    H.copy(
      this.aim(
        V(-0.36, 0.2, -0.9),
        V(0.26, 0.93, 0.18),
        V(BUTTON.at[0] - this.x0, BUTTON.at[1], BUTTON.at[2]),
        [-0.02, 0.16, 0],
      ),
    );
    r.angle.set(this.pushAng);
    r.world[HAND].copy(H);
    r.fingers(H);
    // подогнать по кончику ногтевой фаланги
    a1.set(0, r.meta.link[IX + 2][0], 0).applyMatrix4(r.world[IX + 2]);
    H.elements[12] += BUTTON.at[0] - this.x0 - a1.x;
    H.elements[13] += BUTTON.at[1] - a1.y;
    H.elements[14] += BUTTON.at[2] + 0.004 - a1.z;
    return H;
  }
  reset() {
    for (const a of this.arms) {
      a.th = HOME;
      a.fly = 1;
      a.from = null;
      a.away = false;
      a.last = HOME;
      a.rig.phi = -0.4;
      a.ang.set(this.rimAng);
      a.rig.angle.set(this.rimAng);
      a.loose.reset();
    }
    this.calm = 0;
    this.hb = 0;
    this.wheel = 0;
    this.lean.set(0, 0, 0);
    this.fling.set(0, 0, 0);
  }

  // ---------- обод
  rimPoint(th, o) {
    return o
      .copy(this.C)
      .addScaledVector(X.set(1, 0, 0), this.R * Math.sin(th))
      .addScaledVector(this.U, this.R * Math.cos(th));
  }
  radial(th, o) {
    return o.set(Math.sin(th), 0, 0).addScaledVector(this.U, Math.cos(th));
  }
  up(th, o) {
    return o.set(-Math.cos(th), 0, 0).addScaledVector(this.U, Math.sin(th));
  }
  /** Кисть на ободе под углом th; положение — от точки хвата */
  rimHand(th, H) {
    const r = this.radial(th, a1),
      u = this.up(th, a2),
      t = GRIP.tilt * RAD;
    Y.copy(this.A).multiplyScalar(-Math.cos(t)).addScaledVector(u, Math.sin(t));
    Z.copy(r);
    Q.setFromAxisAngle(u, -GRIP.roll * RAD);
    Y.applyQuaternion(Q);
    Z.applyQuaternion(Q);
    Q.setFromAxisAngle(Y, GRIP.yaw * RAD);
    Z.applyQuaternion(Q);
    X.crossVectors(Y, Z);
    H.makeBasis(X, Y, Z);
    this.rimPoint(th, P);
    const g = GRIP.at;
    P.addScaledVector(X, -g[0]).addScaledVector(Y, -g[1]).addScaledVector(Z, -g[2]);
    return H.setPosition(P);
  }
  /** Сдвиг прижатой кисти хранится в осях обода, чтобы повернуть его вместе с рулём */
  toRim(th, v) {
    const r = this.radial(th, a1),
      u = this.up(th, a2);
    this.off = [v.dot(r), v.dot(u), v.dot(this.A)];
  }
  onRim(th, pos, quat) {
    this.rimHand(th, M);
    quat.setFromRotationMatrix(M);
    this.rimPoint(th, pos);
    pos
      .addScaledVector(this.radial(th, a1), this.off[0])
      .addScaledVector(this.up(th, a2), this.off[1])
      .addScaledVector(this.A, this.off[2]);
  }
  // ---------- рычаг и ручник
  about(p, R) {
    return new Matrix4()
      .makeTranslation(p.x, p.y, p.z)
      .multiply(R)
      .multiply(M.makeTranslation(-p.x, -p.y, -p.z));
  }
  setLever(x, y) {
    this.lever.copy(
      this.about(this.pivot, new Matrix4().makeRotationX(y * LEVER.fore).multiply(M.makeRotationZ(-x * LEVER.side))),
    );
    this.leverCar
      .makeTranslation(this.x0, 0, 0)
      .multiply(this.lever)
      .multiply(M.makeTranslation(-this.x0, 0, 0));
  }
  knobMat(K) {
    a1.copy(this.knob).sub(this.pivot).normalize();
    X.set(1, 0, 0);
    Z.crossVectors(X, a1);
    K.makeBasis(X, a1, Z).setPosition(this.knob);
    return K.premultiply(this.lever);
  }
  barMat(k, B) {
    return B.copy(this.about(this.brake, new Matrix4().makeRotationX(k * LEVER.pull)));
  }
  /** Кисть вдоль y, тыльной стороной к z, точка ладони g — в точке at */
  aim(y, z, at, g) {
    Y.copy(y).normalize();
    Z.copy(z).addScaledVector(Y, -z.dot(Y)).normalize();
    X.crossVectors(Y, Z);
    P.copy(at).addScaledVector(X, -g[0]).addScaledVector(Y, -g[1]).addScaledVector(Z, -g[2]);
    return new Matrix4().makeBasis(X, Y, Z).setPosition(P);
  }

  /** o: wheel — угол руля вправо, hand — 0 на руле, 1 на рычаге, lever — рычаг в кулисе, hb — ручник, push — кнопка запуска, head, wreck, bag, jolt */
  step(dt, o) {
    this.t += dt;
    const dw = o.wheel - this.wheel;
    this.wheel = o.wheel;
    const rate = dt > 0 ? dw / dt : 0;
    this.setLever(o.lever[0], o.lever[1]);
    this.calm = Math.abs(rate) < 0.6 && Math.abs(o.wheel) < 0.5 ? this.calm + dt : 0;
    const h = o.head.p;
    this.lean.set(h[0] * 0.62, h[1] * 0.5, h[2] * 0.62);
    this.walls.set(o.bag ?? -1, this.lean);
    const free = o.hand < 0.02 && !o.wreck,
      k = this.hb;
    this.hb = clamp(k + (dt / 0.17) * (o.hb > 0.3 && free ? 1 : -1), 0, 1);
    this.bar = smooth(0.55, 1, this.hb) * clamp(o.hb || 0, 0, 1);
    {
      const g = 9.81 * dt,
        f = this.fling;
      f.x += o.jolt.x;
      f.y += o.jolt.y + g;
      f.z += o.jolt.z;
      f.multiplyScalar(Math.exp(-11 * dt));
    }
    this.arms.forEach((a, i) => {
      S.set(SHOULDER[0] + this.lean.x * a.side, SHOULDER[1] + this.lean.y, SHOULDER[2] + this.lean.z);
      if (o.wreck) {
        if (!a.loose.on)
          a.loose.let(
            a1.set(this.fling.x * a.side, this.fling.y, this.fling.z),
            noise1(this.t * 7.3, 90 + i) * 0.5 + 0.5,
          );
        a.loose.step(dt, S, a2.set(o.jolt.x * a.side, o.jolt.y, o.jolt.z));
      } else {
        this.hold(a, dt, o, rate);
        a.H.compose(a.pos, a.quat, one);
        a.rig.angle.set(a.ang);
        a.rig.solve(S, a.H, dt);
      }
      a.rig.pack();
      this.capsules(a, i * 2);
    });
  }
  /** Рука держит обод, перехватывает его или занята рычагом */
  hold(a, dt, o, rate) {
    const w = o.wheel * a.side,
      other = this.arms[a.side > 0 ? 1 : 0],
      reach = a.side > 0 ? ease(sat(o.hand)) : 0,
      pull = a.side > 0 ? ease(this.hb) : 0,
      push = a.side > 0 ? sat(o.push || 0) : 0,
      busy = Math.max(reach, pull, push);
    let th = a.th + w;
    if (busy > 0.02) {
      a.away = true;
      a.fly = 1;
    } else if (a.away) {
      a.away = false;
      a.th = clamp(th, HOME - 0.25, HOME + 0.25) - w;
      th = a.th + w;
    }
    if (a.away) {
      th = damp(a.last, HOME, 10, dt);
      a.th = th - w;
    } else if (a.fly >= 1) {
      // перехват: рука вышла из удобной зоны, а вторая держит руль
      const free = other.fly >= 1 && !other.away,
        out = (th > HIGH && rate * a.side > 0) || (th < LOW && rate * a.side < 0),
        home = this.calm > 0.35 && Math.abs(th - HOME) > 0.4;
      if (free && (out || home)) {
        a.fly = 0;
        a.t = home ? 0.34 : clamp(2.2 / Math.max(6, Math.abs(rate)), 0.15, 0.26);
        a.to = home ? HOME : th > HOME ? 12 * RAD : 122 * RAD;
        a.from = { pos: a.pos.clone(), quat: a.quat.clone() };
      } else if (th > HIGH + 0.7 || th < LOW - 0.7) {
        th = clamp(th, LOW - 0.7, HIGH + 0.7);
        a.th = th - w;
      } // обод проскальзывает в ладони
    }
    let grip = 1;
    if (a.fly < 1) {
      a.fly = Math.min(1, a.fly + dt / a.t);
      const k = ease(a.fly);
      this.onRim(a.to, a.pos, a.quat);
      a.pos.lerp(a.from.pos, 1 - k);
      a.quat.slerpQuaternions(a.from.quat, Q.copy(a.quat), k);
      const b = Math.sin(Math.PI * k);
      a.pos.addScaledVector(this.A, 0.045 * b).addScaledVector(this.radial(lerp(HOME, a.to, k), a1), 0.02 * b);
      grip = 1 - Math.sin(Math.PI * a.fly) ** 0.7;
      if (a.fly >= 1) a.th = a.to - w;
      th = a.to;
    } else this.onRim(th, a.pos, a.quat);
    a.last = th;
    const N = a.ang;
    for (let i = 10; i < 44; i++) N[i] = lerp(OPEN[i], this.rimAng[i], grip);
    if (reach > 0) this.go(a, reach, this.knobMat(M).multiply(this.knobRel), this.knobAng);
    if (push > 0) this.go(a, push, this.press, this.pushAng);
    if (pull > 0) this.go(a, pull, this.barMat(this.bar, new Matrix4()).multiply(this.barRel), this.barAng);
    for (let b = TH; b < 22; b++)
      N[b * 2] += 1.3 * noise1(this.t * 0.7 + b * 3.1, 61 + a.side) * (1 - 0.6 * Math.abs(busy - 0.5)); // живые пальцы не застывают
  }
  /** Рука в полёте от руля к предмету: пальцы раскрылись, дуга сверху, у цели сжались */
  go(a, k, T, ang) {
    a1.setFromMatrixPosition(T);
    Qb.setFromRotationMatrix(T);
    const b = Math.sin(Math.PI * k),
      w = 4 * k * (1 - k);
    a.pos
      .lerp(a1, k)
      .addScaledVector(this.A, 0.03 * b)
      .addScaledVector(UP, 0.05 * w * k);
    a.quat.slerp(Qb, smooth(0, 1, k));
    const c = 1 - Math.pow(b, 0.8) * 0.95;
    for (let i = 10; i < 44; i++) a.ang[i] = lerp(OPEN[i], k < 0.5 ? a.ang[i] : ang[i], c);
  }
  /** Капсулы кисти и предплечья: по ним салон считает тень от рук */
  capsules(a, i) {
    const w = a.rig.world,
      car = (v, o, r) => o.set(this.x0 + a.side * v.x, v.y, v.z, r);
    a1.setFromMatrixPosition(w[IX]);
    car(a1.lerp(a2.setFromMatrixPosition(w[HAND]), 0.15), this.capA[i], 0.031);
    a1.setFromMatrixPosition(w[LT]);
    car(a1.lerp(a2, 0.15), this.capB[i], 0.8);
    car(a2, this.capA[i + 1], 0.04);
    a1.copy(a.rig.elbow);
    car(a1, this.capB[i + 1], 0.8);
  }
}
function thumb([a, b, c, d]) {
  const o = Float32Array.from(OPEN);
  o[TH * 2] = a;
  o[TH * 2 + 1] = b;
  o[TH * 2 + 2] = c;
  o[TH * 2 + 4] = d;
  return o;
}
