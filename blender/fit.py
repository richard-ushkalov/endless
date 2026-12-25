# Что навешивают на готовый кузов: фары и фонари изнутри, решётки, зеркала, ручки, дворники, номера, выхлоп,
# колёса, подкрылки, днище, салон и мотор. Всё ставится по поверхности кузова, а не на глаз.
# Свет: у HEAD, TAIL и AMBER развёртка говорит шейдеру, что это за лампа: u — от середины (0) к краю (1), v — код из LAMP.
import math
import bpy
import numpy as np
import cargen as G
from form import cast, VIEWS
from sheet import Soup, Hem, panel, weld, ribbon, soup, rounded, dense, inside
from wheel import lathe, grid, wheel, caliper, ALONG_Y
from coach import Coach, shape, sheets, FL, FR, RL, RR, LAMPF2, LAMPR2, LEFT

LAMP = dict(low=0, high=1, beam=1, halo=2, fog=3, rev=4, plain=5, bowl=6)  # коды HEAD; bowl — ближний свет старого образца, лампа в чаше; beam — дальний без кольца
STOP = dict(run=0, brake=1, glass=2)                              # коды TAIL
WIPER = 23                                                        # дворники: 23 и 24, вращает их шейдер
CAL = (26, 27, 28, 29)                                            # суппорты: перед лево, перед право, зад лево, зад право


def union(K, names, *src):
    """Несколько листов одним куском."""
    P, N, T, n = [], [], [], 0
    for m in names:
        r = K.take(m, *src)
        if r: P.append(r[0]); N.append(r[1]); T.append(r[2] + n); n += len(r[0])
    return weld(np.concatenate(P), np.concatenate(N), np.concatenate(T)) if P else None


def rim(T):
    E = {(int(t[k]), int(t[(k + 1) % 3])) for t in T for k in range(3)}
    return [(a, b) for a, b in E if (b, a) not in E]


def walls(S, P, N, T, d0, d1, mat, part, floor=None):
    """Стенки ниши вдоль края листа: от глубины d0 до d1 (или до точек дна floor), лицом внутрь ниши."""
    c = P.mean(0); V, W, t = [], [], []
    for a, b in rim(T):
        if P[a, 0] < 1e-4 and P[b, 0] < 1e-4: continue
        e = P[b] - P[a]; q = []
        for v in (a, b): i = np.cross(N[v], e); i /= max(np.linalg.norm(i), 1e-9); q += [(P[v] - N[v] * d0, i), (P[v] - N[v] * d1 if floor is None else floor[v], i)]
        k = len(V); V += [x[0] for x in q]; W += [x[1] for x in q]; t += [(k, k + 2, k + 1), (k + 2, k + 3, k + 1)]
    V, W, t = np.array(V), np.array(W), np.array(t); g = np.cross(V[t[:, 1]] - V[t[:, 0]], V[t[:, 2]] - V[t[:, 0]]); f = (g * W[t].mean(1)).sum(1) < 0; t[f] = t[f][:, ::-1]
    return S.add(V, W, t, mat, part)


def edge_uv(P, T, code):
    """u = 0 в середине куска и 1 у края."""
    E = rim(T); A = np.array([P[a] for a, _ in E]); B = np.array([P[b] for _, b in E]); d = B - A; l = np.maximum((d * d).sum(1), 1e-12); t = np.clip(((P[:, None] - A[None]) * d[None]).sum(2) / l, 0, 1); q = np.linalg.norm(P[:, None] - A[None] - d[None] * t[..., None], axis=2).min(1)
    return np.stack([1 - q / max(q.max(), 1e-6), np.full(len(P), float(code))], 1)


def flat_uv(P, code): return np.stack([np.zeros(len(P)), np.full(len(P), float(code))], 1)


def facing(n):
    """Поворот, который кладёт местную ось z вдоль n."""
    n = np.asarray(n, float); n = n / np.linalg.norm(n); u = np.cross([0, 0, 1.], n); u /= np.linalg.norm(u); return np.stack([u, np.cross(n, u), n], 1)


