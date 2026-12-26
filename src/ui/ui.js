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
  ['C', 'камера: салон, капот, сзади'],
  ['Z X B', 'взгляд влево, вправо и назад; мышью — с правой кнопкой'],
  ['N', 'следующая песня или станция'],
  ['P', 'пауза'],
  ['R', 'сразу заново'],
  FRAMED ? null : ['V', 'записать клип'],
  ['U', 'убрать надписи'],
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
  bind(set, store, radio) {
    this.set = set;
    this.store = store;
    this.radio = radio;
    radio.says = t => this.toast(t);
    radio.changed = () => this.cur === 'music' && this.list.show();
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
    if (this.radio) this.radio.open = false;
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
        { t: 'музыка', v: () => this.radio.title || 'нет', a: 'music', go: () => this.music(here) },
        { t: 'управление', a: 'keys', go: () => this.keys(here) },
        { t: 'настройки', a: 'set', go: () => this.settings(here) },
      ],
    });
    this.tag = new Tag(node);
  }
  pause() {
    const here = () => this.pause(),
      on = this.on;
    this.page('pause', {
      label: 'Пауза',
      top: '<h2>ПАУЗА</h2>',
      back: () => on.resume(),
      rows: [
        { t: 'ехать дальше', key: 'P', a: 'resume', go: () => on.resume() },
        { t: 'заново', key: 'R', a: 'again', go: () => on.again() },
        TOUCH ? { id: 'cam.view', t: 'камера' } : null, // клавиши C у телефона нет
        { t: 'музыка', v: () => this.radio.title || 'нет', a: 'music', go: () => this.music(here) },
        { t: 'управление', a: 'keys', go: () => this.keys(here) },
        { t: 'настройки', a: 'set', go: () => this.settings(here) },
        { t: 'на стоянку', a: 'menu', go: () => on.menu() },
      ],
    });
  }
  over(r) {
    const on = this.on,
      best = this.store.best?.score || 0,
      made = r.record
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
      back: () => on.menu(),
      rows: [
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
  /** Магнитола: пока страница открыта, она играет, даже если машина заглушена */
  music(back) {
    const R = this.radio,
      again = () => this.music(back);
    this.page('music', {
      label: 'Музыка',
      cls: 'wide',
      top: '<h2>МУЗЫКА</h2>',
      back,
      rows: [
        {
          t: 'играет',
          key: 'N',
          v: () => R.title || 'тишина',
          a: 'next',
          go: () => R.next(),
          hint: 'Следующая песня или станция',
        },
        { t: 'громкость', id: 'snd.music' },
        { head: 'станции' },
        ...R.list.map(s => ({
          t: s.name,
          v: () => (R.src === s.id ? (R.state === 'wait' ? 'ищет…' : 'играет') : ''),
          a: 's-' + s.id,
          hint: s.note,
          go: () => R.pick(s.id),
        })),
        { head: 'своё' },
        {
          t: 'выбрать файлы',
          a: 'files',
          hint: 'mp3, m4a, flac, ogg. Можно и просто перетащить в окно. Файлы остаются в браузере',
          go: () => {
            const n = el('<input type="file" accept="audio/*" multiple>');
            n.onchange = () => {
              R.add(n.files);
              if (this.cur === 'music') again();
            };
            n.click();
          },
        },
        {
          html: `<form class="url" novalidate><input type="url" placeholder="адрес интернет-радио" aria-label="Адрес потока" autocomplete="off" spellcheck="false"><button type="submit">слушать</button></form>`,
        },
        { t: 'назад', key: 'Esc', a: 'back', go: back },
      ],
    });
    const form = this.node.querySelector('form'),
      field = form.firstChild;
    field.value = R.url;
    field.addEventListener('keydown', e => {
      if (e.key !== 'Escape') return;
      field.blur();
      e.stopPropagation();
    });
    form.addEventListener('submit', e => {
      e.preventDefault();
      field.blur();
      if (R.tuneTo(field.value)) again();
    });
    R.open = true;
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
