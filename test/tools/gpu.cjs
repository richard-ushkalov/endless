// Честная скорость видеокарты: пачка кадров подряд, ждём только последний — частоты не падают, как при ожидании
// каждого. Включённое и выключенное меряем вперемежку и берём быструю треть пачек: чужие программы на том же
// компьютере только замедляют, и медиана от них плывёт. node test/tools/gpu.cjs [масштаб] [что,выключать]
// SEED=777 — номер трассы, AT=9900 — на каком её метре мерить, CAM=1 — какой камерой, HEAT=5 — с погоней такого уровня,
// LEVEL=low — на каком уровне качества, W и H — размер кадра, LOT=2 — на стоянке через столько секунд после начала,
// N=6 — сколько пар пачек на каждую строку: меньше — быстрее, но грубее
const run = require('../run.cjs'),
  K = +(process.argv[2] || 1),
  SEED = +(process.env.SEED || 34034),
  AT = +(process.env.AT || 600),
  CAM = +(process.env.CAM || 0),
  HEAT = +(process.env.HEAT || 0),
  LEVEL = process.env.LEVEL || '',
  LOT = +(process.env.LOT || 0),
  W = +(process.env.W || 1440),
  H = +(process.env.H || 810),
  N = +(process.env.N || 12),
  LIST = process.argv[3]
    ? process.argv[3].split(',').filter(Boolean)
    : (
        'street,refl,cabin,trim,arms,glass,water,mirror,side,halo,vel,gather,inner,smear,gloss,bloom,meter,opt,fsr,' +
        'shade,flow,wood,leaves,drops'
      ) // тени фар, вода на дороге, лес, листья, дождь с каплями и брызгами
        .split(',');
run(async p => {
  const r = await p.evaluate(
    async ([K, LIST, AT, CAM, HEAT, LEVEL, W, H, LOT, N, SEED]) => {
      window.__manual = true;
      if (LEVEL) {
        __set.set('gfx.quality', LEVEL);
        await new Promise(f => setTimeout(f, 2500)); // шейдеры собираются в фоне
      }
      __resize(W, H, K);
      const G = __G,
        kit = __kit,
        P = kit.pipe,
        C = kit.cockpit,
        gl = kit.renderer.getContext(),
        off = new Set(),
        out = [];
      const c = G.car;
      G.cam = CAM;
      if (LOT) {
        G.reset(SEED, true);
        G.state = 'menu';
        G.start.go(G);
      } else {
        G.reset(SEED);
        G.begin();
        c.start(kit.track.laneX(2, AT), AT, 36 * kit.track.at(AT, 'PACE'));
        G.tr.fill(c, true);
      }
      if (HEAT) {
        G.police.start(G, 'start');
        G.police.heat = [0, 0, 22, 55, 100, 165][HEAT];
        G.police.setLevel(HEAT);
        c.god = true;
      }
      G.cut = true;
      for (let i = 0; i < (HEAT ? 600 : LOT ? LOT * 60 : 60); i++) {
        if (i > 60 && i < 540) {
          G.update(1 / 60, { steer: 0, thr: c.vS < 36 ? 0.7 : 0, brk: 0, hb: 0 });
          continue;
        }
        G.update(1 / 60, { steer: 0, thr: LOT ? 0 : 0.5, brk: 0, hb: 0 });
        __present(G, 1 / 60);
      }
      const M = P.motion || {}; // в прежних сборках части проходов нет
      const names = new Map([
        [P.halo, 'halo'],
        [M.vel, 'vel'],
        [M.row, 'vel'],
        [M.near, 'vel'],
        [M.gather || P.blur, 'gather'],
        [P.inner?.pass, 'inner'],
        [P.smear, 'smear'],
        [P.down, 'bloom'],
        [P.up, 'bloom'],
        [P.gloss?.far, 'gloss'],
        [P.gloss?.thin, 'gloss'],
        [P.gloss?.sum, 'gloss'],
        [P.meter, 'meter'],
        [P.expo, 'meter'],
        [P.opt, 'opt'],
      ]);
      // новое в мире: гасим расчёт или слой, а не меняем сам кадр
      const lazy = (o, f, n) => {
        const was = o?.[f]?.bind(o);
        if (was) o[f] = (...a) => off.has(n) || was(...a);
      };
      lazy(kit.shade, 'draw', 'shade');
      lazy(kit.tarmac?.flow, 'step', 'flow');
      lazy(kit.lot?.flow, 'step', 'flow');
      // слоями деревьев распоряжаются зеркала, поэтому лес гасим счётчиком копий
      const trees = Object.values(kit.world.woods.sets)
        .flat()
        .map(l => [l.m.geometry, l.m.geometry.instanceCount]);
      const layers = [
        [kit.litter?.m, 'leaves'],
        ...['rain', 'skin', 'beads', 'splash'].map(n => [kit[n]?.mesh, 'drops']),
      ]
        .filter(([m]) => m)
        .map(([m, n]) => [m, n, m.layers.mask]);
      lazy(kit.panes ?? C.water, 'draw', 'water'); // вода на стёклах
      const pass = P.pass.bind(P),
        view = P.view.bind(P),
        draw = kit.renderer.render.bind(kit.renderer);
      P.pass = (a, t, z) => {
        if (!off.has(names.get(a))) pass(a, t, z);
      };
      P.view = (cm, t, m, ch) => {
        const n = t === P.mir ? 'mirror' : t === P.refl ? 'refl' : t === P.out ? 'street' : 'side';
        if (!off.has(n)) view(cm, t, m, ch);
      };
      kit.renderer.render = (s, cm) => {
        if (s === P.cabScene) {
          if (off.has('cabin')) return;
          C.inner.visible = !off.has('trim');
          C.arms?.forEach(a => (a.visible = !off.has('arms')));
          C.glass.forEach(g => (g.visible = !off.has('glass')));
        }
        draw(s, cm);
      };
      const px = new Uint8Array(4),
        sync = () => {
          gl.bindFramebuffer(gl.FRAMEBUFFER, null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        };
      const time = l => {
        off.clear();
        l.forEach(x => off.add(x));
        for (const [m, n, mask] of layers) m.layers.mask = off.has(n) ? 0 : mask;
        for (const [g, n] of trees) g.instanceCount = off.has('wood') ? 0 : n;
        P.fsr = !off.has('fsr');
        __present(G, 1e-6);
        sync();
        const t = performance.now();
        for (let i = 0; i < 5; i++) __present(G, 1e-6);
        sync();
        return (performance.now() - t) / 5;
      };
      for (let i = 0; i < 8; i++) time([]);
      const low = a => {
          a = a.sort((x, y) => x - y).slice(0, Math.ceil(a.length / 3));
          return a.reduce((x, y) => x + y) / a.length;
        },
        all = [];
      for (const x of LIST) {
        const a = [],
          b = [];
        for (let i = 0; i < N; i++) {
          a.push(time([]));
          b.push(time([x]));
        }
        all.push(...a);
        out.push(x.padEnd(8) + (low(a) - low(b)).toFixed(2).padStart(6));
        await new Promise(f => setTimeout(f, 0));
      }
      if (!LIST.length) for (let i = 0; i < 40; i++) all.push(time([]));
      return `весь кадр ${low(all).toFixed(1)} мс, масштаб ${K}\n` + out.join('\n');
    },
    [K, LIST, AT, CAM, HEAT, LEVEL, W, H, LOT, N, SEED],
  );
  console.log(r);
});