def round_lamp(S, x, y, z, r, kind, sg, part, seg=32, n=None):
    """Круглая секция: ободок, чаша и то, что в ней светит. y — где начинается ободок, sg — куда смотрит (или нормаль n)."""
    R = facing((0, sg, 0) if n is None else n); at = (x, y, z); k = lambda code: lambda a, h: (a / r, code)
    if kind == 'low':                                             # линза в чёрном тубусе и световое кольцо
        lathe(S, [(r + .004, -.030), (r + .004, -.002), (r + .001, .001), (r - .003, -.002)], G.CHROME, part, seg, R, at); lathe(S, [(r - .003, -.002), (r - .005, .001), (r - .009, .001), (r - .011, -.003)], G.HEAD, part, seg, R, at, uv=lambda a, h: (0, LAMP['halo']))
        lathe(S, [(r - .011, -.003), (r * .74, -.022), (r * .70, -.020)], G.BLACK, part, seg, R, at); lathe(S, [(r * .70 * math.cos(a), -.020 + r * .34 * math.sin(a)) for a in np.linspace(0, math.pi / 2, 7)], G.HEAD, part, seg, R, at, uv=lambda a, h: (a / (r * .7), LAMP['low']))
    elif kind in ('high', 'beam', 'plain', 'rev', 'bowl'):                # отражатель с лампой
        lathe(S, [(r + .004, -.030), (r + .004, -.002), (r + .001, .001), (r - .003, -.002)], G.CHROME, part, seg, R, at)
        if kind == 'high': lathe(S, [(r - .003, -.002), (r - .005, .001), (r - .009, .001), (r - .011, -.003)], G.HEAD, part, seg, R, at, uv=lambda a, h: (0, LAMP['halo']))
        r1 = r - (.011 if kind == 'high' else .003); lathe(S, [(r1 * math.sqrt(q), -.003 - r * .62 * (1 - q)) for q in np.linspace(1, .04, 8)], G.HEAD, part, seg, R, at, uv=k(LAMP[kind]))
        lathe(S, [(r * .15, -r * .62), (r * .15, -r * .22), (r * .10, -r * .14), (.0001, -r * .12)], G.CHROME, part, 12, R, at)
    elif kind == 'fog':
        lathe(S, [(r + .008, -.03), (r + .006, .001), (r, .0)], G.BLACK, part, seg, R, at); lathe(S, [(r * math.cos(a), r * .22 * math.sin(a)) for a in np.linspace(0, math.pi / 2, 5)], G.HEAD, part, seg, R, at, uv=k(LAMP['fog']))
    elif kind in ('ring', 'disc'):                                # задний фонарь: светящийся тор и тёмная середина
        lathe(S, [(r + .001, -.020), (r + .001, -.003), (r - .002, .000), (r - .006, -.004)], G.CHROME, part, seg, R, at)
        r0 = r - .006; r1 = r * .50 if kind == 'ring' else .0001; m, h = (r0 + r1) / 2, (r0 - r1) / 2
        lathe(S, [(m + h * math.cos(a), -.010 + .011 * math.sin(a)) for a in np.linspace(0, math.pi if kind == 'ring' else math.pi / 2, 9)], G.TAIL, part, seg, R, at, uv=lambda a, q: (abs(a - m) / h if kind == 'ring' else a / r0, STOP['run']))
        if kind == 'ring': lathe(S, [(r1, -.010), (r1 - .003, -.007), (r1 - .006, -.012)], G.CHROME, part, seg, R, at); lathe(S, [((r1 - .006) * math.cos(a), -.014 + .008 * math.sin(a)) for a in np.linspace(0, math.pi / 2, 5)], G.TAIL, part, seg, R, at, uv=lambda a, q: (a / r1, STOP['brake']))


def lamps(K):
    """Фары и фонари: ниша, секции и прозрачный колпак вровень с кузовом."""
    C, S = K.C, K.half; seg = 32 if K.fine < 1.5 else 14
    for sg, src, main, group, cells, part, view in ((1, 'fr', 'head', 'hc', 'head_cells', LAMPF2, 'F'), (-1, 'rr', 'lampR', 'tc', 'tail_cells', LAMPR2, 'R')):
        whole = union(K, [main, 'turn'] + K.names[group] if sg > 0 else [main] + K.names[group], src, 'sd'); deep = C.get('head_deep', .085) if sg > 0 else .026
        P, N, T = whole; panel(S, P, N, T, G.GLASS, part, Hem(-.002, .0015, .006, G.BLACK), push=-.0015)
        front = []                                                # передние кромки круглых секций: дно должно быть за ними
        for x, z, r, kind in C.get(cells, []) if sg > 0 else []: front.append(K.at(view, [(x + r * math.cos(a), z + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)])[0][:, 1].min() - .010)
        def sink(p, n, d=deep):
            q = p - n * d
            if front and d == deep: q[:, 1] = np.minimum(q[:, 1], min(front) - .030)
            return q
        walls(S, P, N, T, .004, deep, G.BLACK, part, sink(P, N))
        for name, mat, d in ((main, G.BLACK if sg > 0 else G.TAIL, deep), ('turn' if sg > 0 else '', G.AMBER, deep * .40)):                  # дно и поворотник в углу фары
            r_ = K.take(name, src, 'sd')
            if r_: p, n, t = r_; S.add(sink(p, n, d), n, t, mat, part, 0, edge_uv(p, t, 0) if mat == G.AMBER else flat_uv(p, STOP['glass']))
            if r_ and mat == G.AMBER: walls(S, p - n * d, n, t, 0, deep - d, G.CHROME, part, sink(p, n))
        for i, q in enumerate(C.get('tail_parts', []) if sg < 0 else []):         # секции по форме кузова: утоплены на d, стенки до дна
            r_ = K.take(f'tp{i}', src, 'sd')
            if not r_: continue
            p, n, t = r_; mat, code = KINDS[q['kind']]; d = q.get('d', .009); uv = edge_uv(p, t, code); up = q.get('h', .005) * (1 - uv[:, :1] ** 3); S.add(p - n * (d - up), n, t, mat, part, 0, uv); walls(S, p, n, t, d, deep, G.BLACK, part)
        for i, q in enumerate(C.get(cells, [])):
            if len(q) == 4 and not isinstance(q[0], tuple):       # круглая секция
                x, z, r, kind = q; pt, pn = K.at(view, [(x, z)] + [(x + r * math.cos(a), z + r * math.sin(a)) for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)])
                if sg > 0: round_lamp(S, x, front[i], z, r, kind, sg, part, seg)
                else: c = pt[0] - pn[0] * .006; round_lamp(S, *c, r, kind, sg, part, seg, pn[0])                       # задние стоят вдоль поверхности
                r_ = K.take(f'{group}{i}', src, 'sd')             # дно вокруг круга продолжается и под ним
                if r_: S.add(sink(r_[0], r_[1]), r_[1], r_[2], G.BLACK if sg > 0 else G.TAIL, part, 0, flat_uv(r_[0], STOP['glass']))
    return K


