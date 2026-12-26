// Клавиатура, геймпад и касания сводятся к одному набору осей.
export class Input {
  constructor(el) {
    this.k = new Set();
    this.on = {};
    this.touch = new Map();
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
    const t = (e, d) => {
      for (const q of e.changedTouches)
        d ? this.touch.set(q.identifier, [q.clientX, q.clientY]) : this.touch.delete(q.identifier);
    };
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
        if (e.changedTouches[0].clientY < innerHeight * 0.14) this.on.key?.('KeyP', {});
        else {
          t(e, 1);
          this.on.tap?.();
        }
        e.preventDefault();
      },
      { passive: false },
    );
    el.addEventListener(
      'touchmove',
      e => {
        t(e, 1);
        e.preventDefault();
      },
      { passive: false },
    );
    for (const n of ['touchend', 'touchcancel']) el.addEventListener(n, e => t(e, 0));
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
      o.thr = 1;
      const W = innerWidth,
        H = innerHeight;
      for (const [x, y] of this.touch.values()) {
        if (y > H * 0.72 && Math.abs(x - W / 2) < W * 0.18) {
          o.thr = 0;
          o.brk = 1;
        } else o.steer = x < W / 2 ? -1 : 1;
      }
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
      const P = this.pad;
      for (const [i, c] of [
        [0, 'Enter'],
        [9, 'PadStart'],
        [3, 'KeyC'],
        [2, 'KeyF'],
        [1, 'KeyH'],
        [8, 'KeyR'],
        [4, 'KeyQ'],
        [5, 'KeyE'],
      ]) {
        const n = b(i) > 0.5;
        if (n && !P[i]) this.on.key?.(c, {});
        if (!n && P[i]) this.on.up?.(c);
        P[i] = n;
      }
    }
    return o;
  }
}
