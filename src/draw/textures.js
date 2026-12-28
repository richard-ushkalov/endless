// Всё нарисованное: номера, ливреи, знаки. Рисуем на canvas при старте.
import * as THREE from 'three';
import { Rng } from '../rng.js';
import { DASH } from '../ui/font.js';
import { Q } from './quality.js';

export const cv = (w, h, opt) => {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', opt)];
};
export function tex(c, srgb = false, aniso = 8) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
/** Готовая картинка, которая больше не меняется: на лёгком уровне — в половину, а копия в памяти браузера не нужна */
export function atlas(c, srgb, aniso) {
  if (Q.atlas < 1) {
    const [d, g] = cv(c.width * Q.atlas, c.height * Q.atlas);
    g.imageSmoothingQuality = 'high';
    g.drawImage(c, 0, 0, d.width, d.height);
    c.width = c.height = 0;
    c = d;
  }
  const t = tex(c, srgb, aniso);
  t.onUpdate = () => {
    c.width = c.height = 0;
    t.onUpdate = null;
  };
  return t;
}
const fit = (g, s, w, px, font, wt = 700) => {
  do {
    g.font = `${wt} ${px}px ${font}`;
    px -= 2;
  } while (g.measureText(s).width > w && px > 8);
};

/** Номерной знак 256×64: буквы, регион и полоска под ним */
function plate(g, x, y, text) {
  g.fillStyle = '#e9e9e4';
  g.fillRect(x, y, 256, 64);
  g.strokeStyle = '#111';
  g.lineWidth = 3;
  g.strokeRect(x + 3, y + 3, 250, 58);
  g.beginPath();
  g.moveTo(x + 196, y + 3);
  g.lineTo(x + 196, y + 61);
  g.stroke();
  g.fillStyle = '#0c0c0d';
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.save();
  g.translate(x + 101, y + 34);
  g.font = `700 46px ${DASH}`;
  g.scale(Math.min(1.55, 172 / g.measureText(text).width), 1);
  g.fillText(text, 0, 0);
  g.restore();
  g.save();
  g.translate(x + 225, y + 27);
  g.scale(1.5, 1);
  g.font = `700 30px ${DASH}`;
  g.fillText('00', 0, 0);
  g.restore();
  g.fillRect(x + 208, y + 48, 34, 5);
}
/** Последний номер в атласе — свой: на машине игрока написан номер трассы. Меняется кусочек, а не весь атлас */
export const OWN = 15;
export class OwnPlate {
  constructor(renderer, atlas) {
    [this.c, this.g] = cv(256 * Q.atlas, 64 * Q.atlas);
    this.g.scale(Q.atlas, Q.atlas);
    this.t = new THREE.CanvasTexture(this.c);
    Object.assign(this, { renderer, atlas, at: new THREE.Vector2(1792, 1728).multiplyScalar(Q.atlas), text: '' });
  }
  write(text) {
    if (text === this.text) return;
    this.text = text;
    plate(this.g, 0, 0, text);
    this.t.needsUpdate = true;
    this.renderer.copyTextureToTexture(this.t, this.atlas, null, this.at);
  }
}

