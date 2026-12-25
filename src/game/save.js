// Место последней аварии хранится целиком: вмятины с точностью до миллиметра и всё, что отвалилось.
const to64 = a => {
  let s = '';
  const b = new Uint8Array(a.buffer);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s);
};
const from64 = t => {
  const s = atob(t),
    b = new Uint8Array(s.length);
  for (let i = 0; i < b.length; i++) b[i] = s.charCodeAt(i);
  return new Int16Array(b.buffer);
};
const r3 = x => Math.round(x * 1e3) / 1e3;

export function packWreck(b, f) {
  return {
    metal: to64(Int16Array.from(b.crush.D, d => Math.round(d * 1e3))),
    hide: f.hide,
    dark: f.dark,
    doors: f.doors.map(d => d && [d.st, r3(d.a), r3(d.rest), r3(d.sag)]),
    lids: [f.hood, f.trunk].map(h => [h.st, r3(h.a), r3(h.buckle), h.hook]),
    bump: f.bump.map(o => [o.st, r3(o.tilt), o.side]),
    panes: f.panes.map(g => g.st),
    crk: f.crk.map(q => q && q.toArray().map(r3)),
    wheels: b.wheels.map(w => [r3(w.toe), r3(w.camber), r3(w.dx), r3(w.dz), w.lost ? 1 : 0]),
  };
}
export function unpackWreck(w, b, f, V4) {
  const D = from64(w.metal);
  if (D.length !== b.crush.D.length) return false;
  b.crush.D.set(D);
  for (let i = 0; i < D.length; i++) b.crush.D[i] /= 1e3;
  b.crush.depth = b.crush.worst;
  b.crush.busy = 1;
  b.crush.relax(0);
  f.hide = w.hide;
  f.dark = w.dark;
  f.open = true;
  f.doors.forEach((d, i) => {
    if (d && w.doors[i]) [d.st, d.a, d.rest, d.sag] = w.doors[i];
  });
  [f.hood, f.trunk].forEach((h, i) => {
    [h.st, h.a, h.buckle, h.hook] = w.lids[i];
  });
  f.bump.forEach((o, i) => {
    [o.st, o.tilt, o.side] = w.bump[i];
  });
  f.panes.forEach((g, i) => {
    g.st = w.panes[i];
  });
  f.crk = w.crk.map(q => q && new V4(...q));
  b.wheels.forEach((o, i) => {
    let l;
    [o.toe, o.camber, o.dx, o.dz, l] = w.wheels[i];
    o.lost = !!l;
  });
  return true;
}
/** Рекорд из прошлой версии: там были только точки ударов */
export function oldDents(list, b) {
  for (const [x, y, z, dx, dy, dz, d] of list) b.crush.push(x, y, z, dx * d, dy * d, dz * d, 0.6);
  b.crush.relax(24);
}
