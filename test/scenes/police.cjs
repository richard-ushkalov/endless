// Сценарии погони: задержание, толчок, отрыв, рост розыска, заслон. Выполняются внутри страницы, возвращают [прошёл ли, слова]
module.exports = {
  cop: () => {
    // три погони: минуту ухожу, потом тормоз в пол. Экипаж обязан встать рядом и задержать, а не въехать на полном ходу
    const G = __G,
      c = G.car,
      P = G.police,
      T = G.kit.track,
      out = [];
    let good = 0,
      tries = 0;
    T.only = 'hw';
    for (const seed of [777, 908, 1039, 1170, 1301]) {
      if (tries === 3) break;
      G.reset(seed);
      G.begin();
      c.start(T.laneX(1, 1200), 1200, 36);
      G.tr.fill(c, true);
      P.at = 1e9;
      const bot = __mkbot(0.6, 40),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let t = 0,
        halt = 0,
        hit = 0;
      for (let i = 0; i < 5400 && !G.over; i++) {
        if (i === 30) {
          P.start(G, 'start');
          P.units[0].send('patrol', c.s - 45, T.laneX(1, c.s), 42, 1);
        }
        bot(inp);
        if (i > 900) {
          // экипаж разбился ещё в погоне: задерживать некому, такой заезд ничего не проверяет
          if (!halt && !P.units.some(u => u.hunts)) break;
          Object.assign(inp, { steer: 0, thr: 0, brk: c.vS > 2 ? 0.8 : 0, hb: c.vS > 2 ? 0 : 1 });
          if (!G.busted) halt++;
        }
        G.update(1 / 60, inp);
        if (halt > 90) hit = Math.max(hit, G.impact.peak);
        t = i / 60;
      }
      if (!halt) {
        out.push('экипаж не доехал');
        continue;
      }
      tries++;
      if (G.busted && hit < 3.5) good++; // ткнуть в зад на скорости шага он ещё может: тормоза у меня сильнее
      out.push(
        `${G.busted ? `задержан через ${(halt / 60).toFixed(0)} с после тормоза` : G.over ? 'разбился' : 'не задержан'} (всего ${t.toFixed(0)} с, розыск ${P.level}, толкнули на ${hit.toFixed(1)} м/с)`,
      );
    }
    return [good === 3, out.join('; ')];
  },
  tap: () => {
    // толкаю патруль боком на ходу: он должен поймать машину и продолжить погоню
    const G = __G,
      c = G.car,
      P = G.police,
      T = G.kit.track;
    T.only = 'hw';
    G.reset(777);
    G.begin();
    for (const o of G.tr.cars) G.tr.hide(o);
    G.tr.density = () => 0;
    P.at = 1e9;
    c.start(T.laneX(1, 1200) + 2.7, 1200, 34);
    G.update(1 / 60, { steer: 0, thr: 0.3, brk: 0, hb: 0 });
    P.start(G, 'start');
    P.call = 1e9;
    const u = P.units[0];
    u.send('patrol', c.s, T.laneX(1, c.s), 34, 1);
    let hit = 0,
      slide = 0,
      far = 0;
    G.ev.hit = (k, w) => {
      if (w === 'car') hit = Math.max(hit, k);
    };
    for (let i = 0; i < 1200 && G.state === 'run'; i++) {
      const t = i / 60;
      G.update(1 / 60, {
        steer: t < 0.9 ? -0.4 : (T.laneX(1, c.s) - c.x) * 0.05 - c.psi,
        thr: c.vS < 34 ? 0.6 : 0,
        brk: 0,
        hb: 0,
      });
      const b = u.c.body;
      if (b) slide = Math.max(slide, Math.abs(Math.atan2(b.vy, Math.max(3, b.vx))));
      if (t > 12) far = Math.max(far, Math.abs(c.s - u.c.s));
    }
    const text = `толкаю патруль боком: удар ${hit.toFixed(2)}, занос до ${(slide * 57.3).toFixed(0)}°, вмятина ${((u.c.body?.crush.worst || 0) * 100).toFixed(0)} см, экипаж ${u.mode}, через 12 с держится в ${far.toFixed(0)} м`;
    return [hit > 0.03 && u.mode === 'run' && far < 40, text];
  },
  escape: () => {
    // пустая дорога и 260 км/ч: на первой ступени уйти можно, и после погони никого не остаётся
    const G = __G,
      c = G.car,
      P = G.police,
      T = G.kit.track;
    T.only = 'hw';
    G.reset(777);
    G.begin();
    for (const o of G.tr.cars) G.tr.hide(o);
    G.tr.density = () => 0;
    P.at = 1e9;
    c.start(T.laneX(1, 1200), 1200, 70);
    P.start(G, 'start');
    P.units[0].send('patrol', c.s - 60, T.laneX(1, c.s), 50, 1);
    const bot = __mkbot(0.7, 72),
      inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
    let t = 0,
      before = 0;
    for (let i = 0; i < 3600 && P.on && G.state === 'run'; i++) {
      bot(inp);
      before = G.score;
      G.update(1 / 60, inp);
      t = i / 60;
    }
    const bonus = G.score - before,
      kept = P.kept;
    for (let i = 0; i < 600; i++) {
      bot(inp);
      G.update(1 / 60, inp);
    }
    const left = P.units.filter(u => u.live).length;
    return [
      !P.on && bonus > 500 && kept > 0 && !left,
      `отрыв за ${t.toFixed(0)} с на ${(c.vS * 3.6).toFixed(0)} км/ч, премия ${bonus | 0}, розыска осталось ${kept.toFixed(0)}, экипажей рядом ${left}`,
    ];
  },
  heat: () => {
    // розыск растёт со временем, на четвёртой ступени прилетает борт, после отрыва он уходит
    const G = __G,
      c = G.car,
      P = G.police,
      T = G.kit.track,
      at = [];
    T.only = 'hw';
    G.reset(778);
    G.begin();
    c.start(T.laneX(1, 1200), 1200, 40);
    for (const o of G.tr.cars) G.tr.hide(o);
    G.tr.density = () => 0; // без потока: авария с попутной закончила бы проверку раньше
    P.at = 1e9;
    P.start(G, 'start');
    P.wall = 1e9; // заслоны бот не объезжает, их смотрит проверка block
    P.units[0].send('patrol', c.s - 60, T.laneX(1, c.s), 45, 1);
    const bot = __mkbot(0.7, 44),
      inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
    let level = 1,
      heli = 0,
      crew = 0;
    for (let i = 0; i < 14400 && G.state !== 'crash' && level < 5; i++) {
      bot(inp);
      c.dmg = 0; // смотрим на розыск, а не на то, доживёт ли бот
      P.hold = 0;
      P.cool = 0;
      G.update(1 / 60, inp);
      if (P.level > level) {
        level = P.level;
        at.push(`${level} — ${(i / 60).toFixed(0)} с`);
      }
      heli ||= P.heli.on ? i / 60 : 0;
      crew = Math.max(crew, P.units.filter(u => u.hunts).length);
    }
    const best = level;
    if (P.on) P.escape(G);
    for (let i = 0; i < 1200; i++) {
      bot(inp);
      c.dmg = 0;
      G.update(1 / 60, inp);
    }
    return [
      best >= 4 && heli > 0 && crew >= 3 && !P.heli.on,
      `розыск: ${at.join(', ')}; борт на ${heli.toFixed(0)}-й секунде, экипажей разом ${crew}; после отбоя борт ${P.heli.on ? 'остался' : 'ушёл'}`,
    ];
  },
  block: () => {
    // заслон: поток встаёт и не занимает проход, лента пробивает колёса только тому, кто по ней проехал
    const G = __G,
      c = G.car,
      P = G.police,
      T = G.kit.track,
      B = P.block,
      idle = { steer: 0, thr: 0, brk: 0, hb: 1 }; // тормоз на месте включил бы задний ход
    T.only = 'hw';
    const build = () => {
      G.reset(779);
      G.begin();
      c.start(T.laneX(1, 1300), 1300, 20);
      G.tr.fill(c, true);
      P.at = 1e9;
      P.start(G, 'start');
      P.heat = 100;
      P.setLevel(4);
      P.call = P.wall = 1e9;
      G.ts = 1;
      for (let i = 0; i < 40 && !B.build(G); i++) c.start(T.laneX(1, c.s + 25), c.s + 25, 20);
      for (const u of P.units) if (u.hunts) u.hide();
      for (const o of G.tr.cars) G.tr.hide(o);
      G.tr.density = () => 0;
      return B.zone;
    };
    const go = strip => {
      const Z = build();
      if (!Z) return null;
      const q = Z.strips[0],
        x0 = strip ? (q.x0 + q.x1) / 2 : T.laneX(G.tr.gate.lane, Z.first);
      c.start(x0, Z.first - 70, 26);
      let hit = 0;
      G.ev.hit = (k, w) => {
        if (w === 'car') hit = Math.max(hit, k);
      };
      const end = strip ? q.s + 25 : Z.s + 8;
      for (let i = 0; i < 900 && c.s < end && G.state === 'run'; i++) {
        const x = strip || c.s < q.s + 6 ? x0 : Z.gx,
          v = 14;
        P.cool = P.hold = 0;
        G.update(1 / 60, {
          steer: Math.max(-0.7, Math.min(0.7, (x - c.x) * 0.16 - c.psi * 1.6)),
          thr: c.vS < v ? 0.6 : 0,
          brk: c.vS > v + 2 ? 0.7 : 0,
          hb: 0,
        });
      }
      return { flat: c.wheels.filter(w => w.hole).length, hit, past: c.s >= end };
    };
    // игрок ждёт вдалеке, шесть машин подъезжают к заслону сами
    const queue = () => {
      const Z = build();
      if (!Z) return null;
      const way = G.tr.gate.lane,
        set = [-160, -150, -170, -140, -190, -200].map((d, i) => {
          const o = G.tr.cars[i];
          G.tr.spawn(o, Z.first + d, i % 4);
          return o;
        });
      c.start(T.laneX(1, Z.first - 330), Z.first - 330, 0);
      for (let i = 0; i < 60 * 18; i++) {
        P.cool = P.hold = 0;
        P.frontal = 9;
        G.update(1 / 60, idle);
      }
      return {
        stood: set.filter(o => o.state === 'drive' && Math.abs(o.v) < 1.5 && o.s < Z.first).length,
        plug: set.filter(o => o.lane === way && o.s > Z.first - 60).length,
      };
    };
    const a = go(false),
      b = go(true),
      w = queue();
    if (!a || !b || !w) return [false, 'заслон не поставили'];
    return [
      a.past && !a.flat && a.hit < 0.1 && b.flat >= 2 && w.stood >= 5 && !w.plug,
      `в проход: ${a.past ? 'проехал' : 'застрял'}, пробито ${a.flat}, удар ${a.hit.toFixed(2)}; ` +
        `по ленте: пробито ${b.flat} колеса; поток: стоят ${w.stood} из 6, в проходе ${w.plug}`,
    ];
  },
};
