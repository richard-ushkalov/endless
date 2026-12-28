// Салон как комната: короткое эхо от стёкол, крыши, пола и сидений. Коробка 1,42 × 1,12 × 2,3 м, микрофон на груди водителя.
// Каждая стенка работает зеркалом, поэтому источник окружён своими отражениями: ближние дают окраску тесного
// помещения, дальние складываются в гул на 75, 120 и 150 Гц, который и есть «звук изнутри машины».
import { hash } from '../rng.js';

const BOX = [1.42, 1.12, 2.3],
  LOW = [-0.71, 0, -1], // левый нижний передний угол, начало координат посередине пола
  EARS = [-0.45, -0.29], // x левого и правого микрофона
  MIC = [0.72, 0.05],
  SPEED = 343,
  SEC = 0.1, // дольше в машине с обивкой ничего не звенит
  BACK = 0.8, // сколько отдаёт стенка
  SOFT = 2300, // выше обивка глотает, Гц
  LEAK = 70, // ниже салон уже не держит давление, Гц
  MOST = 15; // после стольких отражений уже не слышно

/** Откуда приходит звук */
export const SPOT = {
  nose: [-0.1, 0.35, -0.95], // щит моторного отсека
  tail: [0.25, 0.08, 1.2], // пол над глушителем
  left: [-0.69, 0.75, -0.35], // стекло и стойка
  right: [0.69, 0.75, -0.35],
};

/** Ответ салона на щелчок в точке from у микрофона с этим x */
function answer(sr, from, ear) {
  const n = Math.ceil(SEC * sr),
    far = SEC * SPEED,
    layers = Array.from({ length: MOST + 1 }, () => new Float32Array(n)),
    to = [ear, ...MIC],
    /** Мнимые источники вдоль одной оси: [расстояние, сколько отражений] */
    line = a => {
      const out = [],
        L = BOX[a],
        p = from[a] - LOW[a],
        q = to[a] - LOW[a];
      for (let i = -MOST; i <= MOST; i++) {
        const d = 2 * i * L;
        out.push([d + p - q, Math.abs(2 * i)], [d - p - q, Math.abs(2 * i - 1)]);
      }
      return out.filter(([d, k]) => k <= MOST && Math.abs(d) < far);
    },
    [X, Y, Z] = [0, 1, 2].map(line);
  let id = 0;
  for (const [x, kx] of X)
    for (const [y, ky] of Y) {
      if (kx + ky > MOST) continue;
      for (const [z, kz] of Z) {
        const k = kx + ky + kz;
        if (k > MOST) continue;
        // сиденья и торпедо не ровные стены: дальние отражения чуть сбиты
        const d = Math.hypot(x, y, z) * (1 + 0.05 * (hash(5, id++, k) - 0.5) * Math.min(1, k / 2)),
          at = (d / SPEED) * sr,
          i = at | 0,
          f = at - i,
          g = 1 / Math.max(0.3, d);
        if (i + 1 >= n) continue;
        layers[k][i] += g * (1 - f);
        layers[k][i + 1] += g * f;
      }
    }
  // каждое отражение тише и глуше прошлого: складываем с конца, пропуская сумму через стенку
  const pole = 1 - Math.exp((-2 * Math.PI * SOFT) / sr),
    sum = layers[MOST];
  for (let k = MOST - 1; k >= 0; k--) {
    let y = 0;
    const own = layers[k];
    for (let i = 0; i < n; i++) {
      y += (sum[i] - y) * pole;
      sum[i] = BACK * y + own[i];
    }
  }
  // коробка не герметична: самый низ уходит через щели и мягкие уплотнители
  const slow = 1 - Math.exp((-2 * Math.PI * LEAK) / sr),
    tail = 0.7 * n;
  let low = 0;
  for (let i = 0; i < n; i++) {
    low += (sum[i] - low) * slow;
    sum[i] = (sum[i] - low) * (i < tail ? 1 : 1 - (i - tail) / (n - tail));
  }
  return sum;
}

/** Во сколько раз этот ответ усиливает обычный шум машины: у него почти вся сила ниже EVEN герц */
const EVEN = 350;
function gain(h, sr) {
  const a = 1 - Math.exp((-2 * Math.PI * EVEN) / sr);
  let y = 0,
    sum = 0;
  for (const v of h) {
    y += (v - y) * a;
    sum += y * y;
  }
  return (sum * (2 - a)) / a;
}

/** Ответ для пары ушей на каждый источник; громкость шума он не меняет, только окраску */
export function room(ctx, ...spots) {
  const sr = ctx.sampleRate,
    all = spots.flatMap(s => EARS.map(e => answer(sr, s, e))),
    out = ctx.createBuffer(all.length, all[0].length, sr),
    k = 1 / Math.sqrt(all.reduce((a, h) => a + gain(h, sr), 0) / EARS.length);
  all.forEach((h, i) => {
    const d = out.getChannelData(i);
    for (let j = 0; j < h.length; j++) d[j] = h[j] * k;
  });
  const c = ctx.createConvolver();
  c.normalize = false;
  c.buffer = out;
  return c;
}