def within(K, view, c, o, lamp):
    """Контур секции, подтянутый к середине там, где луч проходит мимо кузова или фонаря."""
    t = np.linspace(1, .05, 39); q = c + (o - c)[None] * t[:, None, None]; P, ok = cast(K.f.body, *VIEWS[view](q.reshape(-1, 2)), 6.); ok = (ok & K.cuts[lamp].has(P)).reshape(len(t), -1); i = ok.argmax(0); return c + (o - c) * np.maximum(t[i] - (i > 0) * .04, .05)[:, None]


KINDS = {'run': (G.TAIL, 0), 'brake': (G.TAIL, 1), 'glass': (G.TAIL, 2), 'turn': (G.AMBER, 0), 'rev': (G.HEAD, 4), 'plain': (G.HEAD, 5), 'low': (G.HEAD, 0), 'high': (G.HEAD, 1), 'halo': (G.HEAD, 2), 'bowl': (G.HEAD, 6), 'chrome': (G.CHROME, 0), 'black': (G.BLACK, 0)}


def cell_poly(K):
    """Секции-многоугольники: отражатели старых фар, полосы фонарей. poly — (x, z[, r]), kind — что внутри."""
    C, S = K.C, K.half
    for sg, key, part, view in ((1, 'head_parts', LAMPF2, 'F'),):
        for q in C.get(key, []):
            o = rounded(q['poly']); c = np.array([o.mean(0)]); o = within(K, view, c, o, 'head' if sg > 0 else 'lampR'); k = [1, .985, .90, .6, .25] if q.get('dome') else [1, .985, .5]; m = len(o); d = q.get('d', .010); h = q.get('h', .006)
            rows = []
            for f, up in zip(k, (0, .8, 1, 1, 1)):
                p, ok = cast(K.f.body, *VIEWS[view](c + (o - c) * f), 6.); n = Coach_normal(K, p); rows.append(p - n * (d - h * up))
            p, _ = cast(K.f.body, *VIEWS[view](c), 6.); rows.append(np.repeat(p - Coach_normal(K, p) * (d - h), m, 0)); V = np.array(rows)
            mat, code = KINDS[q['kind']]
            uv = np.stack([np.repeat([1, .97, .8, .5, .2, 0][:len(k)] + [0], m), np.full(m * (len(k) + 1), float(code))], 1)
            t = Soup(); grid(t, V, mat, part, closed=True, uv=uv); f = (t.N[:, 1] * sg).mean() < 0
            if f: t.N, t.T = -t.N, t.T[:, ::-1]
            S.join(t)
    return K


def Coach_normal(K, p): return K.f.normal(K.f.body, p)


def half_line(K, name):
    """Правая часть замкнутого контура: от оси до оси."""
    c = K.cuts[name]; P = c.P; x = P[:, 0]; n = len(P)
    if (x > 1e-4).all(): return P, True
    i = next(i for i in range(n) if x[i - 1] <= 0 < x[i]); q = [P[(i + k) % n] for k in range(n) if x[(i + k) % n] > 0]; a, b = P[i - 1], P[i]; j = (i + len(q)) % n; e, f = P[j - 1], P[j]; m = lambda u, v: u + (v - u) * (u[0] / (u[0] - v[0] + 1e-12))
    return np.array([m(b, a)] + q + [m(e, f)]), False


def grille(K):
    C, S = K.C, K.half; F = K.f.body; N = K.f.normal
    r = K.take('grille', 'fr')
    if r is None: return K
    P, Nn, T = r; S.add(P - Nn * .042, Nn, T, G.BLACK, G.BODY); g = C.get('bars', dict(n=5)); o = K.cuts['grille'].d; line, closed = half_line(K, 'grille')
    if g.get('frame', .010): ribbon(S, line, N(F, line), g.get('frame', .010), .006, g.get('frame_mat', G.CHROME), G.BODY, closed)
    zs = K.cuts['grille'].P[:, 2]; z0, z1 = zs.min(), zs.max(); n = g.get('n', 5)
    for i in range(n):
        z = z0 + (z1 - z0) * (i + .5 + g.get('shift', 0)) / n; x = np.linspace(0, line[:, 0].max() + .01, 40); p, ok = K.at('F', np.stack([x, np.full(40, z)], 1)); k = K.cuts['grille'].has(p) | (p[:, 0] < .02); p, q = p[k], ok[k]
        if len(p) > 3: ribbon(S, p, q, g.get('w', .013), .012, g.get('mat', G.BLACK), G.BODY, False, lift_=-.014)
    for x in g.get('posts', []):                                  # вертикальные стойки
        z = np.linspace(z0 + .004, z1 - .004, 10); p, q = K.at('F', np.stack([np.full(10, x), z], 1)); ribbon(S, p, q, g.get('w', .013), .012, g.get('mat', G.BLACK), G.BODY, False, lift_=-.012)
    return K


def holes(K):
    """Проёмы бамперов: дно, сота рисуется шейдером, противотуманки и чёрная вставка снизу."""
    C, S = K.C, K.half; B = K.f.bumper
    for names, src, part, key in ((K.names['ho'], 'bf', G.FBUMP, 'front_fill'), (K.names['to'], 'br', G.RBUMP, 'rear_fill')):
        for n, d in zip(names, C.get(key, []) + [.045] * 9):
            r = K.take(n, src)
            if r: S.add(r[0] - r[1] * d, r[1], r[2], G.BLACK, part, 0, np.stack([r[0][:, 0] + 8, r[0][:, 2]], 1))       # u > 6 — знак шейдеру рисовать соту
    for x, z, r in C.get('fogs', []): p, _ = K.at('F', [(x, z)], B); round_lamp(S, x, p[0, 1] - .022, z, r, 'fog', 1, G.FBUMP, 24 if K.fine < 1.5 else 10)
    return K


