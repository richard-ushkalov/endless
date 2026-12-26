// Реклама для экранов проспекта: двенадцать картинок 512×512 в одном атласе. Всё важное — в середине: экраны бывают
// и узкие, и широкие, края обрезаются.
import { Rng } from '../rng.js';
import { cv, tex } from './textures.js';

const N = '"PT Sans Narrow","Roboto Condensed","Arial Narrow",Arial,sans-serif',
  S = '"Avenir Next","Segoe UI","Helvetica Neue",Arial,sans-serif',
  T = 'Didot,"Bodoni 72","Playfair Display",Georgia,serif';
const C = 512;

/** Градиент сверху вниз или от центра */
const down = (g, y0, y1, ...stops) => {
  const q = g.createLinearGradient(0, y0, 0, y1);
  stops.forEach(([t, c]) => q.addColorStop(t, c));
  return q;
};
const glow = (g, x, y, r, ...stops) => {
  const q = g.createRadialGradient(x, y, 0, x, y, r);
  stops.forEach(([t, c]) => q.addColorStop(t, c));
  return q;
};
/** Строка по центру с разрядкой gap */
function line(g, s, y, font, color, gap = 0, x = C / 2) {
  g.font = font;
  g.fillStyle = color;
  g.textAlign = 'left';
  const w = [...s].reduce((a, c) => a + g.measureText(c).width + gap, -gap);
  x -= w / 2;
  for (const c of s) {
    g.fillText(c, x, y);
    x += g.measureText(c).width + gap;
  }
}

