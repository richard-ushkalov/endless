// Развилка: справа открываются два лишних ряда, между ними и главными вырастает полосатый клин, и за его «носом» дороги
// расходятся. Каждая дальше живёт сама: свой изгиб, свой уклон, свои отбойники. Земля между ними поделена пополам. Ту, на
// которой игрока нет, рисует road/side.js, а меняет их местами game/forks.js, ещё до «носа», где асфальт у них общий.
import { hash, smooth } from '../rng.js';

export const FORK = {
  nose: 560, // от начала участка до «носа», где дороги расходятся
  len: 960,
  ramp: 480, // съезд: отсюда до своего нового места
  slots: 3, // на столько рядов номера на съезде меньше
  off: 10.8, // и на столько метров его ось правее
  gap: 9, // середина клина между дорогами
  fan: 400, // столько метров за «носом» дороги считаются с соседкой: дальше между ними лес
};
const OPEN = [
  // лишний ряд: с какого метра до «носа» и до какого он открывается
  [4, 460, 395],
  [5, 395, 340],
  [6, 340, 290],
];
export const GORE = 100; // за столько метров до носа средний лишний ряд становится клином

/** Поперечник до «носа». d — метры от него, вперёд — плюс. Возвращает правый край рядов и маску лишних рядов */
export function widen(d) {
  if (d >= 0) return { mask: 0, edge: 4 };
  let mask = 0,
    edge = 4;
  for (const [i, a, b] of OPEN) {
    edge += smooth(-a, -b, d);
    if (d > -b) mask |= 1 << i;
  }
  if (d > -GORE) mask &= ~(1 << 4);
  return { mask, edge };
}
/** Насколько тесно у клина, 0…1: обочины там уже обычных — и перед «носом», и за ним, пока дороги не разошлись */
export const tight = d => (d < 0 ? smooth(-70, -6, d) : 1 - smooth(34, 120, d));

/**
 * Как расходятся дороги у этой развилки. Общий изгиб q.k и уклон q.g делятся поровну: одна забирает влево, другая вправо,
 * одна вверх, другая вниз. Кто сколько — решает номер трассы, поэтому двух одинаковых развилок подряд не бывает
 */
export function part(seed) {
  const h = i => hash(seed, 8100, i),
    turn = 0.0019 + 0.0006 * h(0), // 1/м: насколько круче обычного дороги расходятся вместе
    own = 0.3 + 0.4 * h(1), // какую долю этого поворота берёт съезд
    kind = h(2), // съезд вниз, съезд вверх или обе ровно
    rise = kind < 0.42 ? -1 : kind < 0.84 ? 1 : 0,
    lift = rise * (0.042 + 0.014 * h(3)),
    share = 0.45 + 0.45 * h(4),
    bow = d => smooth(0, 74, d) * (1 - smooth(270, 380, d)),
    ramp = d => smooth(44, 130, d) * (1 - smooth(230, 350, d));
  return {
    main: { k: d => -turn * (1 - own) * bow(d), g: d => -lift * (1 - share) * ramp(d) },
    side: { k: d => turn * own * bow(d), g: d => lift * share * ramp(d) },
    rise,
    turn,
  };
}

const STEP = 4; // м между точками веера
/** Оси обеих дорог за «носом»: x вправо, z назад, y вверх от него; nx, nz — вправо от дороги. Точки через STEP метров */
function fan(q) {
  if (q.fan) return q.fan;
  const line = (o, x0) => {
    const n = FORK.fan / STEP + 1,
      a = { x: [], y: [], z: [], nx: [], nz: [] };
    let h = 0,
      x = x0,
      y = 0,
      z = 0;
    for (let i = 0; i < n; i++) {
      a.x.push(x);
      a.y.push(y);
      a.z.push(z);
      a.nx.push(Math.cos(h));
      a.nz.push(Math.sin(h));
      for (let j = 0; j < STEP; j++) {
        const s = q.nose + i * STEP + j + 0.5,
          k = o.k(s);
        x += Math.sin(h + k / 2);
        z -= Math.cos(h + k / 2);
        y += o.g(s);
        h += k;
      }
    }
    return a;
  };
  return (q.fan = { main: line(q, 0), side: line(q.side, FORK.off) });
}
/** Край полотна, обращённый к соседке, от своей оси: у главной он справа, у съезда — слева */
export const inner = (side, d) => (side ? -1.25 : 8.45 + 1.75 * (1 - tight(d)));
/**
 * Земля между дорогами: в скольких метрах от своей оси срединная линия и на сколько она выше или ниже полотна.
 * side — считаем для съезда, d — метры от «носа»
 */