def strips(K):
    """Накладки: молдинги, хром окон, пороги, губа бампера, спойлер, отражатели, ручки."""
    C, S, f = K.C, K.half, K.f; F, B = f.body, f.bumper; N = f.normal
    split = lambda P, y0, y1: (P[:, 1] <= y1) & (P[:, 1] >= y0); d = K.cuts['doors'].P; dy = (d[:, 1].min(), d[:, 1].max()); sp = K.cuts['split'].d
    if 'window_trim' in C:
        w, h, mat = C['window_trim']; P = K.cuts['win'].P; n = N(F, P); y = np.interp(P[:, 2], sp[:, 1], sp[:, 0]); front = P[:, 1] > y
        for k, part in ((front, FR), (~front, RR)):               # контур режем по средней стойке
            i = np.nonzero(k & ~np.roll(k, 1))[0]
            if not len(i): continue
            i = i[0]; q = [(i + j) % len(P) for j in range(len(P)) if k[(i + j) % len(P)]]; ribbon(S, P[q], n[q], w, h, mat, part, False, side=0)
    for z, w, h, mat in C.get('mouldings', []):
        for y0, y1, part in ((C['axle_r'] + C['arch'] + .03, dy[0] - .004, G.BODY), (dy[0] + .006, None, RR), (None, dy[1] - .006, FR), (dy[1] + .004, C['axle_f'] - C['arch'] - .03, G.BODY)):
            m = float(np.interp(z, sp[:, 1], sp[:, 0])); at_rear = d[:, 1][(np.abs(d[:, 2] - z) < .03) & (d[:, 1] < m)]; y0 = m + .004 if y0 is None else max(y0, at_rear.max() + .005 if len(at_rear) and part == RR else -9); y1 = m - .004 if y1 is None else y1
            if part == G.BODY and y1 < 0 and len(at_rear): y1 = at_rear.max() - .004
            if y1 - y0 < .04: continue
            y = np.linspace(y0, y1, max(3, int((y1 - y0) / .06))); p, n = K.at('S', np.stack([y, np.full(len(y), z)], 1)); ribbon(S, p, n, w, h, mat, part, False)
    for z, w, h, mat in C.get('bands_s', []):                    # широкая накладка по обеим дверям
        for y0, y1, part in ((dy[0] + .10, float(np.interp(z, sp[:, 1], sp[:, 0])) - .006, RR), (float(np.interp(z, sp[:, 1], sp[:, 0])) + .006, C['axle_f'] - C['arch'] - .12, FR)): y = np.linspace(y0, y1, 14); p, n = K.at('S', np.stack([y, np.full(14, z)], 1)); ribbon(S, p, n, w, h, mat, part, False)
    for y0, y1, z, w, h, mat, part in C.get('rails', []): y = np.linspace(y0, y1, 24); p, n = K.at('S', np.stack([y, np.full(24, z)], 1)); ribbon(S, p, n, w, h, mat, part, False)
    for x, z0, z1 in C.get('seams_r', []): z = np.linspace(z0, z1, 30); p, n = K.at('R', np.stack([np.full(30, x), z], 1)); ribbon(S, p, n, .007, .0015, G.BLACK, G.TRUNK, False)
    for key, view, part in (('bands_f', 'F', G.FBUMP), ('bands_r', 'R', G.RBUMP)):
        for z, x0, x1, w, h, mat in C.get(key, []): x = np.linspace(x0, x1, 30); p, n = K.at(view, np.stack([x, np.full(30, z)], 1), B); ribbon(S, p, n, w, h, mat, part, False)
    if 'spoiler_t' in C:                                          # козырёк над пятой дверью
        y0, L, h, x1 = C['spoiler_t']; x = np.append(np.linspace(0, x1, 18), x1 + .004); p, _ = K.at('T', np.stack([x, np.full(19, y0)], 1)); q, _ = K.at('T', np.stack([x, np.full(19, y0 - .04)], 1)); k = (q[:, 2] - p[:, 2]) / -.04; V = []
        for i in range(19):                                       # профиль крыла: по крыше назад и обратно под неё
            l = L * (1 - .22 * (x[i] / x1) ** 4) * (.86 if i == 18 else 1); f_ = 1 if i < 18 else .3; V.append([(x[i], y0 - a * l, p[i, 2] - a * l * k[i] * .55 + b * h * f_) for a, b in ((0, .05), (.12, .55), (.40, 1.), (.78, .90), (.97, .45), (1, .15), (.97, -.25), (.70, -1.0), (.35, -1.6), (.05, -1.6))])
        t = Soup(); grid(t, np.array(V), G.PAINT, G.BODY)
        if (t.N[:, 2] * (np.arange(len(t.N)) % 10 == 2)).sum() < 0: t.N, t.T = -t.N, t.T[:, ::-1]
        S.join(t)
    if 'skirt' in C:
        z, w, h, mat = C['skirt']; y = np.linspace(C['axle_r'] + C['arch'] + .012, C['axle_f'] - C['arch'] - .012, 26); p, n = K.at('S', np.stack([y, np.full(26, z)], 1)); ribbon(S, p, n, w, h, mat, G.BODY, False)
    if 'lip' in C:
        z, w, h, mat = C['lip']; a = np.linspace(0, .84, 24); p, n = K.at('F', np.stack([a, np.full(24, z)], 1), B); n = n * [1, 1, 0] + [0, 0, -.35]; n /= np.linalg.norm(n, axis=1, keepdims=True); ribbon(S, p, n, w, h, mat, G.FBUMP, False)
    if 'spoiler' in C:
        y0, w, h, x1 = C['spoiler']; x = np.linspace(0, x1, 24); p, n = K.at('T', np.stack([x, y0 + .05 * (x / x1) ** 2.5], 1)); fade = 1 - .8 * (x / x1) ** 6; n = n + [0, -.25, 0]; n /= np.linalg.norm(n, axis=1, keepdims=True); q = Soup(); ribbon(q, p, n, w, h, G.PAINT, G.TRUNK, False)
        c = np.tile(p, (5, 1)); q.P = c + (q.P - c) * np.tile(fade, 5)[:, None]; S.join(q)
    for x0, x1, z, h in C.get('reflectors', []):
        x = np.linspace(x0, x1, 8); p, n = K.at('R', np.stack([x, np.full(8, z)], 1), B); ribbon(S, p, n, h, .004, G.RETRO, G.RBUMP, False)
    for (y, z), part in zip(C.get('handles', []), (FR, RR)):
        p, n = K.at('S', [(y, z)]); p, n = p[0], n[0]; w, h = C.get('handle', (.190, .034)); mat = C.get('handle_mat', G.PAINT); V = []
        for t in np.linspace(-1, 1, 11):                          # скоба: отходит от двери в середине
            up = .020 * (1 - abs(t) ** 6) + .001; k = (1 - .30 * t * t) * h / 2; a = np.linspace(0, 2 * math.pi, 10, endpoint=False); c = p + np.array([0, t * w / 2, .006 * t]) + n * up; u = np.cross(n, [0, 1, 0]); u /= np.linalg.norm(u)
            V.append([c + n * (.009 * math.cos(b)) + u * (k * math.sin(b)) for b in a])
        t = Soup(); grid(t, np.array(V), mat, part, closed=True); g = (t.N * (t.P - p - n * .012)).sum(1).mean() < 0
        if g: t.N, t.T = -t.N, t.T[:, ::-1]
        S.join(t)
    if 'fuel' in C:                                               # лючок бака на правом борту
        y, z, r = C['fuel']; a = np.linspace(0, 2 * math.pi, 28, endpoint=False); q = np.stack([y + r * np.sign(np.cos(a)) * np.abs(np.cos(a)) ** .6, z + r * np.sign(np.sin(a)) * np.abs(np.sin(a)) ** .6], 1); p, n = K.at('S', q); K.fuel = (p, n)
    return K


