// Борт с прожектором: идёт низко над трассой и ведёт беглеца лучом. Снижается только там, где нечего задеть: над лесом,
// развязкой и туннелем уходит вверх и теряет его из виду, а резкое перестроение на секунду выводит из пятна света.
import * as THREE from 'three';
import { Build } from '../road/build.js';
import { clamp, damp, sat } from '../rng.js';
import { part, solid } from './bars.js';
import { VERT, STAND, FRAG } from '../draw/glsl.js';
import { KEEP_ALPHA } from '../draw/car/index.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z),
  HUB = V(0, 2.02, 0.1),
  BLADE = 5.1;

/** Сколько метров над землёй ему нужно: low — над открытой дорогой, выше фонарей (10,4 м) и путепроводов; wood — над самыми
 *  высокими соснами (28 м); knot — над верхним ярусом развязки с его фонарями */
const LOW = 16.5,
  OVER = { wood: 38, knot: 46 },
  ROOM = [-15.5, 3.5]; // между стенами леса КАДа винту свободно только здесь: x от оси, м

/** Тело вращения с изменчивым сечением. rows — [z, центр y, полуширина, полувысота, угловатость, цвет]. Цвет у
    каждой грани свой: номер материала между вершинами смешивать нельзя */
function loft(b, rows, N = 22) {
  const at = (r, a) => {
      const c = Math.cos(a),
        s = Math.sin(a),
        p = 2 / r[4];
      return [Math.sign(c) * Math.abs(c) ** p * r[2], r[1] + Math.sign(s) * Math.abs(s) ** p * r[3], r[0]];
    },
    P = rows.map(r => Array.from({ length: N + 1 }, (_, j) => at(r, (j / N) * Math.PI * 2))),
    normal = (i, j) => {
      const u = P[Math.min(rows.length - 1, i + 1)][j],
        d = P[Math.max(0, i - 1)][j],
        l = P[i][(j + 1) % N],
        r = P[i][(j - 1 + N) % N],
        e = [u[0] - d[0], u[1] - d[1], u[2] - d[2]],
        f = [l[0] - r[0], l[1] - r[1], l[2] - r[2]],
        n = [f[1] * e[2] - f[2] * e[1], f[2] * e[0] - f[0] * e[2], f[0] * e[1] - f[1] * e[0]],
        q = Math.hypot(...n) || 1;
      return n.map(x => x / q);
    };
  for (let i = 0; i < rows.length - 1; i++)
    for (let j = 0; j < N; j++) {
      const q = [P[i][j], P[i][j + 1], P[i + 1][j + 1], P[i + 1][j]],
        col =
          typeof rows[i][5] === 'function'
            ? rows[i][5](q[0].map((_, k) => (q[0][k] + q[1][k] + q[2][k] + q[3][k]) / 4))
            : rows[i][5],
        k = b.p.length / 3;
      for (const p of q) b.p.push(...p);
      b.n.push(...normal(i, j), ...normal(i, j + 1), ...normal(i + 1, j + 1), ...normal(i + 1, j));
      for (let e = 0; e < 4; e++) {
        b.c.push(...col);
        b.u.push(0, 0);
      }
      b.i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    }
  return b;
}
function body() {
  const b = new Build(),
    WHITE = [0.5, 0.51, 0.53, 38],
    BLUE = [0.01, 0.05, 0.22, 38],
    GLASS = [0.01, 0.012, 0.016, 37],
    STEEL = [0.2, 0.2, 0.21, 1],
    // окна кабины — тёмный глянец, по борту синяя полоса
    skin = ([x, y, z]) =>
      (z < -0.9 && y > 0.32 - (z + 2.6) * 0.1 && y < 1.32) ||
      (z > -0.75 && z < 0.9 && y > 0.52 && y < 1.2 && Math.abs(x) > 0.6)
        ? GLASS
        : y > 0.02 && y < 0.3
          ? BLUE
          : WHITE;
  const rows = [];
  for (const [z, y, w, h, p] of [
    [-2.72, 0.12, 0.02, 0.02, 2],
    [-2.66, 0.13, 0.26, 0.24, 2],
    [-2.5, 0.18, 0.47, 0.42, 2.1],
    [-2.2, 0.28, 0.66, 0.62, 2.3],
    [-1.8, 0.4, 0.8, 0.82, 2.5],
    [-1.35, 0.5, 0.89, 0.97, 2.7],
    [-0.8, 0.54, 0.93, 1.03, 2.9],
    [-0.3, 0.55, 0.94, 1.04, 3],
    [0.3, 0.55, 0.94, 1.04, 3],
    [0.9, 0.56, 0.92, 1.02, 2.9],
    [1.4, 0.62, 0.82, 0.92, 2.7],
    [1.9, 0.76, 0.62, 0.7, 2.4],
    [2.4, 0.9, 0.42, 0.48, 2.2],
    [3, 0.98, 0.29, 0.34, 2],
    [4.2, 1.04, 0.22, 0.26, 2],
    [5.6, 1.1, 0.17, 0.2, 2],
    [6.9, 1.16, 0.13, 0.16, 2],
    [7.0, 1.16, 0.01, 0.01, 2],
  ])
    rows.push([z, y, w, h, p, skin]);
  loft(b, rows, 28);
  // капот двигателей и втулка
  loft(
    b,
    [
      [-0.95, 1.5, 0.02, 0.02, 2, WHITE],
      [-0.8, 1.52, 0.34, 0.16, 2.2, WHITE],
      [-0.3, 1.56, 0.52, 0.3, 2.5, WHITE],
      [0.6, 1.58, 0.56, 0.32, 2.6, WHITE],
      [1.4, 1.5, 0.46, 0.28, 2.4, WHITE],
      [2.1, 1.3, 0.26, 0.18, 2, WHITE],
      [2.3, 1.24, 0.02, 0.02, 2, WHITE],
    ],
    18,
  );
  b.tube(V(0, 1.7, 0.1), V(0, 2.1, 0.1), 0.1, 0.07, STEEL, 10).tube(
    V(0, 1.96, 0.1),
    V(0, 2.1, 0.1),
    0.2,
    0.16,
    STEEL,
    12,
  );
  for (const x of [-0.3, 0.3]) b.tube(V(x, 1.62, 1.35), V(x * 1.5, 1.72, 1.85), 0.11, 0.12, STEEL, 10);
  // киль, стабилизатор, кольцо хвостового винта
  loft(
    b,
    [
      [6.3, 1.2, 0.03, 0.1, 2, BLUE],
      [6.6, 1.55, 0.05, 0.62, 2, BLUE],
      [7.0, 1.95, 0.05, 0.86, 2, BLUE],
      [7.35, 2.2, 0.035, 0.7, 2, WHITE],
      [7.55, 2.35, 0.01, 0.5, 2, WHITE],
    ],
    10,
  );
  b.box(0, 1.14, 5.7, 2.5, 0.045, 0.46, WHITE);
  for (const x of [-1.25, 1.25]) b.box(x, 1.16, 5.75, 0.035, 0.5, 0.52, BLUE);
  // полозья
  for (const x of [-1, 1]) {
    b.tube(V(x * 1.12, -1.02, -1.7), V(x * 1.12, -1.02, 1.5), 0.045, 0.045, STEEL, 8).tube(
      V(x * 1.12, -1.02, -1.7),
      V(x * 1.1, -0.86, -2.05),
      0.045,
      0.03,
      STEEL,
      8,
    );
    for (const z of [-0.95, 0.75]) b.tube(V(x * 1.12, -1.02, z), V(x * 0.55, -0.42, z), 0.036, 0.036, STEEL, 8);
  }
  // прожектор, навигационные огни, маяк
  b.tube(V(0.3, -0.62, -1.5), V(0.3, -0.78, -1.68), 0.17, 0.2, STEEL, 14).tube(
    V(0.3, -0.78, -1.68),
    V(0.3, -0.79, -1.69),
    0.18,
    0.01,
    [0.95, 0.98, 1, 25],
    14,
  );
  b.box(-1.27, 1.16, 5.5, 0.05, 0.05, 0.08, [1, 0.04, 0.02, 25]).box(
    1.27,
    1.16,
    5.5,
    0.05,
    0.05,
    0.08,
    [0.03, 1, 0.25, 25],
  );
  b.box(0, -0.53, 0.2, 0.12, 0.06, 0.12, [1, 0.03, 0.014, 18]);
  return b;
}
const DISC_VS =
  VERT +
  STAND +
  /* glsl */ `
out vec2 vD;
void main(){
  vD=uv;
  gl_Position=stand((modelMatrix*vec4(position,1.)).xyz);
}`;
const DISC_FS =
  FRAG +
  /* glsl */ `
in vec2 vD;
uniform float uSpin;
void main(){
  // лопасти смазаны выдержкой: четыре тёмных веера и блик на кромке
  float r=length(vD),a=atan(vD.y,vD.x),f=fract((a-uSpin)/(PI*.5));
  float k=smoothstep(1.,.97,r)*smoothstep(.03,.10,r)*(exp(-f*2.6)*.34+.05);
  outC=vec4(vec3(.010,.011,.013)*k+vec3(.05)*exp(-f*9.)*smoothstep(.94,.99,r)*step(r,1.),1.-k);
}`;

