// Мелочь у дороги, которую можно сбить. Паспорт предмета один и для физики, и для картинки: где он стоит, говорит
// road.things(k), из чего сделан — файлы в parts/, а что с ним стало после удара — game/clutter.js.

/**
 * size — габариты, м; mass — кг; hold — сколько джоулей держит крепление: пока удар слабее, предмет стоит как столб;
 * drag — парусность; bits — что из него сыплется: 0 — ничего, 1 — мусор, 2 — солома
 */
export const THING = {
  hydrant: { size: [0.4, 0.72, 0.4], mass: 90, hold: 9e3, jet: 1 },
  bin: { size: [0.66, 0.92, 0.66], mass: 24, bits: 1 },
  bags: { size: [0.9, 0.7, 0.9], mass: 14, bits: 1 },
  press: { size: [1.5, 1.1, 0.4], mass: 62, hold: 900, bits: 1 },
  kiosk: { size: [0.32, 3, 0.95], mass: 260, hold: 16e3 },
  meter: { size: [0.17, 1.36, 0.12], mass: 18, hold: 1400 },
  scarecrow: { size: [0.5, 2.2, 0.5], mass: 9, hold: 250, bits: 2 },
  stub: { size: [0.11, 1.0, 0.06], mass: 2.6, hold: 60 },
  stack: { size: [0.7, 2.6, 0.7], mass: 34 },
};
for (const k in THING) {
  const t = THING[k];
  t.r = Math.min(t.size[0], t.size[2]) / 2;
  t.h = t.size[1];
}