// tDecal: ряды 0..5 — тенты фур, справа 16 номеров, сверху два маршрутных табло
export function decalAtlas() {
  const [c, g] = cv(2048, 2048),
    r = new Rng(77);
  g.clearRect(0, 0, 2048, 2048);
  const row = i => 2048 - (i + 1) * 256;
  const liv = [
    ['#d9dde0', '#0c3a63', 'СЕВЕРНЫЙ ЛЕС', 'пиломатериалы'],
    ['#8b1f1c', '#f2efe6', 'ДОСТАВИМ К УТРУ', ''],
    ['#e8e4d8', '#1f5a3c', 'МОЛОКО', 'каждый день'],
    ['#16324f', '#e9eef2', 'ТРЕТИЙ РЯД', 'грузоперевозки'],
    ['#c9ccd0', '', '', ''],
    ['#d8a312', '#1b1b1d', 'ЭКСПЕДИТОР', '64 региона'],
  ];
  liv.forEach(([bg, fg, a, b], i) => {
    const y = row(i);
    g.fillStyle = bg;
    g.fillRect(0, y, 2048, 256);
    if (a) {
      g.fillStyle = fg;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      fit(g, a, 1350, 190, DASH);
      g.fillText(a, 150, y + 118);
      if (b) {
        g.font = `400 58px ${DASH}`;
        g.fillText(b, 156, y + 218);
      }
      if (i === 0)
        for (let k = 0; k < 7; k++) {
          const x = 1560 + k * 56,
            h = 120 + ((k * 37) % 60);
          g.beginPath();
          g.moveTo(x, y + 220 - h);
          g.lineTo(x + 40, y + 220);
          g.lineTo(x - 40, y + 220);
          g.fill();
        }
      if (i === 2) {
        g.beginPath();
        g.arc(1700, y + 128, 84, 0, 7);
        g.fill();
        g.fillStyle = bg;
        g.beginPath();
        g.arc(1700, y + 128, 52, 0, 7);
        g.fill();
      }
      if (i === 3 || i === 5)
        for (let k = 0; k < 6; k++) {
          g.save();
          g.translate(1500 + k * 80, y + 128);
          g.transform(1, 0, -0.4, 1, 0, 0);
          g.fillRect(-18, -80, 36, 160);
          g.restore();
        }
    }
    // потёки сверху вниз и складки тента
    for (let k = 0; k < 520; k++) {
      const x = r.next() * 2048,
        y0 = y + r.next() ** 1.6 * 210,
        h = 24 + r.next() * 150,
        q = g.createLinearGradient(0, y0, 0, Math.min(y + 256, y0 + h)),
        al = r.next() ** 2 * 0.22;
      q.addColorStop(0, 'rgba(24,20,15,0)');
      q.addColorStop(0.18, `rgba(24,20,15,${al})`);
      q.addColorStop(1, 'rgba(24,20,15,0)');
      g.fillStyle = q;
      g.fillRect(x, y0, 1 + r.next() * 3.5, Math.min(h, y + 256 - y0));
    }
    for (let x = 0; x < 2048; x += 86 + r.next() * 20) {
      const q = g.createLinearGradient(x, 0, x + 26, 0);
      q.addColorStop(0, 'rgba(0,0,0,0)');
      q.addColorStop(0.45, 'rgba(0,0,0,.13)');
      q.addColorStop(0.6, 'rgba(255,255,255,.07)');
      q.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = q;
      g.fillRect(x, y, 26, 256);
    }
    const gr = g.createLinearGradient(0, y + 130, 0, y + 256);
    gr.addColorStop(0, 'rgba(30,26,20,0)');
    gr.addColorStop(1, 'rgba(30,26,20,.62)');
    g.fillStyle = gr;
    g.fillRect(0, y + 130, 2048, 126);
  });
  const L = 'АВЕКМНОРСТУХ'; // номера: несуществующий регион 00
  for (let i = 0; i < 16; i++)
    plate(
      g,
      1024 + (i % 4) * 256,
      2048 - 1536 - (Math.floor(i / 4) + 1) * 64,
      `${r.pick(L)}${r.int(10)}${r.int(10)}${r.int(10)}${r.pick(L)}${r.pick(L)}`,
    );
  ['64  КЛУБ ШАШИСТОВ', 'Н34  СЕВЕРНЫЙ ЛЕС'].forEach((t, i) => {
    const y = i * 128;
    g.fillStyle = '#000';
    g.fillRect(0, y, 1024, 128);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fit(g, t, 960, 104, DASH);
    g.fillText(t, 512, y + 68);
    g.fillStyle = '#000';
    for (let k = 0; k < 1024; k += 6) g.fillRect(k, y, 2, 128);
    for (let k = 0; k < 128; k += 6) g.fillRect(0, y + k, 1024, 2);
  });
  // борта такси и ДПС
  g.textBaseline = 'middle';
  g.textAlign = 'center';
  g.fillStyle = '#fff';
  fit(g, 'ПОЛИЦИЯ', 640, 112, DASH);
  g.fillText('ПОЛИЦИЯ', 340, 324);
  fit(g, 'ДПС', 260, 112, DASH);
  g.fillText('ДПС', 860, 324);
  g.fillStyle = '#0c0c0d';
  fit(g, 'ТАКСИ', 420, 118, DASH);
  g.fillText('ТАКСИ', 256, 452);
  fit(g, '64-64-64', 440, 96, DASH);
  g.fillText('64-64-64', 768, 452);
  // шильдики на корме
  g.fillStyle = '#fff';
  [
    'ФЛАНГ',
    'ПЕШКА',
    'ЛАДЬЯ',
    'ДЕБЮТ',
    'ОБОЗ',
    'ФЕРЗЬ',
    '',
    '',
    '2.0',
    '1.4',
    '4×4',
    '1500',
    '2.2 D',
    '64 T',
    '1.8',
    '1.6',
  ].forEach((s, i) => {
    if (!s) return;
    const x = 1024 + (i % 4) * 256 + 128,
      y = (i >> 2) * 64 + 34;
    fit(g, s, 220, 46, DASH);
    g.save();
    g.translate(x, y);
    g.transform(1, 0, -0.12, 1, 0, 0);
    g.fillText(s, 0, 0);
    g.restore();
  });
  return atlas(c, false, 16);
}

