// Синтезатор как узел звукового графа. Лучше всего он живёт в потоке звука. Где браузер его не даёт (страница не считается
// защищённой, например встроенный просмотр), звук считает отдельный поток и присылает куски заранее, с запасом: игра может
// задуматься на десятую долю секунды, а звук не порвётся. Последний выход — считать в основном потоке.
import { SYNTHS } from './ports.js';

const PART = 1024, // отсчётов в куске
  STOCK = 6; // столько кусков ждут своей очереди: 0,13 с

const CODE = SOUND; // код потока лежит в игре строкой: файлов рядом с ней нет
const ready = new WeakMap(); // контекст → модуль загружен
const link = code => URL.createObjectURL(new Blob([code], { type: 'text/javascript' }));
function modules(ctx) {
  let p = ready.get(ctx);
  if (!p) {
    // у страницы, открытой с диска, нет origin, и blob как модуль браузер не отдаёт: тогда годится data:
    const url = link(CODE),
      add = u => ctx.audioWorklet.addModule(u);
    p = (async () => {
      await add(url).catch(() => add('data:text/javascript;charset=utf-8,' + encodeURIComponent(CODE)));
      URL.revokeObjectURL(url);
    })();
    ready.set(ctx, p);
  }
  return p;
}

/** Стереопары из узла, у которого все каналы подряд */
function split(ctx, from, all) {
  const cut = ctx.createChannelSplitter(all.length * 2);
  from.connect(cut);
  all.forEach((g, i) => {
    const pair = ctx.createChannelMerger(2);
    cut.connect(pair, i * 2, 0);
    cut.connect(pair, i * 2 + 1, 1);
    pair.connect(g);
  });
}

/** Тот же код, но в обычном потоке: вместо AudioWorklet ему подставляют заглушку */
const STAND_IN = `
const made = {};
self.AudioWorkletProcessor = class { constructor() { this.port = {}; } };
self.registerProcessor = (name, make) => (made[name] = make);
let unit, count;
self.onmessage = ({ data }) => {
  if (data.$make) {
    unit = new made[data.$make]();
    count = data.outs;
  } else if (data.$more) {
    const all = Array.from({ length: count * 2 }, () => new Float32Array(${PART}));
    for (let i = 0; i < ${PART}; i += 128) {
      const outs = Array.from({ length: count }, (_, k) => [all[2 * k], all[2 * k + 1]].map(a => a.subarray(i, i + 128)));
      unit.process(null, outs);
    }
    self.postMessage(all, all.map(a => a.buffer));
  } else unit.port.onmessage({ data });
};
`;
async function apart(ctx, name, all) {
  const url = link(`self.sampleRate = ${ctx.sampleRate};${STAND_IN}${CODE}`),
    w = new Worker(url),
    bus = ctx.createGain();
  bus.channelCount = all.length * 2;
  bus.channelCountMode = 'explicit';
  bus.channelInterpretation = 'discrete';
  split(ctx, bus, all);
  let next = 0;
  const put = parts => {
    const b = ctx.createBuffer(parts.length, PART, ctx.sampleRate),
      s = ctx.createBufferSource();
    parts.forEach((p, i) => b.copyToChannel(p, i));
    s.buffer = b;
    s.connect(bus);
    if (next < ctx.currentTime + 0.005) next = ctx.currentTime + 0.03; // не успели: начинаем очередь заново
    s.start(next);
    next += PART / ctx.sampleRate;
    s.onended = () => w.postMessage({ $more: 1 });
  };
  w.postMessage({ $make: name, outs: all.length }); // $ — чтобы не спутать с числами, которые шлёт игра
  await new Promise((done, fail) => {
    w.onerror = fail;
    w.onmessage = ({ data }) => {
      put(data);
      done();
    };
    for (let i = 0; i < STOCK; i++) w.postMessage({ $more: 1 });
  });
  return { outs: all, send: m => w.postMessage(m), kind: 'worker', node: bus };
}

/** name — из SYNTHS, outs — сколько у него стереовыходов. Отдаёт { outs: [узел на каждый выход], send, kind } */
export async function synth(ctx, name, outs = 1) {
  const all = Array.from({ length: outs }, () => ctx.createGain());
  try {
    await modules(ctx);
    const n = new AudioWorkletNode(ctx, name, {
      numberOfInputs: 0,
      numberOfOutputs: outs,
      outputChannelCount: Array(outs).fill(2),
    });
    all.forEach((g, i) => n.connect(g, i));
    return { outs: all, send: m => n.port.postMessage(m), kind: 'worklet', port: n.port };
  } catch {
    // дальше запасные пути
  }
  try {
    return await apart(ctx, name, all);
  } catch {
    const m = SYNTHS[name](ctx.sampleRate),
      n = ctx.createScriptProcessor(PART, 0, outs * 2);
    n.onaudioprocess = ({ outputBuffer: b }) =>
      m.run(
        Array.from({ length: outs * 2 }, (_, i) => b.getChannelData(i)),
        b.length,
      );
    split(ctx, n, all);
    return { outs: all, send: o => m.post(o), kind: 'script', node: n };
  }
}
