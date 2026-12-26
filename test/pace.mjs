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

/** gpu(k, уровень, секунда) и cpu(…) — цена кадра в мс, beat — как часто экран готов его показать. Вернёт ход подбора */
function drive({ level = 'high', gpu, cpu = () => 3, beat = BEAT, sec = 60, noise = 0.6, fixed = 0, auto = true }) {
  use(level);
  const canvas = { clientWidth: 1440, clientHeight: 810 },
    down = [],
    ks = [];
  let scale = 1;
  const pipe = { size: (w, h, k) => (scale = k), level() {}, retune() {} },
    p = new Pace({ renderer: { domElement: canvas }, pipe }, { osd: { size() {} } });
  p.down = n => down.push(n);
  p.fixed = fixed;
  p.auto = auto;
  p.fit();
  let t = 0,
    seed = 1,
    work = 3,
    done = [0, 0]; // когда видеокарта закончила два последних кадра
  while (t < sec * 1000) {
    seed = (seed * 16807) % 2147483647;
    const wob = (seed / 2147483647 - 0.5) * 2 * noise;
    // кадр начинается с обновлением экрана, когда процессор свободен, а видеокарта должна не больше одного кадра
    const at = Math.ceil(Math.max(t + beat * 0.5, t + work, done[0]) / beat - 1e-6) * beat;
    p.step(at - t, (at - t) / 1000, done[1] <= at, work);
    t = at;
    work = cpu(p.k, Q.name, t / 1000);
    done = [done[1], Math.max(done[1], t + work * 0.7) + Math.max(1, gpu(p.k, Q.name, t / 1000) + wob)];
    ks.push([t / 1000, p.k]);
  }
  const tail = ks.filter(([at]) => at > sec * 0.6).map(x => x[1]);
  let moves = 0;
  for (let i = 1; i < tail.length; i++) if (tail[i] !== tail[i - 1]) moves++;
  const fps = (ks.filter(([at]) => at > sec * 0.6).length / (sec * 0.4)).toFixed(0);
  return { k: p.k, moves, name: Q.name, down, scale, fps };
}
const say = r => `размер ${r.k.toFixed(2)}, уровень ${r.name}, перемен в конце ${r.moves}, кадров ${r.fps}`;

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
check('экран на 50 Гц: то же самое', r.k >= 1 && r.name === 'high' && !r.moves, say(r));

r = drive({ gpu: k => 4 + 5 * k * k, cpu: () => 26 });
check('медленный процессор: точки ни при чём', r.k >= 1 && r.name === 'high' && !r.moves, say(r));

r = drive({ gpu: (k, q) => (q === 'low' ? 14 : 27) + 1.5 * k * k, sec: 90 });
check('видеокарту держат не точки: помогает уровень, а не размер', r.name === 'low' && r.k > 0.7, say(r));

r = drive({ gpu: k => 30 + 20 * k * k, fixed: 1, auto: false, sec: 40 });
check('выбранные вручную размер и уровень не трогаем', r.scale === 1 && r.name === 'high' && !r.down.length, say(r));

r = drive({ gpu: (k, q, t) => (t > 20 && t < 30 ? 9 + 14 * k * k : 4 + 6 * k * k), sec: 90 });
check('после тяжёлого места размер возвращается', r.k > 1.2 && r.name === 'high', say(r));

console.log(bad ? `не прошло: ${bad}` : 'всё прошло');
process.exit(bad ? 1 : 0);
