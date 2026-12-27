// Запись звука не в колонки, а в память, кадр в кадр с картинкой: сколько бы ни рисовался кадр, звук не отстанет и не
// порвётся. Только для проверок и роликов, в готовую игру не попадает.

/** Перевести звук snd на ленту длиной sec секунд. Дальше: update() игры, потом await tape.roll(dt) */
export async function record(snd, sec, sr = 48000) {
  const ctx = new OfflineAudioContext(2, Math.ceil(sec * sr), sr),
    { mx } = snd;
  if (snd.op) await snd.op;
  await mx.ctx?.close?.().catch?.(() => {});
  mx.ready = snd.full = false;
  mx.sent = new WeakMap();
  snd.op = null;
  snd.music.live = false;
  for (const z of snd.sirens.set) z.o = z.n = null;
  await snd.open(ctx);
  mx.wake();
  mx.mst.gain.value = mx.loud;
  const ports = [snd.world, snd.engine.m, snd.music.m].map(m => m.port),
    /** Всё отправленное дошло до потока звука */
    heard = () =>
      Promise.all(
        ports.map(
          p =>
            new Promise(done => {
              p.onmessage = () => done();
              p.postMessage({ ping: 1 });
            }),
        ),
      );
  let at = 0,
    out = null;
  return {
    ctx,
    /** Проиграть ещё dt секунд */
    async roll(dt) {
      if (at >= sec - 0.01) return; // лента кончилась
      at += dt;
      const stop = at < sec - 0.01 ? ctx.suspend(at) : null;
      await heard();
      if (out) ctx.resume();
      else out = ctx.startRendering();
      await (stop ?? out);
    },
    /** Доиграть остаток и отдать запись */
    async done() {
      if (at < sec - 0.01) await this.roll(sec - at);
      return out;
    },
  };
}
