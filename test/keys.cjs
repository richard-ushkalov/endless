// Настоящие клавиши и кнопки меню в реальном времени: node test/keys.cjs
const run = require('./run.cjs');
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? '  да ' : ' НЕТ ', n, x);
};
run(
  async (p, errs) => {
    const st = () =>
      p.evaluate(() => {
        const G = __G,
          d = G.car.driver;
        return {
          state: G.state,
          over: G.over,
          v: +(G.car.vS * 3.6).toFixed(1),
          s: +G.car.s.toFixed(1),
          gear: d.gear,
          manual: d.manual,
          help: d.help,
          sway: G.sway,
          cam: G.cam,
          hand: +d.hand.toFixed(2),
          hud: __hud(G).gear,
          yaw: +(G.car.psi * 57.3).toFixed(1),
          rpm: G.car.rpm | 0,
        };
      });
    let a;
    const wait = ms => p.waitForTimeout(ms),
      key = (k, ms = 70) => p.keyboard.press(k, { delay: ms });
    const toast = () => p.evaluate(() => document.querySelector('.toast')?.textContent || '');
    await wait(700);
    /** Подождать столько секунд игры: под нагрузкой кадры идут реже, и по часам на стене машина не успевает */
    const play = async s => {
      const t0 = await p.evaluate(() => __G.t);
      await p.waitForFunction(t => __G.t > t, t0 + s, { timeout: 30000 });
    };
    /** Пустое шоссе, машина едет: дальше проверяем только управление */
    const road = (x, s, v) =>
      p.evaluate(
        ([x, s, v]) => {
          const t = __G.tr;
          t.density = () => 0;
          for (const q of t.cars) t.hide(q);
          __G.car.start(x, s, v);
        },
        [x, s, v],
      );
    {
      const m = await st();
      ok('открылось меню над пустой дорогой', m.state === 'tour' && !m.rpm, `${m.state}, ${m.rpm} об/мин`);
    }
    const chosen = () => p.evaluate(() => document.querySelector('#ui .on')?.dataset.a || '');
    for (let i = 0; i < 8 && (await chosen()) !== 'keys'; i++) await key('ArrowDown');
    await key('Enter');
    await wait(120);
    const page = () => p.evaluate(() => document.querySelector('#ui section')?.dataset.page || '');
    ok('стрелками до «управления»', (await page()) === 'keys', await page());
    await key('Escape');
    await wait(120);
    ok('Esc возвращает в меню', (await page()) === 'menu');
    await key('Enter');
    await wait(1100);
    {
      const m = await st();
      ok('Enter — площадка, машина заперта', m.state === 'menu' && !m.rpm && (await page()) === 'lot', m.state);
    }
    await key('Escape');
    await wait(1100);
    ok('Esc с площадки — снова меню', (await st()).state === 'tour' && (await page()) === 'menu');
    await key('Enter');
    await wait(1100);
    await key('Enter');
    await wait(400);
    ok('Enter — пошёл к машине', (await st()).state === 'start' && !(await page()));
    await wait(1200);
    await key('Enter');
    await wait(300);
    {
      const m = await st();
      ok(
        'ещё раз Enter — сразу за рулём, мотор работает',
        m.state === 'run' && m.rpm > 500,
        `${m.state}, ${m.rpm} об/мин`,
      );
    }
    await p.keyboard.down('ArrowUp');
    await wait(1500);
    await p.keyboard.up('ArrowUp');
    {
      const m = await st();
      ok('с площадки трогается', m.v > 8 && m.s > -111, `${m.v} км/ч`);
    }
    await road(-1.8, 300, 25);
    await p.keyboard.down('ArrowUp');
    await wait(2500);
    a = await st();
    ok('газ разгоняет', a.v > 95, a.v + ' км/ч, передача ' + a.gear);
    await key('KeyE');
    await wait(120);
    const t1 = await toast();
    await wait(700);
    let b = await st();
    ok(
      'E — передача выше, своя коробка',
      b.manual && b.gear === a.gear + 1 && /механика/.test(t1),
      `${a.gear} → ${b.gear}, «${t1}»`,
    );
    await key('KeyQ');
    await wait(120);
    await key('KeyQ');
    await wait(120);
    await key('KeyQ');
    await wait(200);
    ok('Q на слишком большом ходу — отказ и слова почему', /перекрутит/.test(await toast()), await toast());
    await wait(1200);
    a = await st();
    await p.keyboard.up('ArrowUp');
    await p.keyboard.down('ArrowDown');
    for (let q = 0; q < 60 && (await st()).v > 85; q++) await wait(50);
    await p.keyboard.up('ArrowDown');
    b = await st();
    await key('KeyQ');
    await wait(700);
    a = b;
    b = await st();
    ok('Q — передача ниже', b.gear === a.gear - 1, `${a.gear} → ${b.gear} при ${a.v} км/ч`);
    await p.keyboard.down('ArrowUp');
    await key('KeyE');
    await wait(700);
    let c = await st();
    ok('E — снова выше', c.gear === b.gear + 1, `${b.gear} → ${c.gear}`);
    await key('KeyT');
    await wait(200);
    ok('T возвращает автомат', !(await st()).manual, await toast());
    await p.keyboard.up('ArrowUp');
    await p.keyboard.down('ArrowDown');
    let t0 = Date.now(),
      r = null;
    while (Date.now() - t0 < 9000) {
      const q = await st();
      if (q.v < 0.8 && !r) r = Date.now();
      if (q.gear === -1) {
        ok(
          'держу ↓: остановился и включил заднюю',
          true,
          r ? `через ${((Date.now() - r) / 1000).toFixed(1)} с после остановки, на экране ${q.hud}` : '',
        );
        break;
      }
      await wait(40);
    }
    const s0 = (await st()).s;
    await wait(2600);
    a = await st();
    ok('едет назад', a.v < -12 && a.s < s0 - 4, `${a.v} км/ч, сдал ${(s0 - a.s).toFixed(1)} м`);
    await p.keyboard.up('ArrowDown');
    await p.keyboard.down('ArrowUp');
    await wait(3200);
    a = await st();
    ok('↑ снова вперёд', a.v > 12 && a.gear >= 1, `${a.v} км/ч, передача ${a.gear}`);
    await play(2.5);
    await p.keyboard.down('ArrowRight');
    await p.keyboard.down('Space');
    await play(1.3);
    a = await st();
    ok('ручник срывает в занос', Math.abs(a.yaw) > 25, `${a.yaw}°`);
    await p.keyboard.up('Space');
    await p.keyboard.up('ArrowRight');
    await p.keyboard.up('ArrowUp');
    await key('KeyP');
    await wait(200);
    ok('P — пауза', (await st()).state === 'pause');
    await p.click('button[data-a="set"]');
    await wait(120);
    const click = async n => {
      await p.click(`button[data-id="${n}"]`);
      await wait(80);
      return p.evaluate(n => document.querySelector(`button[data-id="${n}"] b`).textContent, n);
    };
    let v = await click('cam.sway');
    a = await st();
    ok('качка камеры выключается', v === 'нет' && a.sway < 0.5, `«${v}», ${a.sway}`);
    v = await click('ctl.help');
    a = await st();
    ok('помощь водителя выключается', v === 'нет' && !a.help, `«${v}»`);
    await key('Escape');
    await wait(120);
    ok('Esc из настроек — в паузу', (await page()) === 'pause' && (await st()).state === 'pause');
    await p.click('button[data-a="resume"]');
    await wait(200);
    ok('«Ехать дальше» продолжает', (await st()).state === 'run');
    for (const [k, n] of [
      ['KeyC', 1],
      ['KeyC', 0],
    ]) {
      await key(k);
      await wait(120);
      ok('C — камера ' + n, (await st()).cam === n);
    }
    for (const k of ['KeyF', 'KeyH', 'KeyM', 'KeyM', 'KeyU', 'KeyU', 'KeyN']) {
      await key(k);
      await wait(90);
    }
    ok('F H M U N без ошибок', errs.length === 0);
    await key('KeyR');
    await wait(300);
    a = await st();
    ok('R — сразу заново', a.state === 'run' && a.s < 60, a.s + ' м');
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => window.__ready, null, { timeout: require('./browser.cjs').boot });
    a = await st();
    ok('настройки пережили перезагрузку', a.sway < 0.5 && !a.help);
    // финиш: в отбойник на полном ходу
    await key('Enter');
    await wait(1100);
    await key('Enter');
    await wait(200);
    await key('Enter');
    await wait(200);
    await p.evaluate(() => {
      const G = __G;
      G.tr.density = () => 0;
      for (const q of G.tr.cars) G.tr.hide(q);
      G.car.start(2, 400, 48);
      G.car.reset(2, 400, 0.5, 48);
    });
    await p.keyboard.down('ArrowUp');
    t0 = Date.now();
    while (Date.now() - t0 < 16000 && !(await st()).over) await wait(100);
    await p.keyboard.up('ArrowUp');
    await wait(500);
    const txt = await p.evaluate(() => document.querySelector('#ui section')?.innerText.replace(/\s+/g, ' ') || '');
    ok(
      'после аварии — итоги',
      /дистанция/.test(txt),
      `через ${((Date.now() - t0) / 1000).toFixed(1)} с: ${txt.slice(0, 150)}`,
    );
    await key('Enter');
    await wait(400);
    a = await st();
    ok('Enter — ещё раз', a.state === 'run' && !a.over);
    // геймпад: настоящего здесь нет, подставляем его состояние
    await p.evaluate(() => {
      const pad = { axes: [0, 0, 0, 0], buttons: Array.from({ length: 16 }, () => ({ value: 0, pressed: false })) };
      navigator.getGamepads = () => [pad];
      window.__pad = (i, v) => (pad.buttons[i] = { value: v, pressed: v > 0.5 });
      window.__stick = (x, y) => pad.axes.splice(0, 2, x, y);
    });
    const push = async i => {
      await p.evaluate(i => __pad(i, 1), i);
      await wait(60);
      await p.evaluate(i => __pad(i, 0), i);
      await wait(60);
    };
    await p.evaluate(() => __pad(7, 1));
    await wait(700);
    a = await st();
    await p.evaluate(() => __pad(7, 0));
    ok('геймпад: курок — газ', a.v > 3, `${a.v} км/ч`);
    await push(9);
    ok('Start — пауза', (await st()).state === 'pause');
    const was = await chosen();
    await push(13);
    await push(13);
    const now = await chosen();
    await push(12);
    await p.evaluate(() => __stick(0, 1));
    await wait(60);
    await p.evaluate(() => __stick(0, 0));
    await wait(60);
    ok('крестовина и стик ходят по меню', was !== now && (await chosen()) === now, `${was} → ${now}`);
    await push(1);
    ok('B — назад, в заезд', (await st()).state === 'run');
    console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
    if (bad) process.exitCode = 1;
  },
  { w: 960, h: 540 },
);
