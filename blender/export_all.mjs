// Пересборка моделей в Blender 5: npm run models — все, npm run models -- cockpit arm — только названные.
// BLENDER=путь — если Blender стоит не там, где обычно.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const MODELS = ['hero', 'sedan', 'hatch', 'suv', 'old', 'van', 'truck', 'bus', 'cockpit', 'arm', 'people'];
const AT_ONCE = 3;
const MAC = '/Applications/Blender.app/Contents/MacOS/Blender';
const blender = process.env.BLENDER || (existsSync(MAC) ? MAC : 'blender');
const here = fileURLToPath(new URL('.', import.meta.url));

const named = process.argv.slice(2);
const unknown = named.filter(n => !MODELS.includes(n));
if (unknown.length) {
  console.log(`нет такой модели: ${unknown.join(', ')}. Есть: ${MODELS.join(', ')}`);
  process.exit(1);
}
const queue = named.length ? named : [...MODELS];
let failed = 0;

function build(name) {
  const args = ['-b', '--factory-startup', '--python-exit-code', '1', '-P', 'export.py', '--', name, '../assets'];
  return new Promise(done => {
    const p = spawn(blender, args, { cwd: here });
    let out = '';
    p.stdout.on('data', d => (out += d));
    p.stderr.on('data', d => (out += d));
    p.on('error', e => {
      failed++;
      console.log(`НЕТ  ${name}: Blender не запустился (${e.message}), путь к нему можно задать в BLENDER`);
      done();
    });
    p.on('close', code => {
      if (code === null || code < 0) return done();
      const lines = out.split('\n');
      const made = lines.find(l => l.startsWith('EXPORT'));
      if (code || !made) failed++;
      console.log(code || !made ? `НЕТ  ${name}\n${lines.slice(-15).join('\n')}` : ` да  ${made.slice(0, 240)}`);
      done();
    });
  });
}

const worker = async () => {
  while (queue.length) await build(queue.shift());
};
await Promise.all(Array.from({ length: AT_ONCE }, worker));
process.exitCode = failed ? 1 : 0;
