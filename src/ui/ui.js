// Меню, пауза и итоги — обычный HTML поверх кадра.
import { fmt, km } from './osd.js';
const el = h => {
  const t = document.createElement('template');
  t.innerHTML = h.trim();
  return t.content.firstChild;
};
const men = '<div class="men" aria-hidden="true">' + '<i></i>'.repeat(12) + '</div>';
export const FRAMED = (() => {
  try {
    return self !== top;
  } catch {
    return true;
  }
})(); // внутри чужой страницы скачивать нельзя, клип не предлагаем
const KEYS = `<dl class="keys"><dt>← → или A D</dt><dd>руль</dd><dt>↑ ↓ или W S</dt><dd>газ и тормоз; стоишь и держишь ↓ — задний ход</dd><dt>Пробел</dt><dd>ручник</dd><dt>Q E</dt><dd>передача ниже и выше, T вернёт автомат</dd><dt>F</dt><dd>моргнуть дальним: уступят полосу</dd><dt>L</dt><dd>выключить фары: полиции труднее найти</dd><dt>H</dt><dd>сигнал</dd><dt>C</dt><dd>камера: салон, капот, сзади</dd><dt>Z X B</dt><dd>посмотреть влево, вправо и назад</dd><dt>P</dt><dd>пауза</dd><dt>R</dt><dd>сразу заново</dd>${FRAMED ? '' : '<dt>V</dt><dd>записать клип</dd>'}<dt>U</dt><dd>убрать надписи</dd></dl><p class="tch">Палец слева или справа: руль. Внизу по центру: тормоз. Верхний край: пауза. Газ держится сам.</p>`;
export const clock = t => `${(t / 60) | 0}:${String((t % 60) | 0).padStart(2, '0')}`;

export class Ui {
  constructor(root) {
    this.root = root;
    this.on = {};
    this.el = {};
    root.addEventListener('click', e => {
      const b = e.target.closest('[data-a]');
      if (b) {
        b.blur();
        this.on[b.dataset.a]?.(b);
      }
    });
  }
  show(n, html) {
    for (const k in this.el) this.el[k].remove();
    this.el = {};
    if (!n) return;
    const e = (this.el[n] = el(html));
    this.root.append(e);
    this.cur = n;
  }
  hide() {
    this.show(null);
    this.cur = null;
  }
  opts(s) {
    const b = (a, t, v) => `<button class="t" data-a="${a}" aria-pressed="${!!v}">${t}</button>`;
    return `<div class="b">${b('snd', 'звук', s.vol)}${b('mus', 'музыка', s.music)}${b('grn', 'зерно', s.grain)}${b('sway', 'качка', s.sway)}${b('help', 'помощь водителя', s.help)}</div>`;
  }
  menu(s, code) {
    const b = s.best;
    this.show(
      'menu',
      `<section class="p"><h1>ШАШКИ</h1>${men}<p>Обгоняй вплотную: растёт серия и множитель. Удар сжигает серию, сильный удар заканчивает заезд.</p>${b ? `<dl><dt>рекорд</dt><dd class="rec">${fmt(b.score)}</dd><dt>дистанция</dt><dd>${km(b.dist)} км</dd></dl>` : ''}<div class="b"><button class="go" data-a="go">Поехали <kbd>Enter</kbd></button><button data-a="road">трасса ${code}</button></div>${KEYS}${this.opts(s)}</section>`,
    );
  }
  pause(s) {
    this.show(
      'pause',
      `<section class="p"><h2>ПАУЗА</h2><div class="b"><button class="go" data-a="resume">Продолжить <kbd>P</kbd></button><button data-a="again">Заново <kbd>R</kbd></button><button data-a="menu">В меню</button></div>${KEYS}${this.opts(s)}</section>`,
    );
  }
  over(r, s) {
    this.show(
      'over',
      `<section class="p">${r.bust ? '<h2>ОСТАНОВИЛИ</h2>' : ''}${r.record ? `<div class="rec">НОВЫЙ РЕКОРД${r.prev ? `, было ${fmt(r.prev)}` : ''}</div>` : `<div style="color:var(--dim)">рекорд ${fmt(s.best?.score || 0)}</div>`}<div class="sc">${fmt(r.score)}</div><dl><dt>дистанция</dt><dd>${km(r.dist)} км за ${clock(r.time)}</dd><dt>обогнал</dt><dd>${r.taken}</dd><dt>лучшая серия</dt><dd>${r.combo}${r.combo >= 12 ? ', дамка' : ''}</dd><dt>максимум</dt><dd>${Math.round(r.top)} км/ч</dd>${r.fines ? `<dt>штрафов с камер</dt><dd>${r.fines}</dd>` : ''}</dl><div class="b"><button class="go" data-a="again">Ещё раз <kbd>Enter</kbd></button><button data-a="road2">Другая трасса</button><button data-a="menu">В меню</button></div></section>`,
    );
  }
  toast(t, ms = 2200) {
    this.t?.remove();
    this.t = el(`<div class="toast" role="status">${t}</div>`);
    this.root.append(this.t);
    clearTimeout(this.tt);
    this.tt = setTimeout(() => this.t?.remove(), ms);
  }
  fatal(t) {
    this.root.append(el(`<div class="warn"><h2>Не запускается</h2><p>${t}</p></div>`));
  }
}
