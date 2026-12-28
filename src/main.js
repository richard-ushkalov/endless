// Вход: собирает игру, меню, звук и ввод, крутит цикл кадра и переводит игру между стоянкой, заездом, паузой и итогами.
import { knot } from './road/second.js';
import { makeKit } from './kit.js';
import { Game } from './game/game.js';
import { present } from './view/view.js';
import { onDoor } from './view/walk.js';
import { Pace } from './view/pace.js';
import { notes } from './ui/notes.js';
import { hop, swing } from './road/hop.js';
import { crossing, Joins } from './road/join.js';
import { Store, SEEDS, HOME_SEED } from './game/store.js';
import { Settings } from './game/settings.js';
import { auto, lower, Q, remember } from './draw/quality.js';
import { Input } from './ui/input.js';
import { Phone } from './ui/phone.js';
import { Tour } from './game/tour.js';
import { Ui } from './ui/ui.js';
import { Clip } from './ui/clip.js';
import { Audio } from './sound/audio.js';
import { cues } from './sound/cues.js';
import { editor } from './editor/index.js';
import { record } from './sound/tape.js';
import { beyond, lotNear } from './road/lot.js';
import { damp, sat } from './rng.js';

const canvas = document.getElementById('c'),
  ui = new Ui(document.getElementById('ui')),
  load = ui.loading();

/** Чего не хватает браузеру или видеокарте; пусто — всё есть */
function missing() {
  const gl = document.createElement('canvas').getContext('webgl2');
  if (!gl) return 'Нужен браузер с WebGL 2: свежий Chrome, Safari или Firefox.';
  // кадр собирается в числах ярче единицы: фары в тысячу раз ярче асфальта
  const can = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('WEBGL_lose_context')?.loseContext();
  return can ? '' : 'Видеокарта не умеет рисовать в дробных числах, без этого ночной свет не собрать.';
}

