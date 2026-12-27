// Столкновения. Не мгновенный импульс, а сила: пока металл поддаётся, машины тормозят друг о друга сотню
// миллисекунд, и глубина вмятины получается из энергии удара сама собой.
import { Vector3 } from 'three';

const GIVE = 0.026; // м: упругий ход до того, как металл поплывёт
const ra = new Vector3(),
  rb = new Vector3(),
  va = new Vector3(),
  vb = new Vector3(),
  f = new Vector3(),
  n = new Vector3(),
  pw = new Vector3();
const q = new Float32Array(3),
  s3 = new Float32Array(3),
  e3 = new Float32Array(3);

/** Сила в точке: r — от центра масс, F — в мировых осях. Копит, на сколько удар изменил скорость */
function apply(b, r, F, h, plastic) {
  b.force(r, F);
  const J = b.jolt;
  b.shock.addScaledVector(F, h);
  J.x += F.x * h;
  J.y += F.y * h;
  J.z += F.z * h;
  b.touchT = 0;
  const m = F.length();
  b.hitW += m * h;
  b.hitP.x += r.x * m * h;
  b.hitP.y += r.y * m * h;
  b.hitP.z += r.z * m * h;
  b.work += plastic * m;
}

/** Точки кузова a против объёма кузова b */
function oneWay(a, b, h, k, log) {
  const A = a.crush,
    sa = A.shape,
    B = b.crush,
    sb = B.shape,
    Ra = a.R.elements,
    Rb = b.R.elements,
    P = sa.P,
    N = sa.n;
  const tumble = Ra[4] < 0.8 || Rb[4] < 0.8;
  // центр a в осях b: далеко ли вообще
  for (let i = 0; i < N; i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2];
    A.at(x, y, z, q);
    const lx = x + q[0],
      ly = y + q[1] - a.cy,
      lz = z + q[2] - a.cz;
    ra.set(
      Ra[0] * lx + Ra[3] * ly + Ra[6] * lz,
      Ra[1] * lx + Ra[4] * ly + Ra[7] * lz,
      Ra[2] * lx + Ra[5] * ly + Ra[8] * lz,
    );
    const wx = ra.x + a.p.x,
      wy = ra.y + a.p.y,
      wz = ra.z + a.p.z;
    rb.set(wx - b.p.x, wy - b.p.y, wz - b.p.z);
    const bx = Rb[0] * rb.x + Rb[1] * rb.y + Rb[2] * rb.z;
    if (bx > sb.hx + 0.1 || bx < -sb.hx - 0.1) continue;
    const bz = Rb[6] * rb.x + Rb[7] * rb.y + Rb[8] * rb.z + b.cz;
    if (bz > sb.hz + 0.1 || bz < -sb.hz - 0.1) continue;
    const by = Rb[3] * rb.x + Rb[4] * rb.y + Rb[5] * rb.z + b.cy;
    B.rest(bx, by, bz, s3);
    const o = sb.probe(s3[0], s3[1], s3[2], tumble);
    if (o.d <= 0) continue;
    // нормаль наружу из b, в мировых осях
    const { nx, ny, nz } = o;
    n.set(
      Rb[0] * nx + Rb[3] * ny + Rb[6] * nz,
      Rb[1] * nx + Rb[4] * ny + Rb[7] * nz,
      Rb[2] * nx + Rb[5] * ny + Rb[8] * nz,
    );
    a.velocityAt(ra, va);
    b.velocityAt(rb, vb);
    va.sub(vb);
    const vn = va.dot(n);
    const ca = Math.hypot(q[0], q[1], q[2]);
    B.at(s3[0], s3[1], s3[2], e3);
    const cb = Math.hypot(e3[0], e3[1], e3[2]);
    const Fa = sa.F[i] * (sa.strength(x, y, z, ca) / sa.strength(x, y, z, 0)) * A.hard,
      Fb = sb.strength(s3[0], s3[1], s3[2], cb) * 1.15 * B.hard,
      F0 = Math.min(Fa, Fb) * k;
    let mag = F0 * Math.min(1, o.d / GIVE),
      slack = 0;
    if (vn > 0) mag *= Math.max(0.12, 1 - vn * 1.6);
    else if (o.d > GIVE) slack = Math.min(o.d - GIVE, 0.12);
    if (slack > 0) {
      // кто слабее, тот и мнётся
      const wa = (Fb * Fb) / (Fa * Fa + Fb * Fb),
        da = slack * wa,
        db = slack - da;
      if (da > 2e-4)
        A.push(
          x,
          y,
          z,
          (Ra[0] * n.x + Ra[1] * n.y + Ra[2] * n.z) * da,
          (Ra[3] * n.x + Ra[4] * n.y + Ra[5] * n.z) * da,
          (Ra[6] * n.x + Ra[7] * n.y + Ra[8] * n.z) * da,
        );
      if (db > 2e-4) B.push(s3[0], s3[1], s3[2], -nx * db, -ny * db, -nz * db);
      a.work += da * F0;
      b.work += db * F0;
    }
    f.copy(va).addScaledVector(n, -vn);
    const vt = f.length();
    f.multiplyScalar((-0.42 * mag) / (vt + 0.5)).addScaledVector(n, mag);
    apply(a, ra, f, h, 0);
    if (log) log(a, b, wx, wy, wz, vn, vt, mag, n);
    f.negate();
    apply(b, rb, f, h, 0);
  }
}

