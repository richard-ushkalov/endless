// Ищем «битые» пиксели: отрицательные, NaN и бесконечные значения в HDR-буферах. node test/pixels.cjs [s0 s1 step cam]
const run = require('./run.cjs'),
  fs = require('fs');
const [s0, s1, step, cam] = [
  +(process.argv[2] || 200),
  +(process.argv[3] || 6000),
  +(process.argv[4] || 230),
  +(process.argv[5] || 2),
];
run(
  async p => {
    await p.evaluate(fs.readFileSync(__dirname + '/bot.js', 'utf8'));
    await p.evaluate(() => {
      document.getElementById('ui').style.display = 'none';
      __resize(960, 540, 1);
    });
    const res = await p.evaluate(
      ([s0, s1, step, cam]) => {
        const G = __G,
          P = __kit.pipe,
          out = [];
        const h2f = h => {
          const s = h >> 15 ? -1 : 1,
            e = (h >> 10) & 31,
            f = h & 1023;
          return e === 31
            ? f
              ? NaN
              : s * Infinity
            : e
              ? s * 2 ** (e - 15) * (1 + f / 1024)
              : (s * 2 ** -14 * f) / 1024;
        };
        const scan = (name, t) => {
          const w = t.width,
            h = t.height,
            a = new Uint16Array(w * h * 4);
          __kit.renderer.readRenderTargetPixels(t, 0, 0, w, h, a);
          let n = 0,
            mn = 0,
            X = 0,
            Y = 0,
            mx = 0;
          for (let i = 0; i < a.length; i++) {
            if ((i & 3) === 3) continue;
            const q = a[i];
            if (q < 0x7c00) {
              if (q > mx) mx = q;
              continue;
            }
            if (q === 0x8000) continue;
            const v = h2f(q);
            if (v > -1e-4) continue;
            n++;
            if (!(v >= mn)) {
              mn = v;
              X = (i >> 2) % w;
              Y = h - 1 - (((i >> 2) / w) | 0);
            }
          }
          return n
            ? name +
                ': ' +
                n +
                ' шт, мин ' +
                (+mn).toPrecision(3) +
                ' в (' +
                (X / w).toFixed(3) +
                ', ' +
                (Y / h).toFixed(3) +
                ')'
            : null;
        };
        G.reset(34034);
        G.begin();
        let k = 0;
        for (let s = s0; s < s1; s += step) {
          G.car.start(1.8, s, 44);
          G.tr.reset(34034);
          G.tr.fill(G.car, true);
          G.cut = true;
          G.cam = cam;
          for (let i = 0; i < 6; i++) {
            G.update(1 / 60, { steer: 0, thr: 0.6, brk: 0, hb: 0 });
            __present(G, 1 / 60);
          }
          k++;
          const r = [
            scan('сцена', P.scn),
            scan('ореол', P.hal),
            scan('отражение', P.refl),
            scan('bloom', P.blu[0]),
            cam === 0 ? scan('салон', P.cab) : null,
          ].filter(Boolean);
          if (r.length) out.push(Math.round(s) + ' м: ' + r.join('; '));
        }
        return { k, out };
      },
      [s0, s1, step, cam],
    );
    console.log('мест проверено: ' + res.k + ', с битыми пикселями: ' + res.out.length);
    if (res.out.length) {
      console.log(res.out.join('\n'));
      process.exitCode = 1;
    }
  },
  { still: true },
);
