// Качество картинки: сколько работы достаётся видеокарте. Здесь все числа трёх уровней, игрок видит только их имена.
// Уровень меняет одну картинку: физика, поток и случайные числа заезда о нём не знают.
import { setting } from '../game/settings.js';

const LEVELS = {
  high: {
    scale: [0.6, 1.4], // точек сцены на точку окна: до чего снижать, когда кадр не успевает, и до чего поднимать
    dense: 1.4, // точек холста на точку окна: на экране с мелкими точками больше уже не видно
    msaa: 4,
    refl: 0.46, // отражение в мокрой дороге: доля от кадра
    hood: true, // капот отражает улицу и там, где дорога сухая
    mirror: 1, // размер картинки в зеркалах
    rest: 1, // раз во сколько кадров обновляется одно из зеркал
    lights: 28, // ореолов в дымке
    spots: 6, // местных ламп, витрин и маячков
    lod: 1, // во сколько раз раньше машины и люди переходят на простую модель
    rain: 1, // доля струй
    shade: 4, // тени от фар: своих и скольких чужих машин
    flow: true, // расчёт воды на дороге
    atlas: 1, // размер рисованных картинок
    defs: { LAMPS: 4, TAPS: 5, PAIRS: 12, STEPS: 7 }, // фонарей в дорожке, проб отражения, проб смаза, шагов по лучу фары
  },
  mid: {
    scale: [0.5, 1],
    dense: 1.25,
    msaa: 4,
    refl: 0.4,
    hood: true,
    mirror: 0.8,
    rest: 1,
    lights: 20,
    spots: 5,
    lod: 1.3,
    rain: 0.8,
    shade: 2,
    flow: true,
    atlas: 1,
    defs: { LAMPS: 3, TAPS: 4, PAIRS: 9, STEPS: 5 },
  },
  low: {
    scale: [0.42, 0.85],
    dense: 1.5,
    msaa: 2,
    refl: 0.34,
    hood: false,
    mirror: 0.6,
    rest: 2,
    lights: 12,
    spots: 4,
    lod: 2,
    rain: 0.55,
    shade: 0,
    flow: false,
    atlas: 0.5,
    defs: { LAMPS: 2, TAPS: 3, PAIRS: 6, STEPS: 4 },
  },
};
const ORDER = ['low', 'mid', 'high'];

/** Числа текущего уровня: их читает всё, что рисует */
export const Q = { name: 'high', ...LEVELS.high };

/** Перейти на уровень. Вернёт false, если он и так стоит */
export function use(name) {
  if (name === Q.name) return false;
  Object.assign(Q, LEVELS[name], { name });
  return true;
}

/** Уровень по устройству: телефону и рисованию процессором — лёгкий, встроенной видеокарте — средний */
function guess(gl) {
  const x = gl.getExtension('WEBGL_debug_renderer_info'),
    name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  if (matchMedia('(pointer: coarse)').matches || /swiftshader|llvmpipe|basic render/i.test(name)) return 'low';
  return /intel|iris|uhd graphics|adreno|mali|powervr|radeon(\(tm\))? graphics|vega \d+\b/i.test(name) ? 'mid' : 'high';
}
/** Уровнем ниже; null — ниже некуда */
export const lower = name => ORDER[ORDER.indexOf(name) - 1] ?? null;

const WEEK = 7 * 864e5;
/** Запомнить уровень, до которого пришлось снизиться. Через неделю пробуем заново: мешать могла чужая программа */
export const remember = (store, name) => store.set('level', { name, at: Date.now() });
/** Уровень для «авто»: каким он стал в прошлый раз или какой подходит устройству */
export function auto(store, gl) {
  const l = store.d.level;
  return l && l.name in LEVELS && Date.now() - l.at < WEEK ? l.name : guess(gl);
}

/** Материал просит числа уровня тем, что в его defines есть такое же имя. Вернёт новые defines, null — всё уже так */
export function fresh(m) {
  const d = { ...m.defines };
  let hit = false;
  for (const k in d)
    if (k in Q.defs && d[k] !== Q.defs[k]) {
      d[k] = Q.defs[k];
      hit = true;
    }
  return hit ? d : null;
}

const LABELS = { high: 'высокое', mid: 'среднее', low: 'лёгкое' };
setting({
  id: 'gfx.quality',
  at: 1,
  label: 'Качество',
  hint: 'Авто выбирает по видеокарте и снижает, если она не успевает',
  kind: 'pick',
  options: [['auto', 'авто'], ...Object.entries(LABELS)],
  def: 'auto',
  more: v => (v === 'auto' ? `, ${LABELS[Q.name]}` : ''),
  on: (v, { kit, pace, store }) => {
    pace.auto = v === 'auto';
    if (use(pace.auto ? auto(store, kit.renderer.getContext()) : v)) pace.level();
  },
});
