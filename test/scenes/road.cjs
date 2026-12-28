// Сценарии дороги: поток, ремонт, задний ход, повтор заезда. Каждый выполняется внутри страницы и возвращает [прошёл ли, слова]
module.exports = {
  stop: () => {
    const G = __G,
      c = G.car;
    let hits = 0,
      max = 0;
    G.ev.hit = k => {
      hits++;
      max = Math.max(max, k);
    };
    c.start(-1.8, 900, 30);
    G.tr.fill(c, true);
    for (let i = 0; i < 300; i++) G.update(1 / 60, { steer: 0, thr: 0, brk: c.vS > 1 ? 0.7 : 0, hb: c.vS > 1 ? 0 : 1 });
    const seen = new Set(),
      pass = new Set();
    let stuck = 0;
    for (let i = 0; i < 3600 && G.state === 'run'; i++) {
      G.update(1 / 60, { steer: 0, thr: 0, brk: 0, hb: 1 });
      for (const o of G.tr.cars) {
        if (o.state === 'off') continue;
        const d = o.s - c.s,
          k = o.id ?? o.i;
        if (d < -10 && d > -120 && Math.abs(o.x - c.x) < 2) seen.add(k);
        if (d > 8 && seen.has(k)) pass.add(k);
      }
    }
    for (const o of G.tr.cars) if (o.state === 'drive' && o.s < c.s && o.s > c.s - 80 && o.v < 1) stuck++;
    const text = `стою минуту в ряду: подъехали сзади ${seen.size}, объехали ${pass.size}, стоят за мной ${stuck}; ударов ${hits}, сильнейший ${max.toFixed(2)}, кузов ${(100 - c.dmg) | 0}%, состояние ${G.state}`;
    return [G.state === 'run' && hits <= 1 && pass.size > 0, text];
  },
  reverse: () => {
    const G = __G,
      c = G.car;
    let hits = 0;
    G.ev.hit = () => hits++;
    c.start(-1.8, 900, 20);
    G.tr.fill(c, true);
    let min = 0;
    for (let i = 0; i < 900 && G.state === 'run'; i++) {
      G.update(1 / 60, { steer: 0, thr: 0, brk: 1, hb: 0 });
      min = Math.min(min, c.vS);
    }
    const text = `пячусь 15 с навстречу потоку: до ${(min * 3.6).toFixed(0)} км/ч, ударов ${hits}, кузов ${(100 - c.dmg) | 0}%, состояние ${G.state}, s=${c.s | 0}`;
    return [min * 3.6 < -25, text];
  },
  works: () => {
    const G = __G,
      c = G.car,
      T = G.kit.track;
    let hits = 0,
      passed = 0,
      out = [];
    G.ev.hit = () => hits++;
    let s = 0;
    for (let n = 0; n < 3; n++) {
      const z = T.nextWork(s + 10);
      if (!z) break;
      G.reset(34034);
      G.begin();
      c.start(z[2] === 3 ? 5.4 : -5.4, z[0] - 420, 34);
      G.tr.fill(c, true);
      hits = 0;
      const bot = __mkbot(0.35, 34),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let i = 0;
      for (; i < 3000 && c.s < z[1] + 60 && G.state === 'run'; i++) {
        bot(inp);
        G.update(1 / 60, inp);
      }
      out.push(
        `зона ${z[0] | 0}: ${c.s > z[1] ? 'проехал' : 'застрял на ' + (c.s | 0)}, ударов ${hits}, сбито конусов ${G.kit.works.list.filter(q => q.g).length}`,
      );
      if (c.s > z[1]) passed++;
      s = z[1] + 200;
    }
    {
      const z = T.nextWork(10);
      G.reset(34034);
      G.begin();
      const x = z[2] === 3 ? 5.4 : -5.4;
      c.start(x, z[0] - 60, 30);
      for (const o of G.tr.cars) G.tr.hide(o);
      for (let i = 0; i < 260; i++) G.update(1 / 60, { steer: 0, thr: 0.3, brk: 0, hb: 0 });
      out.push(
        `напролом по закрытой полосе: сбито ${G.kit.works.list.filter(q => q.g).length}, кузов ${(100 - c.dmg) | 0}%, состояние ${G.state}`,
      );
    }
    // третью зону бот иногда не проезжает: стартует в закрытой полосе и не может вклиниться
    return [passed >= 2 && G.state === 'run' && c.dmg < 20, out.join('\n')];
  },
  lot: () => {
    // стоянка: минуту никто не трогает, потом сесть в машину, выехать на шоссе и ехать дальше
    const G = __G,
      c = G.car,
      out = [],
      idle = { steer: 0, thr: 0, brk: 0, hb: 0 };
    let hits = 0,
      worst = 0;
    G.on('hit', k => {
      hits++;
      worst = Math.max(worst, k);
    });
    G.reset(34034, true);
    G.state = 'menu';
    const x0 = c.x,
      s0 = c.s;
    for (let i = 0; i < 3600; i++) G.update(1 / 60, idle);
    const slid = Math.hypot(c.x - x0, c.s - s0),
      quiet = slid < 0.03 && !c.engine && !c.dmg && !G.time && !hits;
    out.push(`минута у машины: сдвинулась на ${(slid * 100).toFixed(1)} см, ударов ${hits}`);
    G.start.go(G);
    let t = 0;
    for (; t < 12 && G.state !== 'run'; t += 1 / 60) G.update(1 / 60, idle);
    out.push(`за рулём через ${t.toFixed(1)} с, мотор ${c.engine ? 'работает' : 'молчит'}, ${c.rpm | 0} об/мин`);
    const ready = G.state === 'run' && c.engine && Math.abs(c.x - x0) < 0.1,
      go = __leave(),
      bot = __mkbot(0.5, 40),
      inp = { ...idle, thr: 1 };
    let on = 0;
    for (let i = 0; i < 60 * 45 && G.state === 'run'; i++) {
      if (go(inp)) on = i / 60;
      else bot(inp);
      G.update(1 / 60, inp);
    }
    out.push(
      `на шоссе через ${on.toFixed(1)} с, за 45 с проехал ${c.s | 0} м, ударов ${hits}, сильнейший ${worst.toFixed(2)}, кузов ${(100 - c.dmg) | 0}%, состояние ${G.state}`,
    );
    return [quiet && ready && G.state === 'run' && c.s > 500 && c.dmg < 12, out.join('\n')];
  },
  nohelp: () => {
    const G = __G,
      c = G.car,
      avg = [],
      out = [];
    for (const help of [1, 0]) {
      const D = [];
      for (let k = 0; k < 6; k++) {
        G.reset(1000 + k * 77);
        G.begin();
        c.driver.help = help;
        const bot = __mkbot(0.6, 47, !help),
          inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
        let i = 0;
        for (; i < 60 * 80 && G.state === 'run'; i++) {
          bot(inp);
          G.update(1 / 60, inp);
        }
        D.push(c.s / 1000);
      }
      avg.push(D.reduce((a, b) => a + b) / D.length);
      out.push(
        `${help ? 'с помощью' : 'без помощи'}: ${D.map(x => x.toFixed(1)).join(' ')} км, в среднем ${avg.at(-1).toFixed(2)}`,
      );
    }
    c.driver.help = 1;
    return [avg.every(x => x > 1), out.join('\n')];
  },
  same: () => {
    // один номер трассы — один и тот же заезд: сколько бы игрок ни стоял у машины и сел он сам или пропустил посадку
    const G = __G,
      c = G.car,
      idle = { steer: 0, thr: 0, brk: 0, hb: 0 };
    const go = (warm, skip, half) => {
      const step = inp => {
        // та же секунда другими кадрами: 60 или 120 в секунду, с картинкой и без
        if (!half) return G.update(1 / 60, inp);
        G.update(1 / 120, inp);
        G.update(1 / 120, inp);
        if (!(++n % 25)) __present(G, 1 / 60);
      };
      let n = 0;
      G.reset(34034, true);
      G.state = 'menu';
      for (let i = 0; i < warm; i++) G.update(1 / 60, idle);
      G.runs = 0;
      G.start.go(G);
      for (let i = 0; i < 30; i++) G.update(1 / 60, idle);
      if (skip) G.start.skip(G);
      for (let i = 0; i < 900 && G.state !== 'run'; i++) G.update(1 / 60, idle);
      const out = __leave(),
        bot = __mkbot(0.7, 50),
        inp = { ...idle, thr: 1 };
      let i = 0,
        last = '';
      for (; i < 3000 && G.state === 'run'; i++) {
        if (!out(inp)) bot(inp);
        step(inp);
        // после удара время замедляется с ближайшего кадра, а кадры здесь разной длины: сверяем последний миг до него
        if (G.state === 'run')
          last = [
            i,
            c.p.x,
            c.p.z,
            c.rpm,
            G.score,
            c.dmg,
            ...G.tr.cars.map(o => (o.state === 'off' ? 0 : o.s + o.x)),
          ].join();
      }
      return last;
    };
    const [a, b, d] = [go(37), go(301, true), go(120, true, true)],
      ok = a === b && a === d;
    return [
      ok,
      `повтор ${ok ? 'совпал' : `разошёлся: ${a === b ? '' : 'посадка и её пропуск '}${a === d ? '' : '60 и 120 кадров'}`}: ${(c.s / 1000).toFixed(2)} км, ${G.score | 0} очков`,
    ];
  },
  ghost: () => {
    const G = __G,
      c = G.car;
    localStorage.clear();
    G.store.best = null;
    G.reset(777);
    G.begin();
    for (const o of G.tr.cars) G.tr.hide(o);
    G.tr.density = () => 0;
    // стоящий фургон в своём ряду: удар в угол почти на полном ходу
    const van = G.tr.cars[0];
    G.tr.spawn(van, 1010, 2);
    G.tr.setType(van, 'van', 3);
    Object.assign(van, { v: 0, v0: 0.1, x: 2.6, off: 0.8 });
    c.start(1.8, 900, 46);
    G.score = 5000;
    for (let i = 0; i < 2400 && !G.over; i++) G.update(1 / 60, { steer: 0, thr: 1, brk: 0, hb: 0 });
    const d0 = c.crush.worst,
      open = G.fit.open,
      hide = G.fit.hide,
      b = G.store.best;
    G.reset(777);
    const g = G.tr.ghost;
    for (let i = 0; i < 4; i++) {
      G.begin();
      c.start(-1.8, b.dist - 30, 20);
      G.update(1 / 60, { steer: 0, thr: 0, brk: 0, hb: 0 });
      __present(G, 1 / 60);
    }
    const text = `рекордная машина: была вмятина ${(d0 * 100).toFixed(0)} см, открыто ${open}, оторвано ${hide.toString(2)}; восстановлена: ${(g.body.crush.worst * 100).toFixed(0)} см, открыто ${g.fit.open}, оторвано ${g.fit.hide.toString(2)}; стоит на ${(g.s - b.dist).toFixed(1)} м от финиша; запись ${(JSON.stringify(b).length / 1024).toFixed(1)} КБ`;
    const ARMS = 1 << 16; // у пустой машины рекорда рук водителя нет
    const same = Math.abs(g.body.crush.worst - d0) < 0.01 && g.fit.open === open && g.fit.hide === (hide | ARMS);
    return [same && d0 > 0.1, text];
  },
  field: () => {
    // съехал с просёлка в рожь: стены нет, а за рожью нашлась другая дорога, и мир при этом не дёрнулся
    const G = __G,
      T = __kit.track,
      c = G.car,
      out = [];
    let ok = true;
    const go = (psi, v, half, back) => {
      G.reset(777);
      G.begin();
      G.police.at = 1e9;
      const side = Math.sign(psi),
        log = [];
      let at = 0;
      while (T.on(at).type !== 'field') at = T.on(at).s1 + 1;
      at += 307;
      c.start(side, at, v);
      c.reset(side, at, psi, v);
      let gap = 0,
        rise = 0,
        spin = 0,
        slow = 99,
        kind = '',
        end = '';
      for (let i = 0; i < 60 * 12 && G.state === 'run'; i++) {
        const F = T.from,
          home = F && c.x > T.val('BL', c.s) && c.x < T.val('BR', c.s),
          a = T.spot(c.x, c.s, {}),
          [y, h, n] = [c.p.y, T.val('H', c.s) + c.psi, G.turned];
        if (home) kind = T.on(c.s).type;
        // на новой дороге — вдоль неё; back — ещё в поле разворачиваемся обратно
        const steer = home
            ? Math.max(-1, Math.min(1, ((T.laneX(2, c.s) - c.x) * 0.12 - c.psi) * 2.2))
            : back && F
              ? 1
              : 0,
          inp = { steer, thr: home ? 0.2 : 0.6, brk: 0, hb: 0 };
        if (half) {
          G.update(1 / 120, inp);
          G.update(1 / 120, inp);
        } else G.update(1 / 60, inp);
        slow = Math.min(slow, Math.hypot(c.v.x, c.v.z));
        // после удара время замедляется, а кадры здесь разной длины: сверяем последний миг до него
        if (G.state === 'run') end = [T.way, c.x, c.s, G.past, G.score].join();
        if (G.turned === n) continue;
        const b = T.spot(c.x, c.s, {});
        gap = Math.max(gap, Math.abs(Math.hypot(b.x - a.x, b.z - a.z) - Math.hypot(c.v.x, c.v.z) / 60));
        rise = Math.max(rise, Math.abs(c.p.y - y));
        spin = Math.max(
          spin,
          Math.abs(Math.atan2(Math.sin(T.val('H', c.s) + c.psi - h), Math.cos(T.val('H', c.s) + c.psi - h))),
        );
        log.push(T.on(c.s).type);
      }
      return { gap, rise, spin, slow, kind, log, end };
    };
    for (const [psi, v, back] of [
      [0.35, 18],
      [-0.5, 26],
      [0.8, 16, true],
    ]) {
      const a = go(psi, v, false, back),
        b = go(psi, v, true, back),
        good =
          a.end === b.end &&
          a.log.length &&
          a.gap < 0.12 &&
          a.rise < 0.12 &&
          a.spin < 0.06 &&
          (back || a.slow > 6) &&
          (back || (a.kind && a.kind !== 'field'));
      ok &&= good;
      out.push(
        `${psi > 0 ? 'направо' : 'налево'}${back ? ' и кругом' : ''}: ${a.log.join(' → ') || 'дорога не нашлась'}${a.kind ? `, выехал на ${a.kind}` : ''}, сдвиг ${(a.gap * 1000).toFixed(0)} мм, высота ${(a.rise * 1000).toFixed(0)} мм, поворот ${((a.spin * 180) / Math.PI).toFixed(1)}°, не медленнее ${(a.slow * 3.6).toFixed(0)} км/ч, повтор ${a.end === b.end ? 'совпал' : 'разошёлся'}`,
      );
    }
    return [ok, out.join('; ')];
  },
  fork: () => {
    // обе дороги развилки: переезд на съезд не должен ничего сдвинуть, назад — тоже, а повтор обязан совпасть
    const G = __G,
      c = G.car,
      T = G.kit.track,
      V = c.p.constructor,
      out = [];
    let ok = true;
    const go = (way, vmax = 45) => {
      G.runs = 0;
      G.reset(34034);
      G.begin();
      G.police.at = 1e9;
      const F = T.forkNear(2000, 2000).nose;
      c.start(5.4, F - 560, 30);
      G.tr.fill(c, true);
      const bot = __mkbot(0.7, vmax, false, way),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let i = 0;
      for (; i < 60 * 45 && G.state === 'run' && c.s < F + 520; i++) {
        bot(inp);
        G.update(1 / 60, inp);
      }
      return [
        T.way,
        T.on(c.s).type,
        i,
        c.p.x,
        c.p.z,
        G.score,
        c.dmg,
        ...G.tr.cars.map(o => (o.state === 'off' ? 0 : o.s + o.x)),
      ];
    };
    for (const way of ['1', '0']) {
      const a = go(way),
        b = go(way),
        same = a.join() === b.join();
      out.push(
        `${way === '1' ? 'направо' : 'прямо'}: дорога «${a[0]}», ${a[1]}, кузов ${(100 - a[6]) | 0}%, повтор ${same ? 'совпал' : 'разошёлся'}`,
      );
      ok &&= same && a[0] === way && G.state === 'run';
    }
    // за двадцать метров до «носа» дороги меняются местами: всё, что видно вокруг, обязано остаться на месте
    G.reset(34034);
    G.begin();
    G.police.at = 1e9;
    const F = T.forkNear(2000, 2000).nose,
      M = G.mods.find(m => m.turn),
      R = G.kit.side.T,
      idle = { steer: 0, thr: 0.3, brk: 0, hb: 0 },
      late = M.after;
    c.start(5.4, F - 520, 30);
    G.tr.fill(c, true);
    for (let i = 0; i < 60 * 6; i++) {
      // обмен придержан: едем по съезду, а считаем ещё от главной дороги
      G.update(1 / 60, { ...idle, thr: 0 });
      M.draw(G);
      if (i === 60) M.after = () => {};
    }
    c.start(12.6, F - 22, 20);
    M.after = late;
    const frame = () => {
        T.update(c.s);
        R.update(c.s, T, c.s);
      },
      at = (road, x, y, d) => road.place(x, y, d, new V()),
      cars = () =>
        G.tr.cars.filter(o => o.state !== 'off' && Math.abs(o.s - c.s) < 500).map(o => [o, at(T, o.x, o.y, o.s - c.s)]);
    frame();
    const near = [],
      side = [];
    for (let d = -90; d < 20; d += 11) for (const x of [-5, 9.9, 14.4, 18.8]) near.push([x, d]);
    for (let d = 24; d < 400; d += 11) for (const x of [0, 4, 8]) side.push([x, d]);
    const a = near.map(([x, d]) => at(T, x, 1, d)),
      b = side.map(([x, d]) => at(R, x, 1, d)),
      o = cars(),
      s0 = c.s,
      x0 = c.x;
    M.turn(G, F, -1);
    frame();
    const p = near.map(([x, d]) => at(T, x - 10.8, 1, d)),
      q = side.map(([x, d]) => at(T, x, 1, d)),
      // начало отсчёта картинки едет вместе с осью дороги: сравниваем места относительно своей машины
      far = (u, v) => Math.hypot(u.x - x0 - (v.x - c.x), u.y - v.y, u.z - v.z),
      worst = (u, v) => Math.max(...u.map((e, i) => far(e, v[i]))),
      gap = worst(a, p),
      gap2 = worst(b, q),
      left = o.filter(([e]) => e.state !== 'off'),
      jump = Math.max(...left.map(([e, u]) => far(u, at(T, e.x, e.y, e.s - c.s))));
    out.push(
      `обмен дорог: общий асфальт сдвинулся на ${(gap * 1000).toFixed(1)} мм, съезд за «носом» на ${(gap2 * 1000).toFixed(1)} мм, машина на ${((c.x + 10.8 - x0) * 1000).toFixed(1)} мм; из ${o.length} машин на виду осталось ${left.length}, сдвиг не больше ${(jump * 100).toFixed(1)} см`,
    );
    ok &&= gap < 0.004 && gap2 < 0.03 && Math.abs(c.x + 10.8 - x0) < 1e-6 && c.s === s0;
    ok &&= o.length > 6 && left.length === o.length && jump < 0.05;
    // передумал: через клин обратно на главную
    const way = T.way;
    c.start(-3.4, F - 60, 20);
    G.update(1 / 60, idle);
    out.push(`через клин обратно: было «${way}», стало «${T.way}», ${T.on(F + 5).type}, x = ${c.x.toFixed(1)}`);
    ok &&= way === '1' && T.way === '' && T.on(F + 5).type === 'fork' && c.x > 7;
    return [ok, out.join('\n')];
  },
  rival: () => {
    // соперник из таблицы: выезжает за 3–5 тысяч очков до рекорда, догоняет, едет рядом и не бьётся сам, а когда рекорд
    // взят — уходит. Один номер трассы — один и тот же соперник
    const G = __G,
      R = G.rival,
      c = G.tr.duel,
      out = [];
    let good = 0;
    const go = seed => {
      G.reset(seed);
      G.begin();
      G.police.at = 1e9;
      G.score = 1200;
      const bot = __mkbot(0.8, 44),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 },
        r = { left: 0, near: 0, by: 0, wreck: 0, end: '', mark: 0 };
      for (let i = 0; i < 60 * 60 && G.state === 'run'; i++) {
        bot(inp);
        G.update(1 / 60, inp);
        const race = R.mode === 'race';
        // очки держим под рекордом, пока он не проедет рядом 25 секунд
        if (R.k === 11 && G.score > 4600 && !(race && R.t > 25)) G.score = 4600;
        if (!r.left && R.mode !== 'off') r.left = R.who.score - G.score;
        if (race && Math.abs(R.gap) < 35) {
          if (!r.near) r.near = R.t;
          r.by++;
        }
        if (R.mode === 'dead' && !r.end && R.k === 11) r.wreck++;
        if (R.k < 11 && !r.end) r.end = R.mode;
        if (i === 1800) r.mark = Math.round(1e6 * (c.s + c.x));
      }
      return r;
    };
    for (const seed of [34034, 777, 3]) {
      const r = go(seed);
      if (r.left > 0 && r.left <= 5000 && r.near && r.near < 25 && !r.wreck) good++;
      out.push(
        `${seed}: выехал за ${Math.round(r.left)} до рекорда, догнал за ${r.near.toFixed(0)} с, рядом ${(r.by / 60).toFixed(0)} с, ${r.wreck ? 'разбился сам' : 'цел'}${r.end ? ', потом ' + r.end : ''}`,
      );
      if (seed === 3) {
        const same = go(seed).mark === r.mark;
        out.push(same ? 'второй раз так же' : 'второй раз иначе');
        if (same) good++;
      }
    }
    return [good === 4, out.join('; ')];
  },
};
