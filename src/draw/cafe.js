// Кафе «Шашки 24»: вывеска, меню, стела у дороги и бегущая строка с рекордом. Рисуем при старте.
import { Rng } from '../rng.js';
import { DASH } from '../ui/font.js';
import { atlas, cv, tex } from './textures.js';

const S = 1024;
/** имя → [u0, v0, u1, v1] */
export const CAFE = {};

export function cafeAtlas() {
  const [c, g] = cv(S, S),
    r = new Rng(24);
  g.fillStyle = '#000';
  g.fillRect(0, 0, S, S);
  g.textBaseline = 'middle';
  const cell = (name, x, y, w, h, draw) => {
    CAFE[name] = [(x + 1) / S, 1 - (y + h - 1) / S, (x + w - 1) / S, 1 - (y + 1) / S];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw(w, h);
    g.restore();
  };
  const text = (s, x, y, px, color, { weight = 700, align = 'left', gap = 0 } = {}) => {
    g.fillStyle = color;
    g.textAlign = align;
    g.letterSpacing = gap + 'px';
    g.font = `${weight} ${px}px ${DASH}`;
    g.fillText(s, x, y);
    g.letterSpacing = '0px';
  };

  // вывеска на крыше: название игры
  cell('sign', 0, 0, 1024, 232, (w, h) => {
    const glow = (s, x, color, px, gap) => {
      g.shadowColor = color;
      g.shadowBlur = 26;
      text(s, x, h / 2 + 8, px, color, { weight: 800, gap });
      g.shadowBlur = 0;
      text(s, x, h / 2 + 8, px, color, { weight: 800, gap });
    };
    glow('ШАШКИ', 26, '#dccaa6', 236, 6);
    glow('24', 780, '#ff3a22', 236, 2);
  });
  // меню над стойкой
  const board = (name, x, title, rows) =>
    cell(name, x, 236, 256, 200, (w, h) => {
      g.fillStyle = '#17120c';
      g.fillRect(0, 0, w, h);
      text(title, 14, 26, 32, '#ffb44d', { gap: 1 });
      rows.forEach(([a, b], i) => {
        text(a, 14, 66 + i * 32, 26, '#f3e6cf', { weight: 500 });
        text(b, w - 14, 66 + i * 32, 26, '#f3e6cf', { weight: 700, align: 'right' });
      });
    });
  board('menu0', 0, 'КОФЕ', [
    ['Эспрессо', '90'],
    ['Американо', '110'],
    ['Капучино', '150'],
    ['Чай чёрный', '60'],
  ]);
  board('menu1', 256, 'ГОРЯЧЕЕ', [
    ['Борщ', '190'],
    ['Пельмени', '240'],
    ['Котлета, пюре', '260'],
    ['Яичница', '160'],
  ]);
  board('menu2', 512, 'В ДОРОГУ', [
    ['Пирожок', '70'],
    ['Беляш', '95'],
    ['Шаурма', '230'],
    ['Термос залить', '100'],
  ]);
  // «открыто» в окне
  cell('open', 768, 236, 256, 100, (w, h) => {
    g.shadowColor = '#ff2a4a';
    g.shadowBlur = 16;
    g.strokeStyle = '#ff5a6a';
    g.lineWidth = 6;
    g.strokeRect(14, 14, w - 28, h - 28);
    g.shadowColor = g.fillStyle = '#7fd4ff';
    text('ОТКРЫТО', w / 2, h / 2 + 3, 54, '#9fdcff', { align: 'center' });
  });
  // витрина с выпечкой
  cell('cakes', 768, 340, 256, 96, (w, h) => {
    g.fillStyle = '#fff0cf';
    g.fillRect(0, 0, w, h);
    for (const y of [44, 90]) {
      for (let x = 6; x < w - 10;) {
        const q = 14 + r.next() * 22;
        g.fillStyle = ['#b5712a', '#8d4d1c', '#d9a04c', '#6b2f16', '#e6c27a'][r.int(5)];
        g.beginPath();
        g.ellipse(x + q / 2, y - 6, q / 2, 8 + r.next() * 5, 0, Math.PI, 0);
        g.fill();
        x += q + 3;
      }
      g.fillStyle = '#7d6a4c';
      g.fillRect(0, y - 4, w, 5);
    }
  });
  // стела: видно с шоссе
  cell('totem', 0, 440, 256, 584, (w, h) => {
    g.fillStyle = '#0c0d0e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#d62a17';
    g.fillRect(0, 0, w, 14);
    text('ШАШКИ', w / 2, 82, 92, '#fff3df', { weight: 800, align: 'center' });
    text('24', w / 2, 200, 168, '#ff4027', { weight: 800, align: 'center' });
    g.fillStyle = '#fff3df';
    for (let i = 0; i < 8; i++) if (i % 2 === 0) g.fillRect(i * 32, 292, 32, 16);
    for (let i = 0; i < 8; i++) if (i % 2) g.fillRect(i * 32, 308, 32, 16);
    text('кофе', w / 2, 372, 62, '#fff3df', { weight: 500, align: 'center' });
    text('горячее', w / 2, 434, 62, '#fff3df', { weight: 500, align: 'center' });
    g.fillStyle = '#1f63d6';
    g.fillRect(28, 484, 78, 78);
    text('P', 67, 527, 76, '#ffffff', { weight: 700, align: 'center' });
    text('64 места', 122, 526, 38, '#fff3df', { weight: 500 });
  });
  // штендер у входа
  cell('chalk', 256, 440, 256, 384, (w, h) => {
    g.fillStyle = '#15171a';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#6d4a28';
    g.lineWidth = 18;
    g.strokeRect(0, 0, w, h);
    text('ВСЮ НОЧЬ', w / 2, 74, 54, '#f2efe6', { align: 'center' });
    text('кофе', w / 2, 158, 82, '#ffd98a', { align: 'center' });
    text('+ пирожок', w / 2, 226, 50, '#f2efe6', { weight: 500, align: 'center' });
    text('130', w / 2, 310, 104, '#ff7a55', { align: 'center' });
  });
  // полки за стойкой
  cell('shelf', 512, 440, 512, 256, (w, h) => {
    g.fillStyle = '#2b1a0e';
    g.fillRect(0, 0, w, h);
    for (const y of [82, 166, 250]) {
      const q = g.createLinearGradient(0, y - 80, 0, y);
      q.addColorStop(0, 'rgba(255,190,110,.55)');
      q.addColorStop(1, 'rgba(255,190,110,.06)');
      g.fillStyle = q;
      g.fillRect(0, y - 80, w, 78);
      for (let x = 8; x < w - 14;) {
        const cup = r.next() < 0.45,
          a = cup ? 15 : 9 + r.next() * 7,
          b = cup ? 15 : 34 + r.next() * 26;
        g.fillStyle = cup ? '#e9e2d3' : ['#5c2c10', '#1c3f2a', '#7d5a1e', '#20262c', '#8a1f16', '#c9a04a'][r.int(6)];
        g.fillRect(x, y - b - 4, a, b);
        if (!cup) g.fillRect(x + a / 2 - 2, y - b - 14, 4, 12);
        x += a + 3 + r.next() * 7;
      }
      g.fillStyle = '#4c2f17';
      g.fillRect(0, y - 4, w, 6);
    }
  });
  return atlas(c, false, 16);
}

/** Строка из светодиодов над входом: сюда выведен рекорд */
export class Board {
  constructor() {
    [this.c, this.g] = cv(1024, 96);
    this.tex = tex(this.c, false, 8);
    this.now = '';
    this.write('');
  }
  write(s) {
    if (s === this.now) return;
    this.now = s;
    const { g } = this;
    g.fillStyle = '#000';
    g.fillRect(0, 0, 1024, 96);
    g.fillStyle = '#ff9a1c';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    let px = 92;
    do g.font = `600 ${px--}px ${DASH}`;
    while (g.measureText(s).width > 1000 && px > 20);
    g.fillText(s, 512, 52);
    g.fillStyle = '#000';
    for (let k = 0; k < 1024; k += 6) g.fillRect(k, 0, 2, 96);
    for (let k = 0; k < 96; k += 6) g.fillRect(0, k, 1024, 2);
    this.tex.needsUpdate = true;
  }
}
