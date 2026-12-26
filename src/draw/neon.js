// Вывески проспекта: сверху 16 вертикальных клеток 128×1024, снизу 24 надписи над витринами 512×128 и бегущие строки.
import { SHOPS, BLADES } from '../road/city.js';
import { cv, tex } from './textures.js';

const FONT = '"PT Sans Narrow","Roboto Condensed","Arial Narrow",Arial,sans-serif';

/** Стеклянная трубка: цветное свечение, цветной контур и белая сердцевина */
function tube(g, text, x, y, px, color, sx = 1, sy = 1) {
  g.save();
  g.translate(x, y);
  g.scale(sx, sy);
  g.font = `700 ${px}px ${FONT}`;
  g.lineJoin = g.lineCap = 'round';
  g.shadowColor = color;
  g.shadowBlur = 22;
  g.strokeStyle = color;
  g.lineWidth = 7;
  g.strokeText(text, 0, 0);
  g.shadowBlur = 0;
  g.lineWidth = 5;
  g.strokeText(text, 0, 0);
  g.strokeStyle = 'rgba(255,255,255,.85)';
  g.lineWidth = 1.8;
  g.strokeText(text, 0, 0);
  g.restore();
}
/** Объёмные буквы с подсветкой изнутри */
function solid(g, text, x, y, px, color, wide) {
  g.save();
  g.translate(x, y);
  g.font = `700 ${px}px ${FONT}`;
  const k = Math.min(1.25, wide / g.measureText(text).width);
  g.scale(k, 1);
  g.shadowColor = color;
  g.shadowBlur = 14;
  g.fillStyle = color;
  g.fillText(text, 0, 0);
  g.shadowBlur = 0;
  g.fillText(text, 0, 0);
  g.restore();
}

export const TICKERS = [
  'НОЧНОЙ ЭФИР 103.4 FM   ·   В ГОРОДЕ ДОЖДЬ   ·   ',
  'ПОЛИЦИЯ ПРОСИТ НЕ ГОНЯТЬ   ·   РЕКОРД ЕЩЁ НЕ ПОБИТ   ·   ',
  'ШАШКИ НАГОЛО   ·   СЕГОДНЯ НОЧЬЮ   ·   БЕЗ ПОВТОРОВ   ·   ',
  'КУРС 64   ·   +12   ·   ТУМАН НА ПЕРЕВАЛЕ   ·   МОСТ ОТКРЫТ   ·   ',
];

export function neonAtlas() {
  const [c, g] = cv(2048, 2048);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 2048, 2048);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  BLADES.forEach(([text, color], i) => {
    const x = i * 128,
      n = text.length,
      step = 964 / n;
    g.save();
    g.beginPath();
    g.rect(x, 0, 128, 1024);
    g.clip();
    const box = i % 3 === 1; // короб с тёмными буквами на светящемся поле
    if (box) {
      const q = g.createLinearGradient(x, 0, x + 128, 0);
      q.addColorStop(0, '#000');
      q.addColorStop(0.1, color);
      q.addColorStop(0.9, color);
      q.addColorStop(1, '#000');
      g.fillStyle = q;
      g.fillRect(x + 8, 10, 112, 1004);
      g.fillStyle = '#0a0606';
    } else {
      g.strokeStyle = color;
      g.lineWidth = 5;
      g.shadowColor = color;
      g.shadowBlur = 16;
      g.strokeRect(x + 12, 14, 104, 996);
      g.shadowBlur = 0;
    }
    for (let k = 0; k < n; k++) {
      const y = 30 + step * (k + 0.5) + 4,
        px = Math.min(118, step * 0.95),
        sy = Math.min(1.7, step / 118);
      if (box) {
        g.save();
        g.translate(x + 64, y);
        g.scale(1, sy);
        g.font = `700 ${px}px ${FONT}`;
        g.fillText(text[k], 0, 0);
        g.restore();
      } else tube(g, text[k], x + 64, y, px, color, 1, sy);
    }
    g.restore();
  });
  SHOPS.forEach(([text, , , color], i) => {
    const x = (i % 4) * 512,
      y = 1024 + (i >> 2) * 128;
    g.save();
    g.beginPath();
    g.rect(x, y, 512, 128);
    g.clip();
    if (i % 3 === 0) {
      g.fillStyle = color;
      g.fillRect(x + 6, y + 10, 500, 108);
      g.fillStyle = '#100b09';
      g.font = `700 96px ${FONT}`;
      const k = Math.min(1.3, 440 / g.measureText(text).width);
      g.save();
      g.translate(x + 256, y + 69);
      g.scale(k, 1);
      g.fillText(text, 0, 0);
      g.restore();
    } else if (i % 3 === 1) {
      g.font = `700 98px ${FONT}`;
      tube(g, text, x + 256, y + 68, 98, color, Math.min(1.25, 450 / g.measureText(text).width));
    } else solid(g, text, x + 256, y + 68, 100, color, 450);
    g.restore();
  });
  // бегущие строки: по одной на полосу 64 px во всю ширину
  TICKERS.forEach((t, i) => {
    const y = 1792 + i * 64;
    g.fillStyle = '#000';
    g.fillRect(0, y, 2048, 64);
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.font = `700 54px ${FONT}`;
    const k = 2048 / g.measureText(t).width;
    g.save();
    g.translate(0, y + 35);
    g.scale(k, 1);
    g.fillText(t, 0, 0);
    g.restore();
    g.textAlign = 'center';
  });
  return tex(c, false, 16);
}
