// Снимки, которые едут внутри игры: кадры для загрузки (assets/stills) и аватарки таблицы рекордов (assets/faces). Снимает
// их сама игра, места — в test/scenes/stills.cjs. node test/tools/stills.cjs [имя,имя…|все] [папка вместо assets]
const run = require('../run.cjs'),
  fs = require('fs'),
  path = require('path'),
  { wide, faces } = require('../scenes/stills.cjs');
const [names = 'все', out = path.resolve(__dirname, '../../assets')] = process.argv.slice(2),
  W = 1440,
  H = 810;
const want = n => names === 'все' || names.split(',').includes(n),
  list = [
    ...Object.entries(wide).map(([n, st]) => ({ n, st, dir: 'stills', w: 1024, h: 576, q: 0.7 })),
    ...Object.entries(faces).map(([n, st]) => ({ n, st, dir: 'faces', w: 96, h: 96, q: 0.82 })),
  ].filter(e => want(e.n) || want(`${e.dir}/${e.n}`));
run(
  async p => {
    await p.evaluate(([w, h]) => __resize(w, h, 1), [W, H]);
    for (const { n, st, dir, w, h, q } of list) {
      const url = await p.evaluate(
        async ([st, w, h, q]) => {
          const G = __G,
            T = __kit.track;
          G.dbg = null;
          G.reset(st.seed);
          G.begin();
          G.police.at = 1e9;
          const c = G.car,
            hide = () => {
              for (const o of G.tr.cars) G.tr.hide(o);
              G.tr.density = () => 0;
            },
            put = (i, type, s, x, seed) => {
              const o = G.tr.cars[i];
              G.tr.spawn(o, s, 2);
              G.tr.setType(o, type, seed);
              return Object.assign(o, { x, state: 'parked', v: 0, v0: 0, dim: 1 });
            };
          delete G.tr.density;
          new Function('G', 'c', 'T', 'clear', 'put', st.js)(G, c, T, hide, put);
          const n = Math.round((st.sec || 0.35) * 60),
            inp = { steer: 0, thr: st.thr ?? 0, brk: 0, hb: st.thr ? 0 : 1 };
          G.cut = true;
          for (let i = 0; i < n; i++) {
            G.update(1 / 60, inp);
            if (st.cam) G.dbg = { still: true, ...st.cam };
            if (i === n - 16) G.cut = true;
            if (i > n - 17 || i < 2 || st.cam?.still === false || G.cam === 0) {
              G.osd.g.clearRect(0, 0, 9999, 9999);
              G.osd.tex.needsUpdate = true;
              __present(G, 1 / 60);
            }
          }
          const src = __kit.renderer.domElement,
            C = document.createElement('canvas'),
            g = C.getContext('2d'),
            [cx, cy, k] = st.cut || [0.5, 0.5, 1];
          C.width = w;
          C.height = h;
          g.imageSmoothingQuality = 'high';
          if (w === h) g.filter = 'brightness(1.9) contrast(1.06)'; // аватарка маленькая: ночью в ней ничего не разобрать
          const sh = src.height * k,
            sw = (sh * w) / h;
          g.drawImage(src, src.width * cx - sw / 2, src.height * cy - sh / 2, sw, sh, 0, 0, w, h);
          return C.toDataURL('image/webp', q);
        },
        [st, w, h, q],
      );
      const bin = Buffer.from(url.split(',')[1], 'base64');
      fs.mkdirSync(`${out}/${dir}`, { recursive: true });
      fs.writeFileSync(`${out}/${dir}/${n}.webp`, bin);
      console.log(`${dir}/${n}.webp`, (bin.length / 1024).toFixed(1), 'КБ');
    }
  },
  { still: true },
);
