// Отдельный поток для synth.js
import { make } from './synth.js';
onmessage = e => {
  for (const n of e.data.names) {
    const b = make(n, e.data.sr);
    postMessage(
      b,
      b.ch.map(a => a.buffer),
    );
  }
};
