// Звук в игре: синтезаторы в потоке звука, тишина до первого нажатия, громкость музыки от скорости. node test/sound.cjs
const run = require('./run.cjs');
let bad = 0;
const ok = (n, c, x = '') => {
  if (!c) bad++;
  console.log(c ? '  да ' : ' НЕТ ', n, x);
};
run(
  async p => {
    const net = [];
    p.on('request', r => /^https?:/.test(r.url()) && net.push(r.url()));
    await p.waitForFunction(() => __snd.full, null, { timeout: 60000 });
    const kinds = await p.evaluate(() => [__snd.world.kind, __snd.engine.m.kind, __snd.music.m.kind]);
    ok(
      'всё считает поток звука',
      kinds.every(k => k === 'worklet'),
      kinds.join(' '),
    );
    ok('до первого нажатия звук молчит', !(await p.evaluate(() => __snd.ready)));
    await p.keyboard.press('ArrowDown', { delay: 40 });
    ok('первое нажатие его включает', await p.evaluate(() => __snd.ready));
    const files = await p.evaluate(
      () =>
        document.querySelectorAll('audio').length +
        (document.documentElement.innerHTML.match(/audio\/mpeg|\.mp3/g) || []).length,
    );
    ok('записей в игре нет', !files, files);

    // дальше звук пишется в память: так громкость не зависит от скорости компьютера
    const r = await p.evaluate(async () => {
      const G = __G;
      __kit.pipe.render = () => {};
      G.reset(34034);
      G.begin();
      const parts = [5, 30, 62],
        sec = 2.4,
        tape = await __tape(parts.length * sec),
        level = [];
      __snd.mx.solo = 'mus';
      __snd.ear.joints = __snd.ear.trunks = () => {};
      for (const v of parts) {
        for (let t = 0; t < sec - 1e-6; t += 0.04) {
          G.car.v.set(0, 0, -v);
          G.car.read();
          __snd.update(0.04, G);
          await tape.roll(0.04);
        }
        level.push(__snd.music.level);
      }
      __snd.mx.solo = null;
      const a = (await tape.done()).getChannelData(0),
        loud = parts.map((_, i) => {
          const cut = a.slice((i + 0.4) * sec * 48000, (i + 1) * sec * 48000);
          return 20 * Math.log10(Math.sqrt(cut.reduce((q, x) => q + x * x, 0) / cut.length) + 1e-9);
        });
      return { level, loud, vol: G.vol };
    });
    ok(
      'чем быстрее, тем громче музыка',
      r.level[1] > r.level[0] * 1.2 && r.level[2] > r.level[1] * 1.3,
      r.level.map(v => v.toFixed(2)).join(' → '),
    );
    ok('это слышно на выходе', r.loud[2] > r.loud[0] + 4, r.loud.map(v => v.toFixed(0)).join(' → ') + ' дБ');
    ok('на экране торпедо столбики громкости', r.vol > 6, r.vol);
    ok('в сеть игра не ходит', !net.length, net.join(' '));
    console.log(bad ? `НЕ ПРОШЛО: ${bad}` : 'всё прошло');
    if (bad) process.exitCode = 1;
  },
  { w: 320, h: 180, still: true },
);
