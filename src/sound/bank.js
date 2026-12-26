// Банк звуков. Записи лежат внутри игры в mp3, остальное считают формулы synth.js в отдельном потоке.
// Модулям всё равно, откуда звук: они просят по имени и получают готовый AudioBuffer.
import { make, NAMES } from './synth.js';

const RECORDS = (() => {
  try {
    const box = document.getElementById('sounds'),
      all = JSON.parse(box.textContent);
    box.remove();
    return all;
  } catch {
    return {}; // собрано без записей: игра обойдётся формулами
  }
})();
const bytes = b64 => Uint8Array.from(atob(b64), c => c.charCodeAt(0));

export class Bank {
  constructor() {
    this.got = new Map();
    this.wait = {};
    for (const n of NAMES) {
      const d = (this.wait[n] = {});
      d.p = new Promise(r => (d.res = r));
    }
    try {
      const w = new Worker(URL.createObjectURL(new Blob([SYNTH], { type: 'text/javascript' })));
      w.onmessage = e => this.done(e.data);
      w.onerror = e => {
        e.preventDefault?.();
        this.slow();
      };
      w.postMessage({ names: NAMES });
    } catch {
      this.slow();
    }
  }
  done(d) {
    this.wait[d.n].ok = true;
    this.wait[d.n].res(d);
  }
  /** Отдельный поток запрещён: считаем по одному звуку между кадрами */
  async slow() {
    for (const n of NAMES) {
      if (this.wait[n].ok) continue;
      await new Promise(r => setTimeout(r, 60));
      this.done(make(n));
    }
  }
  static has(name) {
    return name in RECORDS;
  }
  /** Адрес записи для <audio>: музыку незачем распаковывать в память целиком */
  static url(name) {
    return URL.createObjectURL(new Blob([bytes(RECORDS[name])], { type: 'audio/mpeg' }));
  }
  /** Звук по имени. loop — сшить конец с началом, чтобы по кругу не щёлкало */
  get(ctx, name, loop = false) {
    if (!this.got.has(name)) this.got.set(name, this.load(ctx, name, loop));
    return this.got.get(name);
  }
  async load(ctx, name, loop) {
    if (this.wait[name]) {
      const r = await this.wait[name].p,
        b = ctx.createBuffer(r.ch.length, r.ch[0].length, r.sr);
      r.ch.forEach((d, i) => b.copyToChannel(d, i));
      return b;
    }
    if (!Bank.has(name)) return null;
    const raw = await new Promise((ok, no) => ctx.decodeAudioData(bytes(RECORDS[name]).buffer, ok, no));
    return loop ? stitch(ctx, raw) : trim(ctx, raw);
  }
}
const part = (ctx, x, sr) => {
  const b = ctx.createBuffer(1, x.length, sr);
  b.copyToChannel(x, 0);
  return b;
};
/** mp3 добавляет в начало тишину. Разовый звук должен начаться сразу */
function trim(ctx, b) {
  const x = b.getChannelData(0);
  let top = 0,
    i = 0;
  for (const v of x) top = Math.max(top, Math.abs(v));
  while (i < x.length && Math.abs(x[i]) < top * 0.012) i++;
  return part(ctx, x.slice(Math.max(0, i - ((b.sampleRate * 0.0015) | 0))), b.sampleRate);
}
/** Петля: хвост заходит на начало с плавным переходом */
function stitch(ctx, b) {
  const x = b.getChannelData(0),
    skip = (b.sampleRate * 0.05) | 0, // тишина mp3 по краям
    n = x.length - 2 * skip,
    f = Math.min((b.sampleRate * 0.35) | 0, (n * 0.3) | 0),
    o = x.slice(skip, skip + n - f);
  for (let i = 0; i < f; i++) o[i] = o[i] * Math.sqrt(i / f) + x[skip + n - f + i] * Math.sqrt(1 - i / f);
  return part(ctx, o, b.sampleRate);
}
