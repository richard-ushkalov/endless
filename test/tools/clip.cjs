const run = require('../run.cjs'),
  fs = require('fs');
run(async (p, e, ctx) => {
  await p.keyboard.press('Enter');
  await p.keyboard.down('ArrowUp');
  await p.waitForTimeout(2500);
  await p.keyboard.press('KeyV');
  await p.waitForTimeout(3000);
  const dl = p.waitForEvent('download', { timeout: 8000 });
  await p.keyboard.press('KeyV');
  const d = await dl;
  const f = await d.path();
  console.log(
    d.suggestedFilename(),
    (fs.statSync(f).size / 1e6).toFixed(1) + ' МБ',
    fs
      .readFileSync(f)
      .subarray(0, 12)
      .toString('latin1')
      .replace(/[^ -~]/g, '.'),
  );
  console.log(await p.evaluate(() => 'k=' + __Q.k.toFixed(2) + ' avg=' + __Q.avg.toFixed(1)));
});
