// Надпись поверх видео: дата, REC, скорость, счёт и ряд шашек. Рисуется в canvas и впечатывается в кадр.
import * as THREE from 'three';
const MONO = '"SF Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace',
  p2 = n => String(n).padStart(2, '0');
export const fmt = n => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u2009');
export const km = m => (m / 1000).toFixed(2).replace('.', ',');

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
    this.acc = 1;
    this.size(16 / 9);
  }
  size(asp) {
    const h = 760,
      w = Math.round(Math.max(520, h * asp) / 2) * 2;
    if (w === this.c.width) return;
    this.c.width = w;
    this.c.height = h;
    this.W = w;
    this.H = h;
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
    g.font = `${o.w || 500} ${px}px ${o.f || MONO}`;
    g.textAlign = o.a || 'left';
    g.textBaseline = o.b || 'alphabetic';
    g.lineJoin = 'round';
    g.lineWidth = px * 0.11 + 1.4;
    g.strokeStyle = 'rgba(0,0,0,.55)';
    g.strokeText(s, x, y);
    g.fillStyle = o.c || 'rgba(238,240,236,.94)';
    g.fillText(s, x, y);
    return g.measureText(s).width;
  }
  piece(x, y, r, on, king) {
    const g = this.g;
    g.beginPath();
    g.arc(x, y, r, 0, 7);
    g.fillStyle = on ? (king ? '#e9e4d6' : '#c8321f') : 'rgba(0,0,0,.30)';
    g.fill();
    g.lineWidth = 1.6;
    g.strokeStyle = on ? 'rgba(0,0,0,.45)' : 'rgba(235,235,230,.34)';
    g.stroke();
    if (on) {
      g.beginPath();
      g.arc(x, y, r * 0.58, 0, 7);
      g.strokeStyle = king ? 'rgba(200,50,31,.9)' : 'rgba(255,215,200,.55)';
      g.lineWidth = king ? 2.6 : 1.4;
      g.stroke();
    }
  }
  /** Погоня: пять делений розыска и тонкая полоса — сколько осталось до «оторвался» или до «остановили» */
  wanted(q, x, y, nar) {
    const g = this.g,
      on = Date.now() % 700 < 350,
      w = nar ? 15 : 19;
    for (let i = 0; i < 5; i++) {
      g.fillStyle = 'rgba(0,0,0,.4)';
      g.fillRect(x + i * (w + 5) - 1.5, y - 11.5, w + 3, 9);
      g.fillStyle =
        i >= q.level
          ? 'rgba(235,235,230,.22)'
          : q.search
            ? 'rgba(235,235,230,.7)'
            : i % 2 === (on ? 0 : 1)
              ? '#e2341f'
              : '#3f78ff';
      g.fillRect(x + i * (w + 5), y - 10, w, 6);
    }
    const L = 5 * (w + 5) - 5,
      hold = q.hold > 0.02,
      k = hold ? q.hold : q.cool;
    this.text(
      hold ? 'ОСТАНАВЛИВАЮТ' : q.search ? 'ИЩУТ' : q.near < 400 ? `${Math.round(q.near)} м` : 'ПОГОНЯ',
      x + L + 12,
      y - 2,
      nar ? 12 : 15,
      {
        c: hold ? '#ff5a3c' : 'rgba(238,240,236,.86)',
      },
    );
    if (k > 0.02) {
      g.fillStyle = 'rgba(0,0,0,.4)';
      g.fillRect(x - 1.5, y + 1.5, L + 3, 6);
      g.fillStyle = hold ? '#ff5a3c' : '#e9e4d6';
      g.fillRect(x, y + 3, L * k, 3);
    }
  }
  draw(dt, h) {
    // обновление 15 раз в секунду — как у настоящей камеры
    for (const p of this.pop) p.k += dt;
    this.pop = this.pop.filter(p => p.k < 1.5);
    this.acc += dt;
    if (this.acc < 1 / 15) return;
    this.acc = 0;
    const g = this.g,
      W = this.W,
      H = this.H,
      d = new Date(),
      m = 34;
    g.clearRect(0, 0, W, H);
    if (h.hide) {
      this.tex.needsUpdate = true;
      return;
    }
    const o = -d.getTimezoneOffset(),
      z = (o < 0 ? '-' : '+') + p2((Math.abs(o) / 60) | 0) + p2(Math.abs(o) % 60);
    const nar = W < 760;
    this.text(
      `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}:${p2(d.getSeconds())} ${z}`,
      W - m,
      m + 16,
      nar ? 14 : 18,
      { a: 'right' },
    );
    const t = h.time | 0;
    const wd = this.text(`REC ${p2((t / 60) | 0)}:${p2(t % 60)}`, W - m, m + 42, nar ? 13 : 16, {
      a: 'right',
      c: 'rgba(238,240,236,.86)',
    });
    if (d.getMilliseconds() < 620) {
      g.beginPath();
      g.arc(W - m - wd - 13, m + 36.5, 5.4, 0, 7);
      g.fillStyle = '#e2341f';
      g.fill();
    }
    if (!nar) this.text(`КАМ 64  ${h.code}`, W - m, m + 65, 14, { a: 'right', c: 'rgba(238,240,236,.62)' });
    if (h.play) {
      this.text(fmt(h.score), m, m + 34, 44, { w: 700 });
      this.text(h.best ? `рекорд ${fmt(h.best)}` : 'первый заезд', m + 2, m + 58, 15, {
        c: h.score > h.best && h.best ? '#ffb347' : 'rgba(238,240,236,.62)',
      });
      const v = String(Math.round(h.kmh));
      const w = this.text(v, m, H - m - 22, 66, { w: 700 });
      this.text('км/ч', m + w + 9, H - m - 22, 19, { c: 'rgba(238,240,236,.75)' });
      if (h.gear)
        this.text(String(h.gear), m + w + 10, H - m - 46, 24, {
          w: 700,
          c: h.gear === 'R' ? '#ffb347' : 'rgba(238,240,236,.86)',
        });
      this.text(`${km(h.dist)} км`, m + 2, H - m + 4, 18);
      if (h.chase) this.wanted(h.chase, m + 2, m + 92, nar);
      const hp = Math.max(0, 100 - h.dmg);
      this.text(`кузов ${Math.round(hp)}%`, W - m, H - m + 4, 18, {
        a: 'right',
        c: hp < 35 ? '#ff5a3c' : hp < 70 ? '#ffc46b' : undefined,
      });
      if (h.combo > 0) {
        const n = 12,
          r = nar ? 8 : 10.5,
          st = r * 2 + 5,
          x0 = W / 2 - ((n - 1) * st) / 2,
          y = H - m - 34,
          king = h.combo >= 12;
        for (let i = 0; i < n; i++) this.piece(x0 + i * st, y, r, i < h.combo, king);
        g.fillStyle = 'rgba(0,0,0,.35)';
        g.fillRect(x0 - r, y + r + 8, (n - 1) * st + 2 * r, 3);
        g.fillStyle = king ? '#e9e4d6' : '#c8321f';
        g.fillRect(x0 - r, y + r + 8, ((n - 1) * st + 2 * r) * h.left, 3);
        this.text(
          '×' + (h.mult % 1 ? h.mult.toFixed(2).replace(/0$/, '').replace('.', ',') : h.mult),
          x0 + n * st + 2,
          y + 8,
          25,
          { w: 700 },
        );
      }
    }
    if (h.line)
      this.text(h.line, W / 2, H - m - (h.combo > 0 ? 78 : 30), nar ? 14 : 17, {
        a: 'center',
        c: 'rgba(238,240,236,.8)',
      });
    let y = H * 0.235;
    for (let i = this.pop.length - 1; i >= 0; i--) {
      const p = this.pop[i],
        a = Math.min(1, p.k * 9) * Math.min(1, (1.5 - p.k) * 3);
      g.globalAlpha = a * (i === this.pop.length - 1 ? 1 : 0.5);
      const px = p.big ? 50 : 34;
      this.text(p.t, W / 2, y - (1 - Math.min(1, p.k * 9)) * 9, px, { w: 700, a: 'center', c: p.c });
      if (p.sub) this.text(p.sub, W / 2, y + px * 0.72, 20, { a: 'center', c: '#ffc46b' });
      y -= px + 30;
    }
    g.globalAlpha = 1;
    this.tex.needsUpdate = true;
  }
}
