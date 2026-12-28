// Готовый файл глазами игрока: никаких отладочных входов, только клавиши и то, что видно на экране.
// node test/final.cjs [папка для снимков]. GAME=https://… — проверить выложенную игру, а не файл на диске.
const launch = require('./browser.cjs');
const path = require('path');
const { pathToFileURL } = require('url');
const out = process.argv[2];
const game = process.env.GAME || pathToFileURL(path.resolve(__dirname, '../dist/shashki.html')).href;
let bad = 0;
const ok = (name, good, note = '') => {
  if (!good) bad++;
  console.log(good ? '  да ' : ' НЕТ ', name, note);
};
(async () => {
  const b = await launch();
  const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, acceptDownloads: true });
  const p = await ctx.newPage();
  const errs = [];
  const net = [];
  p.on('console', m => /error|warning/.test(m.type()) && !launch.noise(m.text()) && errs.push(m.text().slice(0, 300)));
  p.on('pageerror', e => errs.push(e.message));
  p.on('request', r => {
    if (!/^(file|blob|data):/.test(r.url()) && r.url().split('#')[0] !== game) net.push(r.url());
  });
  const text = () => p.evaluate(() => document.querySelector('#ui')?.innerText.replace(/\s+/g, ' ') || '');
  const shot = n => out && p.screenshot({ path: `${out}/final_${n}.jpg`, type: 'jpeg', quality: 85 });
  const wait = ms => p.waitForTimeout(ms);

  const t0 = Date.now();
  await p.goto(game);
  await p.waitForSelector('#ui h1', { timeout: launch.boot });
  ok('меню открылось', true, `за ${Date.now() - t0} мс`);
  ok(
    'отладочных входов нет',
    await p.evaluate(() => !['__G', '__kit', '__store', '__snd', '__present'].some(k => k in window)),
  );
  await wait(700);
  await shot('меню');

  await p.keyboard.press('Enter');
  await wait(1400);
  ok('«играть» — площадка', /сесть в машину/.test(await text()));
  await shot('площадка');

  // подошёл, сел, завёл: первый раз смотрим всю сцену
  await p.keyboard.press('Enter');
  await wait(1500);
  ok('пошёл к машине, меню закрыто', (await text()) === '');
  await shot('подошёл');
  await wait(6500);
  await shot('за рулём');
  // R — сразу на шоссе и на ходу
  await p.keyboard.press('r');
  await p.keyboard.down('ArrowUp');
  await wait(2500);
  ok('заезд идёт, на экране ничего лишнего', (await text()) === '');
  await shot('салон');
  await p.keyboard.press('c');
  await p.keyboard.press('c');
  await wait(900);
  await shot('сзади');

  const file = p.waitForEvent('download', { timeout: 8000 }).catch(() => null);
  await p.keyboard.press('v');
  await wait(2500);
  await p.keyboard.press('v');
  const clip = await file;
  ok('клип записан', !!clip, clip ? clip.suggestedFilename() : '');

  await p.keyboard.press('p');
  await wait(400);
  ok('пауза', /ПАУЗА/.test(await text()));
  await p.keyboard.press('Enter');
  await p.keyboard.press('c');

  // держу газ и увожу машину с дороги, пока не разобьюсь
  const wreck = async () => {
    let over = '';
    await p.keyboard.down('ArrowRight');
    for (let i = 0; i < 90 && !/ещё раз/.test(over); i++) {
      await wait(300);
      over = await text();
      if (i === 12 || i === 40) {
        await p.keyboard.up(i === 12 ? 'ArrowRight' : 'ArrowLeft');
        await p.keyboard.down(i === 12 ? 'ArrowLeft' : 'ArrowRight');
      }
    }
    for (const k of ['ArrowRight', 'ArrowLeft', 'ArrowUp']) await p.keyboard.up(k);
    return over;
  };
  let over = await wreck();
  if (/^0 /.test(over)) {
    // компьютер занят, и игра отстала от теста: до шоссе не доехали. Теперь старт точно с ходу
    await p.keyboard.press('Enter');
    await p.keyboard.down('ArrowUp');
    await wait(3000);
    over = await wreck();
  }
  ok('авария закончилась итогами', /ещё раз/.test(over), over.slice(0, 110));
  await wait(500);
  await shot('итоги');

  await p.keyboard.press('Enter');
  await wait(900);
  over = await text();
  ok('«ещё раз» начинает новый заезд', over === '', over.slice(0, 110));
  await p.reload();
  await p.waitForSelector('#ui h1', { timeout: launch.boot });
  const best = await p.evaluate(() => JSON.parse(localStorage.getItem('shashki.v1') || '{}').best);
  ok('рекорд пережил перезагрузку', best?.score > 0 && best.dist > 0, `${best?.score} очков`);
  ok('в сеть игра не ходит', !net.length, net.slice(0, 3).join(' '));
  ok('ошибок в консоли нет', !errs.length, errs.slice(0, 4).join(' | '));
  await b.close();
  console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
  process.exitCode = bad ? 1 : 0;
})().catch(e => {
  console.log('СБОЙ', e.message.slice(0, 400));
  process.exit(1);
});
