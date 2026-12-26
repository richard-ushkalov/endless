// Клавиатура, геймпад, касания и наклон телефона сводятся к одному набору осей.
import { setting } from '../game/settings.js';
import { FINGER } from './phone.js';
import { Tilt } from './tilt.js';

// кнопка геймпада → что она значит. Крестовина и левый стик ходят по меню, за рулём их слова никто не слушает
const PAD = [
  [0, 'Enter'],
  [1, 'PadB'],
  [2, 'KeyF'],
  [3, 'KeyC'],
  [4, 'KeyQ'],
  [5, 'KeyE'],
  [8, 'KeyR'],
  [9, 'PadStart'],
  [12, 'PadUp', 1, -1],
  [13, 'PadDown', 1, 1],
  [14, 'PadLeft', 0, -1],
  [15, 'PadRight', 0, 1],
];

const phone = () => FINGER && 'DeviceOrientationEvent' in window;
setting({
  id: 'ctl.touch',
  at: 1,
  label: 'Руль на телефоне',
  hint: 'Наклон: держишь телефон, как баранку. Касания: левый и правый край экрана',
  kind: 'pick',
  options: [
    ['tilt', 'наклон'],
    ['tap', 'касания'],
  ],
  def: 'tilt',
  show: phone,
  on: (v, { inp }) => {
    inp.way = v;
    if (navigator.userActivation?.isActive) inp.arm();
  },
});
setting({
  id: 'ctl.tilt',
  at: 2,
  label: 'Наклон до упора',
  hint: 'Меньше угол — острее руль',
  kind: 'range',
  min: 14,
  max: 44,
  step: 2,
  unit: '°',
  def: 26,
  show: phone,
  on: (v, { inp }) => {
    inp.tilt.full = v;
  },
});

