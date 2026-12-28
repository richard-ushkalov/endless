// Меню, пауза, итоги и настройки. Это меню самой камеры: строки поверх записи, без окон и рамок.
// Стоянка — обычный кадр, главное действие висит на ручке двери.
import { fmt, km } from './osd.js';
import { el, List } from './list.js';
import { Tag } from './tag.js';
import { GROUPS } from '../game/settings.js';
import { FINGER as TOUCH, HOMELY } from './phone.js';

export const FRAMED = (() => {
  try {
    return self !== top;
  } catch {
    return true;
  }
})(); // внутри чужой страницы скачивать нельзя, клип не предлагаем
const KEYS = [
  ['← →', 'руль'],
  ['↑ ↓', 'газ и тормоз; стоишь и держишь ↓ — поедешь назад'],
  ['Пробел', 'ручник'],
  ['Q E', 'передача ниже и выше, T — снова автомат'],
  ['F', 'моргнуть дальним: уступят полосу'],
  ['L', 'погасить фары: полиции труднее найти'],
  ['H', 'сигнал'],
  ['C', 'камера: салон или капот'],
  ['Z X B', 'взгляд влево, вправо и назад; мышью — с правой кнопкой'],
  ['P', 'пауза'],
  ['R', 'сразу заново'],
  FRAMED ? null : ['V', 'записать клип'],
  ['U', 'убрать надписи'],
  ['G', 'полёт: время стоит, камера летает'],
  ['Tab', 'мастерская: нарисовать свою дорогу и проехать по ней'],
].filter(Boolean);
const FINGERS = tilt =>
  [
    ...(tilt
      ? [
          ['наклон', 'руль: держи телефон, как баранку'],
          ['коснись', 'тормоз; стоишь и держишь — поедешь назад'],
        ]
      : [
          ['слева, справа', 'руль'],
          ['внизу по центру', 'тормоз; стоишь и держишь — поедешь назад'],
        ]),
    ['середина стекла', 'моргнуть дальним: уступят полосу'],
    ['верхний край', 'пауза, камера и настройки'],
    ['газ', 'держится сам'],
    HOMELY ? ['без панелей', 'Поделиться → На экран «Домой»'] : null,
  ].filter(Boolean);
export const clock = t => `${(t / 60) | 0}:${String((t % 60) | 0).padStart(2, '0')}`;
const dl = a => `<dl>${a.map(([k, v]) => `<dt>${k}</dt><dd>${v}</dd>`).join('')}</dl>`;

export class Ui {
  constructor(root) {
    this.root = root;
    this.on = {};
    this.cur = null; // какая страница открыта
    this.list = null;
    this.tag = null;
    this.touch = TOUCH;
  }
  bind(set, store) {
    this.set = set;
    this.store = store;
  }
  /** Открыть страницу. back — что показать по Esc */
  page(name, { rows = [], top = '', cls = '', label = '', back = null, first = null }) {
    this.hide();
    const n = el(
        `<section class="p ${cls}" data-page="${name}" aria-label="${label}">${top}<div class="at"></div><p class="hint" aria-live="polite"></p></section>`,
      ),
      list = new List(rows, { set: this.set, hint: n.querySelector('.hint'), first });
    n.querySelector('.at').replaceWith(list.node);
    if (first) n.append(first.node);
    this.root.append(n);
    this.node = n;
    this.list = list;
    this.cur = name;
    this.back = back;
  }
  hide() {
    this.node?.remove();
    this.node = this.list = this.cur = this.back = this.tag = null;
  }
  /** Клавиша для открытой страницы. true — игре её не отдаём */
  key(c) {
    if (!this.list) return false;
    if (c === 'Escape' || c === 'KeyP' || c === 'PadBack') {
      if (!this.back) return false;
      this.back();
      return true;
    }
    return this.list.key(c);
  }

