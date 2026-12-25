// Хват. Пальцы не нарисованы заранее: каждый сгибается, пока не коснётся предмета, поэтому одна и та же
// рука сама ложится и на обод, и на рычаг. Предмет задан функцией расстояния до его поверхности.
import { Vector3 } from 'three';
import { FINGERS, HAND, IX, LIMIT, LT, LTM, MD, RG, RGM, TH } from './rig.js';

const p = new Vector3(),
  q = new Vector3();
/** Раскрытая ладонь на полпути к предмету */
export const OPEN = pose({
  [TH]: [6, 14],
  [TH + 1]: [8, 0],
  [TH + 2]: [14, 0],
  [IX]: [16, 4],
  [IX + 1]: [26, 0],
  [IX + 2]: [14, 0],
  [MD]: [18, 0],
  [MD + 1]: [28, 0],
  [MD + 2]: [15, 0],
  [RG]: [20, -3],
  [RG + 1]: [30, 0],
  [RG + 2]: [15, 0],
  [LT]: [20, -7],
  [LT + 1]: [30, 0],
  [LT + 2]: [15, 0],
  [RGM]: [2, 0],
  [LTM]: [4, 0],
});
/** Безвольная кисть: пальцы сами чуть подогнуты */
export const LIMP = pose({
  [TH]: [12, 6],
  [TH + 1]: [14, 0],
  [TH + 2]: [22, 0],
  [IX]: [26, 2],
  [IX + 1]: [34, 0],
  [IX + 2]: [18, 0],
  [MD]: [32, 0],
  [MD + 1]: [40, 0],
  [MD + 2]: [20, 0],
  [RG]: [36, -1],
  [RG + 1]: [44, 0],
  [RG + 2]: [22, 0],
  [LT]: [38, -4],
  [LT + 1]: [44, 0],
  [LT + 2]: [22, 0],
  [RGM]: [4, 0],
  [LTM]: [8, 0],
});
export function pose(o) {
  const a = new Float32Array(44);
  for (const b in o) {
    a[b * 2] = o[b][0];
    a[b * 2 + 1] = o[b][1];
  }
  return a;
}

/** Касается ли фаланга b предмета: три точки со стороны ладони */
function hits(rig, b, sdf, soft) {
  const [ln, r] = rig.meta.link[b],
    e = rig.world[b];
  for (const k of [0.28, 0.62, 0.98]) {
    p.set(0, ln * k, 0).applyMatrix4(e);
    if (sdf(p) < r * (k > 0.9 ? 0.92 : 1) - soft) return true;
  }
  return false;
}

/** Прижать ладонь: сдвигает кисть H вдоль dir, пока ладонь не ляжет на предмет */
export function press(rig, H, dir, sdf, soft = 0.0045, max = 0.05) {
  const P = rig.meta.palm,
    gap = () => {
      let g = 9;
      for (const c of P) {
        p.set(...c).applyMatrix4(H);
        g = Math.min(g, sdf(p));
      }
      return g;
    };
  for (let i = 0; i < 24; i++) {
    const g = gap() + soft;
    if (Math.abs(g) < 2e-4) break;
    const k = Math.max(-max, Math.min(max, g * 0.8));
    H.elements[12] += dir.x * k;
    H.elements[13] += dir.y * k;
    H.elements[14] += dir.z * k;
  }
  return H;
}

/** Сжать пальцы вокруг предмета. from — с какой позы начинать, dev — разведение пальцев */
export function close(rig, H, sdf, { from = OPEN, stop = {}, soft = 0.0012, rate = [1, 1.35, 0.75] } = {}) {
  rig.world[HAND].copy(H);
  rig.angle.set(from);
  rig.angle[RGM * 2] = 6;
  rig.angle[LTM * 2] = 11;
  rig.fingers(H);
  for (const F of FINGERS) {
    const lock = [false, false, false],
      A = rig.angle;
    for (let it = 0; it < 150 && lock.includes(false); it++)
      for (let j = 0; j < 3; j++) {
        if (lock[j]) continue;
        const b = F[j],
          was = A[b * 2],
          top = stop[b] ?? LIMIT(b)[1];
        A[b * 2] = was + 1.2 * rate[j];
        if (A[b * 2] > top) {
          A[b * 2] = top;
          lock[j] = true;
          continue;
        }
        rig.fingers(H, F);
        for (let i = j; i < 3; i++)
          if (hits(rig, F[i], sdf, soft)) {
            A[b * 2] = was;
            lock[j] = true;
            if (i > j) lock[j] = true;
            break;
          }
        if (lock[j]) rig.fingers(H, F);
      }
  }
  return Float32Array.from(rig.angle);
}

/** Обод: тор вокруг оси руля с утолщениями под большие пальцы и спицами. Система: x вправо, y вверх по рулю, z к водителю, ноль в ступице */
export function rimSdf(R, toWheel) {
  return v => {
    q.copy(v).applyMatrix4(toWheel);
    const a = (Math.atan2(q.y, q.x) / Math.PI) * 180,
      bump = 1 + 0.14 * (Math.exp(-(((a - 38) / 11) ** 2)) + Math.exp(-(((a - 142) / 11) ** 2))),
      r = Math.hypot(q.x, q.y) - R;
    const rim = Math.hypot(r / 1.11, q.z) - 0.0148 * bump;
    const sx = Math.max(Math.abs(Math.abs(q.x) - 0.115) - 0.06, 0),
      spoke =
        Math.hypot(sx, Math.max(Math.abs(q.y - 0.012) - 0.014, 0), Math.max(Math.abs(q.z + 0.009) - 0.003, 0)) - 0.003;
    return Math.min(rim, spoke);
  };
}
/** Набалдашник рычага: приплюснутый шар на штоке. Ноль в его середине, y — вверх по штоку */
export function knobSdf(toKnob) {
  return v => {
    q.copy(v).applyMatrix4(toKnob);
    const s = Math.hypot(q.x, q.z),
      ball = (Math.hypot(s, (q.y - 0.003) * 1.12) - 0.0245) * 0.95,
      rod = Math.max(s - 0.006, q.y);
    return Math.min(ball, rod);
  };
}
/** Ручка ручника: стержень с утолщением под ладонь */
export function barSdf(at, dir) {
  return v => {
    q.copy(v).sub(at);
    const t = Math.max(0.02, Math.min(0.195, q.dot(dir)));
    return q.addScaledVector(dir, -t).length() - 0.0148;
  };
}
