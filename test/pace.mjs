// Подбор разрешения без браузера: вместо видеокарты формула «столько-то мс на кадр и столько-то на точки».
// Проверяет, что регулятор находит размер, не раскачивается и отличает слабую видеокарту от чужого предела кадров.
globalThis.ResizeObserver = class {
  observe() {}
};
globalThis.addEventListener = () => {};
globalThis.devicePixelRatio = 2;
const { Pace } = await import('../src/view/pace.js');
const { Q, use } = await import('../src/draw/quality.js');

const BEAT = 1000 / 60;
let bad = 0;
const check = (name, ok, got) => {
  console.log(`${ok ? '  да' : ' НЕТ'} ${name}: ${got}`);
  if (!ok) bad++;
};

/** gpu(k, уровень, секунда) и cpu(…) — цена кадра в мс, beat — мс между обновлениями экрана. Вернёт ход подбора */
function drive({ level = 'high', gpu, cpu = () => 3, beat = BEAT, sec = 60, noise = 0.6, fixed = 0, auto = true }) {
  use(level);
  const canvas = { clientWidth: 1440, clientHeight: 810 },
    down = [],
    ks = [];
  let scale = 1,
    t = 0,
    done = [0, 0]; // когда видеокарта закончила два последних кадра
  const pipe = {
      size: (w, h, k) => (scale = k),
      level() {},
      retune() {},
      get idle() {
        return done[1] <= t;
      },
    },
    p = new Pace({ renderer: { domElement: canvas }, pipe }, { osd: { size() {} } });
  p.down = n => down.push(n);
  p.fixed = fixed;
  p.auto = auto;
  p.screen(beat);
  p.fit();
  let seed = 1,
    work = 3,
    from = 0,
    shown = 0; // когда вышел прошлый кадр
  while (t < sec * 1000) {
    t += beat;
    // обновление проходит мимо, если процессор занят или видеокарта должна больше одного кадра
    if (from + work > t || done[0] > t) continue;
    if (!p.due(t)) continue;
    seed = (seed * 16807) % 2147483647;
    const wob = (seed / 2147483647 - 0.5) * 2 * noise;
    p.step(t - shown, (t - shown) / 1000, done[1] <= t, work);
    ks.push([t / 1000, p.k, t - shown]);
    shown = from = t;
    work = cpu(p.k, Q.name, t / 1000);
    done = [done[1], Math.max(done[1], t + work * 0.7) + Math.max(1, gpu(p.k, Q.name, t / 1000) + wob)];
  }
  const end = ks.filter(([at]) => at > sec * 0.6),
    tail = end.map(x => x[1]),
    even = end.filter(x => Math.abs(x[2] - p.n * beat) < 0.1).length / end.length; // доля кадров, вышедших в свой срок
  let moves = 0;
  for (let i = 1; i < tail.length; i++) if (tail[i] !== tail[i - 1]) moves++;
  const fps = (end.length / (sec * 0.4)).toFixed(0);
  return { k: p.k, n: p.n, even, moves, name: Q.name, down, scale, fps };
}
const say = r =>
  `размер ${r.k.toFixed(2)}, уровень ${r.name}, перемен в конце ${r.moves}, кадров ${r.fps}, вовремя ${Math.round(r.even * 100)} %`;

let r = drive({ gpu: k => 3 + 4 * k * k });
check('сильная видеокарта доходит до самого крупного размера', r.k === Q.scale[1] && r.name === 'high', say(r));

r = drive({ gpu: k => 5 + 14 * k * k, sec: 120 });
check('средняя находит размер и держит его', r.k > 0.75 && r.k < 0.95 && r.name === 'high' && r.moves <= 4, say(r));

const weak = (k, q) => (q === 'high' ? 14 + 34 * k * k : q === 'mid' ? 9 + 20 * k * k : 5 + 11 * k * k);
r = drive({ gpu: weak, sec: 120 });
check('слабая спускается по уровням до посильного', r.name !== 'high' && r.down.length > 0 && r.fps > 57, say(r));

r = drive({ gpu: k => 6 + 8 * k * k, beat: 1000 / 30 });
check('экран на 30 кадрах: ни размер, ни уровень не падают', r.k >= 1 && r.name === 'high' && !r.moves, say(r));

r = drive({ gpu: k => 6 + 8 * k * k, beat: 20 });
check('экран на 50 Гц: то же самое', r.k >= 1 && r.name === 'high' && r.moves <= 4 && r.even > 0.97, say(r));

r = drive({ gpu: k => 4 + 5 * k * k, cpu: () => 26 });
check('медленный процессор: точки ни при чём', r.k >= 1 && r.name === 'high' && !r.moves, say(r));

r = drive({ gpu: (k, q) => (q === 'low' ? 14 : 27) + 1.5 * k * k, sec: 90 });
check('видеокарту держат не точки: помогает уровень, а не размер', r.name === 'low' && r.k > 0.7, say(r));

r = drive({ gpu: k => 30 + 20 * k * k, fixed: 1, auto: false, sec: 40 });
check('выбранные вручную размер и уровень не трогаем', r.scale === 1 && r.name === 'high' && !r.down.length, say(r));

r = drive({ gpu: (k, q, t) => (t > 20 && t < 30 ? 9 + 14 * k * k : 4 + 6 * k * k), sec: 90 });
check('после тяжёлого места размер возвращается', r.k > 1.2 && r.name === 'high', say(r));

r = drive({ gpu: k => 3 + 8 * k * k, beat: 1000 / 144, sec: 120 });
check('экран 144 Гц, средняя видеокарта: ровно 72 кадра', r.n === 2 && r.even > 0.97 && r.k >= 1, say(r));

r = drive({ gpu: k => 1 + 2.5 * k * k, beat: 1000 / 144, sec: 120 });
check('экран 144 Гц, сильная: все 144 кадра', r.n === 1 && r.even > 0.97 && r.k >= 1, say(r));

r = drive({ gpu: k => 5 + 14 * k * k, beat: 1000 / 144, sec: 120 });
check('экран 144 Гц, слабее: шаг всё равно ровный', r.even > 0.95 && r.k > 0.6 && r.fps > 45, say(r));

r = drive({ gpu: k => 3 + 5 * k * k, beat: 1000 / 165, sec: 120 });
check('экран 165 Гц: ровный шаг', r.even > 0.97 && r.k >= 1, say(r));

r = drive({ gpu: k => 2 + 4 * k * k, cpu: () => 9, beat: 1000 / 144, sec: 120 });
check('экран 144 Гц, медленный процессор: кадры выходят вовремя', r.even > 0.95 && r.name === 'high', say(r));

r = drive({ gpu: k => 5 + 14 * k * k, beat: 1000 / 120, sec: 120 });
check('экран 120 Гц: шестьдесят ровных кадров', r.n === 2 && r.even > 0.95 && r.k > 0.75, say(r));

console.log(bad ? `не прошло: ${bad}` : 'всё прошло');
process.exit(bad ? 1 : 0);