  // ---------- страницы
  /** Стоянка у кафе. Подпись держится за ручку двери, остальное — тихие строки в углу */
  menu(code) {
    const node = el(
        `<button type="button" class="tag" data-a="go"><i></i><s></s><span>сесть в машину${TOUCH ? '' : '<kbd>Enter</kbd>'}</span></button>`,
      ),
      here = () => this.menu(code);
    this.page('menu', {
      label: 'Стоянка',
      cls: 'lot',
      top: '<h1>ШАШКИ</h1>',
      first: { node, t: 'сесть в машину', up: true, go: () => this.on.go() },
      rows: [
        {
          t: 'трасса',
          v: code,
          a: 'road',
          go: () => this.on.road(),
          hint: 'Нажми, чтобы сменить. Один номер — одна и та же дорога',
        },
        { t: 'управление', a: 'keys', go: () => this.keys(here) },
        { t: 'настройки', a: 'set', go: () => this.settings(here) },
        TOUCH ? null : { t: 'мастерская', key: 'Tab', a: 'shop', go: () => this.on.shop() },
      ],
    });
    this.tag = new Tag(node);
  }
  /** own — едут по дороге из мастерской: из паузы возвращаются в неё, а не на стоянку */
  pause(own = false) {
    const here = () => this.pause(own),
      on = this.on;
    this.page('pause', {
      label: 'Пауза',
      top: '<h2>ПАУЗА</h2>',
      back: () => on.resume(),
      rows: [
        { t: 'ехать дальше', key: 'P', a: 'resume', go: () => on.resume() },
        { t: 'заново', key: 'R', a: 'again', go: () => on.again() },
        TOUCH ? { id: 'cam.view', t: 'камера' } : null, // клавиши C у телефона нет
        { t: 'управление', a: 'keys', go: () => this.keys(here) },
        { t: 'настройки', a: 'set', go: () => this.settings(here) },
        TOUCH ? null : { t: 'мастерская', key: 'Tab', a: 'shop', go: () => on.shop() },
        own
          ? { t: 'назад в игру', a: 'home', go: () => on.home() }
          : { t: 'на стоянку', a: 'menu', go: () => on.menu() },
      ],
    });
  }
  over(r) {
    const on = this.on,
      best = this.store.best?.score || 0,
      made = r.own
        ? 'своя дорога, рекорд не считается'
        : r.record
          ? r.prev
            ? `новый рекорд, было ${fmt(r.prev)}`
            : 'первый рекорд'
          : best
            ? `рекорд ${fmt(best)}`
            : '',
      facts = [
        ['дистанция', `${km(r.dist)} км за ${clock(r.time)}`],
        ['обогнал', r.taken],
        ['лучшая серия', `${r.combo}${r.combo >= 12 ? ', дамка' : ''}`],
        ['максимум', `${Math.round(r.top)} км/ч`],
      ];
    if (r.fines) facts.push(['штрафов с камер', r.fines]);
    this.page('over', {
      label: 'Итоги',
      top: `${r.bust ? '<h2>ОСТАНОВИЛИ</h2>' : ''}<div class="sc">${fmt(r.score)}</div><p class="${r.record ? 'rec' : ''}">${made}</p>${dl(facts)}`,
      back: () => (r.own ? on.shop() : on.menu()),
      rows: r.own
        ? [
            { t: 'ещё раз', key: 'Enter', a: 'again', go: () => on.again() },
            { t: 'мастерская', key: 'Esc', a: 'shop', go: () => on.shop() },
            { t: 'назад в игру', a: 'home', go: () => on.home() },
          ]
        : [
            { t: 'ещё раз', key: 'Enter', a: 'again', go: () => on.again() },
            { t: 'другая трасса', a: 'road2', go: () => on.road2() },
            { t: 'на стоянку', key: 'Esc', a: 'menu', go: () => on.menu() },
          ],
    });
  }
  keys(back) {
    this.page('keys', {
      label: 'Управление',
      top: `<h2>УПРАВЛЕНИЕ</h2>${TOUCH ? '' : dl(KEYS).replace('<dl>', '<dl class="keys">')}${TOUCH || navigator.maxTouchPoints > 1 ? dl(FINGERS(this.set.get('ctl.touch') === 'tilt')) : ''}`,
      back,
      rows: [{ t: 'назад', key: 'Esc', a: 'back', go: back }],
    });
  }
  /** Настройки строятся из реестра: новая ручка появляется здесь сама */
  settings(back) {
    const rows = [];
    for (const [g, name] of GROUPS) {
      const ds = this.set.defs(g).filter(d => !d.show || d.show(this.set.ctx));
      if (ds.length) rows.push({ head: name }, ...ds.map(d => ({ id: d.id })));
    }
    this.page('set', {
      label: 'Настройки',
      cls: 'wide',
      top: '<h2>НАСТРОЙКИ</h2>',
      back,
      rows: [
        ...rows,
        { head: ' ' },
        {
          t: 'вернуть как было',
          a: 'reset',
          go: () => {
            for (const [g] of GROUPS) this.set.reset(g);
            this.list.show();
          },
        },
        { t: 'назад', key: 'Esc', a: 'back', go: back },
      ],
    });
  }

  /** Раз в кадр на стоянке: подпись едет за ручкой двери вместе с качкой камеры */
  track(at, pipe) {
    this.tag?.put(at, pipe);
  }
  toast(t, ms = 2200) {
    this.t?.remove();
    this.t = el(`<div class="toast" role="status">${t}</div>`);
    this.root.append(this.t);
    clearTimeout(this.tt);
    this.tt = setTimeout(() => this.t?.remove(), ms);
  }
  loading() {
    const n = el('<div class="load" role="status"><i></i><span>камера включается</span></div>');
    this.root.append(n);
    return {
      at: k => n.style.setProperty('--k', k),
      done: () => n.remove(),
    };
  }
  /** Дальше играть нельзя. again — предложить запустить страницу заново */
  fatal(t, again = false) {
    const n = el(
      `<div class="warn"><h2>${again ? 'Остановилась' : 'Не запускается'}</h2><p>${t}</p>${again ? '<button type="button" class="r on"><span>запустить снова</span></button>' : ''}</div>`,
    );
    n.querySelector('button')?.addEventListener('click', () => location.reload());
    this.root.append(n);
  }
}
