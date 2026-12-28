// Надпись поверх видео: дата, REC, счёт и ряд шашек. Рисуется в canvas и впечатывается в кадр вместе с зерном.
// Видно только то, что нужно сейчас: скорость показывают приборы, а кузов напоминает о себе, когда побит.
import * as THREE from 'three';
import { CAM, DASH } from './font.js';
import { setting } from '../game/settings.js';
import { face } from './faces.js';
import { draw as notes } from './notes.js';

setting({
  id: 'game.hud',
  label: 'Надписи в заезде',
  hint: 'Меньше: из салона скорость видно только на приборах',
  kind: 'pick',
  options: [
    ['off', 'нет'],
    ['less', 'меньше'],
    ['full', 'все'],
  ],
  def: 'less',
  on: (v, { G }) => {
    G.hud = v;
  },
});

const INK = 'rgba(238,240,236,.96)',
  DIM = 'rgba(238,240,236,.68)',
  RED = '#e2341f',
  AMBER = '#ffb347',
  LOW = 760, // высота холста у широкого экрана: от неё считаются все размеры
  EDGE = 34; // поле от края
const p2 = n => String(n).padStart(2, '0');
export const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u00a0');
export const km = m => (m / 1000).toFixed(2).replace('.', ',');

/** Вырез и скруглённые углы экрана: сверху, справа, снизу, слева, в точках окна */
let probe;
function insets() {
  if (!probe) {
    probe = document.createElement('div');
    probe.style.cssText =
      'position:fixed;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top) env(safe-area-inset-right) env(safe-area-inset-bottom) env(safe-area-inset-left)';
    document.body.append(probe);
  }
  const s = getComputedStyle(probe);
  return [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(v => parseFloat(v) || 0);
}

export class Osd {
  constructor() {
    this.c = document.createElement('canvas');
    this.g = this.c.getContext('2d');
    this.tex = new THREE.CanvasTexture(this.c);
    this.tex.colorSpace = THREE.NoColorSpace;
    this.tex.generateMipmaps = false;
    this.tex.minFilter = THREE.LinearFilter;
    this.tex.premultiplyAlpha = true;
    this.pop = [];
    this.shown = 0; // счёт, который сейчас на экране
    this.low = 0; // под ним, отсюда идут новые очки
    this.acc = 1;
    this.size(16 / 9);
  }
  /** Холст той же формы, что и экран: на узком телефоне он выше, а буквы не сплющены */
  size(asp) {
    const w = Math.round(Math.max(540, LOW * asp) / 2) * 2,
      h = Math.round(w / asp / 2) * 2,
      k = w / Math.max(1, document.documentElement.clientWidth); // единиц холста в точке окна
    // поля: обычные, а у выреза — сразу за ним
    this.pad = insets().map(v => Math.max(EDGE, v * k + (v ? 6 : 0)));
    if (w === this.c.width && h === this.c.height) return;
    this.c.width = this.W = w;
    this.c.height = this.H = h;
    this.tex.dispose();
    this.acc = 1;
  }
  say(t, sub, big) {
    this.pop.push({ t, sub, big, k: 0 });
    if (this.pop.length > 3) this.pop.shift();
    this.acc = 1;
  }
  clear() {
    this.pop.length = 0;
    this.acc = 1;
  }
  text(s, x, y, px, o = {}) {
    const g = this.g;
    g.font = `${o.w || 500} ${px}px ${o.f || DASH}`;
    g.textAlign = o.a || 'left';
    g.textBaseline = 'alphabetic';
    g.lineJoin = 'round';
    g.lineWidth = px * 0.07 + 1.2;
    g.strokeStyle = 'rgba(0,0,0,.42)';
    g.strokeText(s, x, y);
    g.fillStyle = o.c || INK;
    g.fillText(s, x, y);
    return g.measureText(s).width;
  }
  /** Шашка в ряду серии: взятая красная, после двенадцатой ряд становится дамочным */
  piece(x, y, r, on, king) {
    const g = this.g;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = on ? (king ? '#e9e4d6' : RED) : 'rgba(0,0,0,.26)';
    g.fill();
    if (!on) {
      g.lineWidth = 1.3;
      g.strokeStyle = 'rgba(238,240,236,.3)';
      g.stroke();
      return;
    }
    g.beginPath();
    g.arc(x, y, r * 0.56, 0, 7);
    g.strokeStyle = king ? RED : 'rgba(60,8,4,.55)';
    g.lineWidth = king ? 2.4 : 1.6;
    g.stroke();
  }
  /** Соперник: аватарка, имя и сколько очков до его рекорда. Кольцо вокруг аватарки замыкается, когда рекорд взят */
  rival(q, x, y, left) {
    const g = this.g,
      r = 21,
      img = face(q.who.face),
      sub = q.text ?? `ещё ${fmt(q.left)}`;
    g.font = `600 24px ${DASH}`;
    let w = g.measureText(q.who.name).width;
    g.font = `500 18px ${DASH}`;
    w = Math.max(w, g.measureText(sub).width) + 2 * r + 14;
    if (!left) x -= w / 2;
    const cx = x + r,
      cy = y + r + 1;
    if (img.complete && img.naturalWidth) {
      g.save();
      g.beginPath();
      g.arc(cx, cy, r - 3, 0, 7);
      g.clip();
      g.drawImage(img, cx - r, cy - r, 2 * r, 2 * r);
      g.restore();
    }
    g.lineWidth = 2;
    for (const [k, c] of [
      [1, 'rgba(238,240,236,.26)'],
      [q.k, AMBER],
    ]) {
      if (k <= 0) continue;
      g.beginPath();
      g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + 2 * Math.PI * k);
      g.strokeStyle = c;
      g.stroke();
    }
    this.text(q.who.name, x + 2 * r + 14, y + 19, 24, { w: 600 });
    this.text(sub, x + 2 * r + 14, y + 39, 18, { c: q.text ? AMBER : DIM });
  }
  /** Погоня: пять делений розыска и тонкая полоса — сколько осталось до «оторвался» или до «остановили» */
  wanted(q, x, y) {
    const g = this.g,
      on = Date.now() % 700 < 350,
      w = 20,
      st = w + 4;
    for (let i = 0; i < 5; i++) {
      g.fillStyle = i >= q.level ? 'rgba(238,240,236,.24)' : q.search ? DIM : i % 2 === (on ? 0 : 1) ? RED : '#3f78ff';
      g.fillRect(x + i * st, y - 9, w, 5);
    }
    const L = 5 * st - 4,
      hold = q.hold > 0.02,
      k = hold ? q.hold : q.cool;
    this.text(
      hold ? 'останавливают' : q.search ? 'ищут' : q.near < 400 ? `${Math.round(q.near)} м` : 'погоня',
      x + L + 12,
      y,
      20,
      { c: hold ? '#ff5a3c' : INK },
    );
    if (k > 0.02) {
      g.fillStyle = hold ? '#ff5a3c' : INK;
      g.fillRect(x, y + 1, L * k, 2);
    }
  }
  draw(dt, h) {
    // обновление 15 раз в секунду — как у настоящей камеры
    for (const p of this.pop) p.k += dt;
    this.pop = this.pop.filter(p => p.k < 1.7);
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    this.g.clearRect(0, 0, this.W, this.H);
    this.tex.needsUpdate = true;
    if (h.hide) return;
    this.up = h.play && h.dials && this.W < 760 ? 86 : 0; // узкий кадр: всё, что по центру внизу, встаёт над скоростью
    if (h.notes)
      notes(this, h.notes(), this.W - this.pad[1], this.pad[0]); // на месте даты и REC
    else this.stamp(h);
    if (h.play) this.ride(h);
    if (h.line)
      this.text(h.line, this.W / 2, this.H - this.pad[2] - this.up - (h.combo > 0 ? 72 : 26), 25, {
        a: 'center',
        c: INK,
      });
    if (h.play) this.calls(h);
  }
  /** Правый верхний угол: что пишет сама камера */
  stamp(h) {
    const g = this.g,
      [m, right] = this.pad,
      W = this.W - right,
      d = new Date(),
      o = -d.getTimezoneOffset(),
      z = (o < 0 ? '-' : '+') + p2((Math.abs(o) / 60) | 0) + p2(Math.abs(o) % 60),
      f = { a: 'right', f: CAM },
      t = h.time | 0;
    this.text(
      `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${z}`,
      W,
      m + 13,
      16,
      f,
    );
    const w = this.text(h.rec ? `REC ${p2((t / 60) | 0)}:${p2(t % 60)}` : 'STBY', W, m + 36, 16, f);
    if (h.rec && d.getMilliseconds() < 620) {
      g.beginPath();
      g.arc(W - w - 13, m + 30.5, 5, 0, 7);
      g.fillStyle = RED;
      g.fill();
    }
    this.text(`КАМ 64 ${h.code}`, W, m + 58, 14, { ...f, c: DIM });
  }
  ride(h) {
    const W = this.W,
      [top, right, bottom, m] = this.pad,
      H = this.H - bottom,
      g = this.g,
      beat = h.best && h.score > h.best;
    // счёт не прыгает, а набегает: видно, как к нему прибавилось
    this.shown =
      h.score < this.shown ? h.score : Math.min(h.score, this.shown + Math.max(4, (h.score - this.shown) * 0.3));
    this.text(fmt(this.shown), m, top + 34, 52, { w: 700 });
    this.text(`${km(h.dist)} км${h.best ? ` · рекорд ${fmt(h.best)}` : ''}`, m + 1, top + 60, 20, {
      c: beat ? AMBER : DIM,
    });
    if (h.chase) this.wanted(h.chase, m + 1, top + 94);
    this.low = top + (h.chase ? 130 : 94);
    if (h.rival) {
      // на узком экране середина занята счётом: соперник встаёт под ним
      const slim = W < 760;
      this.rival(h.rival, slim ? m : W / 2, slim ? this.low - 14 : top, slim);
      if (slim) this.low += 64;
    }
    if (h.dials) {
      const w = this.text(String(Math.round(h.kmh)), m, H, 74, { w: 700 });
      this.text('км/ч', m + w + 10, H, 21, { c: DIM });
      if (h.gear) this.text(String(h.gear), m + w + 10, H - 25, 26, { w: 700, c: h.gear === 'R' ? AMBER : INK });
    }
    const hp = Math.max(0, 100 - h.dmg);
    if (h.sore)
      this.text(`кузов ${Math.round(hp)} %`, W - right, H, 22, {
        a: 'right',
        c: hp < 35 ? '#ff5a3c' : hp < 70 ? AMBER : INK,
      });
    if (h.combo > 0) {
      const n = 12,
        r = 9,
        st = 23,
        x0 = W / 2 - ((n - 1) * st) / 2,
        y = H - 22 - this.up,
        king = h.combo >= 12;
      for (let i = 0; i < n; i++) this.piece(x0 + i * st, y, r, i < h.combo, king);
      g.fillStyle = 'rgba(238,240,236,.24)';
      g.fillRect(x0 - r, y + r + 7, (n - 1) * st + 2 * r, 2);
      g.fillStyle = INK;
      g.fillRect(x0 - r, y + r + 7, ((n - 1) * st + 2 * r) * h.left, 2);
      this.text(
        '×' + (h.mult % 1 ? h.mult.toFixed(2).replace(/0$/, '').replace('.', ',') : h.mult),
        x0 + n * st - 2,
        y + 9,
        30,
        { w: 700 },
      );
    }
  }
  /** «Впритирку», «фук» и прочее, что случилось только что: строка под счётом, куда это и прибавилось */
  calls() {
    const g = this.g,
      m = this.pad[3] + 1;
    let y = this.low;
    for (let i = this.pop.length - 1; i >= 0; i--) {
      const p = this.pop[i],
        come = Math.min(1, p.k * 7),
        gone = Math.min(1, (1.7 - p.k) * 4),
        last = i === this.pop.length - 1,
        plus = p.sub?.[0] === '+';
      g.globalAlpha = come * gone * (last ? 1 : 0.5);
      // новое встаёт снизу, старое уходит вверх, в счёт
      const at = y + (1 - come) * 8 - (1 - gone) * 10,
        w = this.text(plus ? p.sub : p.t, m, at, last ? 28 : 22, { w: 700, c: p.big ? AMBER : INK });
      if (plus || p.sub) this.text((plus ? p.t : p.sub).toLowerCase(), m + w + 10, at, last ? 21 : 18, { c: DIM });
      y += last ? 30 : 24;
    }
    g.globalAlpha = 1;
  }
}
