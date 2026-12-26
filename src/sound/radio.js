// Магнитола: встроенная станция без сети, эфир из интернета и своя музыка. Чем быстрее едешь, тем громче и ярче играет.
// В сеть игра ходит только тогда, когда игрок сам выбрал живую станцию.
import { sat, smooth } from '../rng.js';
import { Bank } from './bank.js';
import { keep, kept } from './shelf.js';

/** Станции. tracks — записи внутри игры, url — живой поток: сами станции раздают эти адреса для любых плееров */
export const STATIONS = [
  {
    id: 'air',
    name: 'Ночной эфир',
    note: 'записан в игру, сеть не нужна',
    tracks: [
      { file: 'air0', name: 'Midnight Drive', by: 'Congus Bongus' },
      { file: 'air1', name: 'Cyberpunk Moonlight Sonata', by: 'Joth' },
      { file: 'air2', name: 'Hypnotic Chill', by: 'cynicmusic' },
      { file: 'air3', name: 'Night Prowler', by: 'section31' },
    ],
  },
  {
    id: 'nightride',
    name: 'Nightride FM',
    note: 'синтвейв, прямой эфир',
    url: 'https://stream.nightride.fm/nightride.mp3',
  },
  {
    id: 'dark',
    name: 'Nightride Darksynth',
    note: 'дарксинт, прямой эфир',
    url: 'https://stream.nightride.fm/darksynth.mp3',
  },
  { id: 'dnb', name: 'RaveTrax', note: 'драм-н-бейс, прямой эфир', url: 'https://stream.ravetrax.com/dnb' },
  { id: 'goose', name: 'Гусь Фонк', note: 'фонк, прямой эфир', url: 'https://stream.radiogoose.ru/listen/phonk/play' },
  { id: 'synth', name: 'Synth Radio', note: 'синти-поп, прямой эфир', url: 'https://live.synth-radio.ru/live192' },
];
const PATIENCE = 12, // секунд ждём живую станцию
  FULL = 62; // м/с, на которых музыка играет в полную силу
const SOUND = /\.(mp3|m4a|aac|flac|wav|ogg|oga|opus|webm|mp4)$/i;

export class Radio {
  constructor(mx, bank, store) {
    this.mx = mx;
    this.bank = bank;
    this.store = store;
    const d = store.d.radio || {};
    this.src = d.src || 'air'; // id станции, 'own' — свои файлы, 'url' — свой поток, 'off'
    this.n = d.n || 0; // номер записи
    this.url = d.url || '';
    this.files = [];
    this.tune = 0.7;
    this.open = false; // открыта страница «музыка»: играет сразу, даже на стоянке
    this.state = 'idle'; // idle, wait, play
    this.wave = new Float32Array(256);
    this.deaf = 0;
    this.at = {}; // где остановились: возвращаемся на то же место
    this.says = () => {}; // сообщить игроку
    this.changed = () => {}; // перерисовать страницу
  }
  /** Список для страницы «музыка» */
  get list() {
    const own = this.files.length;
    return [
      ...STATIONS,
      ...(own ? [{ id: 'own', name: 'Своя музыка', note: `файлов: ${own}` }] : []),
      ...(this.url ? [{ id: 'url', name: 'Свой поток', note: host(this.url) }] : []),
      { id: 'off', name: 'выключить', note: '' },
    ];
  }
  get station() {
    return STATIONS.find(s => s.id === this.src);
  }
  get tracks() {
    return this.src === 'own' ? this.files.map(f => ({ blob: f, name: title(f.name) })) : this.station?.tracks;
  }
  /** Живой ли это эфир: его слышно только там, где ловит */
  get live() {
    return !!this.station;
  }
  /** Кто автор: для экрана блокировки и наушников */
  get by() {
    const t = this.tracks;
    return (t?.length && t[this.n % t.length].by) || (this.station?.name ?? '');
  }
  /** Что играет: для дисплея магнитолы и меню */
  get title() {
    if (this.src === 'off') return '';
    const t = this.tracks;
    if (t?.length) return t[this.n % t.length].name;
    return this.src === 'url' ? host(this.url) : (this.station?.name ?? '');
  }

