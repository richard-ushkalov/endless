// Вход: собирает игру, меню, звук и ввод, крутит цикл кадра и подстраивает разрешение под видеокарту.
import { makeKit } from './kit.js';
import { Game } from './game/game.js';
import { present } from './view/view.js';
import { Store, SEEDS, HOME_SEED } from './game/store.js';
import { Settings } from './game/settings.js';
import { Input } from './ui/input.js';
import { Ui, FRAMED } from './ui/ui.js';
import { Audio } from './sound/audio.js';
import { clamp } from './rng.js';

const canvas = document.getElementById('c'),
  ui = new Ui(document.getElementById('ui'));
const tick = () => new Promise(r => setTimeout(r, 30));
(async () => {
  const load = document.createElement('div');
  load.className = 'load';
  load.textContent = 'камера включается…';
  document.getElementById('ui').append(load);
  await tick();
  if (!document.createElement('canvas').getContext('webgl2')) {
    load.remove();
    ui.fatal('Нужен браузер с WebGL 2: свежий Chrome, Safari или Firefox.');
    return;
  }
  const store = new Store(),
    set = new Settings(store),
    kit = await makeKit(canvas, store.seed),
    G = new Game(kit, store),
    inp = new Input(canvas),
    snd = new Audio(store);
  /** Клавиши подсистем: код клавиши → что сделать при нажатии и при отпускании. Основные живут ниже, в inp.on.key */
  const keys = {
    down: {},
    up: {},
    on(code, down, up) {
      this.down[code] = down;
      if (up) this.up[code] = up;
    },
  };
  // разрешение сцены подстраивается под видеокарту
  let rec = null;
  const Q = { k: 1, max: 1.4, min: 0.5, a: [], good: 0, avg: 16.7, hold: 2 };
  const size = () => {
    const W = Math.max(1, innerWidth),
      H = Math.max(1, innerHeight),
      o = Math.min(devicePixelRatio || 1, 1.4, 2200 / W);
    const w = Math.max(320, Math.round((W * o) / 2) * 2),
      h = Math.max(180, Math.round((H * o) / 2) * 2);
    kit.pipe.size(w, h, Math.min(1, Q.k / o));
    G.osd.size(w / h);
    G.cut = true;
  };
  addEventListener('resize', size);
  size();
  const adapt = (ms, dt) => {
    // разрешение по пачке из 32 кадров: одна заминка ничего не решает
    Q.hold -= dt;
    Q.good += dt;
    if (ms < 150) Q.a.push(ms);
    if (Q.a.length < 32) return;
    const b = Q.a.sort((x, y) => x - y),
      m = b[19],
      m9 = b[27];
    Q.avg = b.reduce((x, y) => x + y) / 32;
    Q.a = [];
    if (Q.hold > 0) return;
    if (m9 > 19.5 && Q.k > Q.min) {
      Q.lim = Q.k;
      Q.k = Math.max(Q.min, Q.k * (m > 27 ? 0.82 : 0.92));
      Q.hold = 1.2;
      Q.good = 0;
      size();
    } else if (m9 > 17.6) Q.good = 0;
    else if (!rec && Q.k < Q.max && Q.good > (Q.lim && Q.k * 1.08 > Q.lim * 0.99 ? 120 : 6)) {
      Q.k = Math.min(Q.max, Q.k * 1.08);
      Q.good = 0;
      Q.hold = 1.2;
      size();
    }
  };
  const hud = () => {
    const h = hud0();
    for (const m of G.mods) m.hud?.(h, G);
    return h;
  };
  const hud0 = () => ({
    score: G.score,
    best: store.best?.score || 0,
    kmh: Math.abs(G.car.wreck ? G.car.wreck.v.z : G.car.vS) * 3.6,
    dist: Math.max(0, G.car.s),
    dmg: G.car.dmg,
    combo: G.combo,
    mult: G.mult,
    left: G.left,
    time: G.time,
    code: G.code,
    gear: G.car.driver.gear < 0 ? 'R' : G.car.driver.gear,
    play: G.state === 'run' || (G.state === 'crash' && !G.over),
    hide: G.hideHud,
  });
  let last = 0;
  const frame = now => {
    requestAnimationFrame(frame);
    const raw = now - last;
    last = now;
    if (window.__manual || document.hidden) return;
    const dt = Math.min(0.05, raw / 1000 || 0.016);
    if (raw < 200) adapt(raw, dt);
    G.look = inp.look();
    G.update(dt, inp.read());
    present(G, dt);
    G.osd.draw(dt, hud());
    try {
      snd.update(dt, G);
    } catch (e) {
      if (!snd.err) {
        snd.err = 1;
        console.error('звук', e);
      }
    }
  };
  // ---------- переходы
  const menu = () => {
      G.reset(store.seed, true);
      G.state = 'menu';
      ui.menu(store.d, G.code);
    },
    go = () => {
      snd.start();
      if (G.state !== 'menu') G.reset(store.seed);
      G.begin();
      ui.hide();
    },
    again = () => {
      snd.start();
      G.reset(store.seed);
      G.begin();
      ui.hide();
    };
  const road = () => {
    store.seed = store.seed === HOME_SEED || Math.random() < 0.9 ? (Math.random() * SEEDS) | 0 : HOME_SEED;
    try {
      history.replaceState(null, '', '#');
    } catch {
      /* внутри чужой страницы нельзя */
    }
  };
  const pause = () => {
      if (G.state !== 'run') return;
      G.state = 'pause';
      ui.pause(store.d);
    },
    resume = () => {
      if (G.state !== 'pause') return;
      G.state = 'run';
      ui.hide();
      snd.start();
    };
  Object.assign(ui.on, {
    go,
    again,
    menu,
    resume,
    road: () => {
      road();
      menu();
    },
    road2: () => {
      road();
      again();
    },
    snd: b => {
      store.set('vol', store.d.vol ? 0 : 1);
      b.setAttribute('aria-pressed', !!store.d.vol);
      snd.start();
      snd.vol();
    },
    mus: b => {
      store.set('music', store.d.music ? 0 : 1);
      b.setAttribute('aria-pressed', !!store.d.music);
    },
    grn: b => {
      store.set('grain', store.d.grain ? 0 : 1);
      b.setAttribute('aria-pressed', !!store.d.grain);
      grain();
    },
    sway: b => {
      store.set('sway', store.d.sway ? 0 : 1);
      b.setAttribute('aria-pressed', !!store.d.sway);
      ride();
    },
    help: b => {
      store.set('help', store.d.help ? 0 : 1);
      b.setAttribute('aria-pressed', !!store.d.help);
      ride();
    },
  });
  /** Качка головы и помощь водителя: выравнивание руля, стабилизация, антипробуксовка */
  const ride = () => {
    G.sway = store.d.sway ? 1 : 0.3;
    G.car.driver.help = store.d.help;
  };
  ride();
  const shift = way => {
    const d = G.car.driver;
    if (G.state !== 'run') return;
    const no = way > 0 ? d.up() : d.down();
    if (no) ui.toast(no === 'rev' ? 'рано: мотор перекрутит' : 'заднюю — только с места', 1400);
    else if (!d.manual) ui.toast('механика: Q ниже, E выше, T — снова автомат');
    d.manual = true;
  };
  const grain = () => {
    kit.pipe.fin.u.uGrain.value = store.d.grain ? 0.055 : 0.012;
  };
  grain();
  inp.on.key = c => {
    if (c === 'PadStart') c = G.state === 'menu' || G.over ? 'Enter' : 'KeyP';
    if (c === 'Enter' || c === 'NumpadEnter') {
      if (G.state === 'menu') go();
      else if (G.state === 'pause') resume();
      else if (G.over) again();
    } else if (G.state === 'menu' && (c === 'ArrowUp' || c === 'KeyW')) go();
    else if (c === 'KeyP' || c === 'Escape') G.state === 'pause' ? resume() : G.over ? menu() : pause();
    else if (c === 'KeyR' && G.state !== 'menu') again();
    else if (c === 'KeyC') G.cam = (G.cam + 1) % 3;
    else if (c === 'KeyF') G.flashT = 0.55;
    else if (c === 'KeyL') {
      G.lamps = 1 - G.lamps;
      snd.lever();
    } else if (c === 'KeyH' && G.state === 'run') {
      G.hornT = 0.6;
      snd.horn({ own: true, g: 0.3, dur: 0.5, f: 392 });
    } else if (c === 'KeyM') {
      store.set('vol', store.d.vol ? 0 : 1);
      snd.vol();
      ui.toast(store.d.vol ? 'звук включён' : 'звук выключен');
    } else if (c === 'KeyU') G.hideHud = !G.hideHud;
    else if (c === 'KeyE') shift(1);
    else if (c === 'KeyQ') shift(-1);
    else if (c === 'KeyT') {
      G.car.driver.manual = false;
      ui.toast('коробка переключается сама');
    } else if (c === 'KeyV') clip();
    else keys.down[c]?.();
  };
  inp.on.up = c => keys.up[c]?.();
  inp.on.blur = pause;
  inp.on.tap = () => {
    if (G.state === 'menu') go();
    else if (G.over) again();
  };
  Object.assign(G.ev, {
    hit: (k, w) => {
      snd.hit(k, w);
      inp.rumble(0.25 + k, 0.3 + k * 0.5, 110 + 260 * Math.min(1, k));
    },
    pass: (sd, rel, big, g) => {
      snd.pass(sd, rel, big, g);
      if (g < 0.8 && Math.random() < 0.42)
        setTimeout(
          () =>
            snd.horn({
              pan: sd * 0.6,
              g: 0.13,
              dur: 0.35 + Math.random() * 0.6,
              f: 350 + Math.random() * 130,
              dop: 0.94,
              dop2: 0.88,
              big,
            }),
          160,
        );
    },
    mad: (c, k) =>
      setTimeout(
        () =>
          snd.horn({
            pan: clamp((c.x - G.car.x) * 0.22, -0.8, 0.8),
            g: 0.1 + 0.1 * k,
            dur: 0.4 + 1.1 * Math.random() * k,
            f: 340 + ((c.id * 37) % 130),
            big: c.big,
          }),
        180 + 250 * Math.random(),
      ),
    take: (n, z) => snd.tick(n, z),
    fuk: () => {},
    bag: () => snd.bag(),
    crash: () => {
      snd.wrecked();
      inp.rumble(1, 1, 650);
    },
    drip: k => snd.drip(k),
    glass: k => snd.shot(snd.hits?.[2], k * 0.7, 1),
    thunder: () => snd.thunder(),
    puncture: side => snd.puncture(side),
    det: k => snd.det(k),
    shot: () => snd.photo(),
    quack: () => snd.quack(),
    splash: (sd, k) => {
      snd.splash(sd, k);
      inp.rumble(0.22 * k, 0.4 * k, 140);
    },
    slam: k => snd.slam(k),
    lever: () => snd.lever(),
    bump: (k, side, front) => {
      snd.bump(front ? k : k * 0.75, side);
      inp.rumble(0.35 * k, 0.5 * k, 90);
    },
    cone: () => {
      snd.cone();
      inp.rumble(0.2, 0.5, 90);
    },
    over: r =>
      setTimeout(() => {
        if (G.over) ui.over(r, store.d);
      }, 250),
  });
  const clip = () => {
    // V — записать клип: картинка и звук игры
    if (FRAMED) {
      ui.toast('клип пишется только в игре, открытой из файла');
      return;
    }
    if (rec) {
      rec.stop();
      return;
    }
    if (!window.MediaRecorder || !canvas.captureStream) {
      ui.toast('браузер не умеет записывать видео');
      return;
    }
    try {
      const st = canvas.captureStream(60);
      if (snd.ready) {
        const d = snd.ctx.createMediaStreamDestination();
        snd.mst.connect(d);
        for (const t of d.stream.getAudioTracks()) st.addTrack(t);
      }
      const mt =
        ['video/mp4;codecs=avc1.640028,mp4a.40.2', 'video/webm;codecs=vp9,opus', 'video/webm'].find(m =>
          MediaRecorder.isTypeSupported(m),
        ) || '';
      const parts = [];
      const r = (rec = new MediaRecorder(st, { mimeType: mt || undefined, videoBitsPerSecond: 9e6 }));
      r.ondataavailable = e => e.data.size && parts.push(e.data);
      r.onstop = () => {
        rec = null;
        clearTimeout(r.tm);
        const b = new Blob(parts, { type: r.mimeType }),
          a = document.createElement('a'),
          d = new Date(),
          z = n => String(n).padStart(2, '0');
        a.href = URL.createObjectURL(b);
        a.download = `шашки-${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}.${/mp4/.test(r.mimeType) ? 'mp4' : 'webm'}`;
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 3e4);
        ui.toast(`клип сохранён, ${(b.size / 1048576).toFixed(1)} МБ`);
      };
      r.start(1000);
      r.tm = setTimeout(() => rec === r && r.stop(), 90000);
      ui.toast('пишу клип, V остановит');
    } catch (e) {
      rec = null;
      ui.toast('запись не началась: ' + (e.message || e));
    }
  };
  set.bind({ G, kit, snd, inp, store, ui, keys, set });
  if (DEV) {
    Object.assign(window, { __clip: clip, __rec: () => rec, __set: set, __inp: inp });
    Object.assign(window, {
      __G: G,
      __kit: kit,
      __present: present,
      __hud: hud,
      __store: store,
      __ui: ui,
      __Q: Q,
      __snd: snd,
      __go: go,
      __resize: (w, h, k) => {
        kit.pipe.size(w, h, k);
        G.osd.size(w / h);
        G.cut = true;
      },
    });
  }
  // ушли со вкладки: пауза и тишина
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      snd.ctx?.suspend?.().catch?.(() => {});
    } else if (snd.ready) snd.ctx.resume?.().catch?.(() => {});
  });
  await kit.pipe.warm(k => {
    load.textContent = `камера включается… ${Math.round(k * 100)}%`;
  });
  snd.open();
  load.remove();
  menu();
  requestAnimationFrame(frame);
  window.__ready = true;
})().catch(e => {
  console.error('BOOT', e.stack || e);
  ui.fatal('Ошибка при запуске: ' + (e.message || e));
});