def mirror(K):
    """Наружное зеркало: корпус-капля, рамка, стекло и ножка от угла окна."""
    C, S = K.C, K.half; m = C['mirror']; p, _ = K.at('S', [(m['y'], m['z'])]); x0 = p[0, 0] + m.get('gap', .040); w, h, d = m['w'], m['h'], m['d']; mat = m.get('mat', G.PAINT); fi = np.linspace(-math.pi / 2, math.pi / 2, 13 if K.fine < 1.5 else 6); k = m.get('n', 2.6)
    st = np.linspace(0, 1, 15 if K.fine < 1.5 else 7); st = .5 - .5 * np.cos(math.pi * st); rows, back = [], []
    for t in st:
        e = (1 - abs(2 * t - 1) ** k) ** (1 / k) if 0 < t < 1 else 0.; hh = h / 2 * (e * (.94 + .10 * t) if t < .5 else e * (.99 - .08 * (t - .5))); dd = d * e ** .8 * (.80 + .35 * math.sin(math.pi * min(1, t * .9 + .15)) - .12 * t); zc = m['z'] + .012 * t; x = x0 + w * t; yb = m['y'] - .020 * t
        se = lambda v, q: math.copysign(abs(v) ** q, v); rows.append([(x, yb + dd * max(0, math.cos(a)) ** .85, zc + hh * se(math.sin(a), .85)) for a in fi]); back.append((x, yb, zc, hh))
    t = Soup(); grid(t, np.array(rows), mat, G.MIRR)
    if (t.N[:, 1]).mean() < 0: t.N, t.T = -t.N, t.T[:, ::-1]
    S.join(t); b = np.array(back); loop = np.concatenate([np.stack([b[:, 0], b[:, 1], b[:, 2] + b[:, 3]], 1), np.stack([b[:, 0], b[:, 1], b[:, 2] - b[:, 3]], 1)[::-1][1:-1]]); c = loop.mean(0); f = lambda s, dy: c + (loop - c) * s + [0, dy, 0]; V = np.array([f(1, 0), f(.965, -.004), f(.93, -.002), f(.92, .008)])
    t = Soup(); grid(t, V, G.BLACK, G.MIRR, closed=True)
    if (t.N[:, 1]).mean() > 0: t.N, t.T = -t.N, t.T[:, ::-1]
    S.join(t); g = f(.92, .006); n = len(g); u = (g - g.min(0)) / np.maximum(np.ptp(g, axis=0), 1e-6); tri = np.array([(n, i, (i + 1) % n) for i in range(n)]); P = np.concatenate([g, [g.mean(0) - [0, .0015, 0]]]); a = np.cross(P[tri[0, 1]] - P[tri[0, 0]], P[tri[0, 2]] - P[tri[0, 0]])
    S.add(P, np.tile([0, -1., 0], (n + 1, 1)), tri if a[1] < 0 else tri[:, ::-1], G.CHROME, G.MIRR, 0, np.concatenate([u[:, [0, 2]], [[.5, .5]]]))
    arm = []
    for s in np.linspace(0, 1, 5):                                # ножка
        c = np.array([p[0, 0] - .01 + (x0 + w * .25 - p[0, 0] + .01) * s, m['y'] + d * (.28 + .10 * s), m['z'] - h * (.44 - .10 * s)]); arm.append([c + [0, .034 * (1.15 - .3 * s) * math.cos(a), .016 * math.sin(a)] for a in np.linspace(0, 2 * math.pi, 12, endpoint=False)])
    t = Soup(); grid(t, np.array(arm), G.BLACK, G.MIRR, closed=True)
    if ((t.P[:, 2] - np.repeat(np.array(arm).mean(1)[:, 2], 12)) * t.N[:, 2]).mean() < 0: t.N, t.T = -t.N, t.T[:, ::-1]
    S.join(t)
    if 'sail' in C:                                               # чёрный треугольник в углу окна
        o = dense(rounded(C['sail']), .03); P, n = K.at('S', o); c, cn = K.at('S', [o.mean(0)]); P = np.concatenate([P, c]) + np.concatenate([n, cn]) * .0015; k = len(o); tri = np.array([(k, i, (i + 1) % k) for i in range(k)]); g = np.cross(P[tri[0, 1]] - P[tri[0, 0]], P[tri[0, 2]] - P[tri[0, 0]]); S.add(P, np.concatenate([n, cn]), tri if g[0] > 0 else tri[:, ::-1], G.BLACK, FR)
    return K


