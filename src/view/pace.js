// Следит, успевает ли видеокарта, и подбирает разрешение сцены. Решение — по пачке из 32 кадров: одна заминка
// ничего не значит. Интерфейс и надписи от этого не зависят, они всегда в полном размере.
const PACK = 32,
  LATE = 19.5, // мс: четверть кадров не успела к обновлению экрана
  TIGHT = 17.6;

export class Pace {
  constructor(kit, G) {
    this.kit = kit;
    this.G = G;
    this.k = 1; // точек сцены на точку экрана
    this.min = 0.5;
    this.max = 1.4;
    this.a = [];
    this.good = 0;
    this.hold = 2;
    this.avg = 16.7;
    this.lim = 0;
    this.lock = false; // во время записи клипа размер кадра не меняется
    addEventListener('resize', () => this.fit());
    this.fit();
  }
  fit() {
    const W = Math.max(1, innerWidth),
      H = Math.max(1, innerHeight),
      o = Math.min(devicePixelRatio || 1, 1.4, 2200 / W),
      w = Math.max(320, Math.round((W * o) / 2) * 2),
      h = Math.max(180, Math.round((H * o) / 2) * 2);
    this.kit.pipe.size(w, h, Math.min(1, this.k / o));
    this.G.osd.size(w / h);
    this.G.cut = true;
  }
  step(ms, dt) {
    this.hold -= dt;
    this.good += dt;
    if (ms < 150) this.a.push(ms);
    if (this.a.length < PACK) return;
    const b = this.a.sort((x, y) => x - y),
      mid = b[19],
      late = b[27];
    this.avg = b.reduce((x, y) => x + y) / PACK;
    this.a = [];
    if (this.hold > 0 || this.lock) return;
    if (late > LATE && this.k > this.min) {
      this.lim = this.k;
      this.to(Math.max(this.min, this.k * (mid > 27 ? 0.82 : 0.92)));
    } else if (late > TIGHT) this.good = 0;
    // к размеру, на котором уже не успевали, возвращаемся не раньше чем через две минуты
    else if (this.k < this.max && this.good > (this.lim && this.k * 1.08 > this.lim * 0.99 ? 120 : 6))
      this.to(Math.min(this.max, this.k * 1.08));
  }
  to(k) {
    this.k = k;
    this.good = 0;
    this.hold = 1.2;
    this.fit();
  }
}
