// Таблички вне города: буквы шпилек, предупреждающие знаки, автоматы с напитками, окна одинокого дома. Рисуем при старте.
import { Rng } from '../rng.js';
import { cv, tex } from './textures.js';

const FONT = '"PT Sans Narrow","Roboto Condensed","Arial Narrow",Arial,sans-serif',
  W = 2048,
  H = 1536;
/** имя → [u0, v0, u1, v1] */
export const PLATE = {};
/** Шпильки перевала подписаны буквами по порядку спуска — так считают повороты на японских перевалах */
export const LETTERS = 'АБВГДЕЖЗ';

export function plateAtlas() {
  const [c, g] = cv(W, H),
    r = new Rng(64);
  g.fillStyle = '#000';
  g.fillRect(0, 0, W, H);
  const cell = (name, x, y, w, h, draw) => {
    PLATE[name] = [(x + 2) / W, 1 - (y + h - 2) / H, (x + w - 2) / W, 1 - (y + 2) / H];
    g.save();
    g.beginPath();
    g.rect(x, y, w, h);
    g.clip();
    g.translate(x, y);
    draw(w, h);
    g.restore();
  };
  const text = (s, x, y, px, color, wide = 1e4, weight = 700) => {
    g.fillStyle = color;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    do g.font = `${weight} ${px--}px ${FONT}`;
    while (g.measureText(s).width > wide && px > 8);
    g.fillText(s, x, y);
  };
  const poly = (pts, color) => {
    g.fillStyle = color;
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    g.fill();
  };
  const line = (pts, w, color = '#111') => {
    g.strokeStyle = color;
    g.lineWidth = w;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.stroke();
  };
  const grime = (w, h, k = 0.16) => {
    // подтёки и сколы: новых знаков в горах не бывает
    for (let i = 0; i < 26; i++) {
      const x = r.next() * w,
        y = r.next() * h * 0.5;
      g.fillStyle = `rgba(40,30,20,${k * r.next()})`;
      g.fillRect(x, y, 1 + r.next() * 3, (0.2 + r.next()) * h * 0.6);
    }
  };

  // буквы шпилек
  for (let i = 0; i < 8; i++)
    cell('turn' + i, i * 256, 0, 256, 256, (w, h) => {
      g.fillStyle = '#e8eae4';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#0d4a2c';
      g.fillRect(0, 196, w, 60);
      g.strokeStyle = '#0d4a2c';
      g.lineWidth = 12;
      g.strokeRect(6, 6, w - 12, h - 12);
      text(LETTERS[i], w / 2, 108, 196, '#101312');
      text('ПОВОРОТ ' + (i + 1), w / 2, 224, 44, '#e8eae4', 220);
      grime(w, h);
    });

  // предупреждающие: белый треугольник на жёлтом щите
  const warn = (name, x, y, pic) =>
    cell(name, x, y, 256, 256, (w, h) => {
      g.fillStyle = '#d8a400';
      g.fillRect(0, 0, w, h);
      g.lineJoin = 'round';
      g.beginPath();
      g.moveTo(128, 32);
      g.lineTo(230, 212);
      g.lineTo(26, 212);
      g.closePath();
      g.fillStyle = '#ecece6';
      g.fill();
      g.strokeStyle = '#b8141a';
      g.lineWidth = 20;
      g.stroke();
      pic();
      grime(w, h, 0.12);
    });
  warn('steep', 0, 256, () => {
    poly(
      [
        [62, 196],
        [62, 140],
        [186, 196],
      ],
      '#111',
    );
    g.save();
    g.translate(140, 138);
    g.rotate(0.42);
    text('7%', 0, 0, 58, '#111');
    g.restore();
  });
  warn('bends', 256, 256, () =>
    line(
      [
        [128, 196],
        [128, 168],
        [106, 148],
        [150, 122],
        [128, 102],
        [128, 84],
      ],
      15,
    ),
  );
  warn('rocks', 512, 256, () => {
    poly(
      [
        [62, 196],
        [84, 96],
        [112, 120],
        [116, 158],
        [140, 196],
      ],
      '#111',
    );
    for (const [x, y, q] of [
      [146, 122, 13],
      [170, 156, 11],
      [150, 176, 9],
      [186, 188, 11],
    ])
      poly(
        [0, 1, 2, 3, 4, 5].map(k => [x + Math.cos(k * 1.05 + q) * q, y + Math.sin(k * 1.05 + q) * q * 0.9]),
        '#111',
      );
  });
  warn('slip', 768, 256, () => {
    poly(
      [
        [98, 122],
        [112, 98],
        [146, 98],
        [160, 122],
        [168, 126],
        [168, 148],
        [90, 148],
        [90, 126],
      ],
      '#111',
    );
    line(
      [
        [100, 156],
        [116, 172],
        [92, 182],
        [110, 198],
      ],
      8,
    );
    line(
      [
        [154, 156],
        [170, 172],
        [146, 182],
        [164, 198],
      ],
      8,
    );
  });
  warn('deer', 1024, 256, () => {
    line(
      [
        [88, 160],
        [152, 150],
      ],
      26,
    );
    line(
      [
        [152, 150],
        [170, 112],
      ],
      14,
    );
    line(
      [
        [166, 110],
        [186, 116],
      ],
      13,
    );
    line(
      [
        [172, 104],
        [164, 84],
        [178, 76],
      ],
      5,
    );
    line(
      [
        [176, 104],
        [186, 86],
        [198, 88],
      ],
      5,
    );
    line(
      [
        [90, 162],
        [72, 196],
      ],
      8,
    );
    line(
      [
        [100, 164],
        [104, 198],
      ],
      8,
    );
    line(
      [
        [146, 160],
        [160, 196],
      ],
      8,
    );
    line(
      [
        [154, 156],
        [180, 186],
      ],
      8,
    );
  });
  warn('gust', 1280, 256, () => {
    line(
      [
        [92, 200],
        [92, 92],
      ],
      7,
    );
    poly(
      [
        [96, 92],
        [184, 108],
        [180, 132],
        [96, 128],
      ],
      '#111',
    );
    poly(
      [
        [118, 97],
        [134, 100],
        [132, 130],
        [116, 129],
      ],
      '#ecece6',
    );
    poly(
      [
        [152, 103],
        [167, 106],
        [164, 131],
        [149, 130],
      ],
      '#ecece6',
    );
  });

  // шеврон: жёлтая стрела на чёрном
  cell('chevron', 1536, 256, 256, 256, (w, h) => {
    g.fillStyle = '#0c0c0d';
    g.fillRect(0, 0, w, h);
    poly(
      [
        [40, 18],
        [118, 18],
        [220, 128],
        [118, 238],
        [40, 238],
        [142, 128],
      ],
      '#f0b400',
    );
    grime(w, h, 0.1);
  });
  // вишнёвая доска с названием над воротами храма
  cell('shrine', 1792, 256, 128, 256, (w, h) => {
    g.fillStyle = '#1a0d08';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#c79a3a';
    g.lineWidth = 7;
    g.strokeRect(8, 8, w - 16, h - 16);
    ['ДО', 'РО', 'ГА'].forEach((s, i) => text(s, w / 2, 58 + i * 70, 66, '#d9ac49'));
  });
  // бумажный фонарь
  cell('lantern', 1920, 256, 128, 256, (w, h) => {
    const q = g.createRadialGradient(64, 128, 6, 64, 128, 130);
    q.addColorStop(0, '#fff2cf');
    q.addColorStop(0.6, '#ffb648');
    q.addColorStop(1, '#a8480e');
    g.fillStyle = q;
    g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(70,20,4,.5)';
    for (let y = 8; y < h; y += 16) g.fillRect(0, y, w, 2.5);
    text('Д', 64, 128, 110, '#3a0d05');
  });

  // автоматы с напитками: три ряда банок за стеклом, кнопки, окно выдачи
  const vend = (i, name, body, ink, cans) =>
    cell('vend' + i, i * 256, 512, 256, 512, (w, h) => {
      g.fillStyle = body;
      g.fillRect(0, 0, w, h);
      text(name, w / 2, 40, 58, ink, 220);
      g.fillStyle = '#eef6ff';
      g.fillRect(16, 76, w - 32, 232);
      for (let row = 0; row < 3; row++)
        for (let k = 0; k < 7; k++) {
          const x = 22 + k * 31,
            y = 84 + row * 76,
            tall = row === 1,
            col = cans[(k * 5 + row * 3 + i) % cans.length];
          g.fillStyle = col;
          g.beginPath();
          g.roundRect(x, y + (tall ? 0 : 10), 23, tall ? 50 : 40, 5);
          g.fill();
          g.fillStyle = 'rgba(255,255,255,.55)';
          g.fillRect(x + 4, y + 14, 4, 32);
          g.fillStyle = 'rgba(255,255,255,.85)';
          g.fillRect(x + 6, y + 26, 12, 9);
          g.fillStyle = r.next() < 0.18 ? '#ff2a16' : '#19d46a';
          g.fillRect(x + 3, y + 55, 17, 7);
        }
      g.fillStyle = 'rgba(0,0,0,.42)';
      g.fillRect(16, 318, w - 32, 6);
      g.fillStyle = '#0a0b0d';
      g.fillRect(26, 400, 150, 72);
      g.fillStyle = '#c9ccd0';
      g.fillRect(190, 336, 46, 130);
      g.fillStyle = '#06120a';
      g.fillRect(196, 344, 34, 18);
      text('64', 213, 354, 17, '#37ff86');
      g.fillStyle = '#26282b';
      g.fillRect(206, 376, 14, 26);
      g.fillRect(200, 424, 26, 28);
      text('24 ЧАСА', 100, 356, 38, ink, 140);
    });
  const CANS = ['#d6202a', '#1c56c4', '#f0a513', '#0f8a4b', '#e9e6df', '#3a2015', '#7a2ab0', '#ef6a1a'];
  vend(0, 'ДАМКА', '#c1121b', '#ffffff', CANS);
  vend(1, 'ЛЁД', '#dfe9f2', '#0c4fa8', ['#1c56c4', '#57b7ee', '#e9e6df', '#0f8a4b', '#f0a513']);
  vend(2, 'КОФЕ', '#0f3f8f', '#ffe7b0', ['#3a2015', '#6b3a18', '#c79a3a', '#e9e6df', '#d6202a']);

  // окно одинокого дома: занавески, рама, кот на подоконнике
  cell('window', 768, 512, 256, 256, (w, h) => {
    const q = g.createLinearGradient(0, 0, 0, h);
    q.addColorStop(0, '#ffcf7a');
    q.addColorStop(1, '#ff9f3a');
    g.fillStyle = q;
    g.fillRect(0, 0, w, h);
    for (const d of [0, 1]) {
      g.fillStyle = 'rgba(150,52,18,.75)';
      g.beginPath();
      const s = d ? -1 : 1,
        x0 = d ? w : 0;
      g.moveTo(x0, 0);
      g.lineTo(x0 + s * 100, 0);
      g.quadraticCurveTo(x0 + s * 84, 120, x0 + s * 30, 170);
      g.lineTo(x0 + s * 34, h);
      g.lineTo(x0, h);
      g.fill();
    }
    g.fillStyle = '#160a05';
    g.beginPath();
    g.ellipse(158, 222, 26, 32, 0, 0, 7);
    g.ellipse(158, 180, 17, 15, 0, 0, 7);
    g.fill();
    poly(
      [
        [143, 176],
        [145, 156],
        [156, 168],
      ],
      '#160a05',
    );
    poly(
      [
        [173, 176],
        [171, 156],
        [160, 168],
      ],
      '#160a05',
    );
    g.fillStyle = '#2a1b10';
    g.fillRect(w / 2 - 7, 0, 14, h);
    g.fillRect(0, 84, w, 11);
    g.fillRect(0, h - 10, w, 10);
    g.strokeStyle = '#4a3320';
    g.lineWidth = 18;
    g.strokeRect(6, 6, w - 12, h - 12);
  });
  // доска у смотровой площадки: карта перевала
  cell('map', 1024, 512, 512, 256, (w, h) => {
    g.fillStyle = '#123322';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#d9d6c8';
    g.lineWidth = 8;
    g.strokeRect(8, 8, w - 16, h - 16);
    text('ПЕРЕВАЛ ДАМСКИЙ', w / 2, 40, 46, '#e8e4d2', 460);
    line(
      [
        [60, 214],
        [150, 196],
        [120, 160],
        [230, 150],
        [204, 118],
        [330, 108],
        [300, 80],
        [450, 76],
      ],
      9,
      '#f0b400',
    );
    for (let i = 0; i < 6; i++) {
      const p = [
        [150, 196],
        [120, 160],
        [230, 150],
        [204, 118],
        [330, 108],
        [300, 80],
      ][i];
      g.fillStyle = '#e8e4d2';
      g.beginPath();
      g.arc(p[0], p[1], 13, 0, 7);
      g.fill();
      text(LETTERS[5 - i], p[0], p[1] + 1, 21, '#123322');
    }
    text('1340 м', 440, 214, 36, '#e8e4d2');
  });
  cell('river', 1024, 768, 512, 256, (w, h) => {
    g.fillStyle = '#0c3f86';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#eef2f4';
    g.lineWidth = 9;
    g.strokeRect(9, 9, w - 18, h - 18);
    text('БОЛЬШОЙ МОСТ', w / 2, 92, 76, '#eef2f4', 440);
    text('864 м  ·  боковой ветер', w / 2, 178, 46, '#eef2f4', 440, 400);
  });
  cell('farm', 1536, 512, 512, 256, (w, h) => {
    g.fillStyle = '#6b4a2b';
    g.fillRect(0, 0, w, h);
    for (let y = 0; y < h; y += 5) {
      g.fillStyle = `rgba(20,10,4,${0.3 * r.next()})`;
      g.fillRect(0, y, w, 3);
    }
    text('РОЖЬ · СЕНО', w / 2, 92, 88, '#efe6cf', 450);
    text('напрямик 1 км', w / 2, 184, 56, '#efe6cf', 450, 400);
  });
  // табличка на бетоне: сколько осталось до конца спуска
  cell('post', 768, 768, 256, 256, (w, h) => {
    g.fillStyle = '#e6e6de';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#1c2b52';
    g.lineWidth = 10;
    g.strokeRect(8, 8, w - 16, h - 16);
    text('1340', w / 2, 100, 112, '#1c2b52', 220);
    text('м над морем', w / 2, 186, 44, '#1c2b52', 220);
    grime(w, h);
  });
  // полосатая доска: край опоры, торец отбойника
  cell('stripe', 1536, 768, 256, 256, (w, h) => {
    g.fillStyle = '#f0b400';
    g.fillRect(0, 0, w, h);
    for (let k = -4; k < 8; k++)
      poly(
        [
          [k * 64, h],
          [k * 64 + 32, h],
          [k * 64 + 32 + 128, 0],
          [k * 64 + 128, 0],
        ].map(([x, y]) => [x, y]),
        '#111',
      );
  });
  // щиты развилки: стрела, название и картинка, по которой дорогу узнают раньше, чем прочтут
  const arrow = (x, y, k, a) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(k, k);
    poly(
      [
        [-10, 58],
        [-10, -8],
        [-34, 14],
        [-34, -16],
        [0, -54],
        [34, -16],
        [34, 14],
        [10, -8],
        [10, 58],
      ],
      '#eef2f4',
    );
    g.restore();
  };
  const ICON = {
    touge: () => {
      poly(
        [
          [0, 70],
          [46, -8],
          [66, 22],
          [92, -30],
          [150, 70],
        ],
        '#eef2f4',
      );
      line(
        [
          [18, 62],
          [70, 50],
          [48, 34],
          [92, 26],
        ],
        7,
        '#0b5a34',
      );
    },
    avenue: () => {
      for (const [x, h, w] of [
        [4, 66, 24],
        [32, 98, 26],
        [62, 54, 22],
        [88, 84, 26],
        [118, 60, 24],
      ]) {
        g.fillStyle = '#eef2f4';
        g.fillRect(x, 70 - h, w, h);
        g.fillStyle = '#0d3f86';
        for (let y = 76 - h; y < 60; y += 14) for (let q = 5; q < w - 5; q += 9) g.fillRect(x + q, y, 4, 7);
      }
    },
    bridge: () => {
      line(
        [
          [0, 48],
          [150, 48],
        ],
        9,
        '#eef2f4',
      );
      line(
        [
          [44, 70],
          [44, -30],
        ],
        9,
        '#eef2f4',
      );
      line(
        [
          [106, 70],
          [106, -30],
        ],
        9,
        '#eef2f4',
      );
      for (const q of [-1, 1])
        for (let i = 1; i < 4; i++)
          for (const x of [44, 106])
            line(
              [
                [x, -26 + i * 8],
                [x + q * i * 14, 46],
              ],
              3,
              '#eef2f4',
            );
    },
    field: () => {
      line(
        [
          [75, 74],
          [75, -28],
        ],
        7,
        '#eef2f4',
      );
      for (let i = 0; i < 5; i++)
        for (const q of [-1, 1]) {
          g.fillStyle = '#eef2f4';
          g.beginPath();
          g.ellipse(75 + q * 17, -20 + i * 18, 8, 15, q * 0.6, 0, 7);
          g.fill();
        }
    },
  };
  const NAME = {
    touge: ['Перевал', '1340 м'],
    avenue: ['Центр', '2 км'],
    bridge: ['Большой мост', '864 м'],
    field: ['Просёлок', 'напрямик'],
  };
  Object.keys(NAME).forEach((n, i) => {
    for (const side of [0, 1])
      cell('way' + side + n, i * 512, 1024 + side * 256, 512, 256, (w, h) => {
        g.fillStyle = n === 'touge' || n === 'field' ? '#0b5a34' : '#0d3f86';
        g.fillRect(0, 0, w, h);
        g.strokeStyle = '#eef2f4';
        g.lineWidth = 7;
        g.strokeRect(9, 9, w - 18, h - 18);
        const x = side ? w - 74 : 74;
        arrow(x, 84, 0.95, side ? 0.72 : 0);
        text(NAME[n][0], w / 2 + (side ? -42 : 42), 88, 92, '#eef2f4', 340);
        g.save();
        g.translate(side ? 44 : 318, 168);
        g.scale(0.92, 0.92);
        g.beginPath();
        ICON[n]();
        g.restore();
        text(NAME[n][1], side ? 344 : 170, 200, 52, '#cfdcd6', 240, 400);
      });
  });
  // «объезд препятствия с обеих сторон»
  cell('both', 1792, 768, 256, 256, (w, h) => {
    g.fillStyle = '#1a1c1e';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#1150a8';
    g.beginPath();
    g.arc(w / 2, h / 2, 122, 0, 7);
    g.fill();
    g.strokeStyle = '#eef2f4';
    g.lineWidth = 7;
    g.stroke();
    for (const q of [-1, 1]) arrow(w / 2 + q * 46, h / 2 + 8, 0.92, Math.PI + q * -0.62);
  });
  return tex(c, true, 8);
}