const ADS = [
  // кино: низкое солнце, город, одна машина
  g => {
    g.fillStyle = down(g, 0, C, [0, '#140405'], [0.45, '#5a0f0b'], [0.68, '#c8401a'], [0.7, '#12070a'], [1, '#050304']);
    g.fillRect(0, 0, C, C);
    g.fillStyle = glow(
      g,
      256,
      300,
      190,
      [0, '#ffe2a0'],
      [0.42, '#ff8a3c'],
      [0.6, 'rgba(230,60,20,.55)'],
      [1, 'rgba(200,40,10,0)'],
    );
    g.fillRect(0, 60, C, 298);
    const r = new Rng(5);
    g.fillStyle = '#0d0506';
    for (let x = -10; x < C;) {
      const w = 14 + r.next() * 34,
        h = 20 + r.next() ** 2 * 110 * (0.35 + Math.abs(x - 256) / 300);
      g.fillRect(x, 358 - h, w, h);
      x += w;
    }
    g.fillRect(0, 356, C, 200);
    g.fillStyle = 'rgba(255,150,80,.16)';
    g.beginPath();
    g.moveTo(248, 358);
    g.lineTo(264, 358);
    g.lineTo(420, C);
    g.lineTo(92, C);
    g.fill();
    g.fillStyle = '#050203';
    g.beginPath();
    g.roundRect(222, 372, 68, 24, 6);
    g.roundRect(232, 356, 48, 22, 8);
    g.fill();
    g.shadowColor = '#ff2a10';
    g.shadowBlur = 14;
    g.fillStyle = '#ff4a26';
    g.fillRect(226, 380, 12, 5);
    g.fillRect(274, 380, 12, 5);
    g.shadowBlur = 0;
    line(g, 'ТРЕТИЙ РЯД', 178, `700 74px ${N}`, '#fff3e2', 7);
    line(g, 'В КИНО С 28 ДЕКАБРЯ', 446, `400 23px ${S}`, 'rgba(255,225,200,.85)', 5);
  },
  // часы
  g => {
    g.fillStyle = glow(g, 256, 230, 380, [0, '#16263c'], [1, '#03060b']);
    g.fillRect(0, 0, C, C);
    const q = g.createConicGradient(0.6, 256, 216);
    ['#f4f6f8', '#5f676f', '#dfe4e8', '#3d444b', '#c3cad0', '#6a727a', '#f4f6f8'].forEach((c, i) =>
      q.addColorStop(i / 6, c),
    );
    g.fillStyle = q;
    g.beginPath();
    g.arc(256, 216, 172, 0, 7);
    g.fill();
    g.fillStyle = glow(g, 230, 180, 200, [0, '#1d4a86'], [0.7, '#0a1c38'], [1, '#050d1c']);
    g.beginPath();
    g.arc(256, 216, 150, 0, 7);
    g.fill();
    for (let k = 0; k < 60; k++) {
      g.save();
      g.translate(256, 216);
      g.rotate((k * Math.PI) / 30);
      g.fillStyle = k % 5 ? 'rgba(255,255,255,.55)' : '#f4f7fa';
      k % 5 ? g.fillRect(-0.8, -144, 1.6, 7) : g.fillRect(-4, -143, 8, 30);
      g.restore();
    }
    const hand = (a, l, w, c) => {
      g.save();
      g.translate(256, 216);
      g.rotate((a * Math.PI) / 180);
      g.fillStyle = c;
      g.shadowColor = 'rgba(0,0,0,.6)';
      g.shadowBlur = 8;
      g.beginPath();
      g.moveTo(-w, 18);
      g.lineTo(-w * 0.7, -l);
      g.lineTo(0, -l - 9);
      g.lineTo(w * 0.7, -l);
      g.lineTo(w, 18);
      g.fill();
      g.restore();
    };
    hand(304, 78, 7, '#eef2f5');
    hand(54, 118, 5.5, '#eef2f5');
    hand(212, 128, 1.6, '#ff6a2c');
    g.fillStyle = '#eef2f5';
    g.beginPath();
    g.arc(256, 216, 8, 0, 7);
    g.fill();
    line(g, 'Х О Д', 272, `600 22px ${S}`, 'rgba(255,255,255,.9)', 2);
    line(g, 'ВРЕМЯ НЕ ПРОПУСКАЕТ', 446, `500 25px ${S}`, '#e9eef4', 5);
  },
  // духи
  g => {
    g.fillStyle = glow(g, 256, 250, 360, [0, '#6b3a12'], [0.5, '#2a1406'], [1, '#070302']);
    g.fillRect(0, 0, C, C);
    g.save();
    g.shadowColor = 'rgba(255,170,70,.8)';
    g.shadowBlur = 50;
    g.fillStyle = down(g, 170, 390, [0, '#ffd48a'], [0.4, '#d9812a'], [1, '#6a2c08']);
    g.beginPath();
    g.roundRect(186, 172, 140, 214, 12);
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(255,240,215,.85)';
    g.lineWidth = 3;
    g.stroke();
    g.fillStyle = 'rgba(255,245,225,.35)';
    g.fillRect(196, 182, 16, 194);
    g.fillStyle = 'rgba(60,20,0,.35)';
    g.fillRect(292, 182, 24, 194);
    const m = g.createLinearGradient(226, 0, 286, 0);
    [
      ['#2a2420', 0],
      ['#e8d8b8', 0.25],
      ['#7a6a50', 0.55],
      ['#f4e8cc', 0.75],
      ['#2a2420', 1],
    ].forEach(([c, t]) => m.addColorStop(t, c));
    g.fillStyle = m;
    g.fillRect(226, 116, 60, 50);
    g.fillRect(238, 164, 36, 10);
    line(g, 'НОЧЬ', 292, `400 34px ${T}`, '#2a0f02', 5);
    line(g, 'НОЧЬ', 92, `400 58px ${T}`, '#ffe2b0', 26);
    line(g, 'НОВЫЙ АРОМАТ', 440, `400 20px ${S}`, 'rgba(255,226,180,.85)', 8);
  },
  // кофе сверху
  g => {
    g.fillStyle = '#1b0f09';
    g.fillRect(0, 0, C, C);
    const r = new Rng(8);
    for (let k = 0; k < 90; k++) {
      g.fillStyle = `rgba(${r.next() < 0.5 ? '70,38,20' : '8,4,2'},${0.1 + r.next() * 0.25})`;
      g.fillRect(0, r.next() * C, C, 1 + r.next() * 5);
    }
    const disc = (x, y, R, f) => {
      g.fillStyle = f;
      g.beginPath();
      g.arc(x, y, R, 0, 7);
      g.fill();
    };
    g.shadowColor = 'rgba(0,0,0,.8)';
    g.shadowBlur = 40;
    disc(256, 216, 158, glow(g, 220, 170, 230, [0, '#fdf8f0'], [1, '#b9ab9b']));
    g.shadowBlur = 24;
    disc(256, 216, 112, '#fffaf2');
    g.shadowBlur = 0;
    disc(256, 216, 100, glow(g, 240, 200, 110, [0, '#9a5a2a'], [0.75, '#6a3614'], [1, '#3a1a08']));
    g.strokeStyle = '#f3ddbd';
    g.lineCap = 'round';
    for (let k = 0; k < 5; k++) {
      g.lineWidth = 9 - k;
      g.beginPath();
      g.moveTo(256 - 56 + k * 10, 178 + k * 15);
      g.quadraticCurveTo(256, 236 + k * 13, 256 + 56 - k * 10, 178 + k * 15);
      g.stroke();
    }
    line(g, 'ДАМКА', 440, `700 62px ${N}`, '#ffeed6', 12);
    line(g, 'КОФЕ ВСЮ НОЧЬ', 478, `400 21px ${S}`, 'rgba(255,238,214,.8)', 6);
  },
  // телефон на белом
  g => {
    g.fillStyle = down(g, 0, C, [0, '#ffffff'], [1, '#cfd6de']);
    g.fillRect(0, 0, C, C);
    line(g, 'ПЕШКА 8', 104, `600 60px ${S}`, '#0d0f12', 1);
    line(g, 'Дойдёт до конца', 144, `400 26px ${S}`, '#4b525a', 0.5);
    g.save();
    g.translate(256, 336);
    g.rotate(-0.16);
    g.shadowColor = 'rgba(0,0,0,.45)';
    g.shadowBlur = 40;
    g.shadowOffsetY = 18;
    g.fillStyle = '#0a0b0d';
    g.beginPath();
    g.roundRect(-82, -160, 164, 330, 28);
    g.fill();
    g.shadowBlur = g.shadowOffsetY = 0;
    g.beginPath();
    g.roundRect(-74, -152, 148, 314, 22);
    g.clip();
    const q = g.createLinearGradient(-74, -152, 74, 162);
    [
      [0, '#14204a'],
      [0.35, '#6a2fb0'],
      [0.6, '#ff5a4a'],
      [1, '#ffc04a'],
    ].forEach(([t, c]) => q.addColorStop(t, c));
    g.fillStyle = q;
    g.fillRect(-80, -160, 170, 340);
    g.fillStyle = 'rgba(255,255,255,.12)';
    for (let k = 0; k < 4; k++) {
      g.beginPath();
      g.ellipse(-20 + k * 24, 60 - k * 34, 150, 60 + k * 14, -0.6, 0, 7);
      g.fill();
    }
    g.restore();
  },
  // самолёты: рассвет над облаками
  g => {
    g.fillStyle = down(g, 0, C, [0, '#0b1d4a'], [0.4, '#3f5fa8'], [0.62, '#f2a05a'], [0.7, '#ffd79a'], [1, '#7a5a7a']);
    g.fillRect(0, 0, C, C);
    const r = new Rng(3);
    for (let k = 0; k < 130; k++) {
      const y = 350 + r.next() * 170,
        R = 26 + r.next() * 60;
      g.fillStyle = glow(
        g,
        r.next() * C,
        y,
        R,
        [0, `rgba(255,${200 + r.int(40)},${170 + r.int(50)},.16)`],
        [1, 'rgba(255,220,190,0)'],
      );
      g.fillRect(0, 300, C, 212);
    }
    g.strokeStyle = 'rgba(255,255,255,.5)';
    g.lineWidth = 4;
    g.beginPath();
    g.moveTo(-10, 330);
    g.lineTo(330, 236);
    g.stroke();
    g.fillStyle = '#fff';
    g.save();
    g.translate(346, 231);
    g.rotate(-0.27);
    g.beginPath();
    g.moveTo(34, 0);
    g.quadraticCurveTo(28, -6, -30, -5);
    g.lineTo(-40, -20);
    g.lineTo(-46, -20);
    g.lineTo(-42, 0);
    g.lineTo(-30, 5);
    g.quadraticCurveTo(28, 6, 34, 0);
    g.moveTo(6, 0);
    g.lineTo(-18, 32);
    g.lineTo(-26, 32);
    g.lineTo(-12, 0);
    g.fill();
    g.restore();
    line(g, 'К МОРЮ', 130, `700 86px ${N}`, '#ffffff', 5);
    line(g, 'ДО РАССВЕТА', 180, `400 40px ${N}`, 'rgba(255,255,255,.92)', 8);
  },
  // социальная реклама
  g => {
    g.fillStyle = '#ffc400';
    g.fillRect(0, 0, C, C);
    line(g, 'ТЫ', 168, `700 120px ${N}`, '#101010', 2);
    line(g, 'НЕ ОДИН', 274, `700 112px ${N}`, '#101010', 2);
    line(g, 'НА ДОРОГЕ', 368, `700 92px ${N}`, '#101010', 1);
    g.fillStyle = '#101010';
    for (let k = 0; k < 9; k++) {
      g.save();
      g.translate(20 + k * 60, 446);
      g.transform(1, 0, -0.6, 1, 0, 0);
      g.fillRect(-14, -20, 34, 40);
      g.restore();
    }
  },
  // глаз
  g => {
    g.fillStyle = '#05080a';
    g.fillRect(0, 0, C, C);
    const r = new Rng(21);
    g.fillStyle = glow(
      g,
      256,
      226,
      210,
      [0, '#0a1c22'],
      [0.35, '#1f7f8a'],
      [0.72, '#2aa7a0'],
      [0.95, '#0a2a33'],
      [1, '#04080a'],
    );
    g.beginPath();
    g.arc(256, 226, 206, 0, 7);
    g.fill();
    for (let k = 0; k < 900; k++) {
      const a = r.next() * 6.283,
        r0 = 82 + r.next() * 22,
        r1 = r0 + 20 + r.next() * 92;
      g.strokeStyle =
        r.next() < 0.55 ? `rgba(190,255,235,${0.05 + r.next() * 0.2})` : `rgba(0,30,40,${0.1 + r.next() * 0.25})`;
      g.lineWidth = 0.6 + r.next() * 2;
      g.beginPath();
      g.moveTo(256 + Math.cos(a) * r0, 226 + Math.sin(a) * r0);
      g.lineTo(256 + Math.cos(a + 0.04) * r1, 226 + Math.sin(a + 0.04) * r1);
      g.stroke();
    }
    g.fillStyle = '#000';
    g.beginPath();
    g.arc(256, 226, 86, 0, 7);
    g.fill();
    for (const x of [230, 282]) {
      g.fillStyle = glow(g, x, 206, 26, [0, '#fff'], [0.3, 'rgba(255,240,210,.9)'], [1, 'rgba(255,220,160,0)']);
      g.fillRect(190, 160, 140, 90);
    }
    line(g, 'СМОТРИ НА ДОРОГУ', 474, `500 30px ${S}`, '#dff', 4);
  },
  // радио
  g => {
    g.fillStyle = '#070709';
    g.fillRect(0, 0, C, C);
    const r = new Rng(64);
    for (let k = 0; k < 22; k++) {
      const y = 214 + k * 9.6,
        a = [1.3, 2.1, 3.7, 5.3].map(f => [f, r.next() * 6.28, r.next()]);
      g.beginPath();
      for (let x = 90; x <= 422; x += 3) {
        const e = Math.exp(-(((x - 256) / 74) ** 2)),
          h = a.reduce((q, [f, p, m]) => q + m * Math.abs(Math.sin((x / 40) * f + p)), 0);
        g.lineTo(x, y - e * h * 26);
      }
      g.fillStyle = '#070709';
      g.fill();
      g.strokeStyle = '#f2f2f4';
      g.lineWidth = 2;
      g.stroke();
    }
    line(g, '103.4', 140, `700 120px ${N}`, '#ff3a24', 2);
    line(g, 'НОЧНОЙ ЭФИР', 472, `500 32px ${S}`, '#f2f2f4', 9);
  },
  // газировка
  g => {
    g.fillStyle = glow(g, 256, 230, 380, [0, '#29d3ff'], [0.5, '#0a64c8'], [1, '#03143c']);
    g.fillRect(0, 0, C, C);
    const m = g.createLinearGradient(180, 0, 332, 0);
    [
      [0, '#021a44'],
      [0.16, '#3fa8ff'],
      [0.32, '#d8f4ff'],
      [0.46, '#1a7ce8'],
      [0.8, '#063a8a'],
      [1, '#01102c'],
    ].forEach(([t, c]) => m.addColorStop(t, c));
    g.fillStyle = m;
    g.beginPath();
    g.moveTo(196, 76);
    g.lineTo(316, 76);
    g.lineTo(332, 104);
    g.lineTo(332, 356);
    g.lineTo(316, 380);
    g.lineTo(196, 380);
    g.lineTo(180, 356);
    g.lineTo(180, 104);
    g.fill();
    g.fillStyle = 'rgba(230,240,250,.85)';
    g.fillRect(196, 70, 120, 8);
    g.save();
    g.beginPath();
    g.rect(180, 76, 152, 304);
    g.clip();
    g.translate(256, 226);
    g.rotate(-Math.PI / 2);
    g.transform(1, 0, -0.15, 1, 0, 0);
    line(g, 'ШТОРМ', 32, `700 96px ${N}`, '#ffffff', 0, 0);
    g.restore();
    const r = new Rng(9);
    for (let k = 0; k < 170; k++) {
      const x = 184 + r.next() * 144,
        y = 84 + r.next() * 290,
        R = 1 + r.next() ** 3 * 6;
      g.fillStyle = 'rgba(0,20,60,.35)';
      g.beginPath();
      g.arc(x + 0.6, y + 1, R, 0, 7);
      g.fill();
      g.fillStyle = 'rgba(255,255,255,.75)';
      g.beginPath();
      g.arc(x - R * 0.25, y - R * 0.3, R * 0.45, 0, 7);
      g.fill();
    }
    line(g, 'ХОЛОДНЕЕ ДОЖДЯ', 452, `700 44px ${N}`, '#ffffff', 3);
  },
  // клуб
  g => {
    g.fillStyle = '#0b0b0c';
    g.fillRect(0, 0, C, C);
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 8; x++) {
        if ((x + y) & 1) continue;
        g.fillStyle = '#17171a';
        g.fillRect(96 + x * 40, 66 + y * 40, 40, 40);
      }
    const man = (x, y, c, e) => {
      g.fillStyle = c;
      g.beginPath();
      g.arc(116 + x * 40, 86 + y * 40, 16, 0, 7);
      g.fill();
      g.strokeStyle = e;
      g.lineWidth = 2;
      g.beginPath();
      g.arc(116 + x * 40, 86 + y * 40, 10, 0, 7);
      g.stroke();
    };
    [
      [0, 0],
      [2, 0],
      [5, 1],
      [3, 3],
      [6, 2],
      [1, 3],
    ].forEach(([x, y]) => man(x, y, '#e8261a', '#7a0f0a'));
    [
      [1, 7],
      [4, 6],
      [2, 6],
      [7, 5],
      [5, 5],
    ].forEach(([x, y]) => man(x, y, '#efeae0', '#9a948a'));
    line(g, 'КЛУБ 64', 446, `700 62px ${N}`, '#efeae0', 8);
    line(g, 'ДО УТРА', 480, `500 22px ${S}`, '#e8261a', 12);
  },
  // мода: профиль на свету
  g => {
    g.fillStyle = glow(g, 330, 190, 420, [0, '#e9e6e1'], [0.5, '#8f8a84'], [1, '#1c1a19']);
    g.fillRect(0, 0, C, C);
    g.fillStyle = '#0c0b0b';
    g.beginPath();
    g.moveTo(96, C);
    g.bezierCurveTo(98, 440, 150, 412, 186, 396);
    g.bezierCurveTo(204, 386, 204, 356, 196, 334);
    g.bezierCurveTo(150, 300, 134, 236, 150, 178);
    g.bezierCurveTo(168, 112, 236, 84, 290, 108);
    g.bezierCurveTo(326, 124, 334, 158, 330, 186);
    g.bezierCurveTo(330, 198, 336, 208, 346, 226);
    g.bezierCurveTo(352, 238, 344, 244, 334, 246);
    g.bezierCurveTo(336, 254, 340, 260, 334, 266);
    g.bezierCurveTo(338, 272, 336, 280, 328, 284);
    g.bezierCurveTo(330, 302, 324, 316, 300, 318);
    g.bezierCurveTo(284, 320, 272, 326, 268, 340);
    g.bezierCurveTo(264, 366, 272, 388, 300, 402);
    g.bezierCurveTo(352, 424, 392, 450, 400, C);
    g.fill();
    g.fillStyle = 'rgba(255,250,240,.10)';
    g.fillRect(0, 0, C, C);
    line(g, 'ТЕНЬ', 494, `400 66px ${T}`, '#fff', 34);
  },
];

/** Атлас 4×3 и средний цвет каждой рекламы: им она светит на улицу */
export function adAtlas() {
  const [c, g] = cv(C * 4, C * 3),
    [d, h] = cv(1, 1, { willReadFrequently: true }),
    mean = [];
  g.textBaseline = 'alphabetic';
  ADS.forEach((draw, i) => {
    const x = (i % 4) * C,
      y = (i >> 2) * C;
    g.save();
    g.beginPath();
    g.rect(x, y, C, C);
    g.clip();
    g.translate(x, y);
    draw(g);
    g.restore();
    h.drawImage(c, x, y, C, C, 0, 0, 1, 1);
    const p = h.getImageData(0, 0, 1, 1).data;
    mean.push([0, 1, 2].map(k => (p[k] / 255) ** 2));
  });
  return { tex: tex(c, false, 16), mean };
}