(async () => {
  await new Promise(r => setTimeout(r, 30)); // дать браузеру показать строку загрузки
  const lack = missing();
  if (lack) {
    load.done();
    ui.fatal(lack);
    return;
  }
  const store = new Store(),
    set = new Settings(store),
    want = set.get('gfx.quality'),
    kit = await makeKit(canvas, store.seed, gl => (want === 'auto' ? auto(store, gl) : want)),
    G = new Game(kit, store),
    inp = new Input(canvas),
    snd = new Audio(),
    pace = new Pace(kit, G),
    tour = new Tour(G),
    clip = new Clip(canvas, snd, ui),
    phone = new Phone();
  ui.bind(set, store);
  pace.down = name => {
    remember(store, name);
    ui.toast('видеокарта не успевает: картинка стала проще', 2600);
  };
  cues(G, snd, inp);
  G.use({ reset: () => tour.close() }); // начался любой заезд — пролёт над дорогой кончился
  /** Клавиши подсистем: код клавиши → что сделать при нажатии и при отпускании. Основные живут ниже, в KEYS */
  const keys = {
    down: {},
    up: {},
    on(code, down, up) {
      this.down[code] = down;
      if (up) this.up[code] = up;
    },
  };

  // ---------- переходы
  let stale = false; // по этой трассе уже ездили: в меню и на площадке ждёт следующая
  const fresh = () => {
      if (stale) road();
      stale = false;
    },
    menu = () => {
      fresh();
      if (!tour.on) G.reset(store.seed, true);
      tour.open(store.seed);
      ui.menu();
    },
    /** Площадка: игрок стоит у своей машины */
    lot = () => {
      fresh();
      tour.close();
      G.reset(store.seed, true);
      G.state = 'menu';
      ui.lot();
    },
    play = () => {
      phone.enter(); // весь экран браузер отдаёт только из нажатия
      ui.hide();
      ui.dip(lot);
    },
    /** Заезд начинается с нажатия: только сейчас браузер отдаст весь экран и датчик наклона */
    arm = () => {
      phone.enter();
      inp.arm();
    },
    go = () => {
      arm();
      ui.hide();
      G.start.go(G);
    },
    again = () => {
      arm();
      ui.hide();
      G.reset(store.seed);
      G.begin();
    },
    pause = () => {
      if (G.state !== 'run') return;
      G.state = 'pause';
      ui.pause(G.own);
    },
    resume = () => {
      if (G.state !== 'pause') return;
      arm();
      G.state = 'run';
      G.ease = 0;
      ui.hide();
    },
    skip = () => G.start.skip(G),
    road = () => {
      store.seed = store.seed === HOME_SEED || Math.random() < 0.9 ? (Math.random() * SEEDS) | 0 : HOME_SEED;
      try {
        history.replaceState(null, '', '#');
      } catch {
        /* внутри чужой страницы нельзя */
      }
    };
  let sum = null; // чем кончился последний заезд
  const ed = editor({
    ...{ G, kit, ui, store, keys, canvas },
    go: {
      calm: () => {
        ui.hide();
        tour.close();
      },
      /** Вернуться туда, откуда улетели. За рулём время разгоняется за секунду, чтобы успеть взяться за руль */
      back: (from, fresh) => {
        if (from === 'tour') return menu();
        if (from === 'menu' && fresh) return lot();
        G.state = from;
        if (from === 'menu') ui.lot();
        else if (from === 'pause') ui.pause(G.own);
        else if (from === 'run') G.ease = 0;
        else if (G.over) ui.over(sum);
      },
    },
  });
  Object.assign(ui.on, {
    shop: ed.shop,
    home: ed.home,
    go,
    play,
    lot: () => ui.dip(lot),
    again,
    menu: () => ui.dip(menu),
    resume,
    road2: () => {
      road();
      again();
    },
  });
  G.on('over', r => {
    sum = r;
    stale = true;
    setTimeout(() => G.over && !G.fly && ui.over(r), 250);
  });

  // ---------- клавиши
  const shift = way => {
    const d = G.car.driver;
    if (G.state !== 'run') return;
    const no = way > 0 ? d.up() : d.down();
    if (no) ui.toast(no === 'rev' ? 'рано: мотор перекрутит' : 'заднюю — только с места', 1400);
    else if (!d.manual) ui.toast('механика: Q ниже, E выше, T — снова автомат');
    d.manual = true;
  };
  const KEYS = {
    KeyP: pause,
    Escape: pause,
    KeyR: () => G.state !== 'menu' && G.state !== 'tour' && again(),
    KeyC: () => set.cycle('cam.view'),
    KeyF: () => {
      G.flashT = 0.55;
      snd.strike('relayOn', 0.8);
    },
    KeyL: () => {
      if (G.state !== 'run') return;
      G.lamps = 1 - G.lamps;
      snd.strike(G.lamps ? 'relayOn' : 'relayOff', 0.8);
    },
    KeyH: () => {
      if (G.state !== 'run') return;
      G.hornT = 0.6;
      snd.strike('horn', 0.8, 0, { own: 1, dur: 0.5 });
    },
    KeyM: () => ui.toast(snd.mute(set) ? 'звук выключен' : 'звук включён'),
    KeyU: () => (G.hideHud = !G.hideHud),
    KeyE: () => shift(1),
    KeyQ: () => shift(-1),
    KeyT: () => {
      G.car.driver.manual = false;
      ui.toast('коробка переключается сама');
    },
    KeyV: () => clip.toggle(),
  };
  const PAD = { PadUp: 'ArrowUp', PadDown: 'ArrowDown', PadLeft: 'ArrowLeft', PadRight: 'ArrowRight', PadB: 'Escape' },
    HURRY = new Set(['Enter', 'NumpadEnter', 'Space', 'Escape', 'KeyR', 'PadStart']);
  inp.on.key = (c, e) => {
    if (ui.cur) c = c === 'PadStart' ? (ui.cur === 'pause' ? 'KeyP' : 'Enter') : (PAD[c] ?? c);
    if (ed.key(c, e) || ui.key(c)) return e?.preventDefault?.();
    if (G.state === 'start' && HURRY.has(c)) return skip();
    if (c === 'PadStart') c = 'KeyP';
    if (c === 'PadB') c = 'KeyH';
    (KEYS[c] ?? keys.down[c])?.(e);
  };
  inp.on.up = c => {
    ed.up(c);
    keys.up[c]?.();
  };
  inp.on.pad = () => snd.start(); // кнопка геймпада для браузера тоже жест, но события у неё нет
  inp.on.blur = pause;
  inp.on.deaf = () => ui.toast('датчик наклона молчит: рулим касаниями', 3000);
  inp.on.tap = () => {
    if (ui.cur === 'lot') go();
    else if (G.state === 'start') skip();
  };

  // ---------- кадр
  let sore = 0,
    dmg = 0;
  /** Что показать на надписях поверх записи */
  const hud = () => {
    const c = G.car,
      now = performance.now();
    if (c.dmg - dmg > 0.4) sore = now + 4000; // о кузове напоминаем после удара, а когда он плох — всё время
    dmg = c.dmg;
    const h = {
      score: G.score,
      best: store.best?.score || 0,
      kmh: Math.abs(c.wreck ? c.wreck.v.z : c.vS) * 3.6,
      dist: Math.max(0, c.s + G.past),
      dmg: c.dmg,
      sore: c.dmg > 0.5 && (now < sore || c.dmg > 45 || G.hud === 'full'),
      combo: G.combo,
      mult: G.mult,
      left: G.left,
      time: G.time,
      code: G.code,
      gear: c.driver.gear < 0 ? 'R' : c.driver.gear,
      play: G.hud !== 'off' && (G.state === 'run' || (G.state === 'crash' && !G.over)),
      dials: G.hud === 'full' || G.view !== 0 || inp.isTouch,
      rec: G.state !== 'menu' && G.state !== 'tour',
      hide: G.hideHud || G.state === 'tour',
      notes: G.state === 'run' || G.state === 'crash' ? () => notes(G) : null,
    };
    for (const m of G.mods) m.hud?.(h, G);
    return h;
  };
  /** На телефоне газ держится сам. На тесной площадке он не даёт разогнаться, иначе до выезда не довернуть */
  const calm = q => {
    const c = G.car;
    if (inp.isTouch && lotNear(c.s) && beyond(c.x)) q.thr *= sat((9 - c.vS) / 3);
    return q;
  };
  /** Под строками меню кадр размывается: сила нарастает, а размер пятна сразу такой, как у страницы */
  const veil = dt => {
    const m = kit.pipe.fin.u.uMist.value,
      q = ui.veil;
    m.x = damp(m.x, q ? 1 : 0, 9, dt);
    if (m.x < 0.004) m.x = 0;
    if (q) [m.y, m.z] = [q.x, q.y];
  };
  let last = 0,
    dead = false,
    work = 0; // мс, которые занял на прошлом кадре процессор
  const frame = now => {
    requestAnimationFrame(frame);
    if (!pace.due(now)) return; // экран быстрее, чем нужно: держим кадр ещё одно обновление
    const raw = now - last;
    last = now;
    if (window.__manual || document.hidden || dead) return;
    const dt = Math.min(0.05, raw / 1000 || 0.016);
    pace.lock = !!clip.rec;
    const from = performance.now();
    if (raw < 200) pace.step(raw, dt, kit.pipe.idle, work);
    G.look = inp.look();
    G.touch = inp.hands;
    phone.awake(G.state === 'run' || G.state === 'start');
    G.update(dt, calm(inp.read()));
    ed.step(dt);
    tour.step(dt);
    veil(dt);
    present(G, dt);
    if (ui.tag) ui.track(onDoor(G), kit.pipe);
    G.osd.draw(dt, hud());
    try {
      snd.update(dt, G);
    } catch (e) {
      if (!snd.err) {
        snd.err = 1;
        console.error('звук', e);
      }
    }
    work = performance.now() - from;
  };
  // видеокарта перезапустилась. Картинки мы после загрузки забыли, чтобы не занимать память, поэтому честнее начать сначала
  canvas.addEventListener('webglcontextlost', e => {
    e.preventDefault();
    if (dead) return;
    dead = true;
    pause();
    ui.hide();
    if (set.get('gfx.quality') === 'auto') remember(store, lower(Q.name) ?? Q.name); // чаще всего ей не хватило памяти
    ui.fatal('Видеокарта перезапустилась: обычно ей не хватает памяти. Рекорд на месте.', true);
  });
  set.bind({ G, kit, snd, inp, store, ui, keys, set, pace, phone });
  if (DEV) {
    Object.assign(window, { __clip: () => clip.toggle(), __rec: () => clip.rec, __set: set, __inp: inp, __Q: pace });
    Object.assign(window, { __G: G, __kit: kit, __present: present, __hud: hud, __store: store, __ui: ui, __snd: snd });
    window.__go = go;
    window.__ed = ed;
    Object.assign(window, { __tour: tour, __lot: lot, __menu: menu, __veil: veil });
    window.__tape = sec => record(snd, sec); // звук в память, кадр в кадр
    window.__knot = (g, at) => knot(kit, g, at); // проба развязки, см. road/second.js
    window.__hop = hop;
    window.__swing = swing;
    window.__joins = G.use(new Joins(kit));
    window.__cross = (g, at, kind) => crossing(kit, g, at, kind); // проба перекрёстка, см. road/join.js
    window.__resize = (w, h, k) => {
      kit.pipe.size(w, h, k);
      G.osd.size(w / h);
      G.cut = true;
    };
  }
  // ушли со вкладки: пауза и тишина
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pause();
      snd.sleep(true);
    } else snd.sleep(false);
  });
  // браузер разрешает звук только из нажатия: любое первое будит стоянку
  for (const e of ['pointerdown', 'pointerup', 'touchend', 'keydown'])
    addEventListener(e, () => snd.start(), { capture: true });
  // два кадра вместе проходят через всё, что умеет рисовать игра: стоянка и дорога из салона
  const still = { steer: 0, thr: 0, brk: 0, hb: 0 },
    look = () => {
      G.update(1 / 30, still);
      present(G, 1 / 30);
    };
  await kit.pipe.warm(
    [
      look,
      () => {
        G.reset(store.seed);
        G.begin();
        for (let i = 0; i < 4; i++) look(); // за это время до дороги долетят первые капли и брызги
      },
    ],
    k => load.at(k),
  );
  await pace.measure();
  snd.open();
  menu();
  requestAnimationFrame(now => {
    frame(now);
    load.done();
  });
  window.__ready = true;
})().catch(e => {
  console.error('BOOT', e.stack || e);
  ui.fatal('Ошибка при запуске: ' + (e.message || e));
});
