// Руль наклоном: телефон держат, как баранку, и поворачивают. Считаем по направлению «вверх», а не по самим углам
// датчика: у телефона, стоящего на боку, они перескакивают через 180°.
const RAD = Math.PI / 180,
  DEAD = 1.2; // градусов: столько дрожит спокойная рука

/** Поворот телефона вокруг оси экрана в градусах, вправо плюс. beta и gamma — из события, angle — как повёрнута картинка */
export function roll(beta, gamma, angle) {
  const b = beta * RAD,
    a = angle * RAD,
    x = -Math.cos(b) * Math.sin(gamma * RAD), // куда смотрит «вверх» в осях телефона
    y = Math.sin(b),
    right = x * Math.cos(a) - y * Math.sin(a), // и в осях картинки
    up = x * Math.sin(a) + y * Math.cos(a);
  // телефон лежит почти плашмя: «вверх» уходит из плоскости экрана, и угол начал бы скакать. Тогда рулит его крен
  return Math.atan2(-right, Math.max(up, 0.5)) / RAD;
}
/** Градусы наклона → руль −1…1; full — наклон, при котором руль вывернут до упора */
export const wheel = (deg, full) =>
  Math.sign(deg) * Math.min(1, Math.max(0, Math.abs(deg) - DEAD) / (full - DEAD)) ** 1.2;

export class Tilt {
  constructor() {
    this.full = 26;
    this.v = null; // сглаженный наклон; null — датчик ещё ничего не сказал
    this.at = 0;
    this.asked = null;
    this.hear = e => {
      if (e.beta === null || e.gamma === null) return; // у компьютера датчика нет, а событие есть
      const q = roll(e.beta, e.gamma, screen.orientation?.angle ?? window.orientation ?? 0),
        now = performance.now();
      this.v = this.v === null ? q : this.v + (q - this.v) * (1 - Math.exp((this.at - now) / 45));
      this.at = now;
      this.told?.(true);
    };
  }
  /** Руль −1…1; null — рулить нечем */
  get steer() {
    return this.v === null ? null : wheel(this.v, this.full);
  }
  /** Начать слушать. Зовётся прямо из касания, иначе iPhone не спросит разрешения. Вернёт, ответил ли датчик */
  start() {
    // отказ не запоминаем: разрешение могли дать позже, а повторный вопрос игрок не увидит
    return (this.asked ??= this.ask().then(ok => {
      if (!ok) this.asked = null;
      return ok;
    }));
  }
  async ask() {
    const D = window.DeviceOrientationEvent;
    if (!D || !isSecureContext) return false;
    try {
      if (D.requestPermission && (await D.requestPermission()) !== 'granted') return false;
    } catch {
      return false; // спросили не из касания
    }
    addEventListener('deviceorientation', this.hear);
    return new Promise(done => {
      this.told = done;
      setTimeout(() => done(this.v !== null), 1500);
    });
  }
}
