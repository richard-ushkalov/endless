// Экраны игры на разных размерах окна: node test/tools/ui.cjs ПАПКА [ноутбук|окно|низкое|планшет|телефон|боком]. Без второго слова — все.
const run = require('../run.cjs'),
  [out, which] = process.argv.slice(2);
const SIZE = {
  ноутбук: [1440, 810],
  окно: [900, 560],
  низкое: [1280, 640],
  планшет: [1024, 768],
  телефон: [390, 844],
  боком: [844, 390],
};
/** Меню, заезд, пауза и итоги в одном размере окна */
const look = (name, [w, h]) =>
  run(
    async p => {
      console.log(name);
      const shot = n => p.screenshot({ path: `${out}/${name}-${n}.jpg`, type: 'jpeg', quality: 86 });
      const box = n =>
        p.evaluate(n => {
          const e = document.querySelector('#ui section');
          if (!e) return `${n}: панели нет`;
          const r = e.getBoundingClientRect(),
            bad = [],
            top = e.firstElementChild.getBoundingClientRect().top;
          for (const b of e.querySelectorAll('button,dt,dd,p,h1,h2')) {
            const q = b.getBoundingClientRect();
            if (q.left < -1 || q.right > innerWidth + 1 || q.top < 0 || q.bottom > innerHeight + 1)
              bad.push(b.textContent.slice(0, 20));
          }
          return `${n}: панель ${r.width | 0}×${r.height | 0} в окне ${innerWidth}×${innerHeight}, верх на ${top | 0}, листается ${e.scrollHeight > e.clientHeight + 1 || document.querySelector('#ui').scrollHeight > innerHeight + 1 ? 'да' : 'нет'}, за краем ${bad.length ? bad.join('; ') : 'ничего'}`;
        }, n);
      await p.waitForTimeout(700);
      await shot('меню');
      console.log(await box('меню'));
      await p.keyboard.press('Enter');
      await p.keyboard.down('ArrowUp');
      await p.waitForTimeout(2200);
      await shot('заезд');
      await p.keyboard.up('ArrowUp');
      await p.keyboard.press('KeyP');
      await p.waitForTimeout(250);
      await shot('пауза');
      console.log(await box('пауза'));
      await p.keyboard.press('KeyP');
      await p.evaluate(() => {
        const G = __G;
        Object.assign(G, { score: 128450, taken: 96, bestCombo: 14, top: 243, time: 154, fines: 2 });
        G.car.start(-1.8, 5210, 30);
        G.crash();
        G.finish();
      });
      await p.waitForTimeout(700);
      await shot('итоги');
      console.log(await box('итоги'));
    },
    { w, h, ...(w < 500 || h < 500 ? { ctx: { hasTouch: true, isMobile: true } } : {}) },
  );
(async () => {
  if (which && !SIZE[which]) throw new Error('нет такого размера: ' + which);
  for (const name of which ? [which] : Object.keys(SIZE)) await look(name, SIZE[name]);
})();
