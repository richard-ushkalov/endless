// Сценарии своих дорог: по готовым кускам можно проехать, а мастерская и полёт возвращают в ту же секунду заезда
module.exports = {
  knot: () => {
    // бот едет по петле, спирали, восьмёрке, двум ярусам и кругу: под собой и над собой проезжает целым, повтор совпадает
    const G = __G,
      c = G.car,
      T = G.kit.track,
      shop = __ed.shopping,
      out = [];
    let ok = true;
    const roads = ['loop', 'helix', 'eight', 'tier', 'ring'].map(name => {
      shop.roads[0] = { P: [], closed: false, look: 'white', dry: false, then: 'hw' };
      shop.at = 0;
      if (name === 'ring') Object.assign(shop.road, { P: shop.roads[1].P, closed: true });
      else shop.add(name);
      return [name, JSON.parse(JSON.stringify(shop.road))];
    });
    const go = ([, { P, closed }], half) => {
      T.only = { list: { P, closed }, shape: 'knot', mood: 'knot', base: 8, then: 'hw' };
      G.runs = 0;
      G.reset(34034);
      G.begin();
      G.police.at = 1e9;
      const from = c.s,
        q = T.sections[0],
        len = q.fig.len,
        bot = __mkbot(0.4, 34),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let hop = 0,
        low = 99,
        side = 0,
        y = c.p.y,
        i = 0;
      for (; i < 60 * 150 && G.state === 'run' && c.s < from + len + 60; i++) {
        bot(inp);
        if (half) {
          G.update(1 / 120, inp);
          G.update(1 / 120, inp);
        } else G.update(1 / 60, inp);
        hop = Math.max(hop, Math.abs(c.p.y - y)); // земля ушла из-под колёс или подставила ступеньку
        y = c.p.y;
        side = Math.max(side, Math.abs(c.x));
        low = Math.min(low, T.sections[0].fig.roof[Math.min(len, Math.max(0, Math.round(c.s - q.s0)))]);
      }
      return {
        hop,
        low,
        side,
        i,
        done: c.s >= from + len + 60,
        dmg: c.dmg,
        end: [G.state, c.p.x, c.p.z, c.s, G.score].join(),
      };
    };
    for (const r of roads) {
      const a = go(r),
        b = go(r, true),
        good = a.done && a.dmg < 25 && a.hop < 0.12 && a.low > 5.5 && a.end === b.end;
      ok &&= good;
      out.push(
        `${r[0]}: ${a.done ? `проехал за ${(a.i / 60).toFixed(0)} с` : `не доехал, s=${c.s | 0}, ${G.state}`}, кузов ${(100 - a.dmg) | 0}%, до плиты ${a.low < 99 ? `${a.low.toFixed(1)} м` : 'неба'}, рывок вверх за кадр ${(a.hop * 100).toFixed(1)} см, повтор ${a.end === b.end ? 'совпал' : 'разошёлся'}`,
      );
    }
    return [ok, out.join('\n')];
  },
  shop: () => {
    // заезд, прерванный полётом и мастерской, обязан закончиться там же, где непрерванный
    const G = __G,
      c = G.car,
      ed = __ed,
      idle = { steer: 0, thr: 0.35, brk: 0, hb: 0 },
      look = n => {
        for (let i = 0; i < n; i++) {
          ed.step(1 / 60);
          __present(G, 1 / 60);
        }
      },
      sum = () =>
        [
          G.state,
          c.p.x,
          c.p.z,
          c.rpm,
          G.score,
          c.dmg,
          ...G.tr.cars.map(o => (o.state === 'off' ? 0 : o.s + o.x)),
        ].join(),
      go = stop => {
        G.runs = 0;
        G.reset(34034);
        G.begin();
        c.start(-1.8, 900, 24);
        G.tr.fill(c, true);
        for (let i = 0; i < 240; i++) {
          if (i === 120) {
            const was = sum();
            stop();
            if (sum() !== was) return 'сдвинулся сразу';
            G.ease = 1; // после паузы время разгоняется плавно, а здесь нужны те же кадры
          }
          G.update(1 / 60, idle);
        }
        return sum();
      };
    const plain = go(() => {}),
      flown = go(() => {
        ed.look();
        ed.fly.stand(G.kit.track, c.s + 60, 4, 12, 0.4, -0.2);
        look(3);
        ed.key('KeyG');
      }),
      drawn = go(() => {
        ed.shop();
        look(3);
        ed.shopping.turn(1);
        look(2);
        ed.key('Tab');
      });
    // проехал по своей дороге и вернулся: место, скорость, счёт и вмятины прежние
    G.reset(34034);
    G.begin();
    c.start(-1.8, 900, 24);
    G.score = 4321;
    c.dmg = 11;
    ed.shop();
    ed.shopping.turn(0);
    ed.shopping.drive();
    const own = G.own;
    for (let i = 0; i < 120; i++) G.update(1 / 60, { ...idle, thr: 1 });
    const far = c.s;
    ed.shop();
    ed.home();
    const back =
        Math.abs(c.s - 900) < 0.01 && Math.abs(c.vS - 24) < 0.5 && (G.score | 0) === 4321 && c.dmg === 11 && !G.own,
      ok = plain === flown && plain === drawn && own && far > 4000 && back;
    return [
      ok,
      `после полёта заезд ${plain === flown ? 'тот же' : 'другой: ' + flown.slice(0, 60)}, после плана ${plain === drawn ? 'тот же' : 'другой: ' + drawn.slice(0, 60)}; со своей дороги (метр ${far | 0}) вернулся на метр ${c.s.toFixed(1)}, ${(c.vS * 3.6).toFixed(0)} км/ч, очков ${G.score | 0}, урон ${c.dmg}, состояние ${G.state}`,
    ];
  },
};
