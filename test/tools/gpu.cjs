// Честная скорость видеокарты: пачка кадров подряд, ждём только последний — частоты не падают, как при ожидании
// каждого. Включённое и выключенное меряем вперемежку. node test/tools/gpu.cjs [масштаб] [что,выключать]
// AT=9900 — на каком метре трассы мерить, CAM=2 — какой камерой, HEAT=5 — с погоней такого уровня
const run = require('../run.cjs'),
  K = +(process.argv[2] || 1),
  AT = +(process.env.AT || 600),
  CAM = +(process.env.CAM || 0),
  HEAT = +(process.env.HEAT || 0),
  LIST = process.argv[3]
    ? process.argv[3].split(',').filter(Boolean)
    : 'street,refl,cabin,trim,arms,glass,water,mirror,side,halo,vel,gather,inner,smear,streak,bloom,meter,opt,film'.split(
        ',',
      );
run(async p => {
  const r = await p.evaluate(
    async ([K, LIST, AT, CAM, HEAT]) => {
      window.__manual = true;
      __resize(1440, 810, K);
      const G = __G,
        kit = __kit,
        P = kit.pipe,
        C = kit.cockpit,
        gl = kit.renderer.getContext(),
        off = new Set(),
        out = [];
      G.reset(34034);
      G.begin();
      const c = G.car;
      G.cam = CAM;
      c.start(kit.track.laneX(2, AT), AT, 36 * kit.track.at(AT, 'PACE'));
      G.tr.fill(c, true);
      if (HEAT) {
        G.police.start(G, 'start');
        G.police.heat = [0, 0, 22, 55, 100, 165][HEAT];
        G.police.setLevel(HEAT);
        c.god = true;
      }
      G.cut = true;
      for (let i = 0; i < (HEAT ? 600 : 60); i++) {
        if (i > 60 && i < 540) {
          G.update(1 / 60, { steer: 0, thr: c.vS < 36 ? 0.7 : 0, brk: 0, hb: 0 });
          continue;
        }
        G.update(1 / 60, { steer: 0, thr: 0.5, brk: 0, hb: 0 });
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
        [P.strk, 'streak'],
        [P.meter, 'meter'],
        [P.expo, 'meter'],
        [P.opt, 'opt'],
        [P.fin, 'film'],
      ]);
      const water = C.water?.draw.bind(C.water);
      if (water) C.water.draw = r => off.has('water') || water(r);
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
        __present(G, 1e-6);
        sync();
        const t = performance.now();
        for (let i = 0; i < 10; i++) __present(G, 1e-6);
        sync();
        return (performance.now() - t) / 10;
      };
      for (let i = 0; i < 6; i++) time([]);
      const med = a => a.sort((x, y) => x - y)[a.length >> 1],
        all = [];
      for (const x of LIST) {
        const a = [],
          b = [];
        for (let i = 0; i < 5; i++) {
          a.push(time([]));
          b.push(time([x]));
        }
        all.push(...a);
        out.push(x.padEnd(8) + (med(a) - med(b)).toFixed(1));
        await new Promise(f => setTimeout(f, 0));
      }
      if (!LIST.length) for (let i = 0; i < 12; i++) all.push(time([]));
      return `весь кадр ${med(all).toFixed(1)} мс, масштаб ${K}\n` + out.join('\n');
    },
    [K, LIST, AT, CAM, HEAT],
  );
  console.log(r);
});
