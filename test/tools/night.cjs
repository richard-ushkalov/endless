// Контрольные сцены: node test/tools/night.cjs ПАПКА [сцена,сцена|все] [кадры|лента|время]. Сами сцены — в test/scenes/night.cjs.
// Кадры — PNG без надписей в моменты, которые выбрала сцена. Лента — все кадры по 30 в секунду, из них склеивается ролик.
// Время — сколько считались все кадры сцены видеокартой и процессором; мерить, когда компьютер больше ничем не занят.
// PAGE=../путь/к/сборке — снять другую сборку, W, H и K — размер кадра и масштаб сцены, SET='код' — что поменять перед
// съёмкой: SET='kit.pipe.fin.u.uGrain.value=0'. JOBS — сколько страниц сразу, FPS=30 — та же сцена вдвое реже.
const fs = require('fs'),
  path = require('path'),
  { spawn } = require('child_process'),
  scenes = require('../scenes/night.cjs');
const [, , out, which = 'все', mode = 'кадры'] = process.argv;
if (!out) {
  console.log('есть сцены: ' + Object.keys(scenes).join(', '));
  process.exit(1);
}
const list = which === 'все' ? Object.keys(scenes) : which.split(',');
fs.mkdirSync(out, { recursive: true });
if (list.length > 1) {
  // каждой сцене — своя страница: ничего не остаётся от соседней
  const queue = [...list],
    next = () =>
      new Promise(done => {
        const n = queue.shift();
        if (!n) return done();
        const p = spawn(process.execPath, [__filename, out, n, mode], { stdio: 'inherit' });
        p.on('exit', code => {
          if (code) process.exitCode = 1;
          next().then(done);
        });
      });
  Promise.all(Array.from({ length: mode === 'время' ? 1 : +(process.env.JOBS || 3) }, next));
} else shoot(list[0]);

function shoot(name) {
  const run = require('../run.cjs'),
    W = +(process.env.W || 1440),
    H = +(process.env.H || 810),
    save = (file, url) =>
      fs.writeFileSync(path.join(out, file), Buffer.from(url.slice(url.indexOf(',') + 1), 'base64'));
  run(
    async p => {
      await p.evaluate(fs.readFileSync(path.join(__dirname, '../bot.js'), 'utf8'));
      const info = await p.evaluate(harness, [
        scenes[name].toString(),
        W,
        H,
        +(process.env.K || 1),
        process.env.SET || '',
        +(process.env.FPS || 60),
        await red(34034),
      ]);
      if (mode === 'время') return console.log(name.padEnd(8), await p.evaluate(() => __night.time()));
      if (mode === 'лента') {
        const dir = `${name}`;
        fs.mkdirSync(path.join(out, dir), { recursive: true });
        for (let i = 0; ;) {
          const f = await p.evaluate(() => __night.film(12));
          for (const u of f) save(`${dir}/${String(i++).padStart(4, '0')}.jpg`, u);
          if (f.length < 12) break;
        }
      } else for (const t of info.shots) save(`${name}-${t.toFixed(2)}.png`, await p.evaluate(t => __night.shot(t), t));
      console.log(name, await p.evaluate(() => __night.state()));
    },
    { w: W, h: H, still: true },
  );
}

/** Первый перекрёсток проспекта на этой трассе и секунда, когда ему только что включили красный */
async function red(seed) {
  const { Road } = await import('../../src/road/road.js'),
    { beat } = await import('../../src/road/signal.js'),
    road = new Road(seed);
  for (let k = 20; k < 300; k++) {
    const c = road.crossCell(k);
    if (c) for (let t = 0; t < 25; t += 0.25) if (beat(c, t) > 16 && beat(c, t) < 17) return { s: c.s, t };
  }
}

