// Подпись, привязанная к точке сцены: тонкая линия от ручки двери к словам. Кадр снят широким объективом,
// поэтому место на экране считается с той же дисторсией, что и в последнем проходе (src/draw/post/film.js).
import * as THREE from 'three';

const p = new THREE.Vector3();

/** Точка сцены → доли экрана от левого верхнего угла; null — за спиной камеры */
export function onScreen(at, pipe) {
  p.copy(at).project(pipe.cam);
  if (p.z > 1) return null;
  const a = pipe.cam.aspect,
    uA = pipe.fin.u.uA.value,
    R = Math.hypot(a, 1),
    x = p.x * a,
    y = p.y,
    s = Math.hypot(x, y) / R,
    k = s > 1e-4 ? Math.atan(s * Math.tan(uA)) / uA / s : Math.tan(uA) / uA;
  return [0.5 + (0.5 * x * k) / a, 0.5 - 0.5 * y * k];
}

export class Tag {
  constructor(node) {
    this.node = node;
    this.x = this.y = -1;
  }
  /** Поставить к точке. Пока её не видно, подпись стоит внизу посередине: начать заезд можно всегда */
  put(at, pipe) {
    const q = onScreen(at, pipe),
      { clientWidth: W, clientHeight: H } = pipe.r.domElement,
      seen = q && q[0] > 0.04 && q[0] < 0.96 && q[1] > 0.12 && q[1] < 0.9,
      x = seen ? q[0] * W : W / 2,
      y = seen ? q[1] * H : H * 0.8,
      n = this.node;
    if (Math.abs(x - this.x) + Math.abs(y - this.y) < 0.2) return;
    this.x = x;
    this.y = y;
    n.classList.toggle('free', !seen);
    n.classList.toggle('left', x > W * 0.36);
    n.style.transform = `translate(${x.toFixed(1)}px,${y.toFixed(1)}px)`;
  }
}
