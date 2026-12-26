// Выхлоп: пар на холоде, копоть фур под нагрузкой и хлопки с огнём, когда на высоких оборотах сбросили газ.
import * as THREE from 'three';
import { sat } from '../rng.js';

const p = new THREE.Vector3(),
  R = Math.random;

export class Exhaust {
  constructor(kit) {
    this.kit = kit;
    this.reset();
  }
  reset() {
    this.heat = 0; // сколько несгоревшего топлива накопилось в трубе
    this.left = 0; // хлопков осталось в очереди
    this.wait = 0;
    this.gas = 0;
  }
  draw(G, ds, all, out) {
    if (ds <= 0) return;
    const c = G.car,
      tips = this.kit.models.hero.meta.exhaust || [],
      gas = c.ctl.throttle;
    if (!c.wreck) {
      this.pops(G, ds, gas, tips, out);
      if (out && c.engine) {
        const v = Math.abs(c.vS),
          n = ds * tips.length * (6.5 * sat(1 - v / 24) + 7 * gas * sat(1 - v / 45));
        this.puff(G, G.hero, c.v, tips, n, 0.2 + 0.06 * gas, 0);
      }
    }
    for (const o of all) {
      const d = o.s - c.s;
      if (d > 55 || d < -14 || o.dir < 0 || (o.state !== 'drive' && o.state !== 'cross')) continue;
      const v = o.v,
        push = sat(((o.a ?? 0) - 0.15) / 1.2);
      if (o.big) {
        if (push > 0.05) this.puff(G, o.view, { x: 0, z: -v }, STACK, ds * 16 * push, 0.12 + 0.16 * push, 7);
      } else {
        const m = o.view.meta.exhaust;
        if (m) this.puff(G, o.view, { x: 0, z: -v }, m, ds * m.length * 6 * sat(1.15 - v / 24), 0.18, 0);
      }
    }
  }
  /** Сброс газа после полного хода: топливо догорает в трубе */
  pops(G, ds, gas, tips, out) {
    const c = G.car,
      hot = c.rpm > 3900 && gas > 0.6;
    this.heat = hot ? Math.min(1, this.heat + ds * 1.6) : Math.max(0, this.heat - ds * 0.55);
    if (this.gas > 0.55 && gas < 0.25 && this.heat > 0.35 && c.rpm > 3600) {
      this.left = 1 + Math.floor(R() * 2.4 + this.heat * 1.6);
      this.wait = 0.02 + 0.05 * R();
    }
    this.gas = gas < this.gas ? Math.max(gas, this.gas - ds * 9) : gas;
    if (this.left <= 0 || (this.wait -= ds) > 0) return;
    this.left--;
    this.wait = 0.045 + 0.13 * R() * R();
    this.heat *= 0.8;
    const k = 0.45 + 0.55 * R();
    G.emit('pop', k);
    if (out) this.flame(G, tips, k);
  }
  flame(G, tips, k) {
    const F = this.kit.fx,
      M = G.hero.mesh.matrix,
      e = M.elements,
      v = G.car.v,
      only = R() < 0.4 ? (R() < 0.5 ? -1 : 1) : 0;
    for (const t of tips) {
      if (only && t[0] * only < 0) continue;
      const len = (0.16 + 0.3 * R()) * k;
      for (let i = 0; i < 5; i++) {
        const q = i / 4;
        p.set(t[0], t[1], t[2] + 0.03 + len * q).applyMatrix4(M);
        F.add({
          kind: 6,
          x: p.x,
          y: p.y + 0.01 * q,
          z: p.z - G.car.s,
          vx: v.x + e[8] * 2.4,
          vy: 0.2,
          vz: v.z + e[10] * 2.4,
          size: (0.035 + 0.05 * q * (1.4 - q)) * (0.8 + 0.6 * k),
          grow: 0.5,
          life: 0.05 + 0.05 * R() + 0.02 * q,
          r: 26 - 6 * q,
          g: 12 - 8 * q,
          b: 9 * (1 - q) ** 3 + 1.2,
          drag: 0,
        });
      }
    }
  }
  puff(G, view, v, tips, n, a, kind) {
    const F = this.kit.fx,
      M = view.mesh.matrix;
    for (let q = n + R(); q >= 1; q--) {
      const t = tips[Math.floor(R() * tips.length)];
      p.set(t[0], t[1], t[2] + 0.05).applyMatrix4(M);
      const back = kind ? 0.2 : 1.1;
      F.add({
        kind,
        x: p.x,
        y: p.y,
        z: p.z - G.car.s,
        vx: v.x * 0.5 + (R() - 0.5) * 0.3,
        vy: kind ? 1.5 + R() : 0.12 + 0.2 * R(),
        vz: v.z * 0.6 + back,
        size: kind ? 0.12 : 0.05,
        grow: (kind ? 1.3 : 0.7) * (0.8 + 0.5 * R()),
        life: (kind ? 1.1 : 0.95) * (0.7 + 0.7 * R()),
        a,
        // у бампера пар подсвечен задними фонарями
        r: kind ? 0 : 0.055,
        g: kind ? 0 : 0.004,
        b: kind ? 0 : 0.003,
        vr: (R() - 0.5) * 1.5,
        drag: 1.5,
        grav: kind ? -0.4 : -0.35,
      });
    }
  }
}
/** Труба фуры за кабиной */
const STACK = [[1.05, 3.1, -4.9]];
