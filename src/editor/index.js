// Мастерская в самой игре: G — полёт, Tab — рисовать дороги. Выход возвращает в заезд на ту же секунду.
import { el } from '../ui/list.js';
import { Flight } from './flight.js';
import { Shop } from './shop.js';

const NAMES = {
    hw: 'КАД',
    knot: 'КАД',
    fork: 'развилка',
    ramp: 'съезд',
    grove: 'сосны',
    alley: 'аллея',
    bridge: 'мост',
    field: 'поле',
  },
  FROM = ['run', 'crash', 'pause', 'menu', 'tour'], // откуда можно улететь
  SHOT = [0, 0.5, 1], // насколько видно снимок поверх игры
  num = (v, n = 0) => v.toFixed(n).replace('.', ',').replace('-', '−');

/** Подключить: go — переходы игры { calm — убрать страницу, back(куда, заново) — вернуться туда, откуда пришли } */
export function editor({ G, kit, ui, store, keys, canvas, go }) {
  const T = kit.track,
    fly = new Flight(),
    shot = { node: null, k: 0 };
  let mode = '', // fly — полёт, plan — рисуем
    from = '',
    note = null;

  // ---------- полёт
  const caption = () => {
      const s = fly.s,
        k = T.curv(s),
        up = fly.p.y - T.val('Y', s);
      return [
        `${NAMES[T.on(s).type] ?? T.on(s).type}, метр ${num(s)}`,
        Math.abs(k) > 1 / 4000 ? `радиус ${num(1 / Math.abs(k))} м` : 'прямая',
        `уклон ${num(T.grade(s) * 100, 1)} %`,
        `высота ${num(up, up < 10 ? 1 : 0)} м`,
        `${num(fly.v)} м/с`,
      ].join(' · ');
    },
    take = () => {
      mode = 'fly';
      G.fly = fly;
      fly.held.clear();
      fly.wide = false;
      fly.fill = 0;
      note?.remove();
      note = el(
        `<div class="fly" role="status"><p></p><p>W A S D — лететь, Q E — ниже и выше, колесо — скорость, Shift — быстрее<br>F — снимок для сравнения, Enter — скопировать место, ${fly.bare ? 'L — фары, 1 2 — другая дорога, G — к плану' : 'G — вернуться'}</p></div>`,
      );
      ui.root.append(note);
      lock();
    },
    look = () => {
      if (mode || !FROM.includes(G.state)) return;
      from = G.state;
      go.calm();
      G.state = 'pause';
      fly.from(T, G.at, G.eye, G.q);
      fly.bare = false;
      take();
    },
    land = () => {
      G.fly = null;
      G.cut = true;
      mode = '';
      note?.remove();
      note = null;
      see(0);
      document.exitPointerLock?.();
    },
    close = () => {
      const own = fly.bare;
      land();
      if (own) plan();
      else go.back(from);
    };
  /** Мышь крутит камеру без нажатия, если браузер разрешил её захватить; иначе — с нажатой кнопкой */
  const lock = () => {
    try {
      canvas.requestPointerLock?.()?.catch?.(() => {});
    } catch {
      /* внутри чужой страницы нельзя */
    }
  };

  // ---------- мастерская
  const shop = new Shop({
      ...{ G, kit, ui, store, fly },
      go: {
        look: () => {
          fly.bare = true;
          take();
        },
        ride: () => (mode = ''),
        home: () => home(),
      },
    }),
    plan = () => {
      if (mode === 'plan') return home();
      if (mode === 'fly') {
        const over = !fly.bare;
        land();
        if (over) G.state = from;
      }
      if (!shop.on && !FROM.includes(G.state)) return;
      go.calm();
      shop.open(G.state);
      mode = 'plan';
    },
    home = () => {
      const fresh = !!shop.driven,
        to = shop.leave();
      mode = '';
      go.back(to, fresh);
    };

  // ---------- снимок поверх игры: место подбирают так, чтобы он совпал
  const see = k => {
      shot.k = k;
      if (shot.node) shot.node.style.opacity = SHOT[k];
      if (shot.node && k && !shot.node.isConnected) ui.root.prepend(shot.node);
      if (!k) shot.node?.remove();
    },
    load = file => {
      if (!file?.type.startsWith('image/')) return;
      shot.node?.remove();
      shot.node = el('<img class="shot" alt="снимок для сравнения">');
      shot.node.src = URL.createObjectURL(file);
      see(1);
    },
    photo = () => {
      if (shot.node) return see((shot.k + 1) % SHOT.length);
      // вне страницы поле молчит, а мышь, захваченная полётом, не даёт выбрать файл
      const pick = el('<input type="file" accept="image/*" hidden>'),
        done = () => pick.remove();
      pick.addEventListener('change', () => {
        load(pick.files[0]);
        done();
      });
      pick.addEventListener('cancel', done);
      document.exitPointerLock?.();
      ui.root.append(pick);
      pick.click();
    };
  addEventListener('dragover', e => mode && e.preventDefault());
  addEventListener('drop', e => {
    if (!mode) return;
    e.preventDefault();
    load(e.dataTransfer.files[0]);
  });

  // ---------- буфер обмена
  const copy = (text, said) => {
    const old = () => {
      const t = el('<textarea style="position:fixed;opacity:0"></textarea>');
      t.value = text;
      document.body.append(t);
      t.select();
      document.execCommand('copy');
      t.remove();
    };
    if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).catch(old);
    else old();
    ui.toast(said);
  };
  addEventListener('paste', e => {
    if (!mode) return;
    let d;
    try {
      d = JSON.parse(e.clipboardData.getData('text'));
    } catch {
      return;
    }
    if (mode === 'plan' && Array.isArray(d.P)) shop.put(d);
    else if (mode === 'fly' && d.cam && d.look) {
      if (d.seed !== G.seed) return ui.toast('это место на другой трассе');
      fly.p.set(...d.cam);
      [fly.yaw, fly.pitch] = d.look;
      fly.s = d.s;
      G.cut = true;
    }
  });

  addEventListener('mousemove', e => {
    if (mode !== 'fly' || (document.pointerLockElement !== canvas && !e.buttons)) return;
    fly.turn(e.movementX * 0.0022, e.movementY * 0.0022);
  });
  addEventListener('wheel', e => mode === 'fly' && fly.wheel(-Math.sign(e.deltaY)), { passive: true });
  canvas.addEventListener('pointerdown', e => mode === 'fly' && e.button === 0 && lock());
  addEventListener('blur', () => fly.held.clear());

  keys.on('KeyG', look);
  keys.on('Tab', e => {
    e?.preventDefault?.();
    plan();
  });
  return {
    ...{ fly, look, home, shop: plan },
    shopping: shop,
    /** Клавиша. true — игре её не отдаём */
    key(c, e) {
      if (mode === 'plan') {
        if (c === 'Tab') home();
        else if (c === 'KeyC')
          copy(JSON.stringify(shop.road), 'дорога скопирована: вставь её в сообщение или обратно в план');
        else if (!shop.key(c)) return false;
      } else if (mode === 'fly') {
        if (c === 'KeyG' || c === 'Escape') close();
        else if (c === 'Tab') plan();
        else if (c === 'Enter') copy(fly.place(G.seed, T.only), 'место скопировано: вставь его в сообщение');
        else if (c === 'KeyF') photo();
        else if (c === 'KeyL') fly.lamp = (fly.lamp + 1) % 3;
        else if (fly.bare && (c === 'Digit1' || c === 'Digit2')) shop.turn(+(c === 'Digit2'));
        else fly.held.add(c);
      } else return false;
      e?.preventDefault?.();
      return true;
    },
    up(c) {
      fly.held.delete(c);
      shop.keyUp(c);
    },
    /** Раз в кадр, до сборки кадра */
    step(dt) {
      if (mode === 'plan') shop.step(dt);
      else if (mode === 'fly') {
        fly.step(dt);
        note.firstChild.textContent = caption();
      }
    },
  };
}
