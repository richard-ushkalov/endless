// Игра на телефоне в реальном времени: касания, наклон, поворот экрана, вырез. Пальцы и вырез подделывает браузер,
// а события датчика шлёт сама проверка: в браузере без окна он молчит.
// node test/touch.cjs
const run = require('./run.cjs');
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? '  да ' : ' НЕТ ', n, x);
};
const LAND = { width: 844, height: 390 },
  PORT = { width: 390, height: 844 };
const RAD = Math.PI / 180;
/** Углы датчика у телефона, повёрнутого как баранка на deg вправо и откинутого назад на back; lie — картинка лежит боком */
const pose = (deg, back, lie) => {
  const r = Math.sin(deg * RAD) * Math.cos(back * RAD),
    u = Math.cos(deg * RAD) * Math.cos(back * RAD),
    z = Math.sin(back * RAD),
    [x, y] = lie ? [u, r] : [-r, u];
  return { alpha: 0, beta: Math.asin(y) / RAD, gamma: Math.atan2(-x, z) / RAD };
};

run(
  async (p, errs, ctx) => {
    const cdp = await ctx.newCDPSession(p),
      wait = ms => p.waitForTimeout(ms),
      lean = (deg, back, lie) =>
        p.evaluate(
          q => {
            window.__pose = q;
            window.__sensor ??= setInterval(
              () => dispatchEvent(new DeviceOrientationEvent('deviceorientation', window.__pose)),
              16,
            );
          },
          pose(deg, back, lie),
        ),
      fingers = (type, ...at) =>
        cdp.send('Input.dispatchTouchEvent', { type, touchPoints: at.map(([x, y], id) => ({ x, y, id })) }),
      st = () =>
        p.evaluate(() => {
          const G = __G,
            c = document.getElementById('c'),
            q = c.getBoundingClientRect(),
            pipe = __kit.pipe;
          return {
            state: G.state,
            page: __ui.cur,
            hands: __inp.hands,
            yaw: +(G.car.psi * 57.3).toFixed(1), // курс: сама баранка на выходе из поворота отыгрывает назад
            v: +(G.car.vS * 3.6).toFixed(1),
            x: +G.car.x.toFixed(2),
            cam: G.cam,
            flash: G.flashT > 0,
            brake: +G.car.driver.brake.toFixed(2),
            toast: document.querySelector('.toast')?.textContent || '',
            fits: Math.abs(q.width - innerWidth) < 1 && Math.abs(q.height - innerHeight) < 1 && !scrollX && !scrollY,
            round: +(pipe.cam.aspect / (q.width / q.height)).toFixed(3), // 1 — круг на приборах остаётся кругом
            osd: +(G.osd.W / G.osd.H / (q.width / q.height)).toFixed(3),
            size: `${pipe.w}×${pipe.h}`,
            level: __kit.pipe.samples,
            pad: G.osd.pad.map(Math.round),
          };
        }),
      road = (x, v) =>
        p.evaluate(
          ([x, v]) => {
            const t = __G.tr;
            t.density = () => 0;
            for (const q of t.cars) t.hide(q);
            __G.car.start(x, 300, v);
          },
          [x, v],
        ),
      tap = async (x, y) => {
        await fingers('touchStart', [x, y]);
        await wait(60);
        await fingers('touchEnd');
      };
    let a, b;
    await wait(500);
    a = await st();
    ok('кадр во весь экран, страница не ездит', a.fits, a.size);
    ok(
      'пропорции кадра и надписей верные',
      Math.abs(a.round - 1) < 0.005 && Math.abs(a.osd - 1) < 0.005,
      `${a.round}, ${a.osd}`,
    );

    // ---------- меню, посадка и датчик, которого нет
    await p.tap('[data-a="play"]');
    await wait(1100);
    ok('«играть» — площадка', (await st()).page === 'lot');
    // подпись едет за ручкой двери, поэтому бьём туда, где она сейчас
    await tap(
      ...(await p.evaluate(() => {
        const q = document.querySelector('.tag span').getBoundingClientRect();
        return [q.x + q.width / 2, q.y + q.height / 2];
      })),
    );
    await wait(500);
    ok('нажал на подпись — пошёл к машине', (await st()).state === 'start');
    await tap(420, 250);
    await wait(200);
    ok('коснулся — сразу за рулём', (await st()).state === 'run');
    // ответа датчика игра ждёт полторы секунды, а сообщение держит три
    await p
      .waitForFunction(() => /молчит/.test(document.querySelector('.toast')?.textContent), null, { timeout: 8000 })
      .catch(() => {});
    a = await st();
    ok('датчик молчит — сказали и рулим касаниями', /молчит/.test(a.toast) && a.hands === 'tap', `«${a.toast}»`);
    await wait(3000);
    a = await st();
    ok('на площадке газ не даёт разогнаться', a.v > 12 && a.v < 42, `${a.v} км/ч`);

    // ---------- наклон
    await ctx.grantPermissions(['accelerometer', 'gyroscope', 'magnetometer']);
    await road(0, 25);
    await lean(0, 30, true);
    await p.evaluate(() => __inp.arm());
    await wait(500);
    ok('датчик ожил — руль у него', (await st()).hands === 'tilt');
    a = await st();
    await lean(12, 30, true);
    await wait(700);
    b = await st();
    ok('наклон вправо — машина вправо', b.yaw > a.yaw + 1 && b.x > a.x + 0.3, `курс ${b.yaw}°, ${a.x} → ${b.x} м`);
    await lean(-12, 30, true);
    await wait(1100);
    a = await st();
    ok('наклон влево — влево', a.yaw < b.yaw - 2, `курс ${b.yaw} → ${a.yaw}°`);
    await lean(0, 30, true);
    await road(0, 30);
    await wait(400);
    a = await st();
    await fingers('touchStart', [120, 200]);
    await wait(900);
    b = await st();
    ok('касание — тормоз', b.brake > 0.5 && b.v < a.v - 10, `${a.v} → ${b.v} км/ч`);
    await fingers('touchEnd');
    await wait(300);
    ok('отпустил — газ', (await st()).brake < 0.1);
    await fingers('touchStart', [422, 160]);
    await wait(60);
    b = await st();
    await fingers('touchEnd');
    ok('середина стекла — моргнул дальним', b.flash);

    // ---------- пауза и камера
    await tap(400, 20);
    await wait(300);
    a = await st();
    ok('верхний край — пауза', a.state === 'pause' && a.page === 'pause');
    await p.tap('[data-id="cam.view"]');
    await wait(100);
    ok('камера меняется из паузы', (await st()).cam === 1);
    await p.evaluate(() => __set.set('cam.view', 0));
    await p.tap('[data-a="resume"]');
    await wait(200);
    ok('едем дальше', (await st()).state === 'run');

    // ---------- вырез и поворот экрана
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 0, right: 59, bottom: 21, left: 59 } });
    await p.evaluate(() => document.exitFullscreen()); // игра заняла весь экран, а его размер менять нельзя
    await wait(300);
    await p.setViewportSize(PORT);
    await wait(500);
    a = await st();
    ok('повернул телефон — кадр снова во весь экран', a.fits && Math.abs(a.round - 1) < 0.005, `${a.size}, ${a.round}`);
    await road(0, 25);
    await lean(14, 35, false);
    await wait(900);
    a = await st();
    ok('стоймя наклон рулит так же', a.yaw > 1, `курс ${a.yaw}°`);
    await p.setViewportSize(LAND);
    await wait(500);
    a = await st();
    ok('надписи не лезут под вырез', a.pad[1] > 100 && a.pad[3] > 100 && a.pad[0] === 34, `поля ${a.pad}`);

    // ---------- касания вместо наклона
    await p.evaluate(() => __set.set('ctl.touch', 'tap'));
    await road(0, 25);
    await fingers('touchStart', [780, 240]);
    await wait(500);
    a = await st();
    ok('правый край — вправо', a.hands === 'tap' && a.yaw > 1, `курс ${a.yaw}°`);
    await fingers('touchStart', [780, 240], [60, 240]);
    await wait(500);
    ok('обе стороны — тормоз', (await st()).brake > 0.5);
    await fingers('touchEnd');
    await p.keyboard.press('ArrowUp');
    ok('взялся за клавиатуру — касания больше не держат газ', (await st()).hands === '');

    // ---------- видеокарта перезапустилась
    await p.evaluate(() => __kit.renderer.getContext().getExtension('WEBGL_lose_context').loseContext());
    await wait(400);
    b = await p.evaluate(() => document.querySelector('.warn')?.textContent || '');
    ok('потеря видеокарты — слова и кнопка', /перезапустилась/.test(b) && /запустить снова/.test(b), `«${b}»`);
    console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
    if (bad) process.exitCode = 1;
  },
  { ctx: { viewport: LAND, deviceScaleFactor: 3, isMobile: true, hasTouch: true }, known: /WebGL.*[Cc]ontext [Ll]ost/ },
);
