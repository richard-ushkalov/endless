// Магнитола и звук: станции, свои файлы, память, громкость от скорости, мотор в отдельном потоке. node test/radio.cjs
// Живые станции подменены своим сервером на этом же компьютере: проверка не зависит от сети и ничего туда не шлёт.
const fs = require('fs');
const http = require('http');
const path = require('path');
const run = require('./run.cjs');
const { boot } = require('./browser.cjs');
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? '  да ' : ' НЕТ ', n, x);
};
const song = fs.readFileSync(path.join(__dirname, '../assets/snd/air2.mp3'));
/** /live пускает в фильтры, /closed играет без разрешения, остальные обрывают связь */
const station = http.createServer((q, r) => {
  if (q.url !== '/live' && q.url !== '/closed') return q.socket.destroy();
  if (q.url === '/live') r.setHeader('access-control-allow-origin', '*');
  r.setHeader('content-type', 'audio/mpeg');
  r.end(song);
});
run(
  async p => {
    const net = [],
      wait = ms => p.waitForTimeout(ms),
      key = k => p.keyboard.press(k, { delay: 40 }),
      press = a => p.evaluate(a => document.querySelector(`[data-a="${a}"]`).click(), a),
      ready = () => p.waitForFunction(() => __snd.full, null, { timeout: boot }),
      st = () =>
        p.evaluate(() => {
          const r = __snd.radio;
          return {
            src: r.src,
            state: r.state,
            title: r.title,
            level: +(r.level ?? 0).toFixed(3),
            on: !!r.now && !r.now.paused,
            at: +(r.now?.currentTime ?? 0).toFixed(2),
            raw: r.now && r.now === r.el?.raw ? +r.now.volume.toFixed(2) : 0,
            dash: __G.radio,
            page: document.querySelector('#ui section')?.dataset.page || '',
            toast: document.querySelector('.toast')?.textContent || '',
          };
        }),
      until = async (good, ms = 6000) => {
        const t0 = Date.now();
        let a;
        while (!good((a = await st())) && Date.now() - t0 < ms) await wait(60);
        return a;
      };
    p.on('request', r => /^https?:/.test(r.url()) && net.push(r.url()));
    await ready();

    // стоянка: молчит, пока не открыли страницу
    await key('ArrowDown');
    await key('ArrowDown');
    await key('Enter');
    let a = await until(q => q.state === 'play');
    ok('страница «музыка» играет сразу', a.page === 'music' && a.on && a.level > 0.1, `«${a.title}», ${a.level}`);
    await key('Enter');
    let b = await until(q => q.title !== a.title && q.state === 'play');
    ok('Enter на первой строке — следующая песня', b.title !== a.title && b.on, `«${b.title}»`);
    await key('Escape');
    b = await until(q => !q.on, 3000);
    ok('закрыл страницу, мотор заглушен — тишина', !b.on && b.page === 'menu');
    ok('в сеть игра сама не ходит', !net.length, net.join(' '));

    // громче на скорости
    await p.evaluate(() => {
      window.__manual = true;
      __G.reset(34034);
      __G.begin();
    });
    const at = v =>
      p.evaluate(async v => {
        for (let i = 0; i < 12; i++) {
          __G.car.v.set(0, 0, -v);
          __G.car.read();
          __snd.update(0.05, __G);
          await new Promise(r => setTimeout(r, 10));
        }
        return __snd.radio.level;
      }, v);
    const slow = await at(5),
      mid = await at(28),
      fast = await at(65);
    ok(
      'чем быстрее, тем громче',
      slow > 0.05 && mid > slow * 1.25 && fast > mid * 1.4,
      [slow, mid, fast].map(v => v.toFixed(2)).join(' → '),
    );
    const eng = await p.evaluate(() => __snd.engine.m.kind);
    ok('мотор считает отдельный поток', eng === 'worklet', eng);
    await p.evaluate(() => (window.__manual = false));

    // свои файлы: бросили в окно, перезагрузили
    const mp3 = fs.readFileSync(path.join(__dirname, '../assets/snd/neon.mp3')).toString('base64');
    await p.evaluate(b64 => {
      const d = new DataTransfer(),
        raw = Uint8Array.from(atob(b64), c => c.charCodeAt(0));
      d.items.add(new File([raw], '01 - Моя_песня.mp3', { type: 'audio/mpeg' }));
      d.items.add(new File([raw], '02 Вторая.mp3', { type: 'audio/mpeg' }));
      dispatchEvent(new DragEvent('drop', { dataTransfer: d, cancelable: true }));
    }, mp3);
    a = await until(q => q.src === 'own' && q.state === 'play');
    ok('своя музыка из окна', a.src === 'own' && a.on && a.title === 'Моя песня', `«${a.title}», «${a.toast}»`);
    a = await until(q => q.dash === 'МОЯ ПЕСНЯ');
    ok('на дисплее магнитолы название', a.dash === 'МОЯ ПЕСНЯ', a.dash);
    await key('KeyN');
    a = await until(q => q.title === 'Вторая');
    ok('N — следующая', a.title === 'Вторая', `«${a.toast}»`);
    await wait(300);
    await p.reload({ waitUntil: 'load' });
    await p.waitForFunction(() => window.__ready, null, { timeout: boot });
    await ready();
    a = await st();
    ok('файлы пережили перезагрузку', a.src === 'own' && a.title === 'Вторая', `${a.src}, «${a.title}»`);

    // прямой эфир: одна станция пускает в фильтры, другая нет, третья молчит
    await new Promise(r => station.listen(0, '127.0.0.1', r));
    const host = `http://127.0.0.1:${station.address().port}`,
      LIVE = host + '/live',
      CLOSED = host + '/closed';
    await p.evaluate(
      host =>
        __snd.radio.list.forEach(s => {
          if (s.url && s.id !== 'url') s.url = host + (s.id === 'nightride' ? '/live' : '/dead');
        }),
      host,
    );
    await press('music');
    await key('ArrowDown');
    await press('s-nightride');
    a = await until(q => q.src === 'nightride' && q.state === 'play');
    ok('живая станция играет', a.state === 'play' && a.on, `«${a.title}»`);
    ok('адрес станции — тот, что выбран', net.length > 0 && net.every(u => u === LIVE), [...new Set(net)].join(' '));
    await press('s-dnb');
    a = await until(q => q.src === 'air' && q.state === 'play');
    ok('станция молчит — играет ночной эфир', a.src === 'air' && /не отвечает/.test(a.toast), `«${a.toast}»`);
    await p.fill('.url input', 'не адрес');
    await p.press('.url input', 'Enter');
    await wait(100);
    a = await until(q => /нужен адрес/.test(q.toast), 1500);
    ok('кривой адрес не проходит', a.src === 'air' && /нужен адрес/.test(a.toast), `«${a.toast}»`);
    await p.fill('.url input', LIVE);
    await p.press('.url input', 'Enter');
    a = await until(q => q.src === 'url' && q.state === 'play');
    ok('свой поток по адресу', a.src === 'url' && a.on, `«${a.title}»`);
    await p.fill('.url input', CLOSED);
    await p.press('.url input', 'Enter');
    a = await until(q => q.src === 'url' && q.state === 'play' && q.raw);
    ok('станция без разрешения играет напрямую', a.on && a.raw > 0.1, `громкость ${a.raw}`);
    await press('s-off');
    a = await until(q => !q.on, 3000);
    ok('выключается', !a.on && a.src === 'off');
    station.close();
    station.closeAllConnections();
    console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
    if (bad) process.exitCode = 1;
  },
  // станции, которые молчат и не разрешают доступ, — часть проверки
  { w: 640, h: 360, known: /ERR_EMPTY_RESPONSE|ERR_FAILED|blocked by CORS policy/ },
);
