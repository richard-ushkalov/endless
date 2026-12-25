// Настройки игры. Каждая подсистема описывает свои ручки рядом со своим кодом, а меню, сохранение и значения
// по умолчанию строятся из этих описаний: новая настройка — это один вызов setting().
const DEFS = new Map();

/** Разделы меню настроек, по порядку. Подсистема кладёт ручку в раздел первой частью id: 'gfx.scale' */
export const GROUPS = [
  ['gfx', 'Картинка'],
  ['cam', 'Камера'],
  ['snd', 'Звук'],
  ['ctl', 'Управление'],
  ['game', 'Заезд'],
];

/**
 * Описать настройку.
 *   id    — 'раздел.имя', под ним значение хранится;
 *   label — подпись в меню, hint — строчка пояснения под ней;
 *   kind  — 'bool', 'pick' (options: [[значение, подпись], …]) или 'range' (min, max, step, unit);
 *   def   — значение по умолчанию;
 *   tiers — значения для готовых наборов качества: { low, mid, high, ultra };
 *   on(v, ctx) — донести значение до движка: зовётся один раз при запуске и при каждой смене;
 *   show(ctx)  — если есть и вернула false, ручку в меню не показываем (нет гироскопа — нет наклона).
 */
export function setting(def) {
  if (DEFS.has(def.id)) throw new Error(`настройка описана дважды: ${def.id}`);
  if (!GROUPS.some(g => def.id.startsWith(g[0] + '.'))) throw new Error(`у настройки ${def.id} нет раздела`);
  DEFS.set(def.id, def);
  return def;
}

const fits = (d, v) =>
  d.kind === 'bool'
    ? typeof v === 'boolean'
    : d.kind === 'pick'
      ? d.options.some(o => o[0] === v)
      : typeof v === 'number' && v >= d.min && v <= d.max;

export class Settings {
  constructor(store) {
    this.store = store;
    this.v = { ...(store.d.set || {}) };
    this.ctx = null;
    this.subs = [];
  }
  /** Описания: все или одного раздела */
  defs(group) {
    return [...DEFS.values()].filter(d => !group || d.id.startsWith(group + '.'));
  }
  def(id) {
    const d = DEFS.get(id);
    if (!d) throw new Error(`нет настройки ${id}`);
    return d;
  }
  get(id) {
    const d = this.def(id),
      v = this.v[id];
    return v !== undefined && fits(d, v) ? v : d.def; // описание могло измениться с прошлого запуска
  }
  set(id, v) {
    const d = this.def(id);
    if (d.kind === 'range') v = Math.min(d.max, Math.max(d.min, Math.round(v / d.step) * d.step));
    if (!fits(d, v) || this.get(id) === v) return;
    this.v[id] = v;
    this.store.set('set', this.v);
    if (this.ctx) d.on?.(v, this.ctx);
    for (const f of this.subs) f(id, v);
  }
  /** Следующее значение по кругу: так переключатель работает с клавиатуры и геймпада */
  cycle(id, way = 1) {
    const d = this.def(id),
      v = this.get(id);
    if (d.kind === 'bool') this.set(id, !v);
    else if (d.kind === 'pick') {
      const n = d.options.length,
        i = d.options.findIndex(o => o[0] === v);
      this.set(id, d.options[(i + way + n) % n][0]);
    } else this.set(id, v + way * d.step);
  }
  /** Готовый набор качества ставит сразу все настройки, у которых он описан */
  tier(name) {
    for (const d of DEFS.values()) if (d.tiers && name in d.tiers) this.set(d.id, d.tiers[name]);
  }
  /** Каким набором сейчас всё выставлено; null — настроено вручную */
  tierNow() {
    const ds = [...DEFS.values()].filter(d => d.tiers);
    for (const n of ['low', 'mid', 'high', 'ultra'])
      if (ds.length && ds.every(d => !(n in d.tiers) || this.get(d.id) === d.tiers[n])) return n;
    return null;
  }
  /** Вернуть раздел к значениям по умолчанию */
  reset(group) {
    for (const d of this.defs(group)) this.set(d.id, d.def);
  }
  /** Движок собран: разнести по нему сохранённые значения */
  bind(ctx) {
    this.ctx = ctx;
    for (const d of DEFS.values()) d.on?.(this.get(d.id), ctx);
  }
  /** Позвать f(id, значение) при любой смене */
  watch(f) {
    this.subs.push(f);
  }
  /** Подпись текущего значения — для меню и всплывающей строки */
  text(id) {
    const d = this.def(id),
      v = this.get(id);
    if (d.kind === 'bool') return v ? 'да' : 'нет';
    if (d.kind === 'pick') return d.options.find(o => o[0] === v)[1];
    return (d.fmt ? d.fmt(v) : String(+v.toFixed(2)).replace('.', ',')) + (d.unit ? ' ' + d.unit : '');
  }
}
