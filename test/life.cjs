// Жизнь на дороге без картинки: node test/life.cjs stop|reverse|tap|cop|works|menu|nohelp|same|ghost
const run = require('./run.cjs'),
  fs = require('fs'),
  what = process.argv[2];
const S = {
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
  tap: () => {
    const G = __G,
      c = G.car,
      K = G.kit.cop,
      log = [];
    G.osd.say = (f =>
      function (a, b, ...r) {
        log.push(`${G.time.toFixed(1)}с ${a}`);
        return f.call(this, a, b, ...r);
      })(G.osd.say);
    c.start(-1.8, 1200, 30);
    for (const o of G.tr.cars) G.tr.hide(o);
    G.tr.density = () => 0;
    const q = G.tr.cars[0];
    G.tr.spawn(q, 1201, 1);
    G.tr.setType(q, 'sedan', 5);
    Object.assign(q, { v: 30, v0: 30, cop: 1, x: -1.8, off: 0 });
    c.start(1.0, 1200, 30);
    K.o = q;
    K.on = false;
    K.start(G);
    let touch = 0,
      back = 0;
    for (let i = 0; i < 1500 && !G.over; i++) {
      const t = i / 60;
      G.update(1 / 60, {
        steer: t < 0.8 ? -0.35 : 0,
        thr: t < 9 ? 0.3 : 0,
        brk: t > 9 && c.vS > 1 ? 0.55 : 0,
        hb: c.vS < 1 ? 1 : 0,
      });
      if (q.state === 'loose') touch++;
      else if (touch) back = 1;
    }
    const text = `толкаю патруль боком: касался ${(touch / 60).toFixed(1)} с, вернулся за руль ${back ? 'да' : 'нет'}, вмятина ${((q.body?.crush.worst || 0) * 100).toFixed(0)} см; ${log.join(' → ')}; ${G.busted ? 'задержан' : G.state}`;
    return [touch > 0 && !!back && !!G.busted, text];
  },
  cop: () => {
    // три погони: отрываюсь пять секунд, потом тормоз в пол. Патруль обязан встать сзади, а не в багажнике
    const G = __G,
      c = G.car,
      K = G.kit.cop,
      out = [];
    let good = 0;
    G.kit.track.only = 'hw';
    for (let n = 0, seed = 777; n < 3 && seed < 2000; seed += 131) {
      G.reset(seed);
      G.begin();
      c.start(-1.8, 1200, 42);
      G.tr.fill(c, true);
      K.at = 1300;
      const bot = __mkbot(0.5, 54),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let on = 0,
        ram = 0,
        gap = 0;
      for (let i = 0; i < 5400 && !G.over; i++) {
        bot(inp);
        if (K.on) on++;
        if (on > 300) Object.assign(inp, { thr: 0, brk: c.vS > 3 ? 1 : 0, hb: c.vS > 3 ? 0 : 1 });
        G.update(1 / 60, inp);
        if (K.o?.state === 'loose') ram = 1;
        if (K.o && G.busted) gap ||= c.s - K.o.s;
      }
      if (!on) continue; // бот разбился раньше, чем догнал патруль
      n++;
      if (G.busted && G.over && !ram) good++;
      out.push(
        `${G.busted ? 'задержан' : 'ушёл'} через ${(on / 60).toFixed(0)} с, до патруля ${gap.toFixed(1)} м${ram ? ', УДАРИЛ' : ''}`,
      );
    }
    return [good === 3, out.join('; ')];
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
  menu: () => {
    const G = __G;
    let resets = 0;
    const f = G.reset.bind(G);
    G.reset = (...a) => {
      resets++;
      f(...a);
    };
    let v = 0,
      n = 0;
    G.state = 'menu';
    for (let i = 0; i < 60 * 240; i++) {
      G.update(1 / 60, { steer: 0, thr: 0, brk: 0, hb: 0 });
      v += G.car.vS;
      n++;
    }
    const text = `автопилот меню 4 минуты: проехал ${(G.car.s / 1000).toFixed(1)} км, средняя ${((v / n) * 3.6).toFixed(0)} км/ч, сбросов из-за аварий ${resets}`;
    return [resets <= 2 && v / n > 20, text];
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
    // один номер трассы — один и тот же заезд, сколько бы до этого ни крутилась заставка
    const G = __G,
      c = G.car;
    const go = warm => {
      G.state = 'menu';
      for (let i = 0; i < warm; i++) G.update(1 / 60, { steer: 0, thr: 0, brk: 0, hb: 0 });
      G.runs = 0;
      G.reset(34034);
      G.begin();
      const bot = __mkbot(0.7, 50),
        inp = { steer: 0, thr: 1, brk: 0, hb: 0 };
      let i = 0;
      for (; i < 2400 && G.state === 'run'; i++) {
        bot(inp);
        G.update(1 / 60, inp);
      }
      return [
        i,
        c.p.x,
        c.p.z,
        c.rpm,
        G.score,
        c.dmg,
        ...G.tr.cars.map(o => (o.state === 'off' ? 0 : o.s + o.x)),
      ].join();
    };
    const [a, b] = [go(37), go(301)];
    return [a === b, `повтор ${a === b ? 'совпал' : 'разошёлся'}: ${(c.s / 1000).toFixed(2)} км, ${G.score | 0} очков`];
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
};
run(
  async p => {
    await p.evaluate(fs.readFileSync(__dirname + '/bot.js', 'utf8'));
    const [good, text] = await p.evaluate(`(() => { __G.reset(34034); __G.begin(); return (${S[what]})(); })()`);
    console.log(`${good ? '  да ' : ' НЕТ '} ${what}: ${text}`);
    if (!good) process.exitCode = 1;
  },
  { w: 640, h: 360, still: true },
);