def under(K):
    """Подкрылки, внутренние стенки арок и днище."""
    C, S = K.C, K.half; R, zc, x0 = C['arch'], K.zc, C.get('well', .52); fl = C['floor']
    for y in (C['axle_f'], C['axle_r']):
        t = np.linspace(-.10, math.pi + .10, 22); r = R + .012; a = np.stack([y + r * np.cos(t), zc + r * np.sin(t)], 1); p, ok = cast(K.f.bumper, np.stack([np.full(22, 2.), a[:, 0], np.maximum(a[:, 1], fl + .08)], 1), np.array([-1., 0, 0]), 2.); xo = np.where(ok, p[:, 0], .8) - .020
        V = np.stack([np.stack([np.full(22, x0), a[:, 0], a[:, 1]], 1), np.stack([xo, a[:, 0], a[:, 1]], 1)], 1); n = np.repeat(np.stack([np.zeros(22), -np.cos(t), -np.sin(t)], 1), 2, 0); T = np.array([q for i in range(21) for q in ((2 * i, 2 * i + 1, 2 * i + 2), (2 * i + 1, 2 * i + 3, 2 * i + 2))]); P = V.reshape(-1, 3)
        g = (np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]) * n[T].mean(1)).sum(1) < 0; T[g] = T[g][:, ::-1]; S.add(P, n, T, G.UNDER, G.BODY)
        d = np.stack([np.full(22, x0), a[:, 0], a[:, 1]], 1); P = np.concatenate([d, [[x0, y, zc - .05]]]); T = np.array([(22, i, i + 1) for i in range(21)]); S.add(P, np.tile([1., 0, 0], (23, 1)), T, G.UNDER, G.BODY)
    xs = K.f.side(np.array([0.]), np.array([fl + .1]))[0] - .05; ya, yb = C['axle_f'] - R - .02, C['axle_r'] + R + .02; L = C['L'] / 2 - .10
    for q in ((0, x0, -L + C.get('tail_cut', .0), L - .05), (x0, xs, yb, ya)):
        P = np.array([(q[0], q[2], fl + .012), (q[1], q[2], fl + .012), (q[1], q[3], fl + .012), (q[0], q[3], fl + .012)]); S.add(P, np.tile([0, 0, -1.], (4, 1)), [(0, 2, 1), (0, 3, 2)], G.UNDER, G.BODY)
    return K


def wheels(K, S, full):
    """Колёса и суппорты обеих сторон."""
    C = K.C; lean = K.fine > 1.2; w = wheel(C, G.WFR, full, lean); back = wheel(dict(C, disc_r=C.get('disc_r', .165) * .94), G.WRR, full, lean)
    for y, part, left, q, front in ((C['axle_f'], G.WFR, G.WFL, w, True), (C['axle_r'], G.WRR, G.WRL, back, False)):
        for sg, p in ((1, part), (-1, left)):
            t = q.mirror() if sg < 0 else Soup().join(q); t.set(part=p); t.P = t.P + [sg * C['track'], y, C['wheel_r']]; S.join(t)
            if full: c = caliper(C, 0, front); c = c.mirror() if sg < 0 else c; c.set(part=CAL[(0 if front else 2) + (sg > 0)]); c.P = c.P + [sg * C['track'], y, C['wheel_r']]; S.join(c)


def blender(objs, hid=0):
    """Объекты Blender из старых деталей → суп."""
    S = Soup()
    for o in objs: S.join(soup(o)); bpy.data.objects.remove(o)
    if hid: S.set(hid=1)
    return S


class Rays:
    """То, чего ждёт cargen.engine от поверхности кузова."""
    def __init__(s, K): s.F = K.f.body

    def ray(s, o, d):
        from mathutils import Vector
        P, ok = cast(s.F, np.array([o], float), np.array(d, float), 5.); return (Vector(P[0]), None) if ok[0] else (None, None)