/** Пара машин за один подшаг */
export function pair(a, b, h, log) {
  const dx = a.p.x - b.p.x,
    dy = a.p.y - b.p.y,
    dz = a.p.z - b.p.z,
    r = a.crush.shape.hz + b.crush.shape.hz + 0.5;
  if (dx * dx + dy * dy + dz * dz > r * r) return;
  oneWay(a, b, h, 0.55, log);
  oneWay(b, a, h, 0.55, log);
}

const POST_Y = [0.26, 0.46, 0.66, 0.88, 1.15, 1.6, 2.3];
/** Где столб вошёл в кузов: место, нормаль, скорость сближения, с какой силой кузов ещё держит, на сколько вдавлен */
const bites = POST_Y.map(() => ({ r: new Vector3(), n: new Vector3(), v: new Vector3(), c: new Float32Array(6) }));
/**
 * Кузов о столб p = { x, y, s, r — радиус, h — высота }. Столб тоньше, чем расстояние между точками кузова, поэтому ищет
 * он сам: на каких высотах вошёл внутрь. Нос складывается вокруг него клином. Ствол дерева ещё и поддаётся: snap — сила,
 * при которой он гнётся, give — на сколько метров, прежде чем переломится. Ответ — переломился ли сейчас
 */
export function post(a, p, h, log) {
  const A = a.crush,
    sa = A.shape,
    R = a.R.elements,
    X = p.x + (p.bx || 0) - a.p.x,
    Z = -p.s + (p.bz || 0) - a.p.z,
    y0 = p.y || 0,
    far = Math.hypot(X, Z),
    k = Math.max(0, 1 - p.r / Math.max(far, 0.01)); // ближняя к машине образующая
  if (far > a.reach + p.r + 0.3) return false;
  let m = 0,
    sum = 0;
  for (const y of POST_Y) {
    if (y > p.h) break;
    const b = bites[m],
      rb = b.r.set(X * k, y0 + y - a.p.y, Z * k);
    const lx = R[0] * rb.x + R[1] * rb.y + R[2] * rb.z,
      ly = R[3] * rb.x + R[4] * rb.y + R[5] * rb.z + a.cy,
      lz = R[6] * rb.x + R[7] * rb.y + R[8] * rb.z + a.cz;
    if (Math.abs(lx) > sa.hx + 0.05 || Math.abs(lz) > sa.hz + 0.05) continue;
    A.rest(lx, ly, lz, s3);
    const o = sa.probe(s3[0], s3[1], s3[2], false);
    if (o.d <= 0) continue;
    const { nx, ny, nz } = o;
    b.n.set(-(R[0] * nx + R[3] * ny + R[6] * nz), 0, -(R[2] * nx + R[5] * ny + R[8] * nz)).normalize();
    a.velocityAt(rb, b.v);
    b.vn = b.v.dot(b.n);
    A.at(s3[0], s3[1], s3[2], q);
    b.F = sa.strength(s3[0], s3[1], s3[2], Math.hypot(q[0], q[1], q[2])) * 1.5 * A.hard;
    b.mag = b.F * Math.min(1.5, o.d / GIVE);
    b.in = 0;
    if (b.vn > 0) b.mag *= Math.max(0.1, 1 - b.vn * 1.6);
    else if (o.d > GIVE) b.in = Math.min(o.d - GIVE, 0.12);
    b.c.set([s3[0], s3[1], s3[2], nx, ny, nz]);
    b.y = y0 + y;
    sum += b.mag;
    m++;
  }
  if (!m) return false;
  // пока сила меньше той, что держит ствол, мнётся одна машина; дальше гнётся он
  const weak = p.snap ? Math.min(1, p.snap / sum) : 1,
    own = p.snap ? 1 / (1 + (sum / p.snap) ** 8) : 1;
  let bend = 0;
  for (let i = 0; i < m; i++) {
    const { r, n, v, vn, F, c, y } = bites[i],
      mag = bites[i].mag * weak,
      s = bites[i].in * own;
    if (s > 0) {
      A.push(c[0], c[1], c[2], -c[3] * s, -c[4] * s, -c[5] * s, 0.36);
      a.work += s * F;
    }
    const give = bites[i].in * (1 - own);
    if (give > bend) {
      bend = give;
      pw.copy(n);
    }
    f.copy(v).addScaledVector(n, -vn);
    const vt = f.length();
    f.multiplyScalar(((p.snap ? -0.45 : -0.3) * mag) / (vt + 0.4)).addScaledVector(n, mag);
    apply(a, r, f, h, 0);
    a.scrape = Math.max(a.scrape, vt);
    if (log) log(a, null, r.x + a.p.x, y, r.z + a.p.z, vn, vt, mag, n, p.snap ? 4 : 3);
  }
  if (!bend) return false;
  p.bend = (p.bend || 0) + bend;
  p.bx = (p.bx || 0) - pw.x * bend;
  p.bz = (p.bz || 0) - pw.z * bend;
  return (p.gone = p.bend > p.give);
}