/** Живёт в странице */
function harness([src, W, H, K, set, fps, red]) {
  const G = __G,
    kit = __kit,
    c = G.car,
    T = kit.track,
    canvas = document.getElementById('c');
  document.getElementById('ui').style.display = 'none';
  __resize(W, H, K);
  kit.pipe.fin.u.uOsd.value = 0;
  // случай и часы у всех сборок одни
  let r = 1;
  Math.random = () => {
    r = (r + 0x6d2b79f5) | 0;
    let t = Math.imul(r ^ (r >>> 15), 1 | r);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const D = Date,
    now = new D(2026, 11, 26, 4, 36, 10).getTime();
  window.Date = class extends D {
    constructor(...a) {
      super(...(a.length ? a : [now]));
    }
  };
  const taken = new Set();
  const h = {
    G,
    c,
    T,
    /** Номер трассы, метр, поперёк, скорость; секунда светофоров, встречные машины, свой поток */
    start(seed, s, x, v, t = 0, side = 0, flow = 0) {
      G.runs = 0;
      G.reset(seed);
      G.begin();
      G.police.at = 1e9;
      G.ltT = 1e3;
      c.start(x, s, v);
      G.tr.side = side;
      G.tr.density = () => flow;
      for (const o of G.tr.cars) G.tr.hide(o);
      taken.clear();
      if (flow || side) G.tr.fill(c, true);
      G.t = G.tr.t = t;
      G.cut = true;
    },
    /** Держать ряд и скорость; way = −1 — едем обратно */
    keep:
      (x, v, way = 1) =>
      (t, i) => {
        const psi = Math.atan2(Math.sin(c.psi) * way, Math.cos(c.psi) * way);
        i.steer = Math.max(-1, Math.min(1, (x - c.x) * way * 0.11 - psi * 2.1 + T.curv(c.s) * way * 14));
        i.thr = c.vS < v ? 0.75 : 0.12;
        i.brk = c.vS > v + 2 ? 0.4 : 0;
      },
    /** Ехать по своему ряду, какой бы ни была дорога */
    follow: v => {
      const b = window.__mkbot(0.7, v);
      return (t, i) => b(i);
    },
    /** Машина, которую сцена ставит сама: возвращает функцию «встань так» */
    car(type, seed) {
      const q = G.tr.cars.find(o => o.state === 'off' && !taken.has(o));
      taken.add(q);
      G.tr.spawn(q, c.s + 60, 2);
      G.tr.setType(q, type, seed);
      return h.hold(q);
    },
    hold: q => o => {
      if (q.state === 'loose' && !q.unit) return; // задели — дальше её везёт физика
      const yaw = o.yaw || 0,
        back = Math.cos(yaw) < 0;
      Object.assign(q, { state: 'drive', brk: 0, bl: 0, hl: 0, haz: 0, a: 0, k: 1, off: 0, w: 0, y: 0, ...o });
      Object.assign(q, { yaw, dir: back ? -1 : 1, lane: 9, tl: 9 });
      q.view.mesh.visible = true;
    },
    patrol() {
      const P = G.police,
        u = P.units[0];
      u.send('patrol', c.s - 40, -1.8, 30, 1, 'run');
      P.step = () => {};
      u.lights = true;
      const put = h.hold(u.c);
      return o => {
        put(o);
        u.lights = true;
        u.mode = 'run';
      };
    },
    /** Середина самой глубокой лужи под колесом, идущим по x */
    puddle(x, a, b) {
      let best = a,
        m = -1;
      for (let s = a; s < b; s += 0.5) {
        let k = 0;
        for (let d = -4; d <= 4; d++) k += kit.pud(x, s + d);
        if (k > m) {
          m = k;
          best = s;
        }
      }
      return best;
    },
    red,
  };
  const s = new Function('return ' + src)()(h),
    inp = { steer: 0, thr: 0, brk: 0, hb: 0 };
  new Function('G', 'kit', 'c', 'T', set)(G, kit, c, T);
  let n = 0;
  const step = () => {
    const t = n++ / fps;
    Object.assign(inp, { steer: 0, thr: 0, brk: 0, hb: 0 });
    s.before?.(t, inp);
    G.update(1 / fps, inp);
    s.after?.(t + 1 / fps);
    __present(G, 1 / fps);
  };
  /** Экспозиция и яркости улицы до неё: по ним видно, что темно в самой сцене, а что затемнила камера */
  const light = () => {
    const P = kit.pipe,
      num = x => {
        const e = (x >> 10) & 31,
          m = x & 1023;
        return (x & 0x8000 ? -1 : 1) * (e ? 2 ** (e - 15) * (1 + m / 1024) : (2 ** -14 * m) / 1024);
      },
      read = t => {
        const b = new Uint16Array(t.width * t.height * 4);
        kit.renderer.readRenderTargetPixels(t, 0, 0, t.width, t.height, b);
        return Array.from(b, num);
      },
      ex = read(P.ex[0]),
      a = read(P.blm[3]),
      y = [];
    for (let i = 0; i < a.length; i += 4) y.push(0.2126 * a[i] + 0.7152 * a[i + 1] + 0.0722 * a[i + 2]);
    y.sort((p, q) => p - q);
    const at = k => y[Math.floor((y.length - 1) * k)].toPrecision(2);
    return `экспозиция ${ex[0].toFixed(1)}, баланс ${ex[1].toFixed(2)}/${ex[2].toFixed(2)}, сцена 5/25/50/75/95%: ${[0.05, 0.25, 0.5, 0.75, 0.95].map(at).join(' ')}`;
  };
  window.__night = {
    shot(t) {
      while (n < Math.round(t * fps)) step();
      return canvas.toDataURL('image/png');
    },
    film(k) {
      const f = [];
      while (f.length < k && n < s.len * fps) {
        step();
        if (n % (fps / 30) === 0) f.push(canvas.toDataURL('image/jpeg', 0.93));
      }
      return f;
    },
    /** Время каждого кадра: промежутки между моментами, когда видеокарта заканчивает кадры. В очереди всегда два кадра,
        как в живой игре: если ждать каждый, видеокарта сбавляет частоту. Первую секунду не считаем */
    async time() {
      const gl = kit.renderer.getContext(),
        q = [],
        cpu = [],
        gpu = [],
        ch = new MessageChannel(),
        turn = () =>
          new Promise(f => {
            ch.port1.onmessage = f;
            ch.port2.postMessage(0);
          });
      let last = 0;
      const take = async left => {
        while (q.length > left) {
          while (gl.getSyncParameter(q[0], gl.SYNC_STATUS) !== gl.SIGNALED) await turn();
          gl.deleteSync(q.shift());
          const t = performance.now();
          if (last) gpu.push(t - last);
          last = t;
        }
      };
      while (n < s.len * fps) {
        const a = performance.now();
        step();
        cpu.push(performance.now() - a);
        q.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
        gl.flush();
        await take(2);
      }
      await take(0);
      // зеркала рисуются по очереди за четыре кадра, поэтому считаем четвёрками: так виден настоящий худший темп
      const say = a => {
        const b = a
            .slice(60)
            .map((_, i, l) => (i < 3 ? 0 : (l[i] + l[i - 1] + l[i - 2] + l[i - 3]) / 4))
            .slice(3)
            .sort((x, y) => x - y),
          at = k => b[Math.min(b.length - 1, Math.floor(b.length * k))].toFixed(1);
        return `среднее ${(b.reduce((x, y) => x + y, 0) / b.length).toFixed(1)}, медиана ${at(0.5)}, p95 ${at(0.95)}, худший ${at(1)}`;
      };
      return `кадр: ${say(gpu)} мс | из них процессор: ${say(cpu)} мс`;
    },
    state: () =>
      `${G.state} s=${c.s.toFixed(1)} x=${c.x.toFixed(1)} v=${(c.vS * 3.6) | 0} кузов ${(100 - c.dmg) | 0}% кадров ${n}, ${light()}`,
  };
  return { shots: s.shots };
}
