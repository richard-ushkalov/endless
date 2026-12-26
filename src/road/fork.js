// Развилка: справа открываются два лишних ряда, расходятся с главными и ныряют в трубу под холмом. В трубе не видно
// ничего, кроме неё самой, поэтому там одна дорога незаметно меняется на другую: её строит Track.twin(), а меняет
// их местами game/forks.js.
import { smooth } from '../rng.js';

export const FORK = {
  nose: 560, // от начала участка до «носа», где дороги расходятся
  tube: 300, // длина трубы
  len: 960,
  ramp: 480, // съезд: труба и прямая за ней
  slots: 3, // на столько рядов номера на съезде меньше
  off: 10.8, // и на столько метров его ось правее
  gap: 9, // середина острова между дорогами
  half: 4.7, // от середины трубы до её стены
  roof: 5.7,
  axis: 14.4, // середина трубы от оси главной дороги и от оси съезда
  own: 3.6,
};
const OPEN = [
  // лишний ряд: с какого метра до «носа» и до какого он открывается
  [4, 460, 395],
  [5, 395, 340],
  [6, 340, 290],
];
export const GORE = 100; // за столько метров до носа средний лишний ряд становится островом

/** Поперечник у развилки. d — метры от носа, вперёд — плюс. Возвращает правый край рядов и маску лишних рядов */
export function widen(d) {
  let mask = 0,
    edge = 4;
  for (const [i, a, b] of OPEN) {
    edge += smooth(-a, -b, d);
    if (d > -b) mask |= 1 << i;
  }
  if (d > -GORE) mask &= ~(1 << 4);
  return d < FORK.tube ? { mask, edge } : { mask: 0, edge: 4 };
}
/** Правый ряд фонарей отходит вместе с дорогой и кончается у трубы: на сколько метров он сдвинут или null */
export const lampShift = d => (d < -10 ? FORK.off * smooth(-460, -290, d) : d > FORK.tube + 6 ? 0 : null);
/** То же для шейдеров: x — где поперёк дороги светильник ряда f, стоящий на z, y — есть ли он там */
export const LAMPX = /* glsl */ `
uniform vec4 uFork; // развилка: метры до «носа», есть ли она рядом, на сколько левее ось главной дороги
uniform vec2 uDeck; // мост: где начинается и кончается, м от машины. Правых фонарей на нём нет
vec2 lampX(int f,float z){
  float x=f==0?-5.5:f==1?8.7:-12.3;
  if(uFork.y<.5)return vec2(x,f==1&&-z>uDeck.x&&-z<uDeck.y?0.:1.);
  float d=-z-uFork.x;
  x-=d<0.?uFork.z:0.;
  if(f!=1)return vec2(x,1.);
  return vec2(x+(d<0.?${FORK.off.toFixed(1)}*smoothstep(-460.,-290.,d):0.),d<-10.||d>${(FORK.tube + 6).toFixed(1)}?1.:0.);
}
`;
/** Она же на CPU: F — значение uFork, D — uDeck, d — метры от машины, f — 0 или 1. null — светильника там нет */
export function lampAt(f, d, F, D) {
  const x = f ? 8.7 : -5.5;
  if (F.y < 0.5) return f && d > D.x && d < D.y ? null : x;
  const q = d - F.x,
    m = f ? lampShift(q) : 0;
  return m === null ? null : x + m - (q < 0 ? F.z : 0);
}
/** Холм над трубой, доля высоты */
export const mound = d => smooth(2, 26, d) * (1 - smooth(FORK.tube - 8, FORK.tube - 1, d));
/** После трубы холм сходит на нет: главная дорога едет вдоль его склона */
export const tail = d => (d < FORK.tube ? 0 : 1 - smooth(FORK.tube + 4, FORK.tube + 96, d));