/** Наклон стены по двум точкам через 6 м. Ступенька — это торец острова у развилки, её держит демпфер */
const tilt = (a, b) => (Math.abs(b - a) > 3 ? 0 : (b - a) / 6);

const UP = new Vector3(0, 1, 0);
/** Кузов об асфальт, землю и отбойники: они не мнутся, мнётся машина */
export function world(a, h, log) {
  const A = a.crush,
    sa = A.shape,
    R = a.R.elements,
    P = sa.P,
    N = sa.n;
  a.scrape = 0;
  // у каждой дороги свои стены; в повороте они выгнуты, а кузов прямой
  const S = a.surface,
    s0 = -a.p.z,
    x0 = a.p.x,
    wl = S.left(s0, x0),
    wr = S.right(s0, x0),
    kl = tilt(S.left(s0 - 3, x0), S.left(s0 + 3, x0)),
    kr = tilt(S.right(s0 - 3, x0), S.right(s0 + 3, x0)),
    bow = S.bend(s0) / 2,
    // рядом земля: у неё своя высота в каждой точке, и она мягче асфальта
    land = !!S.verge && [-1, 1].some(k => S.verge(x0 + k * a.reach, s0) > 0),
    top = land ? S.base(x0, s0) + 1.6 : 0,
    way = a.v.z < 0 ? 1 : -1,
    brow = land ? S.brow(s0, x0, way) : null;
  if (
    !land &&
    R[4] > 0.93 &&
    a.p.y > a.cy - 0.12 &&
    (a.free || (a.p.x > wl + a.reach + 0.4 && a.p.x < wr - a.reach - 0.4))
  )
    return;
  for (let i = 0; i < N; i++) {
    const x = P[i * 3],
      y = P[i * 3 + 1],
      z = P[i * 3 + 2];
    A.at(x, y, z, q);
    const lx = x + q[0],
      ly = y + q[1] - a.cy,
      lz = z + q[2] - a.cz;
    ra.set(R[0] * lx + R[3] * ly + R[6] * lz, R[1] * lx + R[4] * ly + R[7] * lz, R[2] * lx + R[5] * ly + R[8] * lz);
    const wx = ra.x + a.p.x,
      wy = ra.y + a.p.y;
    for (let w = 0; w < (brow === null ? 3 : 4); w++) {
      let d = 0,
        soil = false;
      if (w === 0) {
        d = -wy;
        n.copy(UP);
        if (land && wy < top) {
          const s = -ra.z - a.p.z;
          d += S.base(wx, s);
          if (d > 0 && (soil = S.verge(wx, s) > 0)) d *= S.tilt(wx, s, n).y;
        }
      } else if (w === 3) {
        d = way * (-ra.z - a.p.z - brow);
        n.set(0, 0, way);
      } else if (a.free || wy > 1.08) continue;
      else if (w === 1) {
        if (a.p.x < wl - 1.2) continue;
        d = wl - kl * ra.z - (wx - bow * ra.z * ra.z);
        n.set(1, 0, 0);
      } else {
        if (a.p.x > wr + 1.2) continue;
        d = wx - bow * ra.z * ra.z - (wr - kr * ra.z);
        n.set(-1, 0, 0);
      }
      if (d <= 0) continue;
      a.velocityAt(ra, va);
      const vn = va.dot(n),
        c = Math.hypot(q[0], q[1], q[2]),
        F0 = sa.F[i] * (sa.strength(x, y, z, c) / sa.strength(x, y, z, 0)) * (w ? 0.9 : soil ? 0.6 : 1.25);
      let mag = F0 * Math.min(1.5, d / GIVE);
      if (vn > 0) mag *= Math.max(0.1, 1 - vn * 1.6);
      else if (d > GIVE) {
        const s = Math.min(d - GIVE, 0.12);
        A.push(
          x,
          y,
          z,
          (R[0] * n.x + R[1] * n.y + R[2] * n.z) * s,
          (R[3] * n.x + R[4] * n.y + R[5] * n.z) * s,
          (R[6] * n.x + R[7] * n.y + R[8] * n.z) * s,
        );
        a.work += s * F0;
      }
      f.copy(va).addScaledVector(n, -vn);
      const vt = f.length(),
        mu = w ? 0.26 : soil ? 0.7 : 0.55;
      f.multiplyScalar((-mu * mag) / (vt + 0.4)).addScaledVector(n, mag);
      apply(a, ra, f, h, 0);
      a.scrape = Math.max(a.scrape, vt);
      if (w === 1 || w === 2) a.side = w === 1 ? -1 : 1;
      if (log) log(a, null, wx, soil ? wy : Math.max(wy, 0.04), ra.z + a.p.z, vn, vt, mag, n, soil ? 5 : w);
    }
  }
}