export class Input {
  constructor(el) {
    this.k = new Set();
    this.on = {};
    this.touch = new Map(); // палец → что под ним: l, r, brake или glass
    this.isTouch = FINGER;
    this.tilt = new Tilt();
    this.way = 'tap'; // чем рулят на телефоне
    this.pad = {};
    this.el = el;
    const map = {
      ArrowUp: 'up',
      KeyW: 'up',
      ArrowDown: 'dn',
      KeyS: 'dn',
      ArrowLeft: 'l',
      KeyA: 'l',
      ArrowRight: 'r',
      KeyD: 'r',
      Space: 'hb',
      KeyZ: 'll',
      KeyX: 'lr',
      KeyB: 'lb',
    };
    // взгляд мышью: держишь правую кнопку — камера поворачивается, отпустил — вернулась
    const mouse = (this.mouse = { x: 0, y: 0, hold: false });
    el.addEventListener('contextmenu', e => e.preventDefault());
    el.addEventListener('pointerdown', e => {
      if (e.pointerType !== 'mouse' || e.button !== 2) return;
      mouse.hold = true;
      el.setPointerCapture?.(e.pointerId);
    });
    addEventListener('pointermove', e => {
      if (!mouse.hold) return;
      mouse.x = Math.max(-2.6, Math.min(2.6, mouse.x + e.movementX * 0.0045));
      mouse.y = Math.max(-0.55, Math.min(0.42, mouse.y - e.movementY * 0.0035));
    });
    const drop = () => {
      mouse.hold = false;
      mouse.x = mouse.y = 0;
    };
    addEventListener('pointerup', e => e.button === 2 && drop());
    addEventListener('pointercancel', drop);
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.target?.type === 'url') return; // пишут адрес, а не рулят
      this.isTouch = false; // у ноутбука бывает и сенсорный экран: чем тронули последним, тем и рулят
      const a = map[e.code];
      const ui = e.target?.closest?.('button,input,a');
      if (a) {
        if (!(ui && e.code === 'Space')) {
          this.k.add(a);
          if (!ui || a !== 'hb') e.preventDefault();
        }
      }
      if (!e.repeat) this.on.key?.(e.code, e);
    });
    addEventListener('keyup', e => {
      const a = map[e.code];
      if (a) this.k.delete(a);
      this.on.up?.(e.code);
    });
    addEventListener('blur', () => {
      this.k.clear();
      drop();
      this.on.blur?.();
    });
    addEventListener(
      'pointerdown',
      e => {
        if (e.pointerType === 'touch') this.isTouch = true;
      },
      { passive: true },
    );
    el.addEventListener(
      'touchstart',
      e => {
        for (const q of e.changedTouches) {
          const z = this.zone(q);
          if (z === 'top') this.on.key?.('KeyP', {});
          else {
            this.touch.set(q.identifier, z);
            if (z === 'glass') this.on.key?.('KeyF', {});
          }
        }
        e.preventDefault();
      },
      { passive: false },
    );
    el.addEventListener(
      'touchmove',
      e => {
        for (const q of e.changedTouches) {
          const z = this.zone(q);
          // палец, который начал рулить или тормозить, не моргает и не ставит паузу, если съехал выше
          if (this.touch.has(q.identifier) && z !== 'top' && z !== 'glass') this.touch.set(q.identifier, z);
        }
        e.preventDefault();
      },
      { passive: false },
    );
    // касание засчитываем, когда палец убран: iPhone считает нажатием только это
    el.addEventListener('touchend', () => this.on.tap?.());
    for (const n of ['touchend', 'touchcancel'])
      el.addEventListener(n, e => {
        for (const q of e.changedTouches) this.touch.delete(q.identifier);
      });
  }
  /** Что под пальцем: верхний край — пауза, середина стекла — моргнуть, под ней тормоз, по бокам руль */
  zone(q) {
    const b = this.el.getBoundingClientRect(), // не окно: на телефоне часть окна бывает под панелями браузера
      x = (q.clientX - b.left) / b.width,
      y = (q.clientY - b.top) / b.height;
    if (y < 0.14) return 'top';
    if (Math.abs(x - 0.5) < 0.17) return y < 0.68 ? 'glass' : 'brake';
    return x < 0.5 ? 'l' : 'r';
  }
  /** Заезд начался нажатием: пора просить датчик наклона. Если он молчит, один раз скажем об этом в on.deaf */
  arm() {
    if (!this.isTouch || this.way !== 'tilt') return;
    this.tilt.start().then(ok => {
      if (ok || this.deaf) return;
      this.deaf = true;
      this.on.deaf?.();
    });
  }
  /** Чем рулят пальцы: tilt, tap или '' — играют не на телефоне */
  get hands() {
    return !this.isTouch ? '' : this.way === 'tilt' && this.tilt.steer !== null ? 'tilt' : 'tap';
  }
  rumble(s, w, ms) {
    try {
      const p = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null,
        q = v => Math.min(1, Math.max(0, v));
      p?.vibrationActuator
        ?.playEffect?.('dual-rumble', { duration: ms, strongMagnitude: q(s), weakMagnitude: q(w) })
        ?.catch?.(() => {});
      if (this.isTouch) navigator.vibrate?.(Math.round(ms * q(s)));
    } catch {
      /* нет мотора — нет и отдачи */
    }
  }
  /** Куда игрок повернул камеру: углы в радианах, вправо и вверх, и взгляд назад */
  look() {
    const k = this.k,
      m = this.mouse,
      p = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null,
      dead = x => (Math.abs(x) < 0.14 ? 0 : ((Math.abs(x) - 0.14) / 0.86) * Math.sign(x));
    let yaw = ((k.has('lr') ? 1 : 0) - (k.has('ll') ? 1 : 0)) * 1.3 + m.x,
      pitch = m.y,
      back = k.has('lb') ? 1 : 0;
    if (p) {
      yaw += dead(p.axes[2] || 0) * 2.3;
      pitch -= dead(p.axes[3] || 0) * 0.45;
      if (p.buttons[11]?.pressed) back = 1;
    }
    return {
      yaw: Math.max(-2.6, Math.min(2.6, yaw)),
      pitch: Math.max(-0.55, Math.min(0.42, pitch)),
      back,
    };
  }
  read() {
    const k = this.k,
      o = {
        steer: (k.has('r') ? 1 : 0) - (k.has('l') ? 1 : 0),
        thr: k.has('up') ? 1 : 0,
        brk: k.has('dn') ? 1 : 0,
        hb: k.has('hb') ? 1 : 0,
      };
    if (this.isTouch) {
      const z = new Set(this.touch.values()),
        l = z.has('l'),
        r = z.has('r'),
        tilt = this.hands === 'tilt',
        stop = z.has('brake') || (tilt ? l || r : l && r); // телефоном рулят — значит, любое касание это тормоз
      o.steer = tilt ? this.tilt.steer : r - l;
      o.thr = stop ? 0 : 1; // газ держится сам
      o.brk = stop ? 1 : 0;
    }
    const p = navigator.getGamepads ? [...navigator.getGamepads()].find(Boolean) : null;
    if (p) {
      const x = p.axes[0] || 0,
        d = Math.abs(x) < 0.09 ? 0 : ((Math.abs(x) - 0.09) / 0.91) * Math.sign(x);
      if (d) o.steer = Math.sign(d) * Math.abs(d) ** 1.35;
      const b = i => p.buttons[i]?.value || 0;
      if (b(14)) o.steer = -1;
      if (b(15)) o.steer = 1;
      o.thr = Math.max(o.thr, b(7));
      o.brk = Math.max(o.brk, b(6));
      o.hb = Math.max(o.hb, b(0));
      const P = this.pad,
        now = performance.now();
      for (const [i, c, axis, way] of PAD) {
        const n = b(i) > 0.5 || (axis !== undefined && (p.axes[axis] || 0) * way > 0.6);
        // держишь крестовину — строки листаются сами
        if (n && (!P[i] || (way && now > P[i]))) {
          this.isTouch = false; // геймпад бывает и у телефона: газ тогда на курке
          this.on.pad?.();
          this.on.key?.(c, {});
          P[i] = now + (P[i] ? 130 : 420);
        }
        if (!n && P[i]) {
          this.on.up?.(c);
          P[i] = 0;
        }
      }
    }
    return o;
  }
}
