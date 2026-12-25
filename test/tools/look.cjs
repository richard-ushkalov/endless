// Рассмотреть что угодно: node test/tools/look.cjs ПАПКА '[{"n":"имя","js":"код с G и c","sec":2}]' [масштаб картинки]
// Ещё в списке: inp — что нажато, bot — рулит бот с таким мастерством, dbg — камера в любой точке (src/view/camera.js).
const run = require('../run.cjs'),
  fs = require('fs');
const out = process.argv[2],
  list = JSON.parse(process.argv[3]),
  scale = +(process.argv[4] || 1);
run(
  async p => {
    await p.evaluate(fs.readFileSync(__dirname + '/../bot.js', 'utf8'));
    await p.evaluate(k => {
      document.getElementById('ui').style.display = 'none';
      __resize(1440, 810, k);
    }, scale);
    for (const st of list) {
      const r = await p.evaluate(st => {
        const G = __G;
        if (st.js) new Function('G', 'c', st.js)(G, G.car);
        G.dbg = st.dbg || null;
        const inp = { steer: 0, thr: 1, brk: 0, hb: 0, ...(st.inp || {}) };
        const n = Math.round((st.sec || 0) * 60);
        const bot = st.bot ? (window.__b ??= __mkbot(st.bot, st.vmax || 56)) : null;
        for (let i = 0; i < n; i++) {
          if (bot) bot(inp);
          G.update(1 / 60, inp);
          if (i > n - 7) {
            __present(G, 1 / 60);
            G.osd.draw(1 / 15, __hud(G));
          }
        }
        if (!n) {
          const z = G.ts;
          G.dtS = 0;
          for (let i = 0; i < 3; i++) {
            G.cut = true;
            __present(G, 1 / 60);
          }
          G.osd.draw(1, __hud(G));
        }
        return `${G.state} s=${G.car.s | 0} x=${G.car.x.toFixed(1)} v=${(G.car.vS * 3.6) | 0} dmg=${G.car.dmg | 0}`;
      }, st);
      await p.screenshot({ path: `${out}/${st.n}.jpg`, type: 'jpeg', quality: 90 });
      console.log(st.n, r);
    }
  },
  {
    still: true,
    ...(process.env.DSF
      ? { ctx: { deviceScaleFactor: +process.env.DSF, viewport: { width: 1440, height: 810 } } }
      : {}),
  },
);
