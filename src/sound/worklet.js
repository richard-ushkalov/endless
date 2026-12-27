// Синтезаторы в потоке звука: по процессору AudioWorklet на каждый. Собирается отдельно и лежит в игре строкой.
import { SYNTHS } from './ports.js';

for (const [name, make] of Object.entries(SYNTHS))
  registerProcessor(
    name,
    class extends AudioWorkletProcessor {
      constructor() {
        super();
        this.m = make(sampleRate);
        // ping возвращается отправителю: так запись без звука узнаёт, что всё отправленное дошло
        this.port.onmessage = ({ data }) => (data.ping ? this.port.postMessage(data) : this.m.post(data));
      }
      process(_, outs) {
        this.m.run(outs.flat(), outs[0][0].length);
        return true;
      }
    },
  );
