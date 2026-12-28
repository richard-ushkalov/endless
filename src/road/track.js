// Дорога для картинки: текстура, по которой шейдеры ставят каждую точку мира на своё место, и то же самое на CPU.
import * as THREE from 'three';
import { lerp } from '../rng.js';
import { PAGE, BANDS } from './path.js';
import { AIR } from './plan.js';
import { Road } from './road.js';

export const RN = 1280; // сколько метров дороги видят шейдеры
const TAIL = 176; // на столько метров назад тянутся полосы, см. LINES в strip.js
const BACK = 200; // из них позади. Развернулся и едешь обратно — впереди и позади меняются местами
const ROW = {
  P: 0, // место оси; w — курс относительно машины
  R: 1, // вправо; w — кривизна
  U: 2, // вверх от полотна; w — уклон
  A: 3, // край рядов, ширина ряда, фонари, туннель
  B: 4, // холодный свет, туман, город, лес
  C: 5, // дымка, накопленная от камеры
  W: 6, // край асфальта и стены: слева, справа, слева, справа
  E: 7, // краевые линии и маски рядов
  S: 8, // покрытие, стороны, встречное полотно
  L: 9, // земля вокруг: город, рожь слева, вода, горы
  F: 11, // лес: сколько листьев на земле, хвоя ли это; рожь справа; мокро ли
  K: 10, // край полотна слева и справа, высота тротуара, близость шпильки
};
const ROWS = 12,
  NB = BANDS.length,
  LAND = RN / 4 + 1;
const SOD = [1, 0.55, 0.205],
  LED = [0.74 * 0.92, 0.9 * 0.92, 0.92]; // те же цвета, что fogCol и lampCol в glsl.js
/** Из чего состоит дорога: этим обмениваются ветви развилки */
const STATE = [
  ...['way', 'cut', 'xoff', 'from', 'base', 'route', 'sections', 'joints'],
  ...['pages', 'last', 'memo', 'tunnels', 'dug'],
];
const near = (data, w, h, format) => {
  const t = new THREE.DataTexture(data, w, h, format, THREE.FloatType);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  return t;
};

export class Track extends Road {
  constructor(seed, only) {
    super(seed, only);
    this.stop = 1e9; // дальше этого метра дорогу не показывать
    this.clearAir = false; // без дымки: с высоты плана сквозь неё ничего не видно
    this.data = new Float32Array(RN * ROWS * 4);
    this.tex = near(this.data, RN, ROWS, THREE.RGBAFormat);
    this.relData = new Float32Array(LAND * NB * 4);
    this.rel = near(this.relData, NB * 2, LAND, THREE.RGFormat);
    this.rd = new THREE.Vector4(BACK, 0, 0, 0); // сдвиг строки, сдвиг земли, путь по модулю 16 м, курс
    this.back = BACK;
    this.up = new THREE.Vector3(0, 1, 0); // настоящий верх в осях машины
    this.tun = [1e6, 1e6];
    this.lap = 1e9; // длина кольца, по которому едем
    this.first = null;
  }
  reset(seed) {
    this.start(seed);
    this.first = null;
    this.back = BACK;
  }
  /** Свернуть: всё, что знает о дороге t, переходит сюда, а своё — туда. Кто держит ссылку на дорогу, замены не заметит */
  swap(t) {
    for (const k of STATE) [this[k], t[k]] = [t[k], this[k]];
    for (const q of [this, t]) q.first = q.r0 = null;
  }
  /** Та же самая дорога, что t, только окно своё */
  share(t) {
    if (this.sections !== t.sections) this.first = this.r0 = null;
    for (const k of STATE) this[k] = t[k];
  }
  /** Куда смотрит длинный конец окна: 1 — вперёд по дороге, −1 — назад */
  face(f) {
    const back = f > 0 ? BACK : RN - BACK;
    if (back !== this.back) {
      this.back = back;
      this.first = null;
    }
  }

