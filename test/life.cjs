// Жизнь на дороге без картинки: node test/life.cjs ИМЯ. Сами сценарии лежат в test/scenes
const run = require('./run.cjs'),
  fs = require('fs'),
  what = process.argv[2],
  S = { ...require('./scenes/road.cjs'), ...require('./scenes/police.cjs'), ...require('./scenes/shop.cjs') };
if (!S[what]) {
  console.log('есть сценарии: ' + Object.keys(S).join(', '));
  process.exit(1);
}
run(
  async p => {
    await p.evaluate(fs.readFileSync(__dirname + '/bot.js', 'utf8'));
    const [good, text] = await p.evaluate(`(() => { __G.reset(34034); __G.begin(); return (${S[what]})(); })()`);
    console.log(`${good ? '  да ' : ' НЕТ '} ${what}: ${text}`);
    if (!good) process.exitCode = 1;
  },
  { w: 640, h: 360, still: true },
);
