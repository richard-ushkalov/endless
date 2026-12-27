// Следит, успевает ли видеокарта, и подбирает разрешение сцены. Решение — по пачке из 32 кадров: одна заминка
// ничего не значит. Надписи и меню от этого не зависят, они всегда в полном размере.
// На быстром экране он ещё и держит ровный шаг: рисует не каждое обновление, а каждое второе или третье. Кадры, которые
// выходят то через одно обновление, то через два, глаз видит как рывки, даже если их сто в секунду.
import { Q, lower, use } from '../draw/quality.js';
import { setting } from '../game/settings.js';

const PACK = 32,
  LATE = 3, // столько кадров пачки опоздали к своему обновлению экрана: не успеваем
  TIGHT = 2, // опоздали два: расти рано
  STEP = 17.5, // мс: дольше кадр не держим, пока хватает разрешения, — это шестьдесят кадров в секунду
  LONG = 21, // мс: реже кадры не пускаем, лучше сбавить разрешение
  SLOW = 28, // мс: то же, когда не успевает процессор — ему разрешение не поможет
  FINE = 0.8, // доля от точек окна, ниже которой ровный шаг пореже лучше, чем ещё более мелкая картинка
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
    this.tick = 1000 / 60; // мс между обновлениями экрана
    this.n = 1; // рисуем каждое n-е
    this.last = this.beat = 0;
    this.gaps = [];
    this.forget();
    this.fit();
    new ResizeObserver(() => this.fit()).observe(kit.renderer.domElement);
    addEventListener('resize', () => this.fit()); // окно перенесли на экран с другой плотностью точек
  }
  /** Начать наблюдение заново: сменились уровень или разрешение */
  forget() {
    this.a = [];
    this.free = this.cpu = this.early = 0;
    this.avg = this.tick * this.n;
    this.good = 0; // секунд подряд всё успевали
    this.hold = 2; // столько секунд замеры не в счёт
    this.since = 99; // секунд с последней перемены размера
    this.lim = 0; // размер, на котором уже не успевали
    this.back = 0; // куда вернуться, если шаг вверх не удался
    this.wait = this.again = RETRY; // сколько ждать следующей попытки сейчас и после новой неудачи
    this.from = null; // с чего начали снижать: размер и длина кадра
    this.vain = 0; // столько секунд размер не трогаем: он ничего не меняет
    this.stuck = 0;
    this.spare = 5; // сколько секунд подряд надо успевать, чтобы попробовать рисовать чаще
    this.patience = RETRY; // и сколько — после неудачной попытки
    this.quick = 99; // секунд с тех пор, как стали рисовать чаще
  }
  /** Как часто обновляется экран: несколько пустых кадров, пока видеокарта свободна */
  async measure() {
    const wait = () => new Promise(requestAnimationFrame),
      gaps = [];
    let t = await wait();
    for (let i = 0; i < 14; i++) {
      const now = await wait();
      gaps.push(now - t);
      t = now;
    }
    this.screen(middle(gaps));
  }
  /** Экран обновляется раз в ms: сколько обновлений держать кадр */
  screen(ms) {
    if (!(ms > 2) || ms > 45 || Math.abs(ms - this.tick) < 0.04 * this.tick) return;
    this.tick = ms;
    this.n = Math.max(1, Math.floor(STEP / ms));
    this.forget();
  }
  /** Экран обновился. Вернёт true, если пора рисовать */
  due(now) {
    const gap = now - this.beat;
    this.beat = now;
    // окно перенесли на экран побыстрее: обновления пошли чаще, чем мы думали
    if (gap > 2 && gap < this.tick * 0.9) {
      this.gaps.push(gap);
      if (this.gaps.length > 40) {
        this.screen(middle(this.gaps));
        this.gaps = [];
      }
    } else if (this.gaps.length) this.gaps.length = Math.max(0, this.gaps.length - 4);
    if (this.lock || now - this.last > (this.n - 0.5) * this.tick) {
      this.last = now;
      return true;
    }
    if (now - this.last > (this.n - 1.5) * this.tick && this.kit.pipe.idle) this.early++; // успели на обновление раньше
    return false;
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
    this.quick += dt;
    if (ms >= 150) return;
    this.a.push(ms);
    this.cpu += work;
    if (idle) this.free++;
    if (this.a.length < PACK) return;
    const sum = this.a.reduce((x, y) => x + y),
      late = this.a.filter(x => x > (this.n + 0.5) * this.tick).length,
      busy = this.cpu > sum * 0.75,
      // видеокарта ждёт без дела или кадр съел процессор: точек можно не жалеть. Так выглядит режим экономии
      // телефона с его тридцатью кадрами и слабый процессор
      alien = this.free > PACK * 0.6 || busy,
      early = this.early;
    this.avg = sum / PACK;
    this.a = [];
    this.free = this.cpu = this.early = 0;
    if (this.hold > 0 || this.lock) return;
    if (late >= LATE) {
      if (this.quick < 6) this.rarer(true);
      else if (busy) this.rarer(false, SLOW);
      else if (!alien) this.slower();
      return;
    }
    this.stuck = 0;
    if (late >= TIGHT) this.good = 0;
    if (this.good < 5) return;
    if (this.k >= this.lim) this.lim = 0;
    if (this.since > 10) this.again = RETRY;
    // видеокарта успевает на целое обновление раньше: чаще кадры лучше, чем лишние точки
    if (this.n > 1 && early > PACK * 0.9 && this.k >= 1 && this.good > this.spare) {
      this.n--;
      this.quick = 0;
      this.pause();
      return;
    }
    if (this.fixed || this.k >= Q.scale[1] || (this.lim && this.k * UP > this.lim * 0.99 && this.good < this.wait))
      return;
    this.back = this.k;
    this.to(Math.min(Q.scale[1], this.k * UP));
  }
  /** Держать каждый кадр на одно обновление экрана дольше. fail — неудачная попытка рисовать чаще */
  rarer(fail, most = LONG) {
    if ((this.n + 1) * this.tick > most) return false;
    this.n++;
    if (fail) {
      this.spare = this.patience;
      this.patience = Math.min(LONGEST, this.patience * 2);
    }
    this.quick = 99;
    this.pause();
    return true;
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
      if (this.k <= FINE && this.rarer()) return;
      if (this.k > low) {
        this.from ??= { k: this.k, avg: this.avg };
        this.lim = this.k;
        this.wait = this.again = RETRY;
        this.to(Math.max(low, this.k * (this.avg > this.n * this.tick * 1.55 ? 0.82 : 0.92)));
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
    if (this.rarer()) return;
    this.stuck += (this.avg * PACK) / 1000;
    const name = this.auto && this.stuck > GIVE_UP && lower(Q.name);
    if (!name) return;
    use(name);
    this.level();
    this.down?.(name);
  }
  /** Перемена не в счёт: замеры начинаются заново */
  pause() {
    this.good = this.since = 0;
    this.hold = 1.2;
  }
  to(k) {
    this.k = k;
    this.pause();
    this.fit();
  }
}
/** Середина ряда: одна заминка её не сдвигает */
const middle = a => a.slice().sort((x, y) => x - y)[a.length >> 1];
