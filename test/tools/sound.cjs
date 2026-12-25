// Звук цифрами: громкость и полосы частот на выходе, события на фоне дороги. node test/tools/sound.cjs [фон|события]
const run = require('../run.cjs'),
  part = process.argv[2] || 'события';
run(
  async p => {
    await p.evaluate(() => {
      __snd.start();
    });
    await p.waitForFunction(() => __snd.ready && !!__snd.rad, null, { timeout: 15000 });
    console.log(
      await p.evaluate(async part => {
        window.__manual = true;
        const S = __snd,
          c = S.ctx,
          G = __G,
          car = G.car,
          an = c.createAnalyser(),
          out = [];
        an.fftSize = 4096;
        an.smoothingTimeConstant = 0;
        S.mst.connect(an);
        const f = new Float32Array(an.frequencyBinCount),
          t = new Float32Array(an.fftSize),
          hz = c.sampleRate / an.fftSize,
          wait = ms => new Promise(r => setTimeout(r, ms)),
          dB = x => 20 * Math.log10(x + 1e-9);
        const listen = async ms => {
          const T = performance.now();
          let pk = 0,
            sq = 0,
            n = 0;
          const B = [0, 0, 0, 0];
          while (performance.now() - T < ms) {
            S.update(0.03, G);
            await wait(30);
            an.getFloatTimeDomainData(t);
            let q = 0;
            for (const x of t) {
              q += x * x;
              if (!(Math.abs(x) <= 4)) throw new Error('звук развалился: ' + x);
              pk = Math.max(pk, Math.abs(x));
            }
            sq = Math.max(sq, q / t.length);
            n++;
            an.getFloatFrequencyData(f);
            for (let i = 1; i < f.length; i++) {
              const e = 10 ** (f[i] / 10),
                h = i * hz;
              B[h < 150 ? 0 : h < 700 ? 1 : h < 3000 ? 2 : 3] += e;
            }
          }
          const s = B.reduce((a, b) => a + b) || 1;
          return { pk, rms: Math.sqrt(sq), B: B.map(b => Math.round((b / s) * 100)) };
        };
        const line = (n, r, x = '') =>
          out.push(
            `${n.padEnd(30)} громкость ${dB(r.rms).toFixed(1)} дБ, пик ${r.pk.toFixed(2)}, полосы ${r.B.join('/')}% ${x}`,
          );
        const state = (v, rpm, thr, gear = 4, view = 0, tun = 0) => {
          car.v.set(0, 0, -v);
          car.read();
          car.rpm = rpm;
          car.driver.throttle = thr;
          car.ctl.gear = gear;
          G.view = view;
          G.lampA.w = tun;
          G.rain = 0.8;
        };
        G.reset(34034);
        G.begin();
        __store.d.music = 0;
        if (part === 'фон') {
          for (const [n, ...a] of [
            ['стоим, холостые', 0, 900, 0],
            ['100 км/ч, накат', 28, 2600, 0],
            ['100 км/ч, газ', 28, 4200, 1],
            ['200 км/ч, газ', 55, 5600, 1],
            ['200 км/ч, сзади', 55, 5600, 1, 5, 2],
            ['200 км/ч, туннель', 55, 5600, 1, 5, 0, 1],
            ['назад 15 км/ч', -4.2, 2200, 0.6, -1],
            ['назад 40 км/ч', -11, 5200, 1, -1],
          ]) {
            state(...a);
            await listen(700);
            line(n, await listen(900));
          }
          __store.d.music = 1;
          state(55, 5600, 1);
          await listen(700);
          line('200 км/ч + радио', await listen(900));
        } else {
          state(33, 3300, 0.4);
          await listen(900);
          const base = await listen(1200);
          line('фон 120 км/ч', base);
          for (const [n, go] of [
            ['яма слабая', () => S.bump(0.25, -1)],
            ['яма сильная', () => S.bump(1, 1)],
            ['рычаг', () => S.lever()],
            ['касание', () => S.hit(0.2, 'car')],
            ['сильный удар', () => S.hit(1, 'car')],
            ['деталь по асфальту', () => S.hit(0.25, 'part')],
            ['хлопок двери', () => S.slam(0.7)],
            ['стекло', () => S.shot(S.hits[2], 0.6, 1)],
            ['обгон вплотную', () => S.pass(1, 30, false, 0.3)],
            ['обгон фуры', () => S.pass(1, 30, true, 0.3)],
            ['сигнал', () => S.horn({ own: true, g: 0.3, dur: 0.5, f: 392 })],
            ['подушка', () => S.bag()],
            ['конус', () => S.cone()],
            ['вода по стеклу', () => S.splash(1, 0.8)],
          ]) {
            go();
            const r = await listen(420);
            line(n, r, `| громче фона на ${(dB(r.rms) - dB(base.rms)).toFixed(1)} дБ`);
            await listen(750);
          }
        }
        return out.join('\n');
      }, part),
    );
  },
  { w: 320, h: 180 },
);
