// Плотная укладка чисел модели перед gzip: разности соседей, разложенные по байтовым плоскостям. Размер не меняется, поэтому распаковка идёт на месте.

/** Сколько чисел на вершину и сколько байт в числе у каждого блока модели */
const LAYOUT = { pos: [3, 2], uv: [2, 2], nrm: [3, 1], ids: [3, 1], tone: [4, 1], si: [4, 1], sw: [4, 1], mat: [1, 1] };

const zig = d => {
  d = (d << 16) >> 16;
  return ((d << 1) ^ (d >> 15)) & 65535;
};
const zag = z => (z >>> 1) ^ -(z & 1);

/** Обойти блоки сетки: fn(ключ, байты блока, чисел на вершину, байт в числе, вершин) */
function blocks(buf, m, fn) {
  for (const k in m.off) {
    const [w, size, n] = k === 'idx' ? [1, m.wide ? 4 : 2, m.i] : [...LAYOUT[k], m.v];
    fn(k, new Uint8Array(buf, m.base + m.off[k], w * size * n), w, size, n);
  }
}

/** Для сборки: уложить блоки сетки. Индекс считаем от самой новой вершины: он почти всегда мал. У руки вершины не упорядочены, там обычные разности. */
export function squeeze(buf, m) {
  blocks(buf, m, (k, a, w, size, n) => {
    const src = a.slice(),
      get = i => src[i * size] | (size > 1 ? src[i * size + 1] << 8 : 0) | (size > 2 ? src[i * size + 2] << 16 : 0);
    let at = 0;
    for (let c = 0; c < w; c++) {
      let prev = 0,
        top = 0;
      for (let i = 0; i < n; i++) {
        const v = get(i * w + c);
        let z;
        if (k === 'idx' && !m.skin) {
          z = top - v;
          if (v === top) top++;
          if (z < 0) throw new Error('индексы модели не идут по порядку вершин');
        } else if (size === 2) z = zig(v - prev);
        else z = (v - prev) & 255;
        prev = v;
        for (let b = 0; b < size; b++) a[at + b * n + i] = (z >>> (8 * b)) & 255;
      }
      at += n * size;
    }
  });
}

/** В игре: вернуть блоки сетки к обычному виду */
export function expand(buf, m) {
  blocks(buf, m, (k, a, w, size, n) => {
    const src = a.slice();
    let at = 0;
    for (let c = 0; c < w; c++) {
      let prev = 0,
        top = 0;
      for (let i = 0, o = c * size; i < n; i++, o += w * size) {
        let z = src[at + i];
        if (size > 1) z |= src[at + n + i] << 8;
        if (size > 2) z |= src[at + 2 * n + i] << 16;
        if (k === 'idx' && !m.skin) {
          prev = top - z;
          if (!z) top++;
        } else prev = size === 2 ? (prev + zag(z)) & 65535 : (prev + z) & 255;
        a[o] = prev & 255;
        if (size > 1) a[o + 1] = (prev >>> 8) & 255;
        if (size > 2) a[o + 2] = (prev >>> 16) & 255;
        if (size > 3) a[o + 3] = 0;
      }
      at += n * size;
    }
  });
}
