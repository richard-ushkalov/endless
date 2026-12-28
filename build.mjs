// Сборка в один HTML: модели (gzip+base64) и код внутри файла, сеть не нужна.
import { build } from 'esbuild';
import { readFileSync, writeFileSync, readdirSync, mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { squeeze } from './src/draw/pack.js';

// --dev: хуки для тестов и читаемый код; --dev --min: те же хуки, но код сжат, как в готовой игре; --out=имя. Без --out: dist/dev.html для --dev, dist/shashki.html для готовой игры
const dev = process.argv.includes('--dev'),
  min = !dev || process.argv.includes('--min'),
  out = (process.argv.find(a => a.startsWith('--out=')) || (dev ? '--out=dev' : '--out=shashki')).slice(6);
const root = fileURLToPath(new URL('.', import.meta.url));
const names = readdirSync(root + 'assets')
  .filter(f => f.endsWith('.json'))
  .map(f => f.slice(0, -5))
  .sort();
const manifest = {};
const parts = [];
let base = 0;
for (const n of names) {
  const j = JSON.parse(readFileSync(`${root}assets/${n}.json`));
  const b = readFileSync(`${root}assets/${n}.bin`);
  for (const m of j.meshes) m.base += base;
  manifest[n] = j;
  parts.push(b);
  base += b.length;
}
const packed = new Uint8Array(Buffer.concat(parts)).buffer;
for (const n of names) for (const m of manifest[n].meshes) squeeze(packed, m);
const blob = gzipSync(packed, { level: 9 }).toString('base64');
// картинки растений и покрытий: WebP внутри файла
const pictures = {};
for (const f of readdirSync(root + 'assets/img').filter(f => f.endsWith('.webp')))
  pictures[f.slice(0, -5)] = readFileSync(`${root}assets/img/${f}`).toString('base64');
// снимки для загрузки и аватарки: их делает test/tools/stills.cjs
const webp = dir =>
  Object.fromEntries(
    readdirSync(`${root}assets/${dir}`)
      .filter(f => f.endsWith('.webp'))
      .map(f => [f.slice(0, -5), readFileSync(`${root}assets/${dir}/${f}`).toString('base64')]),
  );
const pack = async (file, define = {}) =>
  (
    await build({
      entryPoints: [root + file],
      bundle: true,
      write: false,
      format: 'iife',
      target: 'es2022',
      minify: min,
      legalComments: 'none',
      charset: 'utf8',
      define,
    })
  ).outputFiles[0].text;
// код для отдельных потоков лежит в игре строкой: файлов рядом с ней нет
const js = (
  await pack('src/main.js', {
    DEV: String(dev),
    SOUND: JSON.stringify(await pack('src/sound/worklet.js')),
  })
).replaceAll('</script', '<\\/script');
const load = await pack('src/ui/load.js');
// MIT просит, чтобы текст лицензии ехал вместе с кодом
const licenses = [
  ['three.js', 'node_modules/three/LICENSE'],
  ['Кисть руки: @webxr-input-profiles/assets', 'blender/hand/LICENSE.md'],
  ['Люди: MakeHuman', 'blender/human/LICENSE.md'],
  ['Увеличение кадра: FidelityFX Super Resolution 1.0', 'src/draw/post/FSR-LICENSE.txt'],
  ['Шрифты: Sofia Sans Condensed и JetBrains Mono', 'assets/fonts/LICENSE.md'],
].map(([name, file]) => `${name}\n${readFileSync(root + file, 'utf8').trim()}`);
// шрифты едут внутри стилей: сеть игре не нужна
const css = readFileSync(root + 'src/ui/style.css', 'utf8').replace(
  /url\('(assets\/fonts\/[\w.]+)'\)/g,
  (_, file) => `url(data:font/woff2;base64,${readFileSync(root + file).toString('base64')})`,
);
const html = readFileSync(root + 'src/ui/index.html', 'utf8')
  .replace('/*LICENSES*/', () => licenses.join('\n\n'))
  .replace('/*CSS*/', () => css)
  .replace('/*MANIFEST*/', () => JSON.stringify(manifest))
  .replace('/*STILLS*/', () => JSON.stringify(webp('stills')))
  .replace('/*LOAD*/', () => load)
  .replace('/*FACES*/', () => JSON.stringify(webp('faces')))
  .replace('/*PICTURES*/', () => JSON.stringify(pictures))
  .replace('/*MODELS*/', () => blob)
  .replace('/*JS*/', () => js);
const mb = s => (s.length / 1e6).toFixed(2);
mkdirSync(root + 'dist', { recursive: true });
writeFileSync(`${root}dist/${out}.html`, html);
console.log(
  `dist/${out}.html ${mb(html)} МБ: модели ${mb(blob)}, картинки ${mb(Object.values(pictures).join(''))}, код ${mb(js)}`,
);
