// Бот-шашист: смотрит, какая полоса дольше свободна, и ныряет туда. skill 0..1 — запас по безопасности, raw — без помощи водителя: сам гасит раскачку.
// Ряды и повороты спрашивает у дороги, поэтому проезжает любой участок. way — куда свернуть на развилках: '1' — направо.
window.__mkbot = (skill = 0.7, vmax = 58, raw = false, way = '') => {
  let L = null,
    hold = 0,
    still = 0, // сколько секунд стоим
    back = 0; // сколько ещё сдаём назад
  return inp => {
    const G = __G,
      c = G.car,
      T = G.kit.track,
      v = c.vS,
      at = c.s + Math.max(0, v) * 0.35,
      X = [0, 1, 2, 3, 4, 5, 6].map(i => T.laneX(i, at)),
      my = T.lanes(at, c.x),
      one = my.length < 2, // ряд один: объезжаем по встречной, по обочине или по полю
      wild = T.on(at).type === 'field',
      hard = T.sideR(at, c.x) - 1.3, // дальше вправо уже отбойник
      soft = one && !wild && hard - X[2] > 1.9,
      Y = T.forkNear(c.s + 200, 190),
      turn = Y && T.cut?.s !== Y.nose && way[Y.f] === '1',
      open = i =>
        (my.includes(i) && !(Y && T.cut?.s !== Y.nose && !turn && i > 3)) ||
        (one && (wild ? i === 1 || i === 3 : T.lane(i, at) === -1 || (i === 3 && soft)));
    if (wild) ((X[1] = X[2] - 5.5), (X[3] = X[2] + 5.5));
    else if (soft) X[3] = Math.min(X[2] + 3.3, hard);
    if (c.wreck) return;
    // упёрлись в аварию: отъехать и объехать
    still = Math.abs(v) < 1 ? still + 1 / 60 : 0;
    if (still > 3.5) {
      still = 0;
      back = 1.7;
      L = null;
      hold = 0;
    }
    if ((back -= 1 / 60) > 0) {
      Object.assign(inp, { steer: 0, thr: 0, brk: 1, hb: 0 });
      return;
    }
    const cur = T.nearest(c.x, c.s);
    if (L === null || !open(L)) L = T.nearest(c.x, at);
    hold -= 1 / 60;
    const B = G.tr.block,
      all = [...G.tr.movers, G.tr.parked, G.tr.work].filter(o => o && o.state !== 'off' && o.state !== 'onc');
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
      for (let d = 0; d < 260 && !(one && i !== 2); d += 20)
        if (T.lane(i, c.s + d) !== 1) {
          const q = i > 4 && T.forkNear(c.s + d, 45);
          if (q && T.cut?.s !== q.nose) break; // съезд продолжается, просто на другой дороге
          if (d < 20) return -1;
          stop(d);
          break;
        }
      for (const o of all) {
        const ov = o.state === 'loose' ? -o.body.v.z : o.v;
        if (one && i !== 2 && ov < -1 && o.s > c.s - 5 && o.s - c.s < (v - ov) * 4.5 && Math.abs(o.x - X[i]) < 2)
          return -1;
        if (o.state === 'cross') {
          // едет поперёк: важно, где он окажется, когда мы до него доедем
          const d = o.s - c.s - (o.W + c.L) / 2,
            tc = Math.max(0, d) / Math.max(v, 1);
          if (d < -(o.W + c.L) || tc > 4) continue;
          if (Math.abs(o.x + o.go * o.vn * tc - X[i]) < (o.L + c.W) / 2 + 0.9) stop(Math.max(d, 1));
          continue;
        }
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
        bs = score(L) + 0.55 + (turn ? 7 * L : 0);
      for (const i of [cur - 1, cur + 1, cur])
        if (open(i)) {
          const s = score(i) - Math.abs(i - cur) * 0.15 - (one && i !== 2 ? 2.5 : 0) + (turn ? 7 * i : 0);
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
    if (wild) top = Math.min(top, 24);
    if (turn && L < 5) top = Math.min(top, open(L + 1) && score(L + 1) < 0 ? v - 4 : 31); // не пускают — пропускаем
    const s = score(L),
      e = X[L] - c.x;
    // вбок не быстрее, чем успеем погасить к середине ряда на мокром
    const lat = Math.min(4.94 * Math.abs(e), 2.7 * Math.sqrt(Math.abs(e))),
      nose = Math.sign(e) * Math.min(0.45, lat / Math.max(v, 4));
    inp.steer = Math.max(-1, Math.min(1, (nose - c.psi) * Math.max(v, 12) * 0.085));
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

// Выехать с площадки: прямо вдоль острова, за его концом — налево, в правый ряд. true — ещё не на шоссе
window.__leave = () => inp => {
  const c = __G.car,
    T = __G.kit.track,
    k = Math.min(1, Math.max(0, (c.s + 78) / 100)),
    x = 22 + (T.laneX(3, c.s) - 22) * k * k * (3 - 2 * k),
    e = x - c.x;
  if (c.s > 30 && c.x < 7) return false;
  inp.steer = Math.max(-1, Math.min(1, (Math.atan2(e, 9 + c.vS * 0.6) * 1.6 - c.psi) * Math.max(c.vS, 7) * 0.14));
  inp.thr = c.vS < 11 ? 0.7 : 0;
  inp.brk = c.vS > 13 ? 0.4 : 0;
  inp.hb = 0;
  return c.s < 60;
};
