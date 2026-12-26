// Свой мотор в игре: берёт у машины обороты, газ и наддув, слушает срез трубы и моторный отсек с места камеры.
import { clamp, sat } from '../rng.js';
import { Motor } from './motor.js';

/** Узел с мотором внутри: левый канал — срез выпуска, правый — моторный отсек */
async function motorNode(ctx) {
  try {
    // у страницы, открытой с диска, нет origin, и blob как модуль браузер не отдаёт: тогда годится data:
    const url = URL.createObjectURL(new Blob([MOTOR], { type: 'text/javascript' })),
      add = u => ctx.audioWorklet.addModule(u);
    await add(url).catch(() => add('data:text/javascript;charset=utf-8,' + encodeURIComponent(MOTOR)));
    URL.revokeObjectURL(url);
    const n = new AudioWorkletNode(ctx, 'motor', { numberOfInputs: 0, outputChannelCount: [2] });
    return { node: n, send: m => n.port.postMessage(m), kind: 'worklet' };
  } catch {
    // старый браузер или страница без https: тот же мотор считается в основном потоке, кусками подлиннее
    const m = new Motor(ctx.sampleRate),
      n = ctx.createScriptProcessor(1024, 0, 2);
    n.onaudioprocess = e => {
      const b = e.outputBuffer;
      m.run(b.getChannelData(0), b.getChannelData(1), b.length);
    };
    return { node: n, send: ({ bang, ...o }) => (bang ? m.bang(bang) : m.set(o)), kind: 'script' };
  }
}

export class Engine {
  constructor(mx) {
    this.mx = mx;
    this.crank = false;
  }
  async load() {
    const { mx } = this,
      { ctx } = mx;
    this.m = await motorNode(ctx);
    const cut = ctx.createChannelSplitter(2);
    this.m.node.connect(cut);
    // выпуск: до салона доходит низ и гул кузова, снаружи слышно всё
    this.tail = mx.F('lowpass', 900, 0.6);
    this.boom = mx.F('peaking', 92, 1.1, 5);
    this.body = mx.F('peaking', 210, 0.9, 2);
    this.tailG = mx.G(0);
    cut.connect(this.tail, 0);
    mx.chain(this.tail, this.boom, this.body, this.tailG, mx.bed);
    this.tailG.connect(mx.rv);
    // моторный отсек: через щит и воздуховоды
    this.bay = mx.F('lowpass', 1800, 0.6);
    this.bayG = mx.G(0);
    cut.connect(this.bay, 1);
    mx.chain(this.bay, this.bayG, mx.bed);
    this.bayG.connect(mx.rv);
  }
  /** Хлопок в выпуске, который видно пламенем */
  bang(k) {
    this.m?.send({ bang: 0.35 + 0.65 * sat(k) });
  }
  /** q — общее состояние кадра из audio.js */
  update(G, q) {
    if (!this.m) return;
    const { mx } = this,
      car = G.car,
      alive = !q.wreck && !q.pause,
      thr = car.engine ? sat(car.ctl.throttle ?? car.thr) : 0,
      rpm = q.wreck ? 0 : car.rpm;
    this.m.send({
      rpm: rpm * (0.45 + 0.55 * q.ts),
      load: thr,
      boost: sat(car.boost ?? 0),
      cut: car.cut > 0 ? 1 : 0,
      on: car.engine ? 1 : 0,
      crank: this.crank && !car.engine ? 1 : 0,
      dead: car.power !== undefined && car.power < 0.62 ? 0.17 : 0, // разбитый мотор троит
      open: q.cab ? 0.12 : 0.2,
    });
    const run = alive && (car.engine || this.crank) && mx.on('eng') ? 1 : 0,
      out = q.view === 'cab' ? 1.05 : q.view === 'hood' ? 0.9 : q.view === 'walk' ? 0.75 : 1.5,
      bay = q.view === 'cab' ? 0.8 : q.view === 'hood' ? 1.35 : q.view === 'walk' ? 0.55 : 0.42,
      far = q.view === 'walk' ? q.near : 1,
      // ухо привыкает к тишине: на холостых и под стартером микрофон слышит мотор ближе, чем на трассе
      hush = 1 + 0.9 * (1 - sat(rpm / 3200)) * (1 - 0.5 * thr);
    mx.set(this.tailG.gain, run * out * far * hush, 0.05);
    mx.set(this.bayG.gain, run * bay * far * (car.engine ? hush : 3), 0.05);
    const hi = thr * sat(rpm / 6500);
    mx.set(this.tail.frequency, q.cab ? 620 + 900 * hi : 5200 + 3500 * hi, 0.06);
    mx.set(this.bay.frequency, q.cab ? 1500 + 2600 * hi : q.view === 'hood' ? 6500 : 2600, 0.06);
    mx.set(this.boom.gain, q.cab ? 6 : 2, 0.1);
    mx.set(this.body.gain, q.cab ? 3 : 0, 0.1);
    this.level = clamp(rpm / 7000, 0, 1);
  }
}
