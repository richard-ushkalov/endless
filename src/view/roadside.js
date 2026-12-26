// Чем светится обстановка у дороги: лампа на шпильке, автоматы с напитками, каменные фонари, окно в поле.

/**
 * Светильник вида kind: где он относительно предмета (вбок, вверх, вперёд по его оси), цвет с силой, размер,
 * down=1 — светит только вниз; halo — сила ореола в тумане
 */
const GLOW = {
  sodium: [{ at: [-2.45, 8, 0], c: [165, 91, 34], size: 1.6, down: 1, halo: 1 }],
  vending: [{ at: [-0.4, 1.35, 0.9], c: [11, 13, 15.5], size: 0.9, halo: 1.3 }],
  house: [
    { at: [0.75, 2.1, 4.1], c: [26, 15.5, 6.5], size: 0.5, halo: 1 },
    { at: [-2.9, 1.5, 4.4], c: [9, 5.6, 2.4], size: 1.2, halo: 0.8 },
  ],
  torii: [
    { at: [-2.35, 1.25, 0.6], c: [7, 4.1, 1.5], size: 0.4, halo: 1.5 },
    { at: [2.35, 1.25, 0.6], c: [7, 4.1, 1.5], size: 0.4, halo: 1.5 },
  ],
};
const FORE = 460,
  AFT = 90;

export function roadside(G, li) {
  const k = G.kit,
    T = k.track,
    sc = G.car.s,
    [a, b] = G.face > 0 ? [sc - AFT, sc + FORE] : [sc - FORE, sc + AFT],
    bd = G.bd;
  for (let j = Math.floor(a / 32); j <= b / 32; j++)
    for (const o of T.decor(j)) {
      const glow = GLOW[o.kind];
      if (!glow) continue;
      const ca = Math.cos(o.a),
        sa = Math.sin(o.a),
        d = o.s - sc;
      for (const q of glow) {
        const x = o.x + q.at[0] * ca + q.at[2] * sa,
          z = q.at[2] * ca - q.at[0] * sa,
          y = o.y + q.at[1];
        k.spots.add(T, x, y, d - z, q.c[0], q.c[1], q.c[2], q.size, q.down || 0);
        T.place(x, y, d - z, bd);
        const h = q.halo;
        li.push({
          x: bd.x,
          y: bd.y,
          z: bd.z,
          k: q.down || 0,
          r: q.c[0] * h,
          g: q.c[1] * h,
          b: q.c[2] * h,
          d: Math.hypot(bd.x, bd.z),
        });
      }
    }
  // ближайшая встречная впереди: её фары видны в зеркале на шпильке
  let on = 1e4;
  for (const o of G.tr.cars) if (o.state === 'onc' && o.s > sc && o.s - sc < on) on = o.s - sc;
  k.world.onc.value = on;
}