  /** Подготовить всё, что видно с метра s */
  update(s, F = this, sF = s) {
    const back = this.back,
      i0 = Math.floor(s) - back,
      f = s - Math.floor(s);
    this.s = s;
    this.ahead(s + 1130);
    this.rd.x = back + f;
    this.rd.z = ((s % 16) + 16) % 16;
    const { fig } = this.on(s);
    this.lap = fig?.closed ? fig.len : 1e9;
    if (this.first !== i0) {
      this.fixed(i0);
      this.first = i0;
    }
    this.axisRows(sF, i0, F);
    this.haze();
    this.tex.needsUpdate = true;
    const t = this.seenTunnel(s);
    this.tun = t ? [t[0] - s, t[1] - s] : [1e6, 1e6];
  }
  /** Сколько метров вперёд рисовать полосы. Кольцо короче окна легло бы само на себя, поэтому виден ровно один круг.
   *  На плане мастерской дорога кончается там, где кончилась линия */
  get end() {
    return Math.min(this.lap < 1e9 ? this.lap - TAIL - this.rd.z : 1e6, this.stop - this.s);
  }
  /** То же для предметов: от какого метра и до какого */
  round(s) {
    const own = this.only?.base !== undefined;
    if (!own && this.lap === 1e9) return undefined;
    return [Math.max(this.lap < 1e9 ? s - TAIL - this.rd.z : -1e9, own ? this.base * PAGE : -1e9), s + this.end - 0.01];
  }
  /** Рамка, в которой рисуется кадр на метре s: переносит точку из неё в мир, где лежит вся трасса */
  pose(s, m) {
    const h = this.val('H', s),
      g = this.val('G', s),
      c = 1 / Math.hypot(1, g),
      n = g * c,
      ch = Math.cos(h),
      sh = Math.sin(h);
    return m.set(
      ...[ch, -n * sh, -sh * c, this.val('X', s)],
      ...[0, c, -n, this.val('Y', s)],
      ...[sh, n * ch, ch * c, this.val('Z', s)],
      ...[0, 0, 0, 1],
    );
  }
  /** Строки, которые не зависят от машины: пересчитываются раз в метр */
  fixed(i0) {
    const d = this.data,
      nose = this.late ? -1e9 : (this.parting(this.s)?.s ?? -1e9);
    for (let i = 0; i < RN; i++) {
      const m = i0 + i - (i0 + i === nose ? 1 : 0), // широкое полотно тянется до самого «носа», см. line() в shade/road.js
        n = Math.floor(m / PAGE),
        p = this.page(n),
        j = Math.max(0, m - p.s0),
        tn = this.tunnelAt(m),
        put = (r, a, b, c, e) => {
          const o = (r * RN + i) * 4;
          d[o] = a;
          d[o + 1] = b;
          d[o + 2] = c;
          d[o + 3] = e;
        };
      put(ROW.A, p.L0[j], p.LW[j], p.lamp[j] * (1 - tn), tn);
      put(ROW.B, p.led[j], p.fog[j], p.town[j], p.wood[j]);
      put(ROW.W, p.AL[j], p.AR[j], p.WL[j], p.WR[j]);
      put(ROW.E, p.EL[j], p.ER[j], p.M[j], p.O[j]);
      put(ROW.S, p.KIND[j], p.TL[j], p.TR[j], p.OX[j]);
      put(ROW.L, p.CITY[j], p.RYEL[j], p.WATER[j], p.HILLS[j]);
      put(ROW.K, p.BL[j], p.BR[j], p.KERB[j], p.HAIR[j]);
      put(ROW.F, p.LEAF[j], p.PINE[j], p.RYER[j], p.WET[j]);
    }
    const r0 = Math.floor(i0 / 4);
    if (r0 !== this.r0) {
      this.r0 = r0;
      for (let r = 0; r < LAND; r++) {
        const q = r0 + r,
          n = Math.floor((q * 4) / PAGE),
          D = this.land(Math.max(this.base, n)),
          j = Math.max(0, q - Math.max(this.base, n) * (PAGE / 4));
        this.relData.set(D.subarray(j * NB * 4, (j + 1) * NB * 4), r * NB * 4);
      }
      this.rel.needsUpdate = true;
    }
    this.rd.y = i0 - r0 * 4;
  }
  /** Ось дороги в осях машины: x вправо, y вверх от полотна, z назад */
  axisRows(s, i0, F = this) {
    const d = this.data,
      h = F.val('H', s),
      g = F.val('G', s),
      l = 1 / Math.hypot(1, g),
      cg = l,
      sg = g * l,
      ch = Math.cos(h),
      sh = Math.sin(h),
      ox = F.val('X', s),
      oy = F.val('Y', s),
      oz = F.val('Z', s);
    // столбцы рамки: вправо R, вверх U, назад B
    const Rx = ch,
      Rz = sh,
      Bx = -sh * cg,
      By = -sg,
      Bz = ch * cg,
      Ux = -sg * sh,
      Uy = cg,
      Uz = sg * ch;
    this.rd.w = Math.atan2(sh, ch);
    this.up.set(0, Uy, By);
    for (let i = 0; i < RN; i++) {
      const m = i0 + i,
        p = this.page(Math.floor(m / PAGE)),
        j = Math.max(0, m - p.s0),
        x = p.X[j] - ox,
        y = p.Y[j] - oy,
        z = p.Z[j] - oz;
      let o = i * 4;
      d[o] = x * Rx + z * Rz;
      d[o + 1] = x * Ux + y * Uy + z * Uz;
      d[o + 2] = x * Bx + y * By + z * Bz;
      d[o + 3] = p.H[j] - h;
      const nx = p.NX[j],
        nz = p.NZ[j];
      o += RN * 4;
      d[o] = nx * Rx + nz * Rz;
      d[o + 1] = nx * Ux + nz * Uz;
      d[o + 2] = nx * Bx + nz * Bz;
      d[o + 3] = p.K[j];
      const ux = p.UX[j],
        uy = p.UY[j],
        uz = p.UZ[j];
      o += RN * 4;
      d[o] = ux * Rx + uz * Rz;
      d[o + 1] = ux * Ux + uy * Uy + uz * Uz;
      d[o + 2] = ux * Bx + uy * By + uz * Bz;
      d[o + 3] = p.G[j];
    }
  }
  /** Дымка копится вдоль луча: сначала та, что вокруг камеры, потом дальняя. Иначе дома города светятся посреди тёмного леса */
  haze() {
    const d = this.data,
      a = RN * 4 * ROW.A,
      o = RN * 4 * ROW.B,
      h = RN * 4 * ROW.C,
      STEP = 4,
      c = [0, 0, 0],
      col = i => {
        const lamp = d[a + i * 4 + 2],
          led = d[o + i * 4],
          fg = this.clearAir ? 1e-7 : d[o + i * 4 + 1],
          town = d[o + i * 4 + 2],
          L = lamp * AIR.lamp * (1 + fg * 60);
        for (let k = 0; k < 3; k++) c[k] = lerp(AIR.dark[k], AIR.town[k], town) + lerp(SOD[k], LED[k], led) * L;
        return fg;
      };
    const fill = (i, n, v) => {
      for (let q = 0; q < n; q++) d.set(v, h + (i + q) * 4);
    };
    const i0 = this.back;
    for (const dir of [1, -1]) {
      let tau = 0,
        T = 1;
      const A = [0, 0, 0],
        b = col(i0);
      if (dir > 0) fill(i0, STEP, [c[0], c[1], c[2], b]);
      for (let i = i0 + dir * STEP, n = 1; i >= 0 && i < RN; i += dir * STEP, n++) {
        tau += col(i) * STEP;
        const T1 = Math.exp(-tau),
          w = T - T1,
          q = 1 / Math.max(1e-6, 1 - T1);
        for (let k = 0; k < 3; k++) A[k] += c[k] * w;
        fill(i, STEP, [A[0] * q, A[1] * q, A[2] * q, tau / (n * STEP)]);
        T = T1;
      }
    }
  }