def centre(K, S, full, open_):
    """Что стоит по оси или не зеркалится: номера, дворники, выхлоп, стоп-сигнал, салон, мотор."""
    C, f = K.C, K.f; F, B = f.body, f.bumper; box = lambda *a, mat, part, hid=0: S.join(blender([G.from_bm(G.rbox(*a), 'b', mat, part)], hid)); q = lambda *a: S.join(blender([G.quad(*a)]))
    z = C['plate_f'][0]; p, _ = K.at('F', [(x, z + d) for x in (0, .13, .26) for d in (-.056, 0, .056)], B); y = p[:, 1].max() + .001; box(.54, .014, .124, (0, y - .008, z), .004, 1, mat=G.BLACK, part=G.FBUMP); q([(.26, y, z - .056), (-.26, y, z - .056), (-.26, y, z + .056), (.26, y, z + .056)], 'pr', G.PLATE, G.FBUMP)
    z, dy, part = C['plate_r']; p, _ = K.at('R', [(x, z + d) for x in (0, .13, .26) for d in (-.060, 0, .060)], B if part == G.RBUMP else F); y = min(p[:, 1].min() - .002, p[1, 1] - dy); box(.54, .014, .124, (0, y + .008, z), .004, 1, mat=G.BLACK, part=part); q([(-.26, y, z - .056), (.26, y, z - .056), (.26, y, z + .056), (-.26, y, z + .056)], 'pr', G.PLATE, part)
    if 'garnish' in C:                                            # планка над номером с подсветкой
        z, w, h, mat = C['garnish']; x = np.linspace(-w / 2, w / 2, 20); p, n = K.at('R', np.stack([x, np.full(20, z)], 1)); ribbon(S, p, n, h, .012, mat, part, False)
    K.wipers = []; up = K.at('T', [(0, .80), (0, .50)])[1].mean(0); up = up / np.linalg.norm(up)
    for i, (x0, x1, y0, w) in enumerate(C.get('wipers', [])):     # щётки лежат у нижнего края стекла: x0 — конец, x1 — сторона оси
        x = np.linspace(x0, x1, 18); ok = K.at('T', np.stack([np.abs(x), y0(x)], 1)); p, n = ok[0].copy(), ok[1].copy(); p[:, 0] *= np.sign(x); n[:, 0] *= np.sign(x); ribbon(S, p, n, .010, .012, G.BLACK, WIPER + i, False, lift_=.002)
        a = np.linspace(0, 1, 8); m = (x0 + x1) / 2; px = x1 + (.05 if x1 > x0 else -.05) + (m - x1) * a; py = y0(px) + w * (1 - a); r = K.at('T', np.stack([np.abs(px), py], 1)); p, n = r[0].copy(), r[1].copy(); p[:, 0] *= np.sign(px); n[:, 0] *= np.sign(px); ribbon(S, p, n, .016, .010, G.BLACK, WIPER + i, False, lift_=.012); K.wipers.append(p[0])
    if 'wiper_r' in C:                                            # задний дворник
        (x0, z0), (x1, z1) = C['wiper_r']; a = np.linspace(0, 1, 14); p, n = K.at('R', np.stack([x0 + (x1 - x0) * a, z0 + (z1 - z0) * a], 1)); ribbon(S, p, n, .012, .012, G.BLACK, G.TRUNK, False, lift_=.002); ribbon(S, p[:8], n[:8], .022, .012, G.BLACK, G.TRUNK, False, lift_=.010)
    for x, y, z, r in C.get('exhaust', []):
        back = np.array([[1., 0, 0], [0, 0, -1], [0, 1, 0]]); k = C.get('tip', (1., 1.)); lathe(S, [(r - .003, -.30), (r - .001, -.02), (r + .001, -.003), (r, .0), (r - .004, -.002), (r - .005, -.10)], G.CHROME, G.RBUMP, 28 if full else 10, back, (x, y, z), squash=k); lathe(S, [(r - .005, -.10), (.0001, -.10)], G.UNDER, G.RBUMP, 16, back, (x, y, z), squash=k)
    ex = C.get('exhaust', [])
    if ex and full:
        for sg in {math.copysign(1, e[0]) for e in ex}: e = [v for v in ex if v[0] * sg > 0]; x = sum(v[0] for v in e) / len(e); box(.34, .30, .15, (x, e[0][1] + .30, e[0][2] + .03), .05, 3, mat=G.UNDER, part=G.RBUMP)
    if 'stop3' in C: x, y, z, w = C['stop3']; box(w, .025, .016, (x, y, z), .005, 1, mat=G.STOP3, part=G.BODY if C['kind'] == 'lid' else G.TRUNK)
    if 'fin' in C:                                                # антенна-плавник
        y, _ = C['fin']; p, _ = K.at('T', [(0, y)]); z = p[0, 2]; a = np.linspace(0, 2 * math.pi, 16, endpoint=False)
        V = np.array([[(.021 * (1 - s) ** .7 * math.sin(b), y - .055 * s ** .8 + .075 * (1 - s) ** .8 * math.cos(b), z - .003 + .050 * s) for b in a] for s in np.linspace(0, 1, 9)]); t = Soup(); grid(t, V, G.PAINT, G.BODY, closed=True); g = (t.N[:, 0] * t.P[:, 0]).mean() < 0
        if g: t.N, t.T = -t.N, t.T[:, ::-1]
        S.join(t)
    if 'bulkhead' in C: box(C['W'] - .24, .03, C['H'] - C['floor'] - .22, (0, C['bulkhead'], (C['H'] + C['floor']) / 2), .01, 1, mat=G.INNER, part=G.CABIN)   # глухая стенка за креслами фургона
    P = dict(name=C['name'], cabin=C['cabin'], W=C['W'], L=C['L'], axle_f=C['axle_f'], track=C['track']); S.join(blender(G.cabin(P)))
    if open_ and full:
        S.join(blender(G.engine(P, Rays(K)), 1).set(part=G.ENG))
        if C['kind'] == 'lid':                                    # пол и стенки багажника
            y0, y1 = C['trunk_front'][0][1] + .25, C['tail'][0][1] + .14; z0 = C['floor'] + .16
            for a in ((1.16, y0 - y1, .02, (0, (y0 + y1) / 2, z0)), (.02, y0 - y1, .46, (-.58, (y0 + y1) / 2, z0 + .23)), (.02, y0 - y1, .46, (.58, (y0 + y1) / 2, z0 + .23)), (1.16, .02, .46, (0, y0, z0 + .23)), (1.16, .02, .34, (0, y1, z0 + .17))): box(*a, .004, 1, mat=G.INNER, part=G.ENG, hid=1)


