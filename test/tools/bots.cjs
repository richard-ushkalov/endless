// Много заездов бота без картинки: где кончаются, сколько очков, нет ли NaN
const run = require('../run.cjs'),
  fs = require('fs');
const N = +(process.argv[2] || 8),
  skill = +(process.argv[3] || 0.7),
  vmax = +(process.argv[4] || 58),
  sec = +(process.argv[5] || 240);
run(async p => {
  await p.evaluate(fs.readFileSync(__dirname + '/../bot.js', 'utf8'));
  const r = await p.evaluate(
    async ([N, skill, vmax, sec]) => {
      window.__manual = true;
      const G = __G,
        out = [];
      let tick = 0,
        tt = performance.now();
      for (let i = 0; i < N; i++) {
        G.reset(1000 + i * 77);
        G.begin();
        const bot = __mkbot(skill, vmax),
          inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
        let t = 0,
          why = '',
          dens = 0,
          dn = 0,
          mad = 0;
        G.ev.mad = () => mad++;
        G.ev.hit = (k, w) => {
          why = w + ' ' + k.toFixed(2);
        };
        while (t < sec && G.state === 'run') {
          bot(inp);
          G.update(1 / 60, inp);
          t += 1 / 60;
          tick++;
          if ((tick & 31) === 0) {
            dn++;
            dens += G.tr.cars.filter(o => o.state !== 'off' && o.s > G.car.s && o.s < G.car.s + 200).length;
          }
        }
        const c = G.car;
        out.push([
          i,
          Math.round(t),
          (c.s / 1000).toFixed(2) + 'км',
          Math.round((c.s / t) * 3.6) + 'км/ч',
          'очки ' + Math.round(G.score),
          'взято ' + G.taken,
          'серия ' + G.bestCombo,
          'кузов ' + Math.round(100 - c.dmg),
          'впереди ' + (dens / dn).toFixed(1),
          'сигналов ' + mad,
          G.state,
          why,
          Number.isFinite(c.s) ? '' : 'NaN',
        ]);
      }
      return { out, us: (((performance.now() - tt) / tick) * 1000).toFixed(0) };
    },
    [N, skill, vmax, sec],
  );
  for (const l of r.out) console.log(l.join('  '));
  console.log('мкс на кадр физики:', r.us);
});