  // ---------- то же, что в шейдере, для CPU: d — метры от машины вдоль дороги
  row(d, r, ch) {
    const t = Math.min(Math.max(d + this.rd.x, 0), RN - 1.001),
      i = t | 0,
      o = (r * RN + i) * 4 + ch,
      a = this.data[o];
    return a + (this.data[o + 4] - a) * (t - i);
  }
  /** Точка дороги (x поперёк, y над полотном, d вдоль) в осях машины */
  place(x, y, d, out) {
    out.x = this.row(d, 0, 0) + this.row(d, 1, 0) * x + this.row(d, 2, 0) * y;
    out.y = this.row(d, 0, 1) + this.row(d, 1, 1) * x + this.row(d, 2, 1) * y;
    out.z = this.row(d, 0, 2) + this.row(d, 1, 2) * x + this.row(d, 2, 2) * y;
    return out;
  }
  /** Матрица, которая переносит предмет из координат дороги (x, y, −d) на настоящее место, не изгибая его */
  frame(d, m) {
    const g = (r, c) => this.row(d, r, c),
      rx = g(1, 0),
      ry = g(1, 1),
      rz = g(1, 2),
      ux = g(2, 0),
      uy = g(2, 1),
      uz = g(2, 2),
      bx = ry * uz - rz * uy,
      by = rz * ux - rx * uz,
      bz = rx * uy - ry * ux;
    return m.set(rx, ux, bx, g(0, 0) + bx * d, ry, uy, by, g(0, 1) + by * d, rz, uz, bz, g(0, 2) + bz * d, 0, 0, 0, 1);
  }
  /** Обратно: где на дороге точка p из пространства. Верно рядом с машиной, где дорога ещё не сделала петлю */
  locate(p, out) {
    let d = -p.z;
    const g = (r, c) => this.row(d, r, c);
    for (let k = 0; k < 4; k++) {
      const x = p.x - g(0, 0),
        y = p.y - g(0, 1),
        z = p.z - g(0, 2),
        rx = g(1, 0),
        ry = g(1, 1),
        rz = g(1, 2),
        ux = g(2, 0),
        uy = g(2, 1),
        uz = g(2, 2),
        a = x * rx + y * ry + z * rz;
      out.set(a, x * ux + y * uy + z * uz, -d);
      const back = x * (ry * uz - rz * uy) + y * (rz * ux - rx * uz) + z * (rx * uy - ry * ux);
      d -= back / Math.max(0.35, 1 - g(1, 3) * a);
    }
    out.z = -d;
    return out;
  }
  /** Тот туннель, что впереди по взгляду */
  seenTunnel(s) {
    if (this.back === BACK) return this.nextTunnel(s);
    let t = null;
    for (const q of this.dig(s)) if (q[0] < s + 200 && q[1] > s - 900) t = q;
    return t;
  }
  lampNear(d) {
    return this.row(d, ROW.A, 2);
  }
  tunNear(d) {
    return this.row(d, ROW.A, 3);
  }
  ledNear(d) {
    return this.row(d, ROW.B, 0);
  }
  fogNear(d) {
    return this.row(d, ROW.B, 1);
  }
}
