// Полотно дороги: высота асфальта под колесом, в метрах. Одна функция и для своей машины, и для потока,
// поэтому на одной и той же кочке вздрагивают все. Спектр неровностей — дорога класса B по ISO 8608.
// За краем асфальта начинается земля: канава, откос, мягкая подстилка.
import { hash, lerp, sat, smooth } from '../rng.js';
import { KIND } from '../road/plan.js';
import { roughness, Wear } from './wear.js';

/** Неровности подстилки: высота, м; длина волны поперёк и вдоль дороги, м; зерно. Те же числа у кисти полотна */
export const WAVES = [
  [0.0095, 9, 31, 1],
  [0.006, 3.2, 11.5, 2],
  [0.0036, 1.5, 4.3, 3],
  [0.0018, 0.8, 1.7, 4],
];

/** Сырая лесная земля: во сколько раз хуже сухого асфальта держит шину и какую долю веса тратит на качение */
const SOIL = { grip: 0.46, soft: 0.09 };

const at = { x: 0, z: 0 };

/** Гладкий двумерный шум, −1…1 */
function noise2(x, y, seed) {
  const i = Math.floor(x),
    j = Math.floor(y),
    u = x - i,
    v = y - j;
  const a = u * u * u * (u * (u * 6 - 15) + 10),
    b = v * v * v * (v * (v * 6 - 15) + 10);
  const h00 = hash(i, j, seed),
    h10 = hash(i + 1, j, seed),
    h01 = hash(i, j + 1, seed),
    h11 = hash(i + 1, j + 1, seed);
  return (h00 + (h10 - h00) * a + (h01 - h00 + (h11 - h01 - h10 + h00) * a) * b) * 2 - 1;
}

export class Surface {
  /** @param road дорога: ряды, стены, покрытие, туннели (road/road.js) */
  constructor(road) {
    this.road = road;
    this.wear = new Wear(road); // колеи, ямы, заплатки, трещины
  }
  // ---------- поперёк дороги
  /** Стены у точки x: за развилкой дорог две, и у каждой они свои */
  left(s, x) {
    return this.road.wallL(s, x);
  }
  right(s, x) {
    return this.road.wallR(s, x);
  }
  /** Мимо дороги дальше не проехать: метр, на котором встаёт холм туннеля, или null */
  brow(s, x, way) {
    return this.road.brow(s, x, way);
  }
  /** Столбы и стволы вокруг точки, не дальше r: { x, s, r, h }. Дорога хранит их клетками по 32 м. Прикрученная мелочь — тоже столб */
  posts(s, r, x = 0) {
    let o = null;
    const near = p => !p.gone && Math.abs(p.s - s) < r && Math.abs(p.x - x) < r;
    for (let k = Math.floor((s - r) / 32); k <= Math.floor((s + r) / 32); k++) {
      for (const p of this.road.posts(k)) if (near(p)) (o ??= []).push(p);
      for (const p of this.road.things(k)) if (p.hold > 200 && near(p)) (o ??= []).push(p); // слабее — отлетит само
    }
    return o;
  }
  /** Сколько метров от полотна до точки, если под ней земля; на дороге — меньше нуля */
  verge(x, s) {
    return this.road.verge(x, s);
  }
  /** Наклон земли в точке: куда смотрит её нормаль, в мировых осях */
  tilt(x, s, n) {
    const T = this.road,
      a = (T.ground(x + 0.35, s) - T.ground(x - 0.35, s)) / 0.7,
      b = T.ground(x, s + 0.5) - T.ground(x, s - 0.5);
    return n.set(-a, 1, b).normalize();
  }
  /** Насколько тротуар или земля выше мостовой. Для мелочи, которой кочки ни к чему */
  base(x, s) {
    const T = this.road,
      k = T.val('KERB', s);
    if (k > 0) return Math.max(T.val('AL', s) - x, x - T.val('AR', s)) > 0 ? k : 0;
    return T.verge(x, s) > 0 ? T.ground(x, s) : 0;
  }
  /** Уклон: больше нуля — в гору */
  slope(s) {
    return this.road.grade(s);
  }
  bend(s) {
    return this.road.curv(s);
  }
  /** Во сколько раз сцепление хуже, чем на обычном асфальте */
  grip(x, s) {
    const T = this.road,
      kind = T.int('KIND', s),
      g = T.val('GRIP', s),
      out = Math.max(T.val('EL', s) - x, x - T.val('ER', s)); // метры за краевой линией
    if (out > 0.5 && T.paved(x, s)) return g * 0.96;
    const land = out > 0.4 ? T.verge(x, s) : -1;
    if (land > 0.2) return lerp(g * 0.72, SOIL.grip, sat((land - 0.2) / 1.2));
    if (kind === KIND.DIRT) return out > 0.5 ? g * 0.8 : g;
    if (kind === KIND.CITY) return out > 2.7 ? g * 0.93 : g;
    return out > 0.55 ? g * 0.72 : g;
  }