export class Heli {
  constructor(kit, police) {
    this.kit = kit;
    this.P = police;
    this.hull = part(kit, solid(body()));
    const disc = r => {
      const g = new THREE.CircleGeometry(r, 40);
      g.rotateX(-Math.PI / 2);
      const u = g.attributes.uv;
      for (let i = 0; i < u.count; i++)
        u.setXY(i, g.attributes.position.getX(i) / r, g.attributes.position.getZ(i) / r);
      const m = new THREE.Mesh(
        g,
        new THREE.ShaderMaterial({
          glslVersion: THREE.GLSL3,
          uniforms: { ...kit.shared, uSpin: { value: 0 } },
          vertexShader: DISC_VS,
          fragmentShader: DISC_FS,
          ...KEEP_ALPHA,
          side: THREE.DoubleSide,
        }),
      );
      m.frustumCulled = m.visible = m.matrixAutoUpdate = false;
      m.renderOrder = 60;
      kit.scene.add(m);
      return m;
    };
    this.rotor = disc(BLADE);
    this.tail = disc(0.62);
    this.reset();
  }
  reset() {
    this.on = false;
    this.p = V();
    this.v = V();
    this.a = { x: 0, s: 0 };
    this.lock = 0; // сколько секунд луч держит беглеца
    this.lost = 9;
    this.lamp = 0;
    this.yaw = this.roll = this.pitch = 0;
    this.q = 0;
  }
  /** Игрок свернул на другую дорогу: ось сместилась на dx */
  slide(dx) {
    this.p.x += dx;
    this.a.x += dx;
  }
  /** Где поперёк дороги винту есть место: над открытой дорогой, а у вантового моста — сбоку от пилонов */
  lane(s) {
    const T = this.P.road,
      type = T.on(s).type;
    if (T.nearBridge(s, 260)) return [44, 48];
    return type === 'field' ? [-9, 9] : ROOM;
  }
  /** На какой высоте сейчас ничего не заденет. Смотрит вперёд: набрать высоту он успевает не сразу */
  clear(c) {
    const T = this.P.road,
      [l, r] = this.lane(this.p.z);
    let h = LOW;
    if (this.p.x < l - 2 || this.p.x > r + 2) h = OVER.wood; // ещё не над дорогой
    for (let s = Math.min(this.p.z, c.s) - 40; s < Math.max(this.p.z, c.s) + 80 + 4.2 * Math.max(0, c.vS); s += 40) {
      const type = T.on(s).type;
      if (type === 'knot') return OVER.knot;
      if (type === 'grove' || type === 'alley' || T.tunnelAt(s)) h = OVER.wood;
    }
    return h;
  }
  /** Беглец в луче, или его видели только что */
  get sees() {
    return this.on && this.lost < 1.6;
  }
  step(G, dt) {
    const P = this.P,
      c = G.car,
      T = P.road,
      want = P.on && P.level >= 4 && G.state !== 'menu';
    if (!this.on) {
      if (!want || P.time < 6) return;
      this.on = true;
      this.leave = 0;
      this.p.set(c.x + 30, 90, c.s - 260);
      this.v.set(0, 0, c.vS + 10);
      this.a.x = c.x;
      this.a.s = c.s - 60;
      this.lost = 9;
    }
    this.leave = want ? 0 : this.leave + dt;
    const t = G.t,
      here = T.on(c.s).type,
      shade = here === 'grove' || here === 'alley', // кроны смыкаются: сверху дороги не видно
      hid = T.tunnelAt(c.s) || G.und > 0.5 || shade,
      away = this.leave > 0,
      [l, r] = this.lane(c.s),
      ground = Math.max(0, T.ground(this.p.x, clamp(this.p.z, c.s - 200, c.s + 400))),
      gx = away ? this.p.x + 60 : clamp(c.x * 0.5 - 5 + 5 * Math.sin(t * 0.23), l, r),
      gy = away ? 130 : ground + this.clear(c) + 1.2 * Math.sin(t * 0.31),
      gs = c.s + clamp(c.vS * 0.6, -14, 27) + 11 * Math.sin(t * 0.17) + (away ? -160 : 0);
    // пружина с запаздыванием: тяжёлая машина не дёргается
    const ax = clamp((gx - this.p.x) * 0.9 - this.v.x * 1.7, -7, 7),
      ay = clamp((gy - this.p.y) * 0.8 - this.v.y * 1.6, -5, 9),
      as = clamp((gs - this.p.z) * 0.8 - (this.v.z - c.vS) * 1.6, -11, 11);
    this.v.x += ax * dt;
    this.v.y += ay * dt;
    this.v.z += as * dt;
    this.p.addScaledVector(this.v, dt);
    if (this.p.z < c.s - 420) this.p.z = c.s - 420;
    this.pitch = damp(this.pitch, clamp(this.v.z * 0.0032 + as * 0.022, -0.3, 0.42), 2, dt);
    this.roll = damp(this.roll, clamp(-ax * 0.05, -0.4, 0.4), 2, dt);
    this.yaw = damp(this.yaw, clamp(this.v.x * 0.012, -0.5, 0.5) - 0.18 * Math.sign(this.p.x - c.x || 1), 1.2, dt);
    this.q = (this.q + dt * 41) % (Math.PI * 2);
    // луч идёт за машиной с опозданием
    const k = 1 - Math.exp(-dt * 2.1),
      ex = c.x + 1.1 * Math.sin(t * 0.9) + 0.6 * Math.sin(t * 2.3),
      es = c.s + c.vS * 0.42 + 1.6 * Math.sin(t * 0.7);
    this.a.x += (ex - this.a.x) * k;
    this.a.s += (es - this.a.s) * k + 0;
    if (Math.abs(this.a.s - c.s) > 90) this.a.s = c.s - 40 * Math.sign(c.vS || 1);
    const off = Math.hypot(this.a.x - c.x, (this.a.s - c.s) * 0.7);
    this.lamp = damp(this.lamp, hid || away ? 0 : 1, 5, dt);
    this.lost = !hid && !away && off < 7.5 ? 0 : this.lost + dt;
    if (away && (this.leave > 14 || Math.abs(this.p.z - c.s) > 380)) this.reset();
    if (this.tn !== hid) {
      if (hid && T.tunnelAt(c.s) && P.on) P.say('tunnel');
      this.tn = hid;
    }
  }
  draw(G) {
    const on = this.on;
    this.hull.visible = this.rotor.visible = this.tail.visible = on;
    if (!on) return;
    const sc = G.at,
      T = this.kit.track,
      d = this.p.z - sc,
      m = this.hull.matrix;
    m.compose(
      at.set(this.p.x, this.p.y, -d),
      quat.setFromEuler(eul.set(-this.pitch, -this.yaw, this.roll, 'YXZ')),
      one,
    );
    this.hull.matrixWorld.copy(m);
    const put = (o, p, turn, spin) => {
      o.matrix.copy(m).multiply(T1.makeTranslation(p.x, p.y, p.z));
      if (turn) o.matrix.multiply(T1.makeRotationZ(turn));
      o.matrixWorld.copy(o.matrix);
      o.material.uniforms.uSpin.value = spin;
    };
    put(this.rotor, HUB, 0, this.q);
    put(this.tail, TAIL, Math.PI / 2, (this.q * 3.7) % 6.283);
    const li = this.kit.pipe.lights,
      I = this.lamp,
      fog = T.fogNear(0);
    T.place(this.p.x, this.p.y - 0.8, d + 1.6, G.bd);
    if (I > 0.02) {
      const dx = this.a.x - this.p.x,
        dy = -this.p.y + 0.8,
        dz = -(this.a.s - this.p.z - 1.6),
        l = Math.hypot(dx, dy, dz),
        cam = this.kit.shared.uCam.value,
        // фонарь слепит, только когда луч смотрит в камеру
        e = Math.hypot(cam.x - G.bd.x, cam.y - G.bd.y, cam.z - G.bd.z) || 1,
        face = sat(((cam.x - G.bd.x) * dx + (cam.y - G.bd.y) * dy + (cam.z - G.bd.z) * dz) / (e * l)) ** 24,
        k = I * (55 + 420 * face);
      li.push({ x: G.bd.x, y: G.bd.y, z: G.bd.z, k: 0, r: 0.88 * k, g: 0.95 * k, b: k, d: Math.abs(d) * 0.5 });
      // пятно кладёт светильник прямо над целью: так круг на дороге ровный, с какой бы стороны ни висел борт
      this.kit.spots.add(T, this.a.x, 14, this.a.s - sc, 1500 * I, 1620 * I, 1750 * I, 1.5, 2);
      this.kit.shafts.wait.push([
        this.p.x + 0.3,
        this.p.y - 0.8,
        -(d + 1.6),
        dx / l,
        dy / l,
        dz / l,
        l,
        3.4,
        0.85,
        0.94,
        1,
        -I * (0.05 + 4 * fog), // сам луч в воздухе едва заметен: тумана он не делает
      ]);
    }
    if ((G.t * 0.9) % 1 < 0.07) li.push({ x: G.bd.x, y: G.bd.y, z: G.bd.z, k: 0, r: 300, g: 12, b: 6, d: 60 });
  }
}
const at = V(),
  one = V(1, 1, 1),
  eul = new THREE.Euler(),
  quat = new THREE.Quaternion(),
  T1 = new THREE.Matrix4(),
  TAIL = V(0.16, 1.62, 6.95);
