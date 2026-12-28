// Таблички: куда ведёт дорога, буквы шпилек, предупреждающие знаки, автоматы с напитками, окна одинокого дома. Рисуем
// при старте.
import { Rng } from '../rng.js';
import { DASH } from '../ui/font.js';
import { atlas, cv } from './textures.js';

const W = 2048,
  H = 1536;
/** имя → [u0, v0, u1, v1] */
export const PLATE = {};
/** Как место называется на табличке: по виду участка */
export const PLACE = {
  grove: 'Сосны',
  alley: 'Аллея',
  bridge: 'Мост',
  hw: 'КАД',
  touge: 'Перевал',
  avenue: 'Центр',
  field: 'Поле',
  tunnel: 'Тоннель',
  knot: 'Развязка',
};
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
    do g.font = `${weight} ${px--}px ${DASH}`;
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
  // таблички, которые говорят, куда ведёт дорога: чёрное поле, белое название. Чёрное фары не возвращает, поэтому ночью
  // горят одни буквы
  const INK = '#f1f3f3',
    dark = (w, h) => {
      g.fillStyle = '#050505';
      g.fillRect(0, 0, w, h);
    };
  Object.values(PLACE).forEach((name, i) =>
    // восемь названий в два ряда, остальные — справа от стрелок
    cell('to' + Object.keys(PLACE)[i], i < 8 ? (i % 4) * 512 : 1536, 1024 + (i >> 2) * 128, 512, 128, (w, h) => {
      dark(w, h);
      let px = 104;
      do g.font = `700 ${px--}px ${DASH}`;
      while (g.measureText(name).width > w - 24);
      g.fillStyle = INK;
      g.textAlign = 'left';
      g.textBaseline = 'middle';
      g.fillText(name, 12, h / 2 + 5);
      PLATE['to' + Object.keys(PLACE)[i]].wide = (g.measureText(name).width + 20) / w; // какую часть клетки заняло слово
    }),
  );
  /** Стрелка: прямо, правее, левее, направо, налево — номер на четверти оборота */
  const arrow = (x, y, k, a) => {
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.scale(k, k);
    poly(
      [
        [-9, 62],
        [-9, -20],
        [-36, 8],
        [-36, -18],
        [0, -58],
        [36, -18],
        [36, 8],
        [9, -20],
        [9, 62],
      ],
      INK,
    );
    g.restore();
  };
  [0, 0.72, -0.72, Math.PI / 2, -Math.PI / 2].forEach((a, i) =>
    cell('arrow' + i, i * 256, 1280, 256, 256, (w, h) => {
      dark(w, h);
      arrow(w / 2, h / 2, 1.7, a);
    }),
  );
  // нос развилки: шевроны в обе стороны
  cell('both', 1792, 768, 256, 256, (w, h) => {
    dark(w, h);
    for (const q of [-1, 1])
      for (let i = 0; i < 2; i++) {
        const x = w / 2 + q * (22 + i * 50);
        poly(
          [
            [x, 40],
            [x + q * 30, 40],
            [x + q * 74, h / 2],
            [x + q * 30, h - 40],
            [x, h - 40],
            [x + q * 44, h / 2],
          ],
          INK,
        );
      }
  });
  return atlas(c, true, 8);
}
