// Миникарта: линия своей дороги впереди, боковые дороги тоньше, внизу своя машина. Ни рамки, ни подложки, ни подписей.
const FORE = 620, // м вперёд
  AFT = 90, // и назад
  STEP = 10,
  H = 190; // точек холста на всю длину

/** Точки дороги t от a до b в осях машины: x вправо, y вперёд, м */
function line(t, a, b, me, inside) {
  const o = [];
  for (let s = a; s <= b; s += STEP) {
    if (inside && !inside(s)) continue;
    const dx = t.val('X', s) - me.x,
      dz = t.val('Z', s) - me.z;
    o.push([dx * me.c + dz * me.n, dx * me.n - dz * me.c]);
  }
  return o;
}
/** Что рисовать: своя дорога и всё, что с ней пересекается */
export function chart(G) {
  const T = G.kit.track,
    s = G.car.s,
    H = T.val('H', s),
    h = H + (G.car.psi ?? 0), // вверх — куда смотрит машина: на перекрёстке карта поворачивается вместе с ней, без скачка
    c = Math.cos(h),
    n = Math.sin(h),
    me = { x: T.val('X', s) + Math.cos(H) * G.car.x, z: T.val('Z', s) + Math.sin(H) * G.car.x, c, n };
  return {
    own: line(T, Math.max(s - AFT, -900), s + FORE, me),
    side: G.kit.net.ribbons.map(q => line(q.T, q.a + 4, q.b - 4, me)),
  };
}
/** Нарисовать в углу холста: x, y — где стоит машина */
export function map(g, m, x, y, ink = '238,240,236') {
  const k = H / (FORE + AFT),
    // к краям линия тает: рамка не нужна
    paint = (c, a) => {
      const q = g.createRadialGradient(x, y - H * 0.4, H * 0.3, x, y - H * 0.4, H * 0.62);
      q.addColorStop(0, `rgba(${c},${a})`);
      q.addColorStop(1, `rgba(${c},0)`);
      return q;
    },
    draw = (pts, w, a) => {
      if (pts.length < 2) return;
      g.beginPath();
      pts.forEach(([u, v], i) => (i ? g.lineTo(x + u * k, y - v * k) : g.moveTo(x + u * k, y - v * k)));
      g.lineJoin = 'round';
      g.lineWidth = w + 2.4;
      g.strokeStyle = paint('0,0,0', 0.4);
      g.stroke();
      g.lineWidth = w;
      g.strokeStyle = paint(ink, a);
      g.stroke();
    };
  for (const p of m.side) draw(p, 2, 0.5);
  draw(m.own, 3.4, 0.95);
  g.save();
  g.translate(x, y);
  g.beginPath();
  g.moveTo(0, -9);
  g.lineTo(6, 6);
  g.lineTo(0, 3);
  g.lineTo(-6, 6);
  g.closePath();
  g.fillStyle = '#e2341f';
  g.strokeStyle = 'rgba(0,0,0,.5)';
  g.lineWidth = 1.5;
  g.fill();
  g.stroke();
  g.restore();
}