export const SIGN = {}; // имя -> [u0,v0,u1,v1]
/** Знаки: камера, ремонт, шашечки такси. Куда ведёт дорога, пишут таблички из plates.js */
export function signAtlas() {
  const W = 1024,
    H = 512,
    [c, g] = cv(W, H);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const reg = (n, x, y, w, h) => {
    SIGN[n] = [(x + 2) / W, 1 - (y + h - 2) / H, (x + w - 2) / W, 1 - (y + 2) / H];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
  };
  const small = (n, i, f) => {
    reg(n, i * 256, 0, 256, 256);
    f();
    g.restore();
  };
  small('cam', 0, () => {
    g.fillStyle = '#eee';
    g.fillRect(0, 40, 256, 176);
    g.strokeStyle = '#111';
    g.lineWidth = 8;
    g.strokeRect(8, 48, 240, 160);
    g.fillStyle = '#111';
    g.fillRect(60, 104, 110, 62);
    g.beginPath();
    g.moveTo(170, 134);
    g.lineTo(212, 104);
    g.lineTo(212, 166);
    g.fill();
  });
  // временные знаки ремонта — на жёлтом щите, как на дороге
  const shield = () => {
      g.fillStyle = '#e3a800';
      g.fillRect(0, 0, 256, 256);
      g.strokeStyle = '#1a1a1a';
      g.lineWidth = 5;
      g.strokeRect(7, 7, 242, 242);
    },
    tri = () => {
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(128, 34);
      g.lineTo(226, 208);
      g.lineTo(30, 208);
      g.closePath();
      g.fillStyle = '#e3a800';
      g.fill();
      g.strokeStyle = '#b8141a';
      g.lineWidth = 20;
      g.stroke();
    };
  small('work', 1, () => {
    shield();
    tri();
    g.fillStyle = '#101010';
    g.strokeStyle = '#101010';
    g.beginPath();
    g.arc(122, 98, 10, 0, 7);
    g.fill();
    g.lineCap = 'round';
    g.lineWidth = 13;
    g.beginPath();
    g.moveTo(118, 114);
    g.lineTo(104, 148);
    g.stroke();
    g.lineWidth = 10;
    g.beginPath();
    g.moveTo(104, 148);
    g.lineTo(118, 168);
    g.lineTo(108, 190);
    g.moveTo(104, 148);
    g.lineTo(92, 168);
    g.lineTo(82, 190);
    g.stroke();
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(116, 118);
    g.lineTo(136, 136);
    g.moveTo(106, 124);
    g.lineTo(152, 170);
    g.stroke();
    g.beginPath();
    g.moveTo(138, 192);
    g.quadraticCurveTo(168, 148, 196, 192);
    g.fill();
  });
  small('s70', 2, () => {
    shield();
    g.fillStyle = '#e3a800';
    g.strokeStyle = '#b8141a';
    g.lineWidth = 27;
    g.beginPath();
    g.arc(128, 128, 92, 0, 7);
    g.fill();
    g.stroke();
    g.fillStyle = '#101010';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 124px ${DASH}`;
    g.fillText('70', 128, 134);
  });
  small('nar', 3, () => {
    shield();
    tri();
    g.strokeStyle = '#101010';
    g.lineWidth = 12;
    g.lineCap = 'butt';
    g.beginPath();
    g.moveTo(108, 92);
    g.lineTo(108, 196);
    g.stroke();
    g.beginPath();
    g.moveTo(140, 92);
    g.lineTo(140, 132);
    g.lineTo(162, 160);
    g.lineTo(162, 196);
    g.stroke();
  });
  reg('taxi', 0, 300, 256, 96);
  g.fillStyle = '#ffb71c';
  g.fillRect(0, 0, 256, 96);
  g.fillStyle = '#0b0b0c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  fit(g, 'ТАКСИ', 244, 78, DASH);
  g.strokeStyle = '#0b0b0c';
  g.lineWidth = 3;
  g.fillText('ТАКСИ', 128, 38);
  g.strokeText('ТАКСИ', 128, 38);
  for (let k = 0; k < 16; k++) g.fillRect(k * 16, k % 2 ? 72 : 82, 16, 10);
  g.restore();
  return atlas(c, false, 16);
}
