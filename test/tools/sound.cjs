// Звук цифрами и записью:
//   node test/tools/sound.cjs фон                      — громкость разных режимов и что в ней от каждой группы звуков
//   node test/tools/sound.cjs события                  — насколько каждое событие громче дороги
//   node test/tools/sound.cjs запись файл.wav [сек] [js] — записать выход игры; js ставит сцену (G — игра, c — машина)
//     и может вернуть водителя: функцию (руль, секунда) => {…} или бота __mkbot(0.7, 55)
const fs = require('fs');
const run = require('../run.cjs'),
  [part = 'события', file, sec = '20', js = ''] = process.argv.slice(2);

/** Слушатель на выходе: громкость, пик и доли четырёх полос частот */
const listener = () => {
  const S = __snd,
    { ctx } = S,
    an = ctx.createAnalyser();
  an.fftSize = 4096;
  an.smoothingTimeConstant = 0;
  S.mx.mst.connect(an);
  const f = new Float32Array(an.frequencyBinCount),
    t = new Float32Array(an.fftSize),
    hz = ctx.sampleRate / an.fftSize;
  window.__wait = ms => new Promise(r => setTimeout(r, ms));
  window.__dB = x => 20 * Math.log10(x + 1e-9);
  window.__hear = async (ms, step) => {
    const T = performance.now(),
      B = [0, 0, 0, 0];
    let peak = 0,
      top = 0,
      sum = 0,
      n = 0;
    while (performance.now() - T < ms) {
      step?.();
      S.update(0.03, __G);
      await __wait(30);
      an.getFloatTimeDomainData(t);
      let q = 0;
      for (const x of t) {
        if (!(Math.abs(x) <= 4)) throw new Error('звук развалился: ' + x);
        q += x * x;
        peak = Math.max(peak, Math.abs(x));
      }
      top = Math.max(top, q / t.length);
      sum += q / t.length;
      n++;
      an.getFloatFrequencyData(f);
      f.forEach((d, i) => i && (B[i * hz < 150 ? 0 : i * hz < 700 ? 1 : i * hz < 3000 ? 2 : 3] += 10 ** (d / 10)));
    }
    const s = B.reduce((a, b) => a + b) || 1;
    return { peak, top: Math.sqrt(top), rms: Math.sqrt(sum / n), B: B.map(b => Math.round((b / s) * 100)) };
  };
  /** Поставить машину в нужный режим */
  window.__drive = (v, rpm, thr, { gear = 4, view = 0, tunnel = 0, rain = 0.8 } = {}) => {
    const G = __G,
      c = G.car;
    c.v.set(0, 0, -v);
    c.read();
    c.rpm = rpm;
    c.boost = thr * Math.min(1, Math.max(0, (rpm - 1100) / 1300));
    c.driver.throttle = c.ctl.throttle = thr;
    c.ctl.gear = gear;
    G.view = view;
    G.lampA.w = tunnel;
    G.rain = rain;
  };
};

const levels = async () => {
  const { mx, radio } = __snd,
    out = [],
    groups = ['eng', 'wind', 'tyre', 'rumble', 'rain', 'near', 'rad'];
  for (const [name, ...a] of [
    ['стоим, холостые', 0, 900, 0],
    ['100 км/ч, накат', 28, 2600, 0],
    ['100 км/ч, газ', 28, 4200, 1],
    ['200 км/ч, газ', 55, 5600, 1],
    ['200 км/ч, сзади', 55, 5600, 1, { gear: 5, view: 2 }],
    ['200 км/ч, тоннель', 55, 5600, 1, { gear: 5, tunnel: 1 }],
    ['назад 15 км/ч', -4.2, 2200, 0.6, { gear: -1 }],
  ]) {
    __drive(...a);
    await __hear(900);
    const r = await __hear(700),
      by = [];
    for (const g of groups) {
      mx.solo = g;
      await __hear(420);
      by.push(`${g} ${__dB((await __hear(330)).rms).toFixed(0)}`);
    }
    mx.solo = null;
    out.push(
      `${name.padEnd(20)} ${__dB(r.rms).toFixed(1)} дБ, пик ${r.peak.toFixed(2)}, полосы ${r.B.join('/')}% | ${by.join('  ')}`,
    );
  }
  out.push(`магнитола: ${radio.title}, ${radio.state}; мотор: ${__snd.engine.m.kind}`);
  return out.join('\n');
};

