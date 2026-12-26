// Клавиша V: записать клип — картинку и звук игры — и сохранить файлом.
import { FRAMED } from './ui.js';

const LONG = 90000; // мс: дольше браузер держит запись в памяти целиком

export class Clip {
  constructor(canvas, snd, ui) {
    Object.assign(this, { canvas, snd, ui, rec: null });
  }
  toggle() {
    const { ui, snd } = this;
    if (FRAMED) return ui.toast('клип пишется только в игре, открытой из файла');
    if (this.rec) return this.rec.stop();
    if (!window.MediaRecorder || !this.canvas.captureStream) return ui.toast('браузер не умеет записывать видео');
    try {
      const st = this.canvas.captureStream(60);
      if (snd.ready) {
        const d = snd.ctx.createMediaStreamDestination();
        snd.mx.mst.connect(d);
        for (const t of d.stream.getAudioTracks()) st.addTrack(t);
      }
      const mimeType = ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m =>
          MediaRecorder.isTypeSupported(m),
        ),
        parts = [],
        r = (this.rec = new MediaRecorder(st, { mimeType, videoBitsPerSecond: 12e6 }));
      let tm = 0;
      r.ondataavailable = e => e.data.size && parts.push(e.data);
      r.onstop = () => {
        this.rec = null;
        clearTimeout(tm);
        this.save(new Blob(parts, { type: r.mimeType }));
      };
      r.start(1000);
      tm = setTimeout(() => this.rec === r && r.stop(), LONG);
      ui.toast('пишу клип, V остановит');
    } catch (e) {
      this.rec = null;
      ui.toast('запись не началась: ' + (e.message || e));
    }
  }
  save(b) {
    const a = document.createElement('a'),
      d = new Date(),
      z = n => String(n).padStart(2, '0');
    a.href = URL.createObjectURL(b);
    a.download = `шашки-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${/mp4/.test(b.type) ? 'mp4' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
    this.ui.toast(`клип сохранён, ${(b.size / 1048576).toFixed(1)} МБ`);
  }
}
