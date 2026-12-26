// Мотор цифрами, без браузера: node test/tools/motor.mjs [файл.wav]
//   уровни режимов, порядки относительно третьего (вспышки шестёрки) рядом с настоящим мотором, цена счёта.
//   С именем файла пишет 24 секунды езды: слева срез выпуска, справа моторный отсек.
import fs from 'node:fs';
import { Motor } from '../../src/sound/motor.js';

const SR = 44100;
const dB = v => 20 * Math.log10(v + 1e-9);
let bad = 0;

// ---------- езда: секунда, обороты, газ, наддув, что ещё меняется
const RIDE = [
  [0, 260, 0, 0, { crank: 1, on: 1 }],
  [1, 260, 0, 0],
  [1.01, 1500, 0.2, 0, { crank: 0 }],
  [1.8, 800, 0, 0],
  [4, 780, 0, 0],
  [4.2, 3500, 0.8, 0.1],
  [4.6, 1200, 0, 0],
  [5.7, 5200, 0.9, 0.3],
  [6.6, 1000, 0, 0],
  [7.5, 2000, 1, 0.1],
  [9.5, 6900, 1, 1],
  [9.55, 6900, 0, 1],
  [9.7, 4600, 0, 0.5],
  [9.75, 4600, 1, 0.6],
  [12, 6900, 1, 1],
  [12.05, 6900, 0, 1],
  [12.2, 5000, 0, 0.5],
  [12.25, 5000, 1, 0.6],
  [14.5, 6700, 1, 1],
  [14.6, 6600, 0, 0.8],
  [18.5, 2300, 0, 0],
  [18.6, 2300, 0.35, 0],
  [21, 2900, 0.35, 0.15],
  [21.1, 7000, 1, 1],
  [22.6, 7000, 1, 1],
  [22.7, 900, 0, 0],
  [24, 800, 0, 0],
];
const mix = (a, b, k) => a + (b - a) * k;
function ride() {
  const n = 24 * SR,
    tail = new Float32Array(n),
    bay = new Float32Array(n),
    m = new Motor(SR),
    from = performance.now();
  for (let i = 0; i < n; i += 128) {
    const t = i / SR;
    let j = 0;
    while (j < RIDE.length - 2 && RIDE[j + 1][0] <= t) j++;
    const [a, b] = [RIDE[j], RIDE[j + 1]],
      k = Math.min(1, (t - a[0]) / (b[0] - a[0])),
      limit = t > 21.2 && t < 22.6 && (t * 13) % 1 < 0.5;
    m.set({ rpm: mix(a[1], b[1], k), load: mix(a[2], b[2], k), boost: mix(a[3], b[3], k), cut: +limit, ...a[4] });
    const c = Math.min(128, n - i);
    m.run(tail.subarray(i, i + c), bay.subarray(i, i + c), c);
  }
  return { tail, bay, ms: performance.now() - from };
}
const { tail, bay, ms } = ride();
const rms = (x, a, b) => {
  let s = 0;
  for (let i = (a * SR) | 0; i < b * SR; i++) s += x[i] * x[i];
  return dB(Math.sqrt(s / ((b - a) * SR)));
};
console.log('режим            срез  отсек, дБ');
for (const [name, a, b] of [
  ['стартёр', 0.1, 0.95],
  ['холостые', 3, 4],
  ['разгон 3000', 7.8, 8.1],
  ['разгон 6500', 9.3, 9.5],
  ['сброс 5000', 15.5, 16.5],
  ['сброс 3000', 17.5, 18.3],
  ['ровный ход 2600', 19.5, 20.5],
  ['отсечка', 21.4, 22.4],
])
  console.log(name.padEnd(16), rms(tail, a, b).toFixed(0).padStart(4), rms(bay, a, b).toFixed(0).padStart(6));
for (const x of [tail, bay])
  if (x.some(v => !Number.isFinite(v))) {
    bad++;
    console.log('NaN в звуке мотора');
  }
if (rms(tail, 9.3, 9.5) - rms(tail, 3, 4) < 14) {
  bad++;
  console.log('на полном газу мотор почти не громче холостых');
}
console.log(`счёт: ${(ms / 240).toFixed(1)} % одного ядра`);

// ---------- порядки: чем шестёрка отличается от гудка
const ORDERS = [0.5, 1, 1.5, 3, 4.5, 6, 7.5, 9, 10.5, 12, 15, 18],
  // запись гоночной рядной шестёрки на 5820 об/мин: чего в ней слышно, а чего нет
  REAL = [null, -16, -7, 0, -17, -5, -11, -18, -8, -23, -21, -27];
const amp = (x, f) => {
  let a = 0,
    b = 0;
  const w = (2 * Math.PI * f) / SR,
    n = x.length;
  for (let i = 0; i < n; i++) {
    const h = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n);
    a += x[i] * h * Math.cos(w * i);
    b += x[i] * h * Math.sin(w * i);
  }
  return (4 * Math.hypot(a, b)) / n;
};
const row = (name, list) => console.log(name.padEnd(24) + list.map(v => (v ?? '').toString().padStart(5)).join(''));
row('порядок', ORDERS);
row('настоящий 5820', REAL);
for (const [rpm, load, boost] of [
  [5820, 1, 1],
  [3500, 1, 0.6],
  [2600, 0.35, 0],
  [800, 0, 0],
  [4500, 0, 0],
]) {
  const m = new Motor(SR),
    n = 2 * SR,
    o = new Float32Array(n),
    b = new Float32Array(n);
  m.set({ rpm, load, boost, on: 1 });
  for (let i = 0; i < 40; i++) m.run(o, b, 1024); // прогрев
  for (let k = 0; k < n; k += 256) m.run(o.subarray(k, k + 256), b.subarray(k, k + 256), Math.min(256, n - k));
  const list = ORDERS.map(q => dB(amp(o, (q * rpm) / 60))),
    third = list[ORDERS.indexOf(3)];
  row(
    `${rpm} об/мин, газ ${load}`,
    list.map(v => (v - third).toFixed(0)),
  );
}

if (process.argv[2]) {
  const n = tail.length,
    peak = x => x.reduce((a, v) => Math.max(a, Math.abs(v)), 0),
    [a, b] = [0.95 / peak(tail), 0.95 / peak(bay)],
    d = Buffer.alloc(44 + n * 4);
  d.write('RIFF', 0);
  d.writeUInt32LE(36 + n * 4, 4);
  d.write('WAVEfmt ', 8);
  d.writeUInt32LE(16, 16);
  d.writeUInt16LE(1, 20);
  d.writeUInt16LE(2, 22);
  d.writeUInt32LE(SR, 24);
  d.writeUInt32LE(SR * 4, 28);
  d.writeUInt16LE(4, 32);
  d.writeUInt16LE(16, 34);
  d.write('data', 36);
  d.writeUInt32LE(n * 4, 40);
  for (let i = 0; i < n; i++) {
    d.writeInt16LE(tail[i] * a * 32767, 44 + i * 4);
    d.writeInt16LE(bay[i] * b * 32767, 46 + i * 4);
  }
  fs.writeFileSync(process.argv[2], d);
  console.log('записано: ' + process.argv[2]);
}
process.exitCode = bad ? 1 : 0;
