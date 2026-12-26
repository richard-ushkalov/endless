// Телефон в руках: во время заезда экран не гаснет, браузер не съедает края, а картинка не переворачивается
// вслед за телефоном, которым рулят. Чего браузер не умеет, то молча пропускаем.
import { setting } from '../game/settings.js';

/** Играют пальцем: мыши и клавиатуры нет */
export const FINGER = matchMedia('(hover: none) and (pointer: coarse)').matches;
/** iPhone и iPad не отдают странице весь экран. Без панелей она открывается только со значка */
export const HOMELY = FINGER && !document.fullscreenEnabled && navigator.standalone === false;

setting({
  id: 'game.full',
  label: 'Во весь экран',
  hint: 'С начала заезда, без панелей браузера',
  kind: 'bool',
  def: FINGER,
  show: () => !!document.fullscreenEnabled,
  on: (v, { phone }) => phone.fill(v),
});

const quiet = p => p?.catch?.(() => {});

export class Phone {
  constructor() {
    this.full = false;
    this.lock = null; // запрет гасить экран
    this.busy = false;
  }
  fill(on) {
    this.full = on;
    if (on) {
      if (navigator.userActivation?.isActive) this.enter();
    } else if (document.fullscreenElement) quiet(document.exitFullscreen());
  }
  /** Заезд начался нажатием: просить весь экран можно только сейчас */
  enter() {
    if (!this.full || document.fullscreenElement || !document.fullscreenEnabled) return;
    quiet(document.documentElement.requestFullscreen({ navigationUI: 'hide' }).then(() => this.still()));
  }
  still() {
    if (FINGER) quiet(screen.orientation?.lock?.(screen.orientation.type));
  }
  /** Каждый кадр: держать ли экран включённым. Когда вкладку прячут, браузер снимает запрет сам */
  awake(on) {
    if (on === !!this.lock || this.busy || !navigator.wakeLock) return;
    if (!on) {
      quiet(this.lock.release());
      this.lock = null;
      return;
    }
    this.busy = true;
    navigator.wakeLock
      .request('screen')
      .then(l => {
        this.lock = l;
        l.onrelease = () => (this.lock = null);
        this.busy = false;
      })
      .catch(() => {}); // батарея садится или страница не https: второй раз не просим
  }
}
