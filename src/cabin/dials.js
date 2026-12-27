// Приборы: рисованные шкалы, дисплей коробки и экран на торпедо: часы, номер трассы, погода за бортом и громкость музыки.
import { cv, tex } from '../draw/textures.js';
import { DASH } from '../ui/font.js';

/** Шкалы: r — белые штрихи, g — красная зона, b — подложка */
export function faceTex() {
  const [c, g] = cv(1024, 360),
    S = 1024 / 0.316,
    cx = i => 512 + (i ? 0.066 : -0.066) * S,
    cy = 180;
  g.fillStyle = '#000';
  g.fillRect(0, 0, 1024, 360);
  const dial = (i, max, step, sub, lab, red) => {
    const x = cx(i),
      R = 0.0455 * S;
    const gr = g.createRadialGradient(x, cy, R * 0.2, x, cy, R * 1.03);
    gr.addColorStop(0, 'rgb(0,0,26)');
    gr.addColorStop(0.8, 'rgb(0,0,60)');
    gr.addColorStop(1, 'rgb(0,0,120)');
    g.fillStyle = gr;
    g.beginPath();
    g.arc(x, cy, R * 1.03, 0, 7);
    g.fill();
    const N = (max / step) * sub;
    for (let k = 0; k <= N; k++) {
      const v = k / N,
        a = ((225 - 270 * v) * Math.PI) / 180,
        big = k % sub === 0,
        r0 = R * (big ? 0.84 : 0.91),
        r1 = R * 0.99,
        d = [Math.cos(a), -Math.sin(a)];
      g.strokeStyle = v * max >= red ? 'rgb(0,255,0)' : 'rgb(255,0,0)';
      g.lineWidth = big ? 5 : 2.4;
      g.beginPath();
      g.moveTo(x + d[0] * r0, cy + d[1] * r0);
      g.lineTo(x + d[0] * r1, cy + d[1] * r1);
      g.stroke();
      if (big) {
        const n = Math.round(v * max);
        g.fillStyle = n >= red ? 'rgb(0,255,0)' : 'rgb(255,0,0)';
        g.font = `600 ${i ? 21 : 29}px ${DASH}`;
        g.textAlign = 'center';
        g.textBaseline = 'middle';
        g.fillText(String(n), x + d[0] * R * 0.665, cy + d[1] * R * 0.665);
      }
    }
    g.fillStyle = 'rgb(180,0,0)';
    g.font = `500 15px ${DASH}`;
    g.fillText(lab, x, cy + R * 0.4);
  };
  dial(0, 8, 1, 5, 'об/мин ×1000', 6.8);
  dial(1, 260, 20, 2, 'км/ч', 1e9);
  return tex(c, false, 16);
}

/** Дисплей коробки и магнитола перерисовываются, только когда на них что-то меняется */
export class Screens {
  constructor() {
    [this.lcd, this.lg] = cv(128, 176);
    [this.rad, this.rg] = cv(512, 160);
    this.tLcd = tex(this.lcd);
    this.tRad = tex(this.rad);
    this.txt = '';
  }
  show(o) {
    const k = `${o.gear}|${o.km}|${o.time}|${o.track}|${o.deg}|${o.vol}|${o.hi}|${o.check}`;
    if (k === this.txt) return;
    this.txt = k;
    let g = this.lg;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 128, 176);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#dffbff';
    g.font = `600 84px ${DASH}`;
    g.fillText(o.gear, 64, 62);
    g.font = `500 25px ${DASH}`;
    g.fillStyle = '#9fd6dc';
    g.fillText(o.km, 64, 138);
    if (o.hi) {
      g.fillStyle = '#3f7bff';
      g.beginPath();
      g.arc(28, 162, 7, 0, 7);
      g.fill();
    }
    if (o.check) {
      g.fillStyle = '#ffa21a';
      g.fillRect(86, 155, 22, 14);
    }
    this.tLcd.needsUpdate = true;
    g = this.rg;
    g.fillStyle = '#010506';
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = '#8fe9ff';
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.font = `600 82px ${DASH}`;
    g.fillText(o.time, 24, 58);
    g.font = `500 32px ${DASH}`;
    g.fillStyle = '#4fb4cf';
    g.fillText(o.track, 26, 126);
    g.textAlign = 'right';
    g.fillText(o.deg, 488, 40);
    for (let i = 0; i < 12; i++) {
      g.fillStyle = i < o.vol ? '#4fb4cf' : '#0c2a33';
      g.fillRect(330 + i * 13, 66, 8, 22);
    }
    this.tRad.needsUpdate = true;
  }
}