  /** Сопротивление качению: асфальт, укатанный грунт, рыхлая земля */
  soft(x, s) {
    const T = this.road,
      out = Math.max(T.val('EL', s) - x, x - T.val('ER', s)),
      land = out > 0.4 ? T.verge(x, s) : -1;
    if (land > 0.2) return lerp(0.022, SOIL.soft, sat((land - 0.2) / 1.2));
    if (T.int('KIND', s) === KIND.DIRT) return 0.024;
    return out > 1 && !T.paved(x, s) ? 0.022 : 0.011;
  }
  /** Сколько ржи стоит перед бампером, 0…1: она тормозит кузов */
  straw(x, s) {
    const T = this.road,
      k = T.rye?.(x > 0 ? 1 : -1, s) ?? 0;
    return k > 0 ? k * sat(T.verge(x, s) / 1.5) : 0;
  }

  /** Высота под колесом: x поперёк дороги, s вдоль. С края полотна колесо съезжает на землю без ступеньки */
  height(x, s) {
    const land = this.road.verge(x, s);
    if (land > 0.5) return this.soil(x, s, land);
    return land > 0 ? lerp(this.paving(x, s), this.soil(x, s, land), land * 2) : this.paving(x, s);
  }
  /** Земля: тот же рельеф, что на картинке, поверх него — кочки и корни */
  soil(x, s, land) {
    const T = this.road;
    let u = x,
      v = s;
    if (T.rye?.(x > 0 ? 1 : -1, s) > 0.5) {
      // пашня одна на все дороги: построили новую — кочки под колёсами остались на своих местах
      T.spot(x, s, at);
      u = at.x;
      v = at.z;
    }
    const rough = 0.04 * noise2(u / 2.3, v / 3.1, 11) + 0.018 * noise2(u / 0.7, v / 0.9, 12);
    return T.ground(x, s) + rough * smooth(0.2, 1.6, land);
  }
  /** Асфальт и обочина */
  paving(x, s) {
    const T = this.road,
      kind = T.int('KIND', s),
      rough = roughness(T, s, kind);
    const X = x + T.xoff; // неровности у обеих ветвей развилки общие
    let h = 0;
    for (const [a, wx, ws, k] of WAVES) h += a * noise2(X / wx, s / ws, k);
    h *= rough;
    h += this.wear.height(x, s) + (T.swell?.(x, s) ?? 0) + (T.paint?.(x, s) ?? 0);
    const kerb = T.val('KERB', s);
    if (kerb > 0) {
      const out = Math.max(T.val('AL', s) - x, x - T.val('AR', s));
      if (out > -0.1) h += kerb * smooth(-0.08, 0.16, out);
      return h;
    }
    if (kind === KIND.DIRT) {
      // между колеями и по краям земля не укатана: дёрн и комья
      const a = Math.abs(x - T.laneX(2, s));
      return h + sat((Math.abs(a - 0.8) - 0.24) / 0.2) * (0.012 + 0.014 * noise2(x / 0.5, s / 0.8, 8));
    }
    // за краевой линией обочина: щебень и волны; у горной дороги — водосточный лоток
    const out = Math.max(T.val('EL', s) - x, x - T.val('ER', s)),
      off = sat((out - 0.5) / 0.5);
    if (off > 0 && T.paved(x, s)) return h;
    if (kind === KIND.OLD) return h - 0.05 * smooth(0.55, 0.75, out) * smooth(1.05, 0.9, out);
    if (off > 0) h += off * (0.011 * noise2(x / 0.6, s / 1.1, 5) + 0.02 * noise2(x / 2, s / 5, 6) - 0.012);
    return h;
  }
}

/** Ровная площадка без стен — для проверок */
export const FLAT = {
  height: () => 0,
  left: () => -1e6,
  right: () => 1e6,
  slope: () => 0,
  base: () => 0,
  bend: () => 0,
  grip: () => 1,
  soft: () => 0.011,
  straw: () => 0,
};
