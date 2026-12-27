// Всё нарисованное: номера, ливреи, указатели, щиты, деревья. Рисуем на canvas при старте.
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
export function signAtlas() {
  const [c, g] = cv(2048, 2048);
  g.fillStyle = '#000';
  g.fillRect(0, 0, 2048, 2048);
  const reg = (n, x, y, w, h) => {
    SIGN[n] = [(x + 2) / 2048, 1 - (y + h - 2) / 2048, (x + w - 2) / 2048, 1 - (y + 2) / 2048];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
  };
  const arrow = (x, y, s, a = 0) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(s, s);
    g.beginPath();
    g.moveTo(-9, 50);
    g.lineTo(-9, -8);
    g.lineTo(-30, 12);
    g.lineTo(-30, -14);
    g.lineTo(0, -46);
    g.lineTo(30, -14);
    g.lineTo(30, 12);
    g.lineTo(9, -8);
    g.lineTo(9, 50);
    g.fill();
    g.restore();
  };
  const board = (n, x, y, bg, rows) => {
    reg(n, x, y, 1024, 340);
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 340);
    g.strokeStyle = '#eef1f2';
    g.lineWidth = 8;
    g.strokeRect(14, 14, 996, 312);
    g.fillStyle = '#eef1f2';
    g.textBaseline = 'middle';
    rows.forEach(([t, km, a], i) => {
      const yy = rows.length === 1 ? 170 : 105 + i * 130;
      arrow(82, yy, 0.95, a);
      g.textAlign = 'left';
      fit(g, t, km ? 660 : 820, 112, DASH);
      g.fillText(t, 152, yy + 4);
      if (km) {
        g.textAlign = 'right';
        g.font = `700 112px ${DASH}`;
        g.fillText(km, 976, yy + 4);
      }
    });
    g.restore();
  };
  board('g0', 0, 0, '#0d3f86', [
    ['Центр', '9', 0],
    ['Аэропорт', '27', 0],
  ]);
  board('g1', 1024, 0, '#0b5a34', [
    ['Северный лес', '34', 0.75],
    ['Кольцевая', '', 0],
  ]);
  board('g2', 0, 340, '#0d3f86', [
    ['Дамский проезд', '1', 0.75],
    ['Поддавки', '16', 0],
  ]);
  board('g3', 1024, 340, '#0b5a34', [
    ['Большая дорога', '64', 0],
    ['Дебют', '3', 0.75],
  ]);
  const vms = (n, x, y, a, b) => {
    reg(n, x, y, 1024, 200);
    g.fillStyle = '#050505';
    g.fillRect(0, 0, 1024, 200);
    g.fillStyle = '#ff9d1e';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fit(g, a, 960, 92, DASH);
    g.fillText(a, 512, 56);
    fit(g, b, 960, 92, DASH);
    g.fillText(b, 512, 150);
    g.fillStyle = '#050505';
    for (let k = 0; k < 1024; k += 7) g.fillRect(k, 0, 2, 200);
    for (let k = 0; k < 200; k += 7) g.fillRect(0, k, 1024, 2);
    g.restore();
  };
  vms('v0', 0, 680, 'МОКРЫЙ АСФАЛЬТ', 'ДЕРЖИ ДИСТАНЦИЮ');
  vms('v1', 1024, 680, 'ТУМАН  34 КМ', 'СБАВЬ СКОРОСТЬ');
  const ads = [
    n => {
      g.fillStyle = '#eda013';
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#141414';
      fit(g, 'ШИНОМОНТАЖ', 620, 124, DASH);
      g.fillText('ШИНОМОНТАЖ', 341, 110);
      g.font = `700 150px ${DASH}`;
      g.fillText('24 часа', 341, 246);
    },
    n => {
      g.fillStyle = '#0f1b2b';
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#e9e2cf';
      fit(g, 'КЛУБ ШАШИСТОВ', 620, 108, DASH);
      g.fillText('КЛУБ ШАШИСТОВ', 341, 96);
      g.font = `400 56px ${DASH}`;
      g.fillText('по четвергам, Дамская, 64', 341, 176);
      for (let k = 0; k < 9; k++) {
        g.fillStyle = k % 2 ? '#e9e2cf' : '#c23b22';
        g.beginPath();
        g.ellipse(80 + k * 65, 272, 27, 27, 0, 0, 7);
        g.fill();
        g.strokeStyle = '#0f1b2b';
        g.lineWidth = 3;
        g.beginPath();
        g.arc(80 + k * 65, 272, 16, 0, 7);
        g.stroke();
      }
    },
    n => {
      g.fillStyle = '#e8ebee';
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#b3201b';
      g.fillRect(0, 0, 682, 96);
      g.fillStyle = '#fff';
      g.font = `700 72px ${DASH}`;
      g.fillText('НЕ ГОНИ', 341, 52);
      g.fillStyle = '#1b2734';
      g.font = `700 118px ${DASH}`;
      g.fillText('Дома ждут', 341, 220);
    },
    n => {
      const q = g.createLinearGradient(0, 0, 0, 340);
      q.addColorStop(0, '#1b5fa6');
      q.addColorStop(1, '#8cc4e8');
      g.fillStyle = q;
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#fff';
      for (let k = 0; k < 8; k++) g.fillRect(380 + k * 36, 330 - (90 + ((k * 53) % 130)), 28, 300);
      g.textAlign = 'left';
      g.font = `700 92px ${DASH}`;
      g.fillText('ЖК «Третий', 36, 84);
      g.fillText('ряд»', 36, 168);
      g.font = `400 50px ${DASH}`;
      g.fillText('окна на трассу', 36, 250);
    },
    n => {
      g.fillStyle = '#7d1410';
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#ffd9a0';
      g.font = `700 150px ${DASH}`;
      g.fillText('ШАУРМА', 341, 120);
      g.font = `400 72px ${DASH}`;
      g.fillText('горячая до утра', 341, 246);
    },
    n => {
      g.fillStyle = '#0a5f5c';
      g.fillRect(0, 0, 682, 340);
      g.fillStyle = '#e6fffb';
      g.font = `700 190px ${DASH}`;
      g.fillText('МОЙКА', 341, 150);
      g.font = `400 72px ${DASH}`;
      g.fillText('съезд через 400 м', 341, 276);
    },
  ];
  ads.forEach((f, i) => {
    reg('a' + i, (i % 3) * 683, 880 + Math.floor(i / 3) * 340, 682, 340);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    f(i);
    g.restore();
  });
  const small = (n, i, f) => {
    reg(n, (i % 8) * 256, 1560, 256, 256);
    f();
    g.restore();
  };
  small('s110', 0, () => {
    g.fillStyle = '#eee';
    g.beginPath();
    g.arc(128, 128, 124, 0, 7);
    g.fill();
    g.strokeStyle = '#c3161c';
    g.lineWidth = 34;
    g.beginPath();
    g.arc(128, 128, 104, 0, 7);
    g.stroke();
    g.fillStyle = '#111';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = `700 112px ${DASH}`;
    g.fillText('110', 128, 134);
  });
  small('cam', 1, () => {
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
  small('chev', 2, () => {
    g.fillStyle = '#c3161c';
    g.fillRect(0, 0, 256, 256);
    g.fillStyle = '#eee';
    for (let k = 0; k < 2; k++) {
      g.beginPath();
      g.moveTo(20 + k * 120, 20);
      g.lineTo(80 + k * 120, 20);
      g.lineTo(130 + k * 120, 128);
      g.lineTo(80 + k * 120, 236);
      g.lineTo(20 + k * 120, 236);
      g.lineTo(70 + k * 120, 128);
      g.fill();
    }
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
  small('work', 3, () => {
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
  small('s70', 4, () => {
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
  small('nar', 5, () => {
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
  reg('taxi', 1792, 1560, 256, 96);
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
  // заправка: фриз навеса, витрина магазина, стела с ценами, колонка
  reg('azs', 0, 1820, 1024, 104);
  g.fillStyle = '#e9eceb';
  g.fillRect(0, 0, 1024, 104);
  g.fillStyle = '#b3121d';
  g.fillRect(0, 62, 1024, 42);
  g.fillStyle = '#b3121d';
  g.textAlign = 'left';
  g.textBaseline = 'middle';
  g.font = `700 64px ${DASH}`;
  for (const x of [70, 582]) {
    g.fillText('ДАМКА', x + 74, 33);
    g.beginPath();
    g.ellipse(x + 34, 36, 27, 13, 0, 0, 7);
    g.fill();
    g.beginPath();
    g.ellipse(x + 34, 24, 27, 13, 0, 0, 7);
    g.fill();
    g.strokeStyle = '#e9eceb';
    g.lineWidth = 3;
    g.beginPath();
    g.ellipse(x + 34, 24, 18, 8, 0, 0, 7);
    g.stroke();
  }
  g.restore();
  reg('ban', 0, 1930, 1024, 112);
  g.fillStyle = '#dfe4e6';
  g.fillRect(0, 0, 1024, 112);
  g.fillStyle = '#123a86';
  g.fillRect(0, 0, 1024, 7);
  g.fillRect(0, 105, 1024, 7);
  g.textBaseline = 'middle';
  g.textAlign = 'left';
  fit(g, 'ДЕРЖИ ДИСТАНЦИЮ', 700, 92, DASH);
  g.fillText('ДЕРЖИ ДИСТАНЦИЮ', 44, 59);
  {
    const car = x => {
      g.beginPath();
      g.moveTo(x, 80);
      g.lineTo(x, 62);
      g.lineTo(x + 14, 58);
      g.lineTo(x + 27, 40);
      g.lineTo(x + 60, 40);
      g.lineTo(x + 76, 58);
      g.lineTo(x + 92, 63);
      g.lineTo(x + 92, 80);
      g.fill();
      for (const q of [20, 73]) {
        g.beginPath();
        g.arc(x + q, 80, 10, 0, 7);
        g.fill();
      }
    };
    g.fillStyle = '#b3121d';
    car(770);
    g.fillStyle = '#123a86';
    car(914);
    g.fillRect(872, 66, 32, 4);
    g.beginPath();
    g.moveTo(868, 68);
    g.lineTo(880, 60);
    g.lineTo(880, 76);
    g.fill();
    g.beginPath();
    g.moveTo(908, 68);
    g.lineTo(896, 60);
    g.lineTo(896, 76);
    g.fill();
  }
  g.restore();
  reg('shop', 1024, 1820, 640, 224);
  {
    const r = new Rng(12);
    g.fillStyle = '#cfc7b0';
    g.fillRect(0, 0, 640, 224);
    for (let y = 58; y < 200; y += 34) {
      for (let x = 8; x < 632;) {
        const w = 5 + r.next() * 13,
          h = 12 + r.next() * 15,
          q = r.next();
        g.fillStyle = `hsl(${(q * 360) | 0} ${(30 + r.next() * 45) | 0}% ${(28 + r.next() * 34) | 0}%)`;
        if (x < 250 || x > 366) g.fillRect(x, y + 30 - h, w, h);
        x += w + 1;
      }
      g.fillStyle = '#8d8672';
      g.fillRect(0, y + 30, 250, 4);
      g.fillRect(366, y + 30, 274, 4);
    }
    g.fillStyle = '#5a4c38';
    g.fillRect(262, 128, 94, 72);
    g.fillStyle = '#20242b';
    g.beginPath();
    g.arc(308, 92, 10, 0, 7);
    g.fill();
    g.fillRect(293, 102, 30, 30);
    g.fillStyle = '#fffbe8';
    for (let x = 10; x < 640; x += 105) g.fillRect(x, 12, 80, 9);
    g.fillStyle = '#15171a';
    for (let x = 0; x <= 640; x += 80) g.fillRect(x - 3, 0, 6, 224);
    g.fillRect(0, 0, 640, 5);
    g.fillRect(0, 206, 640, 18);
  }
  g.restore();
  reg('price', 1680, 1820, 180, 224);
  g.fillStyle = '#0a0b0c';
  g.fillRect(0, 0, 180, 224);
  g.textBaseline = 'middle';
  [
    ['92', '64,18'],
    ['95', '69,90'],
    ['ДТ', '78,45'],
    ['ГАЗ', '38,60'],
  ].forEach(([n, p], i) => {
    g.fillStyle = '#e9eceb';
    g.textAlign = 'left';
    fit(g, n, 52, 38, DASH);
    g.fillText(n, 10, 30 + i * 55);
    g.fillStyle = '#ff5a1e';
    g.textAlign = 'right';
    g.font = `700 44px ${DASH}`;
    g.fillText(p, 172, 31 + i * 55);
  });
  g.restore();
  reg('pump', 1880, 1820, 120, 224);
  g.fillStyle = '#d9dcdb';
  g.fillRect(0, 0, 120, 224);
  g.fillStyle = '#b3121d';
  g.fillRect(0, 0, 120, 34);
  g.fillStyle = '#0c1512';
  g.fillRect(14, 48, 92, 58);
  g.fillStyle = '#8fe0b0';
  g.font = `700 24px ${DASH}`;
  g.textAlign = 'center';
  g.fillText('32,10', 60, 66);
  g.fillText('0064', 60, 92);
  g.fillStyle = '#1a1c1e';
  for (let i = 0; i < 4; i++) g.fillRect(16 + i * 24, 124, 14, 74);
  g.restore();
  return atlas(c, false, 16);
}
