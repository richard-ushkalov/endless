// Все проверки разом: npm test. Только нужные: npm test -- физика cop (по куску названия).
// Сначала сборка, затем тесты без реального времени пачкой, затем те, где важны секунды.
// Без видеокарты (GL=swiftshader, на Linux по умолчанию) проверки картинки и живой игры пропускаются: процессор рисует кадр секундами.
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const AT_ONCE = Math.max(1, Math.min(5, Math.ceil(availableParallelism() * 0.6)));
const only = process.argv.slice(2);
const wanted = ([name]) => !only.length || only.some(part => name.includes(part));
const { soft } = createRequire(import.meta.url)('./browser.cjs');

function run(name, args) {
  const from = Date.now();
  return new Promise(done => {
    const p = spawn(process.execPath, args, {
      cwd: root,
      // пять браузеров собирают шейдеры одновременно и мешают друг другу: одной проверке хватило бы четырёх секунд
      env: { BOOT_MS: '90000', ...process.env },
    });
    let out = '';
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (out += d));
    p.on('close', code => {
      const sec = ((Date.now() - from) / 1000).toFixed(1).padStart(5);
      const lines = out.split('\n').filter(l => l.trim());
      const missed = lines.filter(l => l.startsWith(' НЕТ'));
      console.log(`${code ? 'НЕТ' : ' да'} ${sec} с  ${name}`);
      if (code)
        console.log((missed.length ? missed : lines.slice(-12)).map(l => '        ' + l.slice(0, 400)).join('\n'));
      done(!code);
    });
  });
}

/** Запускает задания по AT_ONCE штук; возвращает, сколько не прошло */
async function batch(jobs) {
  const queue = [...jobs];
  let failed = 0;
  const worker = async () => {
    while (queue.length) if (!(await run(...queue.shift()))) failed++;
  };
  await Promise.all(Array.from({ length: AT_ONCE }, worker));
  return failed;
}

const life = [
  'nohelp',
  'rival',
  'lot',
  'works',
  'same',
  'stop',
  'ghost',
  'reverse',
  'fork',
  'field',
  'knot',
  'shop',
  'cop',
  'tap',
  'escape',
  'heat',
  'block',
];
const steps = [
  ['физика', ['test/physics.mjs']],
  ['мотор', ['test/tools/motor.mjs']],
  ['звук без браузера', ['test/sound.mjs']],
  ['звук', ['test/sound.cjs']],
  ['разрешение', ['test/pace.mjs']],
  ...life.map(n => [`дорога: ${n}`, ['test/life.cjs', n]]),
];
const pictures = [
  ['пиксели из салона', ['test/pixels.cjs', '200', '14000', '690', '0']],
  ['пиксели с капота', ['test/pixels.cjs', '500', '14000', '900', '1']],
];
const live = [
  ['клавиши и меню', ['test/keys.cjs']],
  ['телефон', ['test/touch.cjs']],
  ['готовый файл', ['test/final.cjs']],
];
const first = [...steps, ...(soft ? [] : pictures)].filter(wanted);
const then = (soft ? [] : live).filter(wanted);
const skipped = (soft ? [...pictures, ...live] : []).filter(wanted);

const from = Date.now();
let failed = 0;
if (!first.length && !then.length && !skipped.length) {
  console.log('нет такой проверки: ' + only.join(' '));
  failed = 1;
} else {
  failed = await batch([
    ['сборка для тестов', ['build.mjs', '--dev']],
    ['сборка игры', ['build.mjs']],
  ]);
  if (!failed) failed = (await batch(first)) + (await batch(then));
}
if (skipped.length) console.log(`пропущено, нужна видеокарта: ${skipped.map(([name]) => name).join(', ')}`);
console.log(`${failed ? 'НЕ ПРОШЛО: ' + failed : 'всё прошло'}, ${((Date.now() - from) / 1000).toFixed(0)} с`);
process.exitCode = failed ? 1 : 0;
