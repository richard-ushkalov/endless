// Скачивает исходники людей из MakeHuman в blender/human/src: npm run people. Всё под CC0, см. LICENSE.md рядом.
// Из архива с одеждой на сотни мегабайт сервер отдаёт куски, поэтому качаются только нужные файлы.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { inflateRawSync } from 'node:zlib';

const out = process.argv[2] || new URL('./src/', import.meta.url).pathname,
  DATA = 'https://raw.githubusercontent.com/makehumancommunity/makehuman/master/makehuman/data/',
  PACK = 'https://files.makehumancommunity.org/asset_packs/makehuman_system_assets/makehuman_system_assets_cc0.zip',
  BASE = {
    'base.obj': '3dobjs/base.obj',
    'default.mhskel': 'rigs/default.mhskel',
    'default_weights.mhw': 'rigs/default_weights.mhw',
    'universal-male-young-averagemuscle-averageweight.target':
      'targets/macrodetails/universal-male-young-averagemuscle-averageweight.target',
    'universal-female-young-averagemuscle-averageweight.target':
      'targets/macrodetails/universal-female-young-averagemuscle-averageweight.target',
    'caucasian-male-young.target': 'targets/macrodetails/caucasian-male-young.target',
    'caucasian-female-young.target': 'targets/macrodetails/caucasian-female-young.target',
    'asian-male-young.target': 'targets/macrodetails/asian-male-young.target',
  },
  WANT = [
    /^clothes\/(male_casualsuit05|male_elegantsuit01|shoes03|shoes06)\/[^/]+(\.mhclo|\.obj|_diffuse\.png|_ao\.png)$/,
    /^hair\/(short02|short04|ponytail01|long01)\/[^/]+(\.mhclo|\.obj|_diffuse\.png)$/,
    /^eyes\/(low-poly\/low-poly\.(mhclo|obj)|materials\/brown_eye\.png)$/,
    /^eyebrows\/eyebrow00[1569]\/[^/]+\.(mhclo|obj|png)$/,
    /^skins\/young_caucasian_male\/young_lightskinned_male_diffuse\.png$/,
    /^skins\/middleage_caucasian_male\/middleage_lightskinned_male_diffuse\.png$/,
    /^skins\/young_asian_male\/young_lightskinned_male_diffuse3\.png$/,
    /^skins\/young_caucasian_female\/young_lightskinned_female_diffuse\.png$/,
  ];

async function get(url, range) {
  const r = await fetch(url, range ? { headers: { Range: `bytes=${range}` } } : {});
  if (!r.ok || (range && r.status !== 206)) throw new Error(`${r.status} ${url}`);
  return Buffer.from(await r.arrayBuffer());
}
function save(name, data) {
  mkdirSync(dirname(out + name), { recursive: true });
  writeFileSync(out + name, data);
  console.log(name, `${(data.length / 1024) | 0} КБ`);
}

for (const [name, path] of Object.entries(BASE)) save(name, await get(DATA + path));

// оглавление архива лежит в его конце
const size = +(await fetch(PACK, { method: 'HEAD' })).headers.get('content-length'),
  tail = await get(PACK, `${size - 65557}-${size - 1}`),
  end = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6])),
  len = tail.readUInt32LE(end + 12),
  at = tail.readUInt32LE(end + 16),
  toc = await get(PACK, `${at}-${at + len - 1}`);
for (let i = 0; i < toc.length && toc.readUInt32LE(i) === 0x02014b50;) {
  const [packed, , n, extra, note] = [
      toc.readUInt32LE(i + 20),
      0,
      toc.readUInt16LE(i + 28),
      toc.readUInt16LE(i + 30),
      toc.readUInt16LE(i + 32),
    ],
    name = toc.toString('utf8', i + 46, i + 46 + n),
    from = toc.readUInt32LE(i + 42),
    how = toc.readUInt16LE(i + 10);
  i += 46 + n + extra + note;
  if (!WANT.some(w => w.test(name))) continue;
  const head = await get(PACK, `${from}-${from + 29}`),
    a = from + 30 + head.readUInt16LE(26) + head.readUInt16LE(28),
    data = await get(PACK, `${a}-${a + packed - 1}`);
  save('pack/' + name, how === 8 ? inflateRawSync(data) : data);
}