const events = async () => {
  const f = __snd.foley,
    out = [];
  __drive(33, 3300, 0.4);
  __snd.radio.tune = 0;
  await __hear(900);
  const base = await __hear(1200);
  out.push(`фон 120 км/ч ${__dB(base.rms).toFixed(1)} дБ`);
  for (const [name, go] of Object.entries({
    'яма слабая': () => f.bump(0.25, -1),
    'яма сильная': () => f.bump(1, 1),
    рычаг: () => f.lever(),
    касание: () => f.hit(0.2, 'car'),
    'сильный удар': () => f.hit(1, 'car'),
    'деталь по асфальту': () => f.hit(0.25, 'part'),
    'хлопок двери': () => f.slam(0.7),
    стекло: () => f.glass(0.6),
    'обгон вплотную': () => f.pass(1, 30, false, 0.3),
    'обгон фуры': () => f.pass(1, 30, true, 0.3),
    сигнал: () => f.horn({ own: true, g: 0.3, dur: 0.5 }),
    'чужой сигнал': () => f.horn({ n: 1, g: 0.2, dur: 0.5 }),
    'сигнал фуры': () => f.horn({ big: true, g: 0.2, dur: 0.5 }),
    'хлопок выпуска': () => __snd.engine.bang(1),
    подушка: () => f.bag(),
    конус: () => f.cone(),
    'вода по стеклу': () => f.splash(1, 0.8),
    'гром рядом': () => f.thunder(1),
    'гром далеко': () => f.thunder(0.1),
    рация: () => f.chatter(1),
    крякалка: () => f.quack(),
    'дверь снаружи': () => f.door(1),
    'дверь изнутри': () => f.door(0),
    шаг: () => f.step(1),
  })) {
    f.duck = 0;
    go();
    const r = await __hear(name === 'гром далеко' ? 5200 : name === 'гром рядом' ? 1300 : 480);
    out.push(
      `${name.padEnd(20)} ${__dB(r.top).toFixed(1)} дБ, пик ${r.peak.toFixed(2)}, полосы ${r.B.join('/')}% | громче фона на ${(__dB(r.top) - __dB(base.rms)).toFixed(1)} дБ`,
    );
    await __hear(600);
  }
  return out.join('\n');
};

run(
  async p => {
    await p.evaluate(() => __snd.start());
    await p.waitForFunction(() => __snd.full, null, { timeout: 30000 });
    if (part === 'запись') {
      await p.evaluate(fs.readFileSync(__dirname + '/../bot.js', 'utf8'));
      const data = await p.evaluate(
        async ([sec, js]) => {
          const G = __G,
            c = G.car,
            { ctx, mx } = __snd,
            got = [],
            // пишет поток звука, а не страница: она занята картинкой и теряла бы куски
            tape = `registerProcessor('tape', class extends AudioWorkletProcessor {
              process([[a, b = a]]) {
                if (a) this.port.postMessage(Int16Array.from(a, (v, i) => Math.max(-1, Math.min(1, (v + b[i]) / 2)) * 32767));
                return true;
              }
            })`;
          await ctx.audioWorklet.addModule('data:text/javascript,' + encodeURIComponent(tape));
          const n = new AudioWorkletNode(ctx, 'tape');
          n.port.onmessage = e => got.push(e.data);
          const drive = await new Function('G', 'c', js)(G, c),
            inp = { steer: 0, thr: 0, brk: 0, hb: 0 };
          mx.mst.connect(n);
          n.connect(ctx.destination);
          if (drive) window.__manual = true;
          const t0 = performance.now();
          for (let was = t0; was - t0 < sec * 1000;) {
            const now = await new Promise(requestAnimationFrame),
              dt = Math.min(0.05, (now - was) / 1000);
            was = now;
            if (!drive || !(dt > 0)) continue;
            drive(inp, (now - t0) / 1000);
            G.update(dt, inp);
            __present(G, dt);
            __snd.update(dt, G);
          }
          n.disconnect();
          let s = '';
          for (const x of got) for (const b of new Uint8Array(x.buffer)) s += String.fromCharCode(b);
          return { sr: ctx.sampleRate, b: btoa(s) };
        },
        [+sec, js],
      );
      const pcm = Buffer.from(data.b, 'base64'),
        head = Buffer.alloc(44);
      head.write('RIFF', 0);
      head.writeUInt32LE(36 + pcm.length, 4);
      head.write('WAVEfmt ', 8);
      head.writeUInt32LE(16, 16);
      head.writeUInt16LE(1, 20);
      head.writeUInt16LE(1, 22);
      head.writeUInt32LE(data.sr, 24);
      head.writeUInt32LE(data.sr * 2, 28);
      head.writeUInt16LE(2, 32);
      head.writeUInt16LE(16, 34);
      head.write('data', 36);
      head.writeUInt32LE(pcm.length, 40);
      fs.writeFileSync(file, Buffer.concat([head, pcm]));
      return console.log(`${file}: ${(pcm.length / 2 / data.sr).toFixed(1)} с`);
    }
    await p.evaluate(() => {
      window.__manual = true;
      __G.reset(34034);
      __G.begin();
    });
    await p.evaluate(listener);
    console.log(await p.evaluate(part === 'фон' ? levels : events));
  },
  { w: 320, h: 180 },
);
