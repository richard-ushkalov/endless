// Что снимать для загрузки и для аватарок: места одни и те же, поэтому после больших перемен в картинке снимки можно
// переснять одной командой, node test/tools/stills.cjs. js — расставить (G, c, clear, put), sec — сколько ехать, thr — газ,
// cam — камера (src/view/camera.js), cut — квадрат для аватарки: середина и сторона в долях кадра.
const wide = {
  // дороги, которые строит игра
  kad: { seed: 34034, js: 'c.start(1.8,560,34);G.cam=1;G.tr.fill(c,true)', thr: 0.6, sec: 1 },
  wood: {
    seed: 34034,
    js: 'clear();c.start(1.7,8200,7);G.cam=1',
    thr: 0.2,
    cam: { p: [1.5, 1.3, -2.4], l: [0.9, 1.9, -30], fov: 64 },
  },
  glass: { seed: 34034, js: 'c.start(1.8,560,34);G.cam=0;G.tr.fill(c,true)', thr: 0.6, sec: 2.6 },
  knot: {
    seed: 777,
    js: 'c.start(1.8,3062,24);G.cam=1;G.tr.fill(c,true)',
    thr: 0.4,
    cam: { p: [2, 14, -8], l: [2, 8, -38], fov: 62 },
  },
  field: { seed: 777, js: 'clear();c.start(T.laneX(2,8560)-0.4,8560,30);G.cam=1', thr: 0.6, sec: 0.8 },
  bridge: { seed: 7, js: 'c.start(1.8,7700,32);G.cam=1;G.tr.fill(c,true)', thr: 0.6, sec: 1 },
  alley: { seed: 12345, js: 'clear();c.start(1.6,2500,26);G.cam=1', thr: 0.6, sec: 1 },
  tunnel: { seed: 28, js: 'c.start(1.8,4000,32);G.cam=1;G.tr.fill(c,true)', thr: 0.6, sec: 1 },
};
const ONE = 'clear();c.start(1.8,560,0);G.cam=1;const q=put(0,"TYPE",571,1.8,SEED);';
const one = (type, seed, more = '') => ONE.replace('TYPE', type).replace('SEED', seed) + more;
const faces = {
  tail: { seed: 34034, js: one('sedan', 0, 'q.brk=1;'), cam: { p: [1.1, 0.95, -6.2], l: [1.25, 0.86, -9], fov: 26 } },
  drops: {
    seed: 34034,
    js: 'c.start(1.8,560,34);G.cam=0;G.tr.fill(c,true)',
    thr: 0.6,
    sec: 2.6,
    cam: { p: [-0.37, 1.135, 0.34], l: [-0.25, 1.1, -1.5], fov: 14, cabin: true, still: false },
  },
  tunnel: { seed: 28, js: 'clear();c.start(1.8,4000,0)', cam: { p: [1.8, 1.3, -4], l: [1.2, 2.6, -30], fov: 44 } },
  wood: { seed: 34034, js: 'clear();c.start(1.7,8200,0)', cam: { p: [1.2, 1.2, -4], l: [6.5, 2.4, -20], fov: 44 } },
  lamp: { seed: 34034, js: 'clear();c.start(1.8,560,0)', cam: { p: [4, 1.4, -4], l: [8.3, 8.6, -30], fov: 26 } },
  dash: {
    seed: 34034,
    js: 'clear();c.start(1.8,560,20);G.cam=0',
    sec: 0.6,
    cam: { p: [-0.37, 1.1, 0.25], l: [-0.37, 0.86, -0.6], fov: 34, cabin: true, still: false },
  },
  wheel: {
    seed: 34034,
    js: 'clear();c.start(1.8,630,30);G.cam=1',
    thr: 0.6,
    sec: 1.2,
    cam: { p: [4.2, 0.62, -3.4], l: [2.55, 0.4, -1.25], fov: 40, still: false },
  },
  hood: { seed: 34034, js: 'c.start(1.8,560,34);G.cam=1;G.tr.fill(c,true)', thr: 0.6, sec: 1, cut: [0.5, 0.72, 0.56] },
  rust: {
    seed: 34034,
    js: one('old', 3, 'q.yaw=Math.PI;q.dim=1;'),
    cam: { p: [0.6, 0.95, -5.6], l: [1.3, 0.72, -9.5], fov: 26 },
  },
  road: { seed: 12345, js: 'clear();c.start(1.6,2500,0)', cam: { p: [0.1, 1.1, -3], l: [0, 0.2, -12], fov: 46 } },
  lines: { seed: 34034, js: 'clear();c.start(1.8,640,0)', cam: { p: [0.5, 0.35, -4], l: [-0.1, 0.02, -7], fov: 40 } },
  rye: { seed: 777, js: 'clear();c.start(1.8,8500,0)', cam: { p: [1.4, 1.3, -3], l: [5.6, 1.1, -8], fov: 40 } },
};
module.exports = { wide, faces };
