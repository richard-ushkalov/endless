// Мотор в потоке звука: AudioWorklet вокруг Motor. Каждый кадр игра присылает обороты и газ, хлопки приходят отдельно.
import { Motor } from './motor.js';

registerProcessor(
  'motor',
  class extends AudioWorkletProcessor {
    constructor() {
      super();
      this.m = new Motor(sampleRate);
      this.on = true;
      this.port.onmessage = e => {
        const { bang, off, ...now } = e.data;
        if (bang) this.m.bang(bang);
        if (off) this.on = false;
        this.m.set(now);
      };
    }
    process(_, [out]) {
      this.m.run(out[0], out[1], out[0].length);
      return this.on;
    }
  },
);
