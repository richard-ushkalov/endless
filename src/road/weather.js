// Погода вдоль дороги: фронты сменяют друг друга каждые полтора километра, в горах ждёт буря, на мосту дует сбоку.
// Зависит только от номера трассы и места: заезд с тем же номером промокнет там же.
import { hash, lerp, noise1, sat, smooth } from '../rng.js';

const FRONT = 1500; // м
/** rain — сила дождя (1 — обычный, 1,75 — ливень), wind — м/с, murk — во сколько раз гуще туман */
const CALM = [
    { rain: 0.85, wind: 5, murk: 1 },
    { rain: 0.38, wind: 3, murk: 1 },
    { rain: 0.18, wind: 1, murk: 2.1 },
  ],
  FIERCE = [
    { rain: 1.75, wind: 8, murk: 1.55 },
    { rain: 1.3, wind: 15, murk: 1.15 },
  ];
const START = { rain: 0.95, wind: 5, murk: 1 };

/** Фронт номер k: тихие и свирепые чередуются, поэтому смена погоды заметна всегда */
function front(seed, k) {
  if (k < 1) return START;
  const list = k % 2 ? FIERCE : CALM;
  return list[(hash(seed, 951, k) * list.length) | 0];
}
/** Одна величина погоды у метра s */
export function sky(seed, s, key) {
  const p = s / FRONT,
    k = Math.floor(p);
  return lerp(front(seed, k)[key], front(seed, k + 1)[key], smooth(0.8, 1, p - k));
}
/** Буря над перевалом: 0 — его обошла, 1 — во всю силу */
export const tempest = q => (q.type === 'touge' ? (hash(q.seed, 952, 0) < 0.68 ? 1 : 0.25) : 0);

export function rainAt(road, s) {
  const hills = road.val('HILLS', s);
  let r = sky(road.seed, s, 'rain') * (0.93 + 0.14 * noise1(s / 210, road.seed + 9));
  if (hills > 0) r = lerp(r, 0.75 + 0.85 * tempest(road.on(s)), hills);
  return r * road.val('WET', s);
}

/**
 * Ветер у метра s в момент t: x — вправо, z — назад по дороге, м/с; gust — порыв 0…1, side — толчок машины
 * вбок, м/с² (v — её скорость). За скалой, в лесу и между домами тише, в туннеле ветра нет.
 */
export function windAt(road, s, t, v, out) {
  const q = road.on(s),
    seed = road.seed,
    water = road.val('WATER', s),
    storm = road.val('HILLS', s) * tempest(q);
  let W = sky(seed, s, 'wind');
  W = Math.max(W, 14 * water, 17 * storm);
  W *= (1 - 0.45 * road.val('wood', s) * (1 - storm)) * (1 - 0.75 * road.val('CITY', s)) * (road.tunnelAt(s) ? 0 : 1);
  const gust = sat(0.42 + 0.75 * noise1(t / 1.9, seed + 31) + 0.35 * noise1(t / 0.7, seed + 32)),
    f = W * (0.5 + 0.8 * gust),
    // ветер дует по компасу, а дорога поворачивает: на серпантине он бьёт то в один борт, то в другой
    a = 6.283 * hash(seed, 953, Math.floor(s / 6000)) + 0.5 * noise1(t / 11, seed + 33) - road.val('H', s);
  out.x = f * lerp(Math.sin(a), Math.sin(a) < 0 ? -0.95 : 0.95, water); // мост всегда поперёк ветра
  out.z = f * Math.cos(a) * (1 - water);
  out.gust = gust * sat(W / 14);
  out.side = 0.0019 * out.x * Math.max(8, Math.abs(v));
  return out;
}
