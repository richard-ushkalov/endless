// Как ходит голова водителя: размах движения салона в кадре по полосам частот — рядом с замером настоящей записи.
// 1 % ширины кадра — это примерно 1,1°; сдвиг головы пересчитан в угол для торпедо в 0,8 м
const run = require('../run.cjs'),
  fs = require('fs');
const T = +(process.argv[2] || 40);
const REAL = {
  calm: { x: [0.45, 0.1, 0.07, 0.04, 0.025], y: [0.22, 0.15, 0.14, 0.05, 0.04], roll: [0.39, 0.08, 0.05, 0.03, 0.02] },
  hard: { x: [5.1, 1.7, 0.25, 0.09, 0.07], y: [1.5, 0.9, 0.33, 0.14, 0.11], roll: [4.7, 1.9, 0.38, 0.19, 0.17] },
};
const BAND = [
  [0.02, 0.5],
  [0.5, 1.5],
  [1.5, 3],
  [3, 6],
  [6, 15],
];
const rms = a => {
  const n = a.length,
    m = a.reduce((p, q) => p + q, 0) / n,
    out = BAND.map(() => 0);
  for (let k = 1; k < n / 2; k++) {
    const f = (k * 60) / n,
      b = BAND.findIndex(([l, h]) => f >= l && f < h);
    if (b < 0) continue;
    let c = 0,
      s = 0;
    for (let i = 0; i < n; i++) {
      const w = (2 * Math.PI * k * i) / n;
      c += (a[i] - m) * Math.cos(w);
      s += (a[i] - m) * Math.sin(w);
    }
    out[b] += (2 * (c * c + s * s)) / (n * n);
  }
  return out.map(Math.sqrt);
};
run(async p => {
  await p.evaluate(fs.readFileSync(__dirname + '/../bot.js', 'utf8'));
  for (const [name, lvl, vmax] of [
    ['calm', 0, 30],
    ['hard', 1, 52],
  ]) {
    // спокойно — это просто ровно ехать в своей полосе, как в той части записи
    const r = await p.evaluate(
      ([T, lvl, vmax]) => {
        window.__manual = true;
        __kit.pipe.render = () => {}; // картинка не нужна, только положение камеры
        const G = __G,
          bot = __mkbot(lvl, vmax),
          inp = { steer: 0, thr: 0, brk: 0, hb: 0 },
          X = [],
          Y = [],
          R = [],
          D = 180 / Math.PI;
        let n = 0,
          runs = 0;
        const calm = !lvl,
          dens = G.tr.density;
        G.reset(7);
        G.begin();
        if (calm) {
          G.tr.density = () => 0;
          for (const o of G.tr.cars) G.tr.hide(o);
          G.car.start(-1.8, 300, vmax);
        }
        let ay = 0,
          k = 0,
          turns = 0,
          side = 0;
        while (X.length < T * 60 && runs < 12) {
          if (G.state !== 'run') {
            G.reset(7 + ++runs * 13);
            G.begin();
            n = 0;
          }
          if (calm) {
            // живой водитель держит педаль, а не включает и выключает газ: иначе голова кивает от самой проверки
            inp.thr = Math.max(0, Math.min(1, 0.25 + (vmax - G.car.vS) * 0.12));
            inp.steer = (-1.8 - G.car.x) * 0.06 - G.car.psi * G.car.vS * 0.03;
          } else bot(inp);
          G.update(1 / 60, inp);
          {
            const e = G.car.R.elements,
              A = G.car.acc,
              l = e[0] * A.x + e[1] * A.y + e[2] * A.z;
            ay += l * l;
            k++;
            const sd = l > 3 ? 1 : l < -3 ? -1 : 0;
            if (sd && sd !== side) {
              side = sd;
              turns++;
            }
          }
          if (++n < 180) continue;
          // где на самом деле торпедо в кадре: камера относительно кузова
          __present(G, 1 / 60);
          const b = __kit.cockpit.car.clone().invert(),
            V3 = G.eye.constructor,
            f = new V3(0, 0, -1).applyQuaternion(G.q).transformDirection(b),
            r = new V3(1, 0, 0).applyQuaternion(G.q).transformDirection(b),
            e = G.eye.clone().applyMatrix4(b);
          X.push(((Math.atan2(f.x, -f.z) + Math.atan(e.x / 0.8)) * D) / 1.1);
          Y.push(((Math.asin(f.y) - Math.atan(e.y / 0.8)) * D) / 1.1);
          R.push(-Math.asin(r.y) * D);
        }
        G.tr.density = dens;
        return { X, Y, R, runs, ay: Math.sqrt(ay / k), turns };
      },
      [T, lvl, vmax],
    );
    console.log(
      `\n${name}: кадров ${r.X.length}, аварий ${r.runs}, боковое ${(r.ay / 9.81).toFixed(2)} g, перекладок ${r.turns}`,
    );
    for (const [k, a] of [
      ['x', r.X],
      ['y', r.Y],
      ['roll', r.R],
    ])
      console.log(
        k.padEnd(5),
        'игра',
        rms(a)
          .map(x => x.toFixed(3).padStart(7))
          .join(''),
        '  запись',
        REAL[name][k].map(x => x.toFixed(3).padStart(7)).join(''),
        '  макс',
        Math.max(...a.map(Math.abs)).toFixed(1),
      );
  }
});
