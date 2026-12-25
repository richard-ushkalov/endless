// Заезд в реальном времени настоящими клавишами: node test/tools/fps.cjs [сек] [w h dpr]
const run = require('../run.cjs'),
  fs = require('fs');
const T = +(process.argv[2] || 30),
  W = +(process.argv[3] || 1440),
  H = +(process.argv[4] || 900),
  D = +(process.argv[5] || 2);
run(
  async (p, errs) => {
    await p.evaluate(fs.readFileSync(__dirname + '/../bot.js', 'utf8'));
    const st = () =>
      p.evaluate(() => ({
        st: __G.state,
        over: __G.over,
        s: __G.car.s | 0,
        v: (__G.car.vS * 3.6) | 0,
        cam: __G.cam,
        k: +__Q.k.toFixed(2),
        score: __G.score | 0,
        dmg: __G.car.dmg | 0,
      }));
    await p.evaluate(() => {
      const a = (window.__ft = []);
      let l = performance.now();
      const f = t => {
        a.push(t - l);
        l = t;
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    });
    const log = async n => console.log(n.padEnd(14), JSON.stringify(await st()));
    await p.waitForTimeout(1200);
    await log('меню');
    await p.keyboard.press('Enter');
    await p.waitForTimeout(500);
    await log('старт');
    await p.evaluate(() => {
      window.__b = __mkbot(0.5, 44);
      window.__want = { steer: 0, thr: 1, brk: 0, hb: 0 };
    });
    const down = {};
    const key = async (k, on) => {
      if (!!down[k] === on) return;
      down[k] = on;
      await p.keyboard[on ? 'down' : 'up'](k);
    };
    const t0 = Date.now();
    let step = 0;
    const ev = [
      [4, 'KeyC', 'камера капот'],
      [8, 'KeyC', 'камера сзади'],
      [12, 'KeyC', 'камера салон'],
      [14, 'KeyF', 'дальний'],
      [15, 'KeyH', 'сигнал'],
      [16, 'KeyP', 'пауза'],
      [17, 'KeyP', 'дальше'],
      [18, 'KeyU', 'без надписей'],
      [20, 'KeyU', 'с надписями'],
      [21, 'KeyM', 'без звука'],
      [22, 'KeyM', 'со звуком'],
      [23, 'KeyV', 'клип: начало'],
      [27, 'KeyV', 'клип: конец'],
      [28, 'KeyR', 'заново'],
    ];
    while ((Date.now() - t0) / 1000 < T) {
      const w = await p.evaluate(() => {
        if (__G.state === 'run') __b(__want);
        return { ...__want, st: __G.state };
      });
      await key('ArrowLeft', w.steer < -0.22);
      await key('ArrowRight', w.steer > 0.22);
      await key('ArrowUp', w.thr > 0.3);
      await key('ArrowDown', w.brk > 0.3);
      if (ev[step] && (Date.now() - t0) / 1000 > ev[step][0]) {
        await p.keyboard.press(ev[step][1], { delay: 60 });
        await p.waitForTimeout(120);
        await log(ev[step][2]);
        step++;
      }
      await p.waitForTimeout(30);
    }
    for (const k in down) await key(k, false);
    await log('конец');
    console.log(
      await p.evaluate(() => {
        const a = __ft.slice(60).sort((x, y) => x - y),
          q = f => a[(a.length * f) | 0].toFixed(1);
        return `кадров ${a.length}, медиана ${q(0.5)} мс, 95% ${q(0.95)}, 99% ${q(0.99)}, худший ${a[a.length - 1].toFixed(0)}, дольше 25 мс: ${((a.filter(x => x > 25).length / a.length) * 100).toFixed(1)}%, масштаб ${__Q.k.toFixed(2)}, холст ${__kit.renderer.domElement.width}x${__kit.renderer.domElement.height}`;
      }),
    );
  },
  { w: W, h: H, ctx: { deviceScaleFactor: D, viewport: { width: W, height: H } } },
);
