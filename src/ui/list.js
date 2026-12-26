// Список строк, по которому ходят и мышью, и стрелками, и геймпадом, и пальцем. Красная шашка у строки — курсор.
// Строка: { t, v, key, go } — действие, { id } — ручка из реестра настроек (t — своя подпись), { head } — подзаголовок, { html } — вставка.
// v может быть функцией: значение перечитывается при каждом show().
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
export const el = h => {
  const t = document.createElement('template');
  t.innerHTML = h.trim();
  return t.content.firstChild;
};

export class List {
  /** set — реестр настроек, hint — куда писать пояснение к строке под курсором */
  constructor(rows, { set = null, hint = null, first = null } = {}) {
    this.set = set;
    this.hint = hint;
    this.node = el('<div class="ls"></div>');
    this.rows = [];
    if (first) this.adopt(first.node, first);
    for (const r of rows) {
      if (!r) continue;
      if (r.head) this.node.append(el(`<h3>${esc(r.head)}</h3>`));
      else if (r.html) this.node.append(el(r.html));
      else {
        const n = r.id ? this.knob(r) : el(`<button type="button" class="r"${r.a ? ` data-a="${r.a}"` : ''}></button>`);
        if (!r.id) {
          const live = typeof r.v === 'function';
          n.innerHTML = `<span>${esc(r.t)}</span>${r.v ? `<b>${live ? '' : esc(r.v)}</b>` : ''}${r.key ? `<kbd>${r.key}</kbd>` : ''}`;
          if (live) (r.show = () => (n.querySelector('b').textContent = r.v()))();
        }
        this.node.append(n);
        this.adopt(n, r);
      }
    }
    this.at = -1;
    this.go(0);
  }
  adopt(node, r) {
    const q = { ...r, node },
      i = this.rows.push(q) - 1;
    node.addEventListener('pointerenter', () => this.go(i, false));
    node.addEventListener('focus', () => this.go(i, false));
    node.addEventListener('click', e => {
      e.preventDefault();
      if (e.target.tagName !== 'INPUT') this.press(i, 1);
    });
  }
  /** Ручка настройки: переключатель листает значения, ползунок тянется */
  knob(r) {
    const d = this.set.def(r.id),
      slide = d.kind === 'range',
      n = el(
        `<${slide ? 'label' : 'button type="button"'} class="r${slide ? ' sl' : ''}" data-id="${d.id}"><span>${esc(r.t ?? d.label)}</span><b></b>${slide ? `<input type="range" tabindex="-1" min="${d.min}" max="${d.max}" step="${d.step}" aria-label="${esc(d.label)}">` : ''}</${slide ? 'label' : 'button'}>`,
      ),
      v = n.querySelector('b'),
      s = n.querySelector('input');
    r.hint ??= d.hint;
    r.show = () => {
      v.textContent = this.set.text(d.id);
      n.classList.toggle('no', this.set.get(d.id) === false);
      if (s) {
        s.value = this.set.get(d.id);
        s.style.setProperty('--k', (s.value - d.min) / (d.max - d.min));
      }
    };
    s?.addEventListener('input', () => {
      this.set.set(d.id, +s.value);
      this.show();
    });
    r.show();
    return n;
  }
  show() {
    for (const r of this.rows) r.show?.();
  }
  go(i, focus = true) {
    if (!this.rows.length) return;
    i = Math.max(0, Math.min(this.rows.length - 1, i));
    if (i !== this.at) {
      this.rows[this.at]?.node.classList.remove('on');
      this.at = i;
      this.rows[i].node.classList.add('on');
      if (this.hint) this.hint.textContent = this.rows[i].hint || '';
    }
    if (focus && this.live) {
      const n = this.rows[i].node;
      n.focus?.({ preventScroll: true });
      n.scrollIntoView?.({ block: 'nearest' });
    }
  }
  press(i = this.at, way = 1) {
    const r = this.rows[i];
    if (!r) return;
    this.go(i, false);
    if (r.id) {
      this.set.cycle(r.id, way);
      this.show();
    } else r.go?.();
  }
  /** Клавиша. true — список её забрал */
  key(c) {
    const r = this.rows[this.at];
    this.live = true;
    if (c === 'ArrowDown' || c === 'KeyS') this.go(this.at + 1);
    else if (c === 'ArrowUp' || c === 'KeyW') {
      if (this.at === 0 && r.up) r.go();
      else this.go(this.at - 1);
    } else if (c === 'ArrowLeft' || c === 'KeyA') r?.id && this.press(this.at, -1);
    else if (c === 'ArrowRight' || c === 'KeyD') r?.id && this.press(this.at, 1);
    else if (c === 'Enter' || c === 'NumpadEnter' || c === 'Space') this.press();
    else return false;
    return true;
  }
}
