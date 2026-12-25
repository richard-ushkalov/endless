// Бот-шашист: смотрит, какая полоса дольше свободна, и ныряет туда. skill 0..1 — запас по безопасности, raw — без помощи водителя: сам гасит раскачку
window.__mkbot = (skill = 0.7, vmax = 58, raw = false) => {
  let L = null,
    hold = 0;
  return inp => {
    const G = __G,
      c = G.car,
      X = [-5.4, -1.8, 1.8, 5.4];
    if (c.wreck) return;
    if (L === null) L = X.reduce((a, x, i) => (Math.abs(x - c.x) < Math.abs(X[a] - c.x) ? i : a), 0);
    hold -= 1 / 60;
    const B = G.tr.block,
      all = [...G.tr.cars, G.tr.parked, G.tr.work].filter(o => o && o.state !== 'off');
    const v = c.vS;
    const score = i => {
      let t = 9,
        gap = 400;
      if (B && i === B.lane && c.s < B.s1) {
        const d = B.s0 - c.s - 6;
        if (d < 2) return -1;
        t = Math.min(t, d / Math.max(v, 1));
        gap = Math.min(gap, d);
      }
      for (const o of all) {
        const ov = o.state === 'loose' ? -o.body.v.z : o.v;
        const inl = Math.abs(o.x - X[i]) < (o.W + c.W) / 2 + 0.25 || (o.k < 1 && Math.abs(X[o.tl] - X[i]) < 1);
        if (!inl) continue;
        const d = o.s - c.s - (o.L + c.L) / 2;
        if (d < -(o.L + c.L) - 1 - Math.max(0, ov - v) * 1.2) continue;
        if (d < 1.5) return -1;
        const tc = d / Math.max(v - ov, 0.5);
        if (tc < t) {
          t = tc;
          gap = d;
        }
      }
      return Math.min(t, 9) + Math.min(gap, 200) / 400;
    };
    const cur = Math.max(
      0,
      X.reduce((a, x, i) => (Math.abs(x - c.x) < Math.abs(X[a] - c.x) ? i : a), 0),
    );
    if (hold <= 0) {
      let b = L,
        bs = score(L) + 0.55;
      for (const i of [cur - 1, cur + 1, cur])
        if (i >= 0 && i < 4) {
          const s = score(i) - Math.abs(i - cur) * 0.15;
          if (s > bs) {
            bs = s;
            b = i;
          }
        }
      if (b !== L) {
        L = b;
        hold = 0.35;
      }
    }
    const s = score(L),
      e = X[L] - c.x;
    inp.steer = Math.max(-1, Math.min(1, e * 0.42 - c.psi * v * 0.085));
    const need = 2.6 - skill * 1.3;
    inp.thr = v < vmax && s > need ? 1 : 0;
    inp.brk = s < need * 0.78 ? 1 : 0;
    inp.hb = 0;
    if (raw) {
      const vx = v * Math.sin(c.psi) + c.vy * Math.cos(c.psi);
      inp.steer = Math.max(-1, Math.min(1, (1.7 * e - 2.5 * vx - 0.3 * v * c.r) / 7));
    }
    if (v < 1.5 && inp.brk) {
      inp.brk = 0;
      inp.hb = 1;
    }
  };
};
