// Следит, успевает ли видеокарта, и подбирает разрешение сцены. Решение — по пачке из 32 кадров: одна заминка
// ничего не значит. Надписи и меню от этого не зависят, они всегда в полном размере.
import { Q, lower, use } from '../draw/quality.js';
import { setting } from '../game/settings.js';

const PACK = 32,
  BEAT = 16.7, // мс между обновлениями экрана
  LATE = 17.9, // средняя длина кадра, при которой каждый десятый опаздывает к обновлению экрана
  TIGHT = 17.3, // опоздал один-два из пачки: расти рано
  UP = 1.15, // шаг вверх
  GIVE_UP = 8, // секунд на самом мелком разрешении, после которых уровень снижается
  RETRY = 20, // секунд до новой попытки вернуть размер, на котором уже не успевали; неудача удваивает срок
  LONGEST = 160;

setting({
  id: 'gfx.scale',
  at: 2,
  label: 'Разрешение',
  hint: 'Доля от экрана. Авто меняет её на ходу, чтобы движение оставалось ровным',
  kind: 'pick',
  options: [
    [0, 'авто'],
    [1, 'полное'],
    [0.77, '77 %'],
    [0.67, '67 %'],
    [0.59, '59 %'],
    [0.5, '50 %'],
  ],
  def: 0,
  on: (v, { pace }) => {
    pace.fixed = v;
    pace.fit();
  },
});
setting({
  id: 'gfx.fsr',
  at: 3,
  label: 'FSR',
  hint: 'FidelityFX Super Resolution 1.0: восстанавливает края, когда сцена мельче экрана',
  kind: 'bool',
  def: true,
  on: (v, { kit }) => {
    kit.pipe.fsr = v;
  },
});

export class Pace {
  constructor(kit, G) {
    this.kit = kit;
    this.G = G;
    this.k = 1; // точек сцены на точку окна
    this.fixed = 0; // доля от экрана, которую выбрал игрок; 0 — подбираем сами
    this.auto = true; // можно ли снижать и уровень качества
    this.down = null; // позвать, когда уровень снизился сам
    this.lock = false; // во время записи клипа размер кадра не меняется
    this.forget();
    this.fit();
    new ResizeObserver(() => this.fit()).observe(kit.renderer.domElement);
    addEventListener('resize', () => this.fit()); // окно перенесли на экран с другой плотностью точек
  }
  /** Начать наблюдение заново: сменились уровень или разрешение */
  forget() {
    this.a = [];
    this.free = this.cpu = 0;
    this.avg = BEAT;
    this.good = 0; // секунд подряд всё успевали
    this.hold = 2; // столько секунд замеры не в счёт
    this.since = 99; // секунд с последней перемены размера
    this.lim = 0; // размер, на котором уже не успевали
    this.back = 0; // куда вернуться, если шаг вверх не удался
    this.wait = this.again = RETRY; // сколько ждать следующей попытки сейчас и после новой неудачи
    this.from = null; // с чего начали снижать: размер и длина кадра
    this.vain = 0; // столько секунд размер не трогаем: он ничего не меняет
    this.stuck = 0;
  }
  /** Уровень качества сменился */
  level() {
    this.k = Math.min(Q.scale[1], Math.max(Q.scale[0], this.k));
    this.forget();
    this.kit.pipe.level();
    this.fit();
    this.kit.pipe.retune();
  }
  fit() {
    // размер берём у самого холста: на телефоне окно бывает больше того, что видно из-под панелей браузера
    const c = this.kit.renderer.domElement,
      W = Math.max(1, c.clientWidth),
      H = Math.max(1, c.clientHeight),
      o = Math.min(devicePixelRatio || 1, Q.dense, 2200 / Math.max(W, H)),
      w = Math.max(180, Math.round((W * o) / 2) * 2),
      h = Math.max(180, Math.round((H * o) / 2) * 2);
    this.kit.pipe.size(w, h, this.fixed || Math.min(1, this.k / o));
    this.G.osd.size(w / h);
    this.G.cut = true;
  }
  /** Каждый кадр: ms — сколько прошло с прошлого, idle — успела ли видеокарта его закончить, work — сколько мс занял процессор */
  step(ms, dt, idle, work) {
    this.hold -= dt;
    this.vain -= dt;
    this.good += dt;
    this.since += dt;
    if (ms >= 150) return;
    this.a.push(ms);
    this.cpu += work;
    if (idle) this.free++;
    if (this.a.length < PACK) return;
    const sum = this.a.reduce((x, y) => x + y),
      late = this.a.reduce((x, y) => x + Math.min(y, 2 * BEAT), 0) / PACK, // одна долгая заминка — всё равно один кадр
      // видеокарта ждёт без дела или кадр съел процессор: точек можно не жалеть. Так выглядит режим экономии
      // телефона с его тридцатью кадрами, экран на 50 Гц и слабый процессор
      alien = this.free > PACK * 0.6 || this.cpu > sum * 0.75;
    this.avg = sum / PACK;
    this.a = [];
    this.free = this.cpu = 0;
    if (this.hold > 0 || this.lock) return;
    if (late > LATE) {
      if (!alien) this.slower();
      return;
    }
    this.stuck = 0;
    if (late > TIGHT) this.good = 0;
    if (this.good < 5) return;
    if (this.k >= this.lim) this.lim = 0;
    if (this.since > 10) this.again = RETRY;
    if (this.fixed || this.k >= Q.scale[1] || (this.lim && this.k * UP > this.lim * 0.99 && this.good < this.wait))
      return;
    this.back = this.k;
    this.to(Math.min(Q.scale[1], this.k * UP));
  }
  slower() {
    const low = Q.scale[0];
    if (!this.fixed && this.vain <= 0) {
      if (this.back && this.since < 6) {
        // шаг вверх не удался
        this.lim = this.k;
        this.wait = this.again;
        this.again = Math.min(LONGEST, this.again * 2);
        this.to(this.back);
        this.back = 0;
        return;
      }
      if (this.k > low) {
        this.from ??= { k: this.k, avg: this.avg };
        this.lim = this.k;
        this.wait = this.again = RETRY;
        this.to(Math.max(low, this.k * (this.avg > 26 ? 0.82 : 0.92)));
        return;
      }
      if (this.from && this.k < this.from.k * 0.8 && this.avg > this.from.avg * 0.85) {
        // точек куда меньше, а кадр не ускорился: видеокарта занята не точками. Резкость возвращаем, поможет только уровень
        this.vain = 120;
        this.to(this.from.k);
        this.from = null;
        return;
      }
    }
    this.stuck += (this.avg * PACK) / 1000;
    const name = this.auto && this.stuck > GIVE_UP && lower(Q.name);
    if (!name) return;
    use(name);
    this.level();
    this.down?.(name);
  }
  to(k) {
    this.k = k;
    this.good = this.since = 0;
    this.hold = 1.2;
    this.fit();
  }
}
