// Бот-шашист: смотрит, какая полоса дольше свободна, и ныряет туда. skill 0..1 — запас по безопасности, raw — без помощи водителя: сам гасит раскачку.
// Ряды и повороты спрашивает у дороги, поэтому проезжает любой участок.
window.__mkbot = (skill = 0.7, vmax = 58, raw = false) => {
  let L = null,
    hold = 0;
  return inp => {
    const G = __G,
      c = G.car,
      T = G.kit.track,
      v = c.vS,
      at = c.s + Math.max(0, v) * 0.35,
      X = [0, 1, 2, 3].map(i => T.laneX(i, at)),
      open = i => T.lane(i, at) === 1;
    if (c.wreck) return;
    const cur = T.nearest(c.x, c.s);
    if (L === null || !open(L)) L = T.nearest(c.x, at);
    hold -= 1 / 60;
    const B = G.tr.block,
      all = [...G.tr.cars, G.tr.parked, G.tr.work].filter(o => o && o.state !== 'off' && o.state !== 'onc');
    const score = i => {
      let t = 9,
        gap = 400;
      const stop = d => {
        t = Math.min(t, d / Math.max(v, 1));
        gap = Math.min(gap, d);
      };
      if (B && i === B.lane && c.s < B.s1) {
        const d = B.s0 - c.s - 6;
        if (d < 2) return -1;
        stop(d);
      }
      for (let d = 0; d < 260; d += 20)
        if (T.lane(i, c.s + d) !== 1) {
          if (d < 20) return -1;
          stop(d);
          break;
        }
      for (const o of all) {
        const ov = o.state === 'loose' ? -o.body.v.z : o.v;
        const inl =
          Math.abs(o.x - X[i]) < (o.W + c.W) / 2 + 0.25 ||
          (o.k < 1 && X[o.tl] !== undefined && Math.abs(X[o.tl] - X[i]) < 1);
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
    if (hold <= 0) {
      let b = L,
        bs = score(L) + 0.55;
      for (const i of [cur - 1, cur + 1, cur])
        if (open(i)) {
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
    // скорость, с которой ещё можно вписаться в поворот впереди
    let top = vmax;
    for (const d of [0, 6, 14, 26, 42, 64, 90])
      top = Math.min(top, Math.sqrt((3.4 + 2.2 * skill) / Math.max(1e-4, Math.abs(T.curv(c.s + d))) + 9 * d));
    if (T.on(at).type === 'field') top = Math.min(top, 24);
    const s = score(L),
      e = X[L] - c.x;
    inp.steer = Math.max(-1, Math.min(1, e * 0.42 - c.psi * v * 0.085));
    const need = 2.6 - skill * 1.3;
    inp.thr = v < top && s > need ? 1 : 0;
    inp.brk = s < need * 0.78 || v > top + 1.5 ? 1 : 0;
    inp.hb = 0;
    if (raw) {
      const vx = v * Math.sin(c.psi) + c.vy * Math.cos(c.psi);
      inp.steer = Math.max(-1, Math.min(1, (1.7 * e - 2.5 * vx - 0.3 * v * (c.r - T.curv(c.s) * v)) / 7));
    }
    if (v < 1.5 && inp.brk) {
      inp.brk = 0;
      inp.hb = 1;
    }
  };
};
