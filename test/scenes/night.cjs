// Контрольные сцены картинки: один номер трассы, один ввод, одно время — чтобы сравнивать сборки кадр в кадр.
// Каждая сцена выполняется внутри страницы и получает помощника h (см. test/tools/night.cjs). Возвращает { len — секунды,
// shots — когда снять кадр, before(t, inp) — перед тактом, after(t) — перед отрисовкой }.
module.exports = {
  // 01. Площадка: машина заперта, водитель подходит, садится, салон без питания, кнопка, мотор работает
  park: h => {
    const { G } = h;
    G.runs = 0;
    G.reset(34034, true);
    G.state = 'menu';
    G.ltT = 1e3;
    let gone = false;
    return {
      len: 9,
      shots: [0.8, 3.6, 5.6, 6.8, 8.6],
      before: t => {
        if (t < 1 || gone) return;
        gone = true;
        G.start.go(G);
      },
    };
  },
  // Машина стоит в темноте с работающим мотором: ни скоростного смаза, ни лишней дрожи
  still: h => {
    h.start(28, 3420, 5.4, 0);
    return { len: 4, shots: [3], before: (t, i) => (i.hb = 1) };
  },
  // 02. Проезд под натриевыми фонарями и под холодными
  lamp: h => {
    h.start(34034, 520, 1.8, 25);
    return { len: 4, shots: [2.0, 2.2, 2.4, 2.6, 2.8], before: h.keep(1.8, 25) };
  },
  led: h => {
    h.start(34034, 7600, 1.8, 25);
    return { len: 4, shots: [2.0, 2.2, 2.4, 2.6, 2.8], before: h.keep(1.8, 25) };
  },
  // 03. Стоим напротив встречной фары, дождь, щётки ходят
  facing: h => {
    h.start(34034, 700, 1.8, 0);
    const a = h.car('sedan', 11);
    return {
      len: 6,
      shots: [3.0, 3.25, 3.5, 3.75, 4.0, 4.25],
      before: (t, i) => (i.hb = 1),
      after: () => a({ s: 722, x: -0.7, v: 0, yaw: Math.PI }),
    };
  },
  // 04. Встречная проходит за стойкой и прячется за грузовиком
  pillar: h => {
    h.start(34034, 700, 1.8, 0);
    const a = h.car('sedan', 11),
      b = h.car('truck', 4);
    return {
      len: 5,
      shots: [2.0, 2.6, 3.0, 3.3, 3.6, 3.9],
      before: (t, i) => (i.hb = 1),
      after: t => {
        a({ s: 760 - 12 * t, x: -6.2, v: -12, yaw: Math.PI });
        b({ s: 711, x: -2.3, v: 0 });
      },
    };
  },
  // 05. Впереди тормозят под красной вывеской
  stops: h => {
    h.start(34034, 11530, 1.65, 12);
    const a = h.car('sedan', 21);
    let s = 0;
    return {
      len: 4,
      shots: [1.4, 1.9, 2.3, 3.0],
      before: h.keep(1.65, 12),
      after: t => {
        s = t < 0.02 ? h.c.s + 13 : s;
        a({ s: h.c.s + 13 - 1.6 * Math.max(0, t - 1.6), x: 1.65, v: 12, brk: t > 1.6 ? 1 : 0 });
      },
    };
  },
  // 06. Грузовик справа проходит через лужу в ливень
  truck: h => {
    h.start(34034, 1500, 1.8, 24);
    const p = h.puddle(5.4 - 0.9, 1560, 1700);
    h.start(34034, p - 24 * 2.2 - 7, 1.8, 24); // задние колёса фуры чуть впереди нас, когда она входит в воду
    const a = h.car('truck', 4);
    return {
      len: 5,
      shots: [1.9, 2.2, 2.4, 2.6, 2.8, 3.0, 3.4],
      before: h.keep(1.8, 24),
      after: t => a({ s: p + (t - 1.75) * 24, x: 5.4, v: 24 }),
    };
  },
  // 07. Перекрёсток с красным светом
  cross: h => {
    const at = h.red;
    h.start(34034, at.s - 13.1 - 9, 1.65, 0, at.t);
    const a = h.car('sedan', 21),
      b = h.car('hatch', 5);
    return {
      len: 4,
      shots: [2.0, 3.0],
      before: (t, i) => (i.hb = 1),
      after: () => {
        a({ s: at.s - 16.5, x: -1.65, v: 0, brk: 1 });
        b({ s: at.s - 16.8, x: 4.95, v: 0, brk: 1 });
      },
    };
  },
  // 08. Игрок 180 км/ч, сосед 175, перестроение, встречные за разделителем
  pass: h => {
    h.start(34034, 420, -1.8, 50, 0, 9);
    const a = h.car('sedan', 33),
      b = h.car('suv', 8);
    return {
      len: 5,
      shots: [1.0, 2.2, 2.5, 2.8, 3.6],
      before: (t, i) => h.keep(t > 2 ? -5.4 : -1.8, 50)(t, i),
      after: t => {
        a({ s: 420 + 6 + 48.6 * t, x: 1.8, v: 48.6 });
        b({ s: 420 + 26 + 46 * t, x: -1.8, v: 46 });
      },
    };
  },
  // 09. Патруль догоняет и обходит слева
  patrol: h => {
    h.start(34034, 420, 1.8, 30);
    const u = h.patrol();
    return {
      len: 6,
      shots: [1.0, 2.0, 2.6, 3.0, 3.4, 4.2],
      before: h.keep(1.8, 30),
      after: t => u({ s: h.c.s - 34 + 11 * t, x: -1.8, v: 41 }),
    };
  },
  // 10. Из тёмного леса в светлый туннель и обратно
  enter: h => {
    h.start(28, 3500, 1.8, 40);
    return { len: 7, shots: [2.0, 3.4, 3.8, 4.4, 5.4, 6.8], before: h.keep(1.8, 40) };
  },
  leave: h => {
    h.start(28, 4400, 1.8, 40);
    return { len: 8, shots: [2.4, 3.4, 3.7, 4.2, 5.2, 7.5], before: h.keep(1.8, 40) };
  },
  // 11. Перевал в бурю, мост, разворот на 180°
  touge: h => {
    h.start(34034, 5640, 1.6, 15);
    return { len: 5, shots: [2.0, 3.5, 4.8], before: h.follow(15) };
  },
  storm: h => {
    h.start(34034, 5690, 1.6, 15);
    const go = h.follow(15);
    return {
      len: 2.4,
      shots: [1.55, 1.7, 1.8],
      before: (t, i) => {
        if (Math.abs(t - 1.5) < 0.012) {
          h.G.bolts.strike();
          h.G.thn = false;
          h.G.ltT = 0.6;
        }
        return go(t, i);
      },
    };
  },
  bridge: h => {
    h.start(34034, 2480, 1.8, 35);
    return { len: 4, shots: [1.5, 3.0], before: h.keep(1.8, 35) };
  },
  back: h => {
    h.start(34034, 2900, 1.8, 0);
    h.c.reset(1.8, 2900, Math.PI, 20);
    return { len: 4, shots: [2.0, 3.5], before: h.keep(1.8, 20, -1) };
  },
  // 12. Удар углом в стоящий фургон, потом новый заезд: ни старых пятен, ни шлейфов, ни чужой экспозиции
  crash: h => {
    h.start(34034, 620, 1.8, 30);
    const a = h.car('van', 3);
    let again = false;
    return {
      len: 7,
      shots: [1.4, 1.7, 2.4, 3.4, 5.1, 6.5],
      before: (t, i) => {
        if (t > 5 && !again) {
          again = true;
          h.start(34034, 620, 1.8, 25);
        }
        h.keep(1.8, 30)(t, i);
      },
      // стоит на месте, а не едет: машину потока каждый такт возвращает в ряд её водитель, и удар пришёлся бы в пустоту
      after: () => !again && a({ s: 668, x: 3.2, v: 0, state: 'parked' }),
    };
  },
  // люди: зебра на красный, остановка и тротуар, дорожники за конусами, инспекторы у заслона
  zebra: h => {
    const at = h.red;
    h.start(34034, at.s - 13.1 - 5, 1.65, 0, at.t - 1);
    return { len: 9, shots: [3.0, 4.5, 6.0, 8.0], before: (t, i) => (i.hb = 1) };
  },
  walkway: h => {
    h.start(34034, 11500, 4.95, 9);
    return { len: 6, shots: [1.0, 2.5, 4.0, 5.5], before: h.keep(4.95, 9) };
  },
  works: h => {
    const w = h.T.nextWork(4000);
    h.start(34034, (w[0] + w[1]) / 2 - 62, 1.8, 14);
    return { len: 6, shots: [1.0, 2.2, 3.2, 4.2], before: h.keep(1.2, 14) };
  },
  block: h => {
    const P = h.G.police;
    for (let s = 100; s < 9000 && !P.block.zone; s += 200) {
      h.start(34034, s, 1.8, 0);
      P.start(h.G, 'start');
      P.setLevel(4);
      P.block.build(h.G);
    }
    const z = P.block.zone;
    P.block.step = () => {};
    P.step = () => {};
    h.c.start(z.gx, z.s - 46, 11);
    return { len: 4, shots: [0.8, 1.8, 2.6, 3.4], before: h.keep(z.gx, 11) };
  },
  // чужие фары: встречный за машиной впереди кладёт её тень на дорогу; тот, кто сзади, — нашу
  against: h => {
    h.start(34034, 6050, 1.7, 0);
    h.G.cam = 1;
    const a = h.car('sedan', 11),
      b = h.car('hatch', 5);
    return {
      len: 4,
      shots: [1.0, 1.8, 2.6, 3.4],
      before: (t, i) => (i.hb = 1),
      after: t => {
        a({ s: 6050 + 15, x: 1.7, v: 0 });
        b({ s: 6050 + 62 - 12 * t, x: -1.8, v: -12, yaw: Math.PI });
      },
    };
  },
  behind: h => {
    h.start(34034, 6050, 1.7, 12);
    h.G.cam = 1;
    const a = h.car('suv', 8);
    return {
      len: 4,
      shots: [1.0, 2.0, 3.0],
      before: h.follow(12),
      after: t => a({ s: h.c.s - 16 + 2 * t, x: h.c.x - 0.6 * t, v: 12 }),
    };
  },
  // то же на шоссе под фонарями: колонна в соседних рядах
  column: h => {
    h.start(34034, 700, 1.8, 0);
    h.G.cam = 1;
    const a = h.car('sedan', 11),
      b = h.car('suv', 8),
      d = h.car('hatch', 5);
    return {
      len: 3,
      shots: [1.0, 2.0],
      before: (t, i) => (i.hb = 1),
      after: () => {
        a({ s: 716, x: 1.8, v: 0, brk: 1 });
        b({ s: 722, x: -1.8, v: 0 });
        d({ s: 744, x: 5.4, v: 0, yaw: Math.PI });
      },
    };
  },
  // просто дорога: город, лес, поле, снаружи и с капота
  town: h => {
    h.start(34034, 640, 1.8, 36, 0, 9, 20);
    return { len: 3, shots: [2.8], before: h.keep(1.8, 36) };
  },
  chase: h => {
    h.start(34034, 640, 1.8, 36, 0, 9, 20);
    h.G.cam = 2;
    return { len: 3, shots: [2.8], before: h.keep(1.8, 36) };
  },
  hood: h => {
    h.start(34034, 7700, 1.8, 36, 0, 9, 20);
    h.G.cam = 1;
    return { len: 3, shots: [2.8], before: h.keep(1.8, 36) };
  },
  wood: h => {
    h.start(28, 3320, 1.8, 30, 0, 9, 8);
    return { len: 4, shots: [3.6], before: h.keep(1.8, 30) };
  },
};
