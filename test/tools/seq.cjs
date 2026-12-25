// Лента кадров: node test/tools/seq.cjs ПАПКА 'js с G и c' '{"steer":1}' 0.1,0.3,0.6 '{"cabin":1,...}' — что видно в каждый из моментов.
// js может вернуть функцию (t, inp, G, c): она вызывается перед каждым шагом
const run = require('../run.cjs');
const [, , out, js, inp = '{}', times = '0.2,0.4,0.6,0.8', dbg = 'null'] = process.argv;
run(
  async p => {
    await p.evaluate(require('fs').readFileSync(__dirname + '/../bot.js', 'utf8'));
    await p.evaluate(() => {
      document.getElementById('ui').style.display = 'none';
      __resize(1440, 810, 1);
    });
    await p.evaluate(
      ([js, inp, dbg]) => {
        const G = __G;
        window.__inp = { steer: 0, thr: 0, brk: 0, hb: 0, ...JSON.parse(inp) };
        window.__cb = new Function('G', 'c', js)(G, G.car);
        G.dbg = JSON.parse(dbg);
        window.__T = 0;
      },
      [js, inp, dbg],
    );
    for (const t of times.split(',').map(Number)) {
      const r = await p.evaluate(t => {
        const G = __G,
          c = G.car;
        while (window.__T < t - 1e-6) {
          window.__cb?.(window.__T, window.__inp, G, c);
          G.update(1 / 60, window.__inp);
          __present(G, 1 / 60);
          G.osd.draw(1 / 60, __hud(G));
          window.__T += 1 / 60;
        }
        const h = G.kit.cockpit.hands;
        return `${G.state} v=${(c.vS * 3.6).toFixed(0)} руль=${c.driver.wheel.toFixed(2)} передача=${c.driver.gear} рука=${c.driver.hand.toFixed(2)} ${h.arms.map(a => (a.loose.on ? 'сорвана ' + JSON.stringify(a.loose.broken) + ` сила ${a.loose.force.toFixed(1)} кисть ${a.loose.p[2].toArray().map(x => x.toFixed(2))}` : 'обод ' + (a.last * 57.3).toFixed(0) + '°')).join(' | ')}`;
      }, t);
      await p.screenshot({
        path: `${out}/t${String(Math.round(t * 1000)).padStart(5, '0')}.jpg`,
        type: 'jpeg',
        quality: 88,
      });
      console.log(t, r);
    }
  },
  { still: true },
);