  async load() {
    const { mx } = this;
    // магнитола старой машины: динамики в дверях, верх прорезается вместе со скоростью
    this.in = mx.G(1);
    this.tone = mx.F('lowpass', 3200, 0.6);
    this.bass = mx.F('lowshelf', 130, 0.7, 4);
    this.g = mx.G(0);
    mx.chain(this.in, mx.F('highpass', 58), this.bass, mx.F('peaking', 2400, 0.8, 3), this.tone, this.g, mx.bus);
    const pink = await this.bank.get(mx.ctx, 'pink');
    this.static = mx.loop(pink, mx.chain(mx.F('bandpass', 2300, 0.5), this.g));
    this.el = { near: this.player(), far: this.player('anonymous'), raw: this.player('', true) };
    this.ear = mx.ctx.createAnalyser();
    this.ear.fftSize = 256;
    this.in.connect(this.ear);
    this.files = await kept();
    if (this.src === 'own' && !this.files.length) this.src = 'air';
    this.ok = true;
    if (this.woke) this.wake();
    this.keys();
    this.changed();
  }
  /** Мультимедийные клавиши и кнопки на наушниках */
  keys() {
    const m = navigator.mediaSession;
    if (!m) return;
    for (const [name, go] of [
      ['nexttrack', () => this.next()],
      ['previoustrack', () => this.next(-1)],
      ['pause', () => (this.held = true)],
      ['play', () => (this.held = false)],
    ])
      try {
        m.setActionHandler(name, go);
      } catch {
        /* браузер не знает такой кнопки */
      }
  }
  /**
   * Проигрыватель. near — файлы; far — станции, которые разрешают пропустить себя через фильтры (CORS);
   * raw — остальные станции: играют мимо фильтров, у них есть только громкость
   */
  player(cors, raw) {
    const a = document.createElement('audio');
    a.preload = 'none';
    if (cors) a.crossOrigin = cors;
    if (!raw) this.mx.ctx.createMediaElementSource(a).connect(this.in);
    this.wires(a);
    return a;
  }
  wires(a) {
    a.addEventListener('playing', () => {
      if (a !== this.now) return;
      this.state = 'play';
      this.late = 0;
      if (navigator.mediaSession && window.MediaMetadata)
        navigator.mediaSession.metadata = new MediaMetadata({ title: this.title, artist: this.by });
      this.changed();
    });
    a.addEventListener('ended', () => a === this.now && this.next());
    a.addEventListener('error', () => a === this.now && a.getAttribute('src') && this.fail());
  }
  /** Первое нажатие игрока: телефоны разрешают играть только тому, что запустили прямо из него */
  wake() {
    this.woke = true;
    if (!this.ok || this.unlocked) return;
    this.unlocked = true;
    for (const a of Object.values(this.el)) {
      a.play()?.catch(() => {});
      a.pause();
    }
    this.cue();
  }
  /** Поставить то, что выбрано, но не запускать */
  cue() {
    if (!this.ok) return;
    this.drop();
    const list = this.tracks,
      one = list?.[this.n % list.length];
    if (one) {
      this.now = this.el.near;
      this.blob = one.file ? Bank.has(one.file) && Bank.url(one.file) : URL.createObjectURL(one.blob);
      if (!this.blob) return (this.now = null);
      this.now.src = this.blob;
      const at = this.at[one.name];
      if (at) this.now.currentTime = at;
    } else if (this.src !== 'off') {
      this.now = this.el.far;
      this.now.src = this.station?.url ?? this.url;
    }
    this.state = 'idle';
  }
  /** Станция не пускает в фильтры: тот же адрес, но напрямую */
  direct() {
    const { src } = this.now;
    this.drop();
    this.now = this.el.raw;
    this.now.src = src;
    this.state = 'idle';
    this.late = 0;
  }
  drop() {
    if (!this.now) return;
    this.now.pause();
    this.now.removeAttribute('src');
    if (this.blob) URL.revokeObjectURL(this.blob);
    this.now = this.blob = null;
  }
  /** Выбрать станцию или запись */
  pick(src, n = 0) {
    this.held = false;
    this.src = src;
    this.n = n;
    this.burst = 0.3; // шорох между станциями
    this.save();
    this.cue();
    this.changed();
  }
  /** Следующая запись, а у живых станций — следующая станция */
  next(way = 1) {
    const list = this.tracks;
    if (this.src === 'off') this.pick('air', this.n);
    else if (list?.length) {
      this.at = {};
      this.pick(this.src, (this.n + way + list.length) % list.length);
    } else {
      const live = STATIONS.filter(s => s.url),
        i = live.findIndex(s => s.id === this.src);
      this.pick(live[(i + way + live.length) % live.length].id);
    }
    return this.title;
  }
  /** Свои файлы: с диска или брошенные в окно */
  add(files) {
    const list = [...files].filter(f => f.type.startsWith('audio/') || SOUND.test(f.name));
    if (!list.length) return this.says('это не музыка');
    this.files = list;
    keep(list);
    this.pick('own');
    this.says(list.length > 1 ? `своя музыка: ${list.length}` : this.title);
  }
  /** Свой поток по адресу */
  tuneTo(url) {
    try {
      const t = url.trim(),
        u = new URL(/^[a-z]+:\/\//i.test(t) ? t : 'https://' + t);
      if (!/^https?:$/.test(u.protocol) || !/[.:]/.test(u.host)) throw 0;
      this.url = u.href;
      this.pick('url');
      return true;
    } catch {
      this.says('нужен адрес потока, например https://…/live.mp3');
      return false;
    }
  }
  save() {
    this.store.set('radio', { src: this.src, n: this.n, url: this.url });
  }
  fail() {
    const name = this.title;
    if (this.now === this.el.far) return this.direct();
    if (this.src === 'air') return; // своя запись не открылась — молчим, ехать это не мешает
    if (this.src === 'own' && this.files.length > 1) return this.next();
    this.says(`${name} не отвечает, играет ночной эфир`);
    this.pick('air');
  }

  update(G, q) {
    if (!this.ok) return;
    const { mx, now } = this,
      car = G.car,
      power = G.start.power > 0 && !G.start.outside && G.state !== 'menu',
      want = this.src !== 'off' && this.tune > 0 && !this.held && (this.open || power);
    if (now && this.unlocked) {
      if (want && now.paused && !(this.hush > 0)) {
        if (this.state === 'idle') this.state = 'wait';
        this.hush = 0.5; // не дёргать play() каждый кадр
        now.play().catch(() => {});
      }
      if (!want && !now.paused && this.level < 0.01) {
        if (!this.live || this.station.tracks) this.at[this.title] = now.currentTime;
        now.pause();
        this.state = 'idle';
      }
      if (this.state === 'wait' && want && (this.late = (this.late || 0) + q.dt) > PATIENCE) this.fail();
      // играет, а в фильтры не доходит ни отсчёта: так браузер глушит станцию без разрешения
      if (now === this.el.far && this.state === 'play') {
        this.ear.getFloatTimeDomainData(this.wave);
        this.deaf = this.wave.some(v => v) ? 0 : this.deaf + q.dt;
        if (this.deaf > 5) this.direct();
      } else this.deaf = 0;
    }
    this.hush = Math.max(0, (this.hush || 0) - q.dt);
    this.burst = Math.max(0, (this.burst || 0) - q.dt);
    // чем быстрее, тем громче; снаружи доходят одни басы
    const k = smooth(0, 1, sat(q.v / FULL)) * 0.62 + sat(q.v / FULL) * 0.38,
      place = this.open
        ? 0.62
        : q.view === 'cab'
          ? 0.3 + 0.7 * k
          : q.view === 'hood'
            ? 0.12 + 0.3 * k
            : 0.05 + 0.13 * k,
      lost = this.live ? q.tunnel : 0, // в тоннеле эфир шипит
      calm = (q.pause && !this.open ? 0.35 : 1) * (q.wreck ? 0.45 : 1) * (1 - 0.8 * (q.duck || 0));
    this.level = want && mx.on('rad') ? 0.85 * this.tune * place * calm * (1 - 0.3 * lost) : 0;
    mx.set(this.g.gain, this.level, want ? 0.14 : 0.06);
    if (now === this.el.raw) now.volume = sat(0.8 * this.level * mx.loud);
    mx.set(this.in.gain, 1 - 0.35 * lost, 0.2);
    mx.set(this.tone.frequency, q.cab || this.open ? 3000 + 6500 * (this.open ? 0.7 : k) : 420, 0.15);
    mx.set(this.bass.gain, q.cab || this.open ? 3 + 2.5 * k : 7, 0.2);
    mx.set(this.static.g, this.burst > 0 || (this.state === 'wait' && this.live) ? 0.35 : 0.1 * lost, 0.03);
    G.radio = car.wreck
      ? ''
      : this.src === 'off'
        ? 'ВЫКЛ'
        : this.state === 'wait'
          ? 'ПОИСК…'
          : short(this.title.toUpperCase());
  }
}
/** Дисплей магнитолы вмещает 26 букв */
const short = t => (t.length > 26 ? t.slice(0, 25).trimEnd() + '…' : t);
const host = u => {
  try {
    return new URL(u).hostname;
  } catch {
    return u;
  }
};
const title = f =>
  f
    .replace(/\.[^.]+$/, '')
    .replace(/^\d+[\s._-]+/, '')
    .replaceAll('_', ' ')
    .trim();
