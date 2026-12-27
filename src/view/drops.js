// Куда попадает каждая капля дождя: на дорогу, на кузов или в лобовое стекло. Здесь капли встречаются с миром, летят они
// в draw/rain.js, а на кузове живут в draw/beads.js.
import * as THREE from 'three';
import { PLACE } from '../sound/world.js';

const M = new THREE.Matrix4(),
  now = new THREE.Matrix4(),
  was = new THREE.Matrix4(),
  a = new THREE.Vector3(),
  b = new THREE.Vector3(),
  o = new THREE.Vector3(),
  out = new Float32Array(3);

/** Место и поворот кузова в мире: метры трассы, а не сдвиг от машины */
function body(c, m) {
  const e = c.R.elements,
    { x, y, z } = c.p,
    h = c.cy,
    l = c.cz;
  return m.set(
    e[0],
    e[3],
    e[6],
    x - e[3] * h - e[6] * l,
    e[1],
    e[4],
    e[7],
    y - e[4] * h - e[7] * l,
    e[2],
    e[5],
    e[8],
    z - e[5] * h - e[8] * l,
    0,
    0,
    0,
    1,
  );
}

/** Капля ударила по машине: звук узнает об этом и стукнет в тот же миг. Сила — от массы капли */
function tap(list, place, r, u) {
  if (list.length < 180) list.push(place, Math.min(0.9, 0.24 * (r / 0.001) ** 3), Math.max(-1, Math.min(1, u)));
}

export function drops(G, ds, rain) {
  const k = G.kit,
    c = G.car,
    T = k.track,
    sc = c.s,
    { rain: air, beads, flow } = k,
    glass = k.cockpit.water,
    patter = (k.patter ??= []),
    eye = G.eye,
    tun = k.shared.uTun.value,
    over = k.shared.uOver.value,
    A = c.acc,
    e = c.R.elements;
  body(c, M);
  was.copy(G.bodyWas ?? M).invert();
  now.copy(M).invert();
  (G.bodyWas ??= new THREE.Matrix4()).copy(M);
  const cut = G.cut || ds <= 0;
  if (G.cut) beads.reset();
  T.locate(eye, o);
  const land = (x, s, r) => {
    flow.hit(x, s, 0.0048 * (r / 0.0013) ** 2);
    const dx = x - o.x,
      dz = s - sc + o.z;
    if (dx * dx + dz * dz < 200 && T.paved?.(x, s) !== false) air.splash(x, s);
  };
  air.update(ds, {
    cam: { x: o.x, s: sc - o.z },
    car: { x: c.x, s: sc },
    face: G.face,
    wind: k.shared.uAir.value,
    vel: G.vel,
    rain,
    zero: sc,
    // в туннеле и под мостом капель нет
    roof:
      tun.x < 60 || over.y > 0.5
        ? (x, s) => {
            const d = s - sc;
            return d > tun.x && d < tun.y ? 99 : over.y > 0.5 && Math.abs(d + over.x) < 5.6 ? 6.3 : -1;
          }
        : null,
    hit: (x, y, s, r, vx, vy, vs) => {
      if (cut || Math.abs(x - c.x) > 3 || Math.abs(s - sc) > 3.4) return false;
      a.set(x - vx * ds, y - vy * ds, -(s - vs * ds)).applyMatrix4(was);
      b.set(x, y, -s).applyMatrix4(now);
      if (Math.abs(b.x) > 1.1 || Math.min(a.z, b.z) > beads.L / 2 + 0.1 || Math.max(a.z, b.z) < -beads.L / 2 - 0.1)
        return false;
      return beads.catch(a.x, a.y, a.z, b.x, b.y, b.z, r, (u, h, z) => {
        const v = (h - 0.972) / 0.533,
          pane = Math.abs(u) < 0.67 && v > 0.01 && v < 0.71 && Math.abs(z + 0.27 + (1.354 - h) * 1.66) < 0.14;
        if (pane) glass.strike(u, v, r);
        tap(patter, pane ? PLACE.GLASS : h > 1.2 ? PLACE.ROOF : PLACE.HOOD, r, u);
      });
    },
    land,
  });
  beads.step(ds, {
    v: c.vx,
    ax: A ? -(e[6] * A.x + e[8] * A.z) : 0,
    ay: A ? e[0] * A.x + e[2] * A.z : 0,
    rain,
    drip: (x, z) => {
      a.set(x, 0.4, z).applyMatrix4(M);
      if (Math.random() < 0.4) land(a.x, -a.z, 0.0012);
    },
  });
  const crush = c.crush.depth
    ? (x, y, z) => {
        c.crush.at(x, y, z, out);
        return [x + out[0], y + out[1], z + out[2]];
      }
    : null;
  beads.draw(!G.hideBeads, crush);
}
