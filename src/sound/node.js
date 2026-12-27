// Синтезатор как узел звукового графа.
import { SYNTHS } from './ports.js';

const ready = new WeakMap(); // контекст → модуль загружен
/** Код потока лежит в игре строкой SOUND: файлов рядом с ней нет */
function modules(ctx) {
  let p = ready.get(ctx);
  if (!p) {
    // у страницы, открытой с диска, нет origin, и blob как модуль браузер не отдаёт: тогда годится data:
    const url = URL.createObjectURL(new Blob([SOUND], { type: 'text/javascript' })),
      add = u => ctx.audioWorklet.addModule(u);
    p = (async () => {
      await add(url).catch(() => add('data:text/javascript;charset=utf-8,' + encodeURIComponent(SOUND)));
      URL.revokeObjectURL(url);
    })();
    ready.set(ctx, p);
  }
  return p;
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
    // старый браузер или страница без https: то же самое считается в основном потоке, кусками подлиннее
    const m = SYNTHS[name](ctx.sampleRate),
      n = ctx.createScriptProcessor(1024, 0, outs * 2),
      cut = ctx.createChannelSplitter(outs * 2);
    n.onaudioprocess = ({ outputBuffer: b }) =>
      m.run(
        Array.from({ length: outs * 2 }, (_, i) => b.getChannelData(i)),
        b.length,
      );
    n.connect(cut);
    all.forEach((g, i) => {
      const pair = ctx.createChannelMerger(2);
      cut.connect(pair, i * 2, 0);
      cut.connect(pair, i * 2 + 1, 1);
      pair.connect(g);
    });
    return { outs: all, send: o => m.post(o), kind: 'script', node: n };
  }
}