def measure(K, S):
    """Петли, замки и углы стёкол для физики навески. Оси игры: x вправо, y вверх, z назад."""
    C = K.C; T = lambda c: [round(float(c[0]), 4), round(float(c[2]), 4), round(float(-c[1]), 4)]; info = dict(doors={}, panes=[], exhaust=[T(e[:3]) + [e[3]] for e in C.get('exhaust', [])])
    if K.wipers: info['wipers'] = dict(at=[T(p) for p in K.wipers], axis=T(K.at('T', [(0, .70)])[1][0]))
    for part in (FL, FR, RL, RR):
        v = S.P[np.unique(S.T[(S.part == part) & (S.hid == 0) & (S.mat == G.PAINT)])]
        if not len(v): continue
        z = v[:, 2] - C['floor'] + .19; low = v[(z > .45) & (z < .95)]; y1, y0 = low[:, 1].max(), low[:, 1].min(); sg = -1 if part in (FL, RL) else 1; hx, lx = np.abs(low[low[:, 1] > y1 - .10, 0]).max(), np.abs(low[low[:, 1] < y0 + .10, 0]).max()
        r = lambda q: round(float(q), 4); info['doors'][str(part)] = dict(hinge=[r(sg * (hx - .035)), r(-(y1 - .015))], latch=[r(sg * (lx - .03)), r(-(y0 + .03))], y=[r(v[:, 2].min()), r(v[:, 2].max())])
    for name, part, r in K.panes:
        if r is None or name == 'gQ': continue
        P, N, t = r; area = np.linalg.norm(np.cross(P[t[:, 1]] - P[t[:, 0]], P[t[:, 2]] - P[t[:, 0]]), axis=1).sum() / 2; kind = 'front' if name == 'screenG' else 'rear' if name == 'rearG' else 'side'; a = np.array([0, 1., 0]) if kind == 'side' else np.array([1., 0, 0])
        for sg in ((1,) if kind != 'side' else (1, -1)):
            V = P * [sg, 1, 1] if kind == 'side' else np.concatenate([P, P * [-1, 1, 1]]); c = V.mean(0); pts = []
            for i in range(8): w = math.pi * 2 * i / 8 + .39; d = a * math.cos(w) + np.array([0, 0, 1.]) * math.sin(w); pts.append(T(V[((V - c) @ d).argmax()]))
            info['panes'].append(dict(kind=kind, part=LEFT.get(part, part) if sg < 0 else part, c=T(c), pts=pts, area=round(float(area * (1 if kind == 'side' else 2)), 3)))
    return info


def shell(K):
    """Гладкий кузов без зазоров объектом Blender: по нему строится обшивка салона и стёкла изнутри."""
    C = K.C; belt = K.f.belt; P, T, M, D, n = [], [], [], [], 0
    for name, src, mat, part in (('body', ('sd', 'fr', 'rr'), G.PAINT, 0), ('roof', ('tp', 'rr'), G.PAINT, 0), ('doorF', ('sd',), G.PAINT, FR), ('doorR', ('sd',), G.PAINT, RR), ('postF', ('sd',), G.BLACK, 0), ('postR', ('sd',), G.BLACK, 0), ('screen', ('tp',), G.BLACK, 0),
                                 ('rear', ('tp', 'rr'), G.BLACK, 0), ('gF', ('sd',), G.GLASS, 0), ('gR', ('sd',), G.GLASS, 0), ('gQ', ('sd',), G.GLASS, 0), ('screenG', ('tp',), G.GLASS, 0), ('rearG', ('tp', 'rr'), G.GLASS, 0)):
        r = K.take(name, *src)
        if r is None: continue
        p, _, t = r; c = p[t].mean(1); d = np.where((c[:, 2] > belt(c[:, 1]) - .004) | (part == 0), 0, part)      # рамка двери — часть обшивки
        for s in (1, -1): P.append(p * [s, 1, 1]); T.append((t if s > 0 else t[:, ::-1]) + n); M += [mat] * len(t); D += d.tolist(); n += len(p)
    P, T = np.concatenate(P), np.concatenate(T); _, f, inv = np.unique(np.round(P * 4e3).astype(int), axis=0, return_index=True, return_inverse=True); T = inv.reshape(-1)[T]; k = (T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])
    me = bpy.data.meshes.new('shell'); me.from_pydata(P[f].tolist(), [], T[k].tolist())
    for n, v in (('mat', np.array(M)[k]), ('part', np.array(D)[k])): me.attributes.new(n, 'INT', 'FACE').data.foreach_set('value', v.astype(np.int32))
    me.update(); return G.link(bpy.data.objects.new('shell', me))


def car(C, fine=1., open_=True):
    """Готовая машина: суп обеих половин и данные для игры."""
    full = fine < 1.5; K = sheets(shape(C, fine), open_)
    for f in (lamps, cell_poly, grille, holes, strips, mirror, under): f(K)
    S = K.half; S.join(S.mirror(LEFT)); wheels(K, S, full); centre(K, S, full, open_)
    return S, K, measure(K, S)