export function between(q, side, d) {
  const F = fan(q),
    A = side ? F.side : F.main,
    B = side ? F.main : F.side,
    n = A.x.length,
    t = Math.min(Math.max(d / STEP, 0), n - 1.001),
    i = Math.floor(t),
    at = (o, k) => o[k][i] + (o[k][i + 1] - o[k][i]) * (t - i),
    way = side ? -1 : 1,
    nx = at(A, 'nx') * way,
    nz = at(A, 'nz') * way,
    e = Math.abs(inner(side, d)),
    x = at(A, 'x') + nx * e,
    y = at(A, 'y'),
    z = at(A, 'z') + nz * e;
  let c = 1e3,
    up = 0;
  for (let j = 0; j < n; j++) {
    const o = inner(!side, j * STEP),
      dx = B.x[j] + B.nx[j] * o - x,
      dz = B.z[j] + B.nz[j] * o - z,
      a = dx * nx + dz * nz;
    if (a < 0.02) continue;
    const r = (dx * dx + dz * dz) / (2 * a);
    if (r < c) {
      c = r;
      up = (B.y[j] - y) / 2;
    }
  }
  return { x: e + c, up };
}

/** Правый ряд фонарей у главной дороги: на сколько метров он сдвинут или null — столба тут нет. У «носа» ему негде встать */
export const BARE = 90;
export const lampShift = d => (d < 0 ? FORK.off * smooth(-460, -290, d) : d > BARE ? 0 : null);
/** На сколько метров разошлись оси к метру d за «носом» сверх FORK.off. Верно, пока дороги рядом; turn — общий изгиб */
export const apart = (turn, d) => {
  const t = Math.min(Math.max(d, 0), 74) / 74,
    e = Math.max(d - 74, 0);
  return turn * (t ** 4 * (1369 - 547.6 * t) + e * (37 + 0.5 * e));
};
/** То же для шейдеров: x — где поперёк дороги светильник ряда f, стоящий на z, y — светит ли он там */
export const LAMPX = /* glsl */ `
uniform vec4 uFork; // развилка: метры до «носа», есть ли она рядом, на сколько левее ось главной дороги; w — изгиб
uniform vec2 uDeck; // мост: где начинается и кончается, м от машины. Правых фонарей на нём нет
float apart(float d){
  float t=clamp(d,0.,74.)/74.,e=max(d-74.,0.);
  return uFork.w*(t*t*t*t*(1369.-547.6*t)+e*(37.+.5*e));
}
vec2 lampX(int f,float z){
  float x=f==0?-5.5:f==1?8.7:-12.3;
  if(uFork.y<.5)return vec2(x,f==1&&-z>uDeck.x&&-z<uDeck.y?0.:1.);
  float d=-z-uFork.x,off=${FORK.off.toFixed(1)};
  if(uFork.z>.5){
    // мы на съезде: до «носа» ось своя, за ним рядом ещё светит середина главной дороги, дальше — один правый ряд
    if(d<0.)return vec2(x-off+(f==1?off*smoothstep(-460.,-290.,d):0.),1.);
    if(f==1||d>${FORK.ramp.toFixed(1)})return vec2(x,1.);
    return vec2(x-off-apart(d),d<${BARE.toFixed(1)}?1.:0.);
  }
  if(f!=1)return vec2(x,1.);
  // у «носа» своего столба справа нет, зато рядом стоят столбы съезда
  return vec2(d<-10.?x+off*smoothstep(-460.,-290.,d):d>${BARE.toFixed(1)}?x:x+off+apart(d),1.);
}
`;
/** Она же на CPU: F — значение uFork, D — uDeck, d — метры от машины, f — 0 или 1. null — светильника там нет */
export function lampAt(f, d, F, D) {
  const x = f ? 8.7 : -5.5;
  if (F.y < 0.5) return f && d > D.x && d < D.y ? null : x;
  const q = d - F.x,
    out = FORK.off * smooth(-460, -290, q),
    side = FORK.off + apart(F.w, q);
  if (F.z > 0.5) {
    if (q < 0) return x - FORK.off + (f ? out : 0);
    return f || q > FORK.ramp ? x : q < BARE ? x - side : null;
  }
  return !f || q > BARE ? x : q < -10 ? x + out : x + side;
}
