// Память вдоль дороги: что посчитано для клетки k, второй раз не считается, а далёкие клетки забываются. Забывать всё сразу
// нельзя: клетки вокруг машины пришлось бы считать заново в одном кадре, и раз в километр картинка дёргалась бы.

/**
 * @param map клетки, k — нужная, make(k) — как её посчитать
 * @param most сколько клеток помнить; reach — ближе скольких от k не забываем
 */
export function recall(map, k, make, most, reach) {
  let v = map.get(k);
  if (v === undefined) {
    v = make(k);
    if (map.size >= most) for (const i of map.keys()) if (Math.abs(i - k) > reach) map.delete(i);
    map.set(k, v);
  }
  return v;
}
