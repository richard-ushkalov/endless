// Открывает dist/dev.html в headless Chromium и отдаёт страницу сценарию. Нужен всем тестам в браузере.
// o.still: игра не рисует сама ни одного кадра, сценарий шагает физику вызовом G.update.
// o.known: ошибки, которые сценарий вызывает нарочно. o.init: код, который выполнится до игры.
const launch = require('./browser.cjs');
const path = require('path');
const { pathToFileURL } = require('url');
module.exports = async function (fn, o = {}) {
  const b = await launch(['--enable-webgl', '--autoplay-policy=no-user-gesture-required', ...(o.args || [])]);
  const ctx = await b.newContext({
    viewport: { width: o.w || 1440, height: o.h || 810 },
    deviceScaleFactor: 1,
    ...(o.ctx || {}),
  });
  if (o.still) await ctx.addInitScript(() => (window.__manual = true));
  if (o.init) await ctx.addInitScript(o.init);
  const p = await ctx.newPage();
  if (launch.soft) p.setDefaultTimeout(300000); // процессор рисует кадр секундами
  const errs = [];
  const seen = {};
  let ready = false,
    die;
  const dead = new Promise((_, no) => {
    die = no;
  });
  dead.catch(() => {});
  p.on('console', m => {
    const t = m.text();
    if (launch.noise(t) || o.known?.test(t)) return;
    if (m.type() === 'error' || m.type() === 'warning' || o.log) {
      const k = t.slice(0, 160);
      seen[k] = (seen[k] || 0) + 1;
      if (seen[k] === 1) {
        errs.push(m.type() + ': ' + t);
        console.log('[' + m.type() + ']', t.slice(0, 2600));
      }
      if (!ready && t.startsWith('BOOT')) die(new Error('страница упала при загрузке'));
    }
  });
  p.on('pageerror', e => {
    errs.push('pageerror ' + e.message);
    console.log('[pageerror]', (e.stack || e.message).slice(0, 1200));
    if (!ready) die(new Error('страница упала при загрузке'));
  });
  const t0 = Date.now();
  try {
    const file = path.resolve(__dirname, `../dist/${process.env.PAGE || 'dev'}.html`);
    await p.goto(pathToFileURL(file).href + (o.hash || ''), { waitUntil: 'load' });
    await Promise.race([
      p.waitForFunction(() => window.__ready || (window.__blackbox && document.querySelector('#ui section')), null, {
        timeout: launch.boot,
      }),
      dead,
    ]);
    ready = true;
    console.log('готово за', Date.now() - t0, 'мс');
    await fn(p, errs, ctx);
  } catch (e) {
    console.log('ОШИБКА', e.message.slice(0, 600));
    process.exitCode = 1;
  } finally {
    await b.close();
  }
  console.log('ошибок в консоли:', errs.length);
  if (errs.length) process.exitCode = 1;
  return errs;
};
