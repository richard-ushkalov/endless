// Экраны игры на разных размерах окна: node test/tools/ui.cjs ПАПКА [ноутбук|окно|низкое|планшет|телефон|боком] [страницы].
// Без второго слова — все размеры. Пишет, что вышло за край экрана и что листается. Телефоны — с вырезом, пальцами и плотным экраном.
const run = require('../run.cjs'),
  [out, which, pages = 'меню,рекорды,настройки,управление,площадка,посадка,заезд,пауза,итоги'] = process.argv.slice(2),
  want = new Set(pages.split(','));
const SIZE = {
  ноутбук: [1440, 810],
  окно: [900, 560],
  низкое: [1280, 640],
  планшет: [1024, 768],
  телефон: [390, 844],
  боком: [844, 390],
};
const look = (name, [w, h]) => {
  const log = [],
    phone = w < 500 || h < 500;
  return run(
    async (p, errs, ctx) => {
      const wait = ms => p.waitForTimeout(ms),
        key = k => p.keyboard.press(k),
        press = a => p.evaluate(a => document.querySelector(`[data-a="${a}"]`).click(), a);
      if (phone) {
        const [top, side, bottom] = w < h ? [59, 0, 34] : [0, 59, 21];
        await (
          await ctx.newCDPSession(p)
        ).send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom, left: side, right: side } });
        await p.evaluate(() => {
          __set.set('game.full', false); // снимок делаем с обычной страницы
          __Q.fit();
        });
      }
      const shot = async n => {
        if (!want.has(n)) return;
        await p.screenshot({ path: `${out}/${name}-${n}.jpg`, type: 'jpeg', quality: 86 });
        log.push(
          await p.evaluate(n => {
            const e = document.querySelector('#ui section');
            if (!e) return `${n}: страниц нет`;
            const bad = [],
              // в настройках листается только список, на остальных страницах — вся колонка
              roll = [e, e.querySelector('.ls')].find(q => q.scrollHeight > q.clientHeight + 1),
              long = !!roll;
            for (const b of e.querySelectorAll('.r,.tag span,dt,dd,h2,.sc,.url')) {
              const q = b.getBoundingClientRect();
              if (q.left < -1 || q.right > innerWidth + 1 || (!long && (q.top < 0 || q.bottom > innerHeight + 1)))
                bad.push(b.textContent.slice(0, 20));
            }
            return `${n}: ${long ? `листается, ${roll.scrollHeight} из ${roll.clientHeight}` : 'помещается'}, за краем ${bad.length ? bad.join('; ') : 'ничего'}`;
          }, n),
        );
      };
      await wait(1200);
      await shot('меню');
      await press('top');
      await wait(400);
      await shot('рекорды');
      await key('Escape');
      await press('set');
      await wait(400);
      await shot('настройки');
      await key('Escape');
      await press('keys');
      await wait(400);
      await shot('управление');
      await key('Escape');
      await key('Enter');
      await wait(1300);
      await shot('площадка');
      await key('Enter');
      await wait(1500);
      await shot('посадка');
      await key('Enter');
      await wait(300);
      await p.evaluate(() => __G.car.start(-1.8, 300, 30));
      if (phone) await p.evaluate(() => (__inp.isTouch = true));
      else await p.keyboard.down('ArrowUp');
      await wait(1800);
      await shot('заезд');
      if (!phone) await p.keyboard.up('ArrowUp');
      await key('KeyP');
      await wait(400);
      await shot('пауза');
      await key('KeyP');
      await p.evaluate(() => {
        const G = __G;
        Object.assign(G, { score: 128450, taken: 96, bestCombo: 14, top: 243, time: 154, fines: 2 });
        G.car.start(-1.8, 5210, 30);
        G.crash();
        G.finish();
      });
      await wait(900);
      await shot('итоги');
      console.log(name + '\n  ' + log.join('\n  '));
    },
    { w, h, ...(phone ? { ctx: { hasTouch: true, isMobile: true, deviceScaleFactor: 2 } } : {}) },
  );
};
(async () => {
  if (which && !SIZE[which]) throw new Error('нет такого размера: ' + which);
  for (const name of which ? [which] : Object.keys(SIZE)) await look(name, SIZE[name]);
})();
