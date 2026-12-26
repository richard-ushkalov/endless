// Какие фонари сейчас светят в окна машины. Считаем раз в кадр здесь: шейдеру достаются только нужные.
import { Vector3, Vector4 } from 'three';
import { lampOn } from '../draw/lamps.js';
import { lampAt } from '../road/fork.js';
import { LAMP_P } from '../road/plan.js';

export const MAX = 6;
// места, куда должен попасть свет, чтобы лампа считалась полезной: торпедо, руль, двери, колени, сиденья, потолок
const SPOTS = [
  [-0.6, 0.88, -0.74],
  [0, 0.9, -0.74],
  [0.6, 0.88, -0.74],
  [0, 0.88, -0.55],
  [-0.37, 0.88, -0.3],
  [-0.72, 0.86, -0.1],
  [0.72, 0.86, -0.1],
  [-0.72, 0.6, 0.4],
  [0.72, 0.6, 0.4],
  [-0.38, 0.55, -0.05],
  [0, 0.62, -0.45],
  [0.35, 0.6, 0.3],
  [0, 0.7, 1.05],
  [-0.37, 1.2, 0.3],
];
const p = new Vector3(),
  l = new Vector3();
const ss = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Проходит ли луч из точки q в сторону d через лобовое или боковое стекло. Края размыты сильнее, чем в шейдере */
function through(q, d) {
  const dn = 0.899 * d.y - 0.438 * d.z;
  if (dn > 0.02) {
    const t = (0.899 * (0.925 - q[1]) - 0.438 * (-0.955 - q[2])) / dn;
    if (t > 0) {
      const v = (0.438 * (q[1] + d.y * t - 0.925) + 0.899 * (q[2] + d.z * t + 0.955)) / 0.88,
        f = 0.05 + t * 0.07;
      if (v > -f && v < 1 + f && Math.abs(q[0] + d.x * t) < 0.7 - 0.15 * v + f) return true;
    }
  }
  if (Math.abs(d.x) > 0.05) {
    const t = (Math.sign(d.x) * 0.775 - q[0]) / d.x;
    if (t > 0) {
      const v = (q[1] + d.y * t - 0.9) / 0.36,
        z = q[2] + d.z * t,
        f = 0.05 + t * 0.07,
        k = Math.min(1, Math.max(0, v));
      if (v > -f && v < 1 + f && z > -0.76 + 0.56 * k - f && z < 1.08 - 0.28 * k + f) return true;
    }
  }
  return false;
}
/** Тень путепровода на машине: 0 — фонарь lz закрыт плитой */
function bridge(over, z, lz) {
  if (over.y < 0.5) return 1;
  const i = 1 / 9.4,
    a = z + (lz - z) * 5.3 * i - over.x,
    b = z + (lz - z) * 7.5 * i - over.x;
  return ss(-0.18, 0.3, Math.max(Math.min(a, b) - 5.5, -Math.max(a, b) - 5.5));
}
/** out — массив Vector4: место лампы в осях машины и яркость. Возвращает, сколько их */
export function lampsInside(carInv, s, over, fork, deck, out) {
  let n = 0;
  for (let f = 0; f < 2; f++)
    for (let j = 0; j < 3; j++) {
      const k = Math.floor(s / LAMP_P - f * 0.5 + 0.35) + j,
        lz = s - (k + f * 0.5) * LAMP_P,
        x = lampAt(f, -lz, fork, deck),
        on = lampOn(k, f) * bridge(over, 0, lz);
      if (on < 0.01 || x === null) continue;
      p.set(x, 10.4, lz).applyMatrix4(carInv);
      if (SPOTS.some(q => through(q, l.set(p.x - q[0], p.y - q[1], p.z - q[2]).normalize())))
        out[n++].set(p.x, p.y, p.z, on);
    }
  // дальняя лампа рядом с ближней ничего не добавляет, а считается столько же: слабых гасим плавно
  let top = 0,
    m = 0;
  for (let i = 0; i < n; i++) top = Math.max(top, reach(out[i]));
  for (let i = 0; i < n; i++) {
    const w = out[i].w * ss(0.025, 0.07, reach(out[i]) / top);
    if (w > 0) out[m++].copy(out[i]).setW(w);
  }
  return m;
}
/** Сколько света лампы доходит до торпедо */
function reach(q) {
  const y = q.y - 0.9,
    r2 = q.x * q.x + y * y + (q.z + 0.6) ** 2,
    dn = Math.max(0, y) / Math.sqrt(r2);
  return (q.w * dn * (1.55 - 1.1 * dn)) / r2;
}
export const slots = () => Array.from({ length: MAX }, () => new Vector4());
