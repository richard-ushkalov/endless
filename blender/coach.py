# Сборка кузова легковой машины по числам из cars.py: линии реза, листы, зазоры, стёкла, ниши под свет.
# Строится правая половина (x > 0), левая — её отражение. Фары, колёса и прочее навешивает fit.py.
import math
import numpy as np
import cargen as G
from form import Form, Domain, ball, cast, lift, VIEWS
from sheet import Cut, Soup, Hem, run, panel, weld, rounded, dense, offset, inside

FL, FR, RL, RR = 17, 18, 19, 20
LAMPF2, LAMPR2, REAR = 21, 22, 25
LEFT = {FR: FL, RR: RL, LAMPF2: G.LAMPF, LAMPR2: G.LAMPR, G.MIRR: G.MIRL, G.WFR: G.WFL, G.WRR: G.WRL, 27: 26, 29: 28}
DOWN = -58                                                        # ниже этого угла борт уходит под днище


def along(c, axis=1):
    """Ломаная как функция: по координате axis вернуть другую."""
    a, b = c[:, axis], c[:, 1 - axis]
    if a[0] > a[-1]: a, b = a[::-1], b[::-1]
    return lambda q: np.interp(q, a, b)
LAP = .004                                                        # на столько торцы заходят за стык с бортом


class Coach:
    """Форма, линии реза и готовые листы одной машины."""

    def __init__(s, C, fine=1.):
        s.C, s.f, s.fine = C, Form(C), fine
        s.zc = C['wheel_r'] + C.get('drop', 0)                     # центр арки
        s.half, s.cuts, s.runs, s.names = Soup(), {}, {}, dict(hc=[], tc=[], ho=[], to=[])
        at = lambda k, d: C.get(k, d)
        s.side = Domain('side', (.30, 0, at('side_z', .52)), .75)
        s.top = Domain('top', (0, 0, at('top_z', .75)))
        s.front = ball(*at('front_o', (1.25, .42)), 1, 1.05)
        s.rear = ball(*at('rear_o', (-1.35, .50)), -1, 1.0)
        s.hood = Domain('pitch', (0, *at('hood_o', (1.15, .25))), 1.1)
        s.lid = Domain('pitch', (0, *at('lid_o', (-1.55, .45))), .8)

    # ---------- кривые
    def cut(s, name, view, pts, closed=True, F=None, dom=None, step=.050):
        s.cuts[name] = Cut(view, pts, closed, dom, step * max(1, s.fine), 8. * s.fine).put(F or s.f.body, 9. * s.fine)
        return s.cuts[name]

    def around(s, name, pts, dom, F=None, closed=True):
        """Контур, огибающий угол: точки ('x', x, z) видны с торца, ('y', y, z) — сбоку. Скругляем в развёртке."""
        F = F or s.f.body; q = []
        for p in pts:
            if p[0] == 'x': O, D = VIEWS['F' if dom.sg > 0 else 'R'](np.array([[max(p[1], -.5), p[2]]]))
            else: O, D = VIEWS['S'](np.array([[p[1], p[2]]]))
            P, ok = cast(F, O, D, 5.)
            if not ok[0]: raise ValueError(f'{s.C["name"]}: точка {p} контура {name} мимо кузова')
            a = dom.flat(P)[0]; q.append((a[0], a[1], p[3] if len(p) > 3 else 0.))
        return s.cut(name, 'D', q, closed, F, dom)

    def arch(s, name, y, F=None):
        """Вырез колеса: дуга по борту, ниже — прямо под днище."""
        F = F or s.f.body; R = s.C['arch']; zl = s.C['floor'] + .075; a0 = math.asin((zl - s.zc) / R)
        q = np.array([(y + R * math.cos(t), s.zc + R * math.sin(t)) for t in np.linspace(a0, math.pi - a0, 60)])
        P, _ = cast(F, *VIEWS['S'](q), 5.); a = s.side.flat(P); lo = math.radians(DOWN - 8) * s.side.R; n = 14
        tail = lambda p: [(p[0], lo + (p[1] - lo) * i / n) for i in range(n)]
        pts = np.array(tail(a[0]) + [tuple(v) for v in a] + tail(a[-1])[::-1])
        s.cuts[name] = c = Cut('D', pts, False, s.side, .03).put(F)
        c.has = lambda P: np.hypot(P[:, 1] - y, np.maximum(P[:, 2], zl) - s.zc) < R
        return c

    def level(s, name, z, dom, y1, F=None, x0=-1.):
        """Горизонтальная линия вокруг угла от оси машины (или от x0) до y1 на борту."""
        F = F or s.f.body; n = 60; t = np.linspace(-.05, math.radians(88), n)
        O = np.stack([np.zeros(n), np.full(n, dom.o[1]), np.full(n, z)], 1)
        D = np.stack([np.sin(t), dom.sg * np.cos(t), np.zeros(n)], 1); r0, r1 = np.zeros(n), np.full(n, 2.)
        for _ in range(40):
            m = (r0 + r1) / 2; i = F(*(O + D * m[:, None]).T) < 0; r0 = np.where(i, m, r0); r1 = np.where(i, r1, m)
        P = O + D * r0[:, None]; k = (P[:, 1] * dom.sg > y1 * dom.sg) & (P[:, 0] > x0)
        return s.cut(name, 'D', dense(dom.flat(P[k]), .02, False), False, F, dom)

    def fold(s, name, dom, aa, b0, b1, A, B, offs, F=None):
        """Направляющие вдоль складки, где поверхность A переходит в B: по обе стороны от неё, на offs."""
        F = F or s.f.body; bb = np.linspace(b0, b1, 90); q = np.stack([np.repeat(aa, 90), np.tile(bb, len(aa))], 1); P, ok = lift(F, dom, q); d = (A(*P.T) - B(*P.T)).reshape(len(aa), 90); ok = ok.reshape(len(aa), 90); line = []
        for i, a in enumerate(aa):
            j = np.nonzero(ok[i, 1:] & ok[i, :-1] & (d[i, 1:] * d[i, :-1] < 0))[0]
            if len(j): j = j[0]; line.append((a, bb[j] + (bb[j + 1] - bb[j]) * d[i, j] / (d[i, j] - d[i, j + 1])))
        line = np.array(line)
        for k, o in enumerate(offs): s.cut(f'{name}{k}', 'D', line + [0, o], False, F, dom, step=.06)
        return [f'{name}{k}' for k in range(len(offs))]

    # ---------- проходы
    def go(s, F, dom, box, names, tests, want):
        f = s.fine; k = dict(h=.085, ang=11., lmax=.105)
        if f != 1: k = dict(h=.085 * f, ang=11. * f, lmax=.105 * f, lmin=.02 * f, rounds=2)
        return run(F, dom, box, [s.cuts[n] for n in names if n in s.cuts], tests, want, **k)

    def take(s, name, *src):
        """Собрать панель name из проходов src. None — такой панели у машины нет."""
        P, N, T, n = [], [], [], 0
        for k in src:
            if k not in s.runs: continue
            p, q, t, l = s.runs[k]; t = t[np.array([x == name for x in l], bool)]
            if not len(t): continue
            u, inv = np.unique(t, return_inverse=True)
            P.append(p[u]); N.append(q[u]); T.append(inv.reshape(-1, 3) + n); n += len(u)
        return weld(np.concatenate(P), np.concatenate(N), np.concatenate(T)) if P else None

    def at(s, view, pts, F=None):
        """Точки взгляда на поверхность: координаты и нормали."""
        F = F or s.f.body; P, ok = cast(F, *VIEWS[view](np.asarray(pts, float).reshape(-1, 2)), 6.)
        return P[ok], Form.normal(F, P[ok])


def box_deg(dom, *v): return tuple(math.radians(a) * dom.R for a in v)


def ring(x, z, r): return [(x + r * math.cos(t), z + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 28, endpoint=False)]


def shape(C, fine=1.):
    """Все листы машины: кто где лежит, решают линии реза и тесты."""
    K = Coach(C, fine); f = K.f; F, B = f.body, f.bumper; y1, y2, af, ar = C['seam_f'], C['seam_r'], C['axle_f'], C['axle_r']
    lid = C['kind'] == 'lid'; shelf_z = C['bump_r'] + C.get('bump_lap', 0 if lid else .006); zones = {}; has = lambda n: K.cuts[n].has if n in K.cuts else zones.get(n, lambda P: np.zeros(len(P), bool))
    th = lambda a: math.radians(a) * K.side.R; cut = K.cut
    # --- борт
    K.arch('archF', af); K.arch('archR', ar); K.arch('archFb', af, B); K.arch('archRb', ar, B)
    cut('doors', 'S', C['doors']); cut('split', 'S', C['door_split'], False); cut('win', 'S', C['windows']); cut('glass', 'S', offset(rounded(C['windows']), C.get('seal', .013)))
    if 'quarter' in C: cut('qw', 'S', C['quarter']); cut('qg', 'S', offset(rounded(C['quarter']), C.get('seal', .013)))
    for i, p in enumerate(C['posts']): cut(f'post{i}', 'S', p, False)
    for n, y in (('seamF', y1), ('seamR', y2), ('overF', y1 - LAP), ('overR', y2 + LAP)): cut(n, 'D', [(y, th(DOWN - 4)), (y, th(100))], False, dom=K.side)
    # --- капот, лобовое, крыша
    cut('hoodS', 'T', C['hood_side'], False); cut('hoodB', 'T', C['hood_back'], False); cut('hoodF', 'T', C['hood_front'], False) if 'hood_front' in C else K.level('hoodF', C['hood_z'], K.front, y1 - .1)
    cut('cowlS', 'T', C['cowl_side'], False); cut('screen', 'T', C['screen']); cut('screenG', 'T', offset(rounded(C['screen']), .010)); cut('gutter', 'T', C['gutter'], False)
    # --- корма: крышка багажника или пятая дверь
    if lid:
        cut('rear', 'T', C['rear_glass']); cut('rearG', 'T', offset(rounded(C['rear_glass']), .010))
        cut('lidS', 'T', C['trunk_side'], False); cut('lidF', 'T', C['trunk_front'], False); cut('lidR', 'R', C['trunk_rear'], False); 
        if abs(C['trunk_z'] - C['bump_r'] + .004) > .001: K.level('lidZ', C['trunk_z'], K.rear, y2 + .1)
        cut('shelfS', 'T', C['shelf_side'], False)
    else:
        cut('gate', 'R', C['gate']); cut('seamT', 'T', [(-.2, y2), (1.2, y2)], False); cut('overT', 'T', [(-.2, y2 + LAP), (1.2, y2 + LAP)], False)
        if 'rear_glass' in C: cut('rear', 'R', C['rear_glass']); cut('rearG', 'R', offset(rounded(C['rear_glass']), .012))
    # --- бамперы и свет
    K.level('bfT', C['bump_f'] - .004, K.front, af); K.level('brT', C['bump_r'] - .004, K.rear, ar); K.level('bfTb', C['bump_f'], K.front, af, B); K.level('brTb', shelf_z, K.rear, ar, B)
    K.around('head', C['head'], K.front); K.around('lampR', C['tail_lamp'], K.rear)
    if 'grille' in C: K.around('grille', C['grille'], K.front)
    for key, group, view in (('head_cells', 'hc', 'F'), ('tail_cells', 'tc', 'R')):
        for i, q in enumerate(C.get(key, [])): cut(f'{group}{i}', view, ring(*q[:3]), step=.03); K.names[group].append(f'{group}{i}')
    bands = []
    for i, q in enumerate(C.get('tail_parts', [])):               # секции фонаря: контуром или поясом по высоте, если фонарь заходит на борт
        K.names['tc'].append(f'tp{i}')
        if 'poly' in q: cut(f'tp{i}', 'R', q['poly'], step=.03); continue
        a, b = q['z']; zones[f'tp{i}'] = lambda P, a=a, b=b: (P[:, 2] > a) & (P[:, 2] < b)
        for j, z in enumerate(q['z']):
            if .06 < z < C['H'] - .1: K.level(f'tz{i}{j}', z, K.rear, C['seam_r'], x0=C['tail_x']); bands.append(f'tz{i}{j}')
    for key, group, dom in (('front_holes', 'ho', K.front), ('rear_holes', 'to', K.rear)):
        for i, q in enumerate(C.get(key, [])): K.around(f'{group}{i}', q, dom, B); K.names[group].append(f'{group}{i}')
    # --- под бамперами: дно за аркой не нужно
    for n, y, dom in (('botF', af + C['arch'] + .002, K.front), ('botR', ar - C['arch'] - .002, K.rear)):
        x = np.linspace(0, .95, 24); q = dom.flat(np.stack([x, np.full(24, y), np.full(24, C['floor'] + .004)], 1)); cut(n, 'D', q, False, B, dom)
    for n, top, dom, y in (('bf', C['bump_f'], K.front, af), ('br', C['bump_r'], K.rear, ar)):          # перегиб верхней полки бампера
        for i, d in enumerate((.010, .022, .042)): K.level(f'{n}{i}', top - d, dom, y, B)
    if 'turn_y' in C: cut('turnL', 'S', [(C['turn_y'], C['head_z'][0]), (C['turn_y'], C['head_z'][1])], False)
    # --- направляющие вдоль рёбер: сетка ложится по ним, и блик на ребре не рвётся
    yy = np.linspace(y1 + .3, y2 - .4, 60); edges, domes = [], []
    if 'crease' in C:
        for i, d in enumerate((-.013, -.004, .003, .012)): cut(f'cr{i}', 'S', np.stack([yy, f.crease(yy) + d], 1), False, step=.07); edges.append(f'cr{i}')
    for j, d in enumerate(C.get('dome', [])):
        yd = np.linspace(d['y'][0], d['y'][-1] - .05, 24)
        for i, k in enumerate((-2.4, -.8, .8, 2.4)):
            cut(f'dm{j}{i}', 'T', np.stack([np.interp(yd, d['y'][::-1], d['x'][::-1]) + k * d['s'], yd], 1), False, step=.07); domes.append(f'dm{j}{i}')
    belt = K.fold('fb', K.side, np.linspace(C['screen'][3][1] + .10, C.get('fold_to', y2 + .02), 40), th(20), th(75), f.low, f.cab, (-.030, -.010, .008, .026))
    sill = K.fold('fl', K.side, np.linspace(y1 - .02, y2 + .02, 70), th(-55), th(-8), f._sd, lambda x, y, z: C['floor'] - z, (-.016, -.005, .006, .018, .042, .072))
    # плечо: ребро, где борт переходит в капот и в крышку багажника. В середине его прячет кабина
    side = lambda *p: f._sd(*p); deck = lambda *p: f._hf(f.deck_z, *p); ya = C['L'] / 2 - .24; yb = C['screen'][3][1] + .12; shoulder = K.fold('sf', K.side, np.linspace(ya, yb, 40), th(8), th(80), side, deck, (-.026, -.009, .008, .024))
    if lid: shoulder += K.fold('sr', K.side, np.linspace(min(p[1] for p in C['rear_glass']) + .02, .16 - C['L'] / 2, 30), th(8), th(80), side, deck, (-.026, -.009, .008, .024))
    end = min(p[1] for p in C['rear_glass']) + .02 if lid else y2 + .02
    rail = K.fold('rl', K.side, np.linspace(C['screen'][3][1] - .06, end, 60), th(35), th(99), f.cab_side, lambda *p: f._hf(f.roof_z, *p), (-.034, -.013, .010, .030))
    prow = K.fold('fn', K.hood, np.linspace(0, .80, 24), *box_deg(K.hood, 30, 86), f.low, f.prow, (-.030, -.010, .008, .024)) if C.get('fold_nose') else []
    back = K.fold('ft', K.lid, np.linspace(0, .70, 22), *box_deg(K.lid, -110, -20), lambda *p: f.low(*p), f.stern, (-.040, -.014, .010, .032)) if lid else []
    # --- тесты: чей это кусок
    line = lambda n, axis=1: along(K.cuts[n].d, axis); hs, hb = line('hoodS'), line('hoodB', 0); split = line('split'); posts = [along(np.array(p)) for p in C['posts']]; gut = line('gutter')
    X, Y, Z = (lambda P: P[:, 0]), (lambda P: P[:, 1]), (lambda P: P[:, 2]); cs = line('cowlS'); g0, g1 = min(p[1] for p in C['gutter']), max(p[1] for p in C['gutter'])
    hf = line('hoodF', 0) if 'hood_front' in C else lambda q: 9.
    hood = lambda P: (Y(P) < hf(X(P))) & (X(P) < hs(Y(P))) & (Y(P) > hb(X(P))) & (Z(P) > C['hood_z'] - .001)
    cowl = lambda P: (Y(P) > C['screen'][3][1] - .05) & (Y(P) <= hb(X(P))) & (X(P) < cs(Y(P))) & (Z(P) > C['hood_z']) & ~has('screen')(P)
    if lid:
        ls, lf, ss = line('lidS'), line('lidF', 0), line('shelfS'); tr = C['trunk_rear']; rp = np.array([(-1., 2.), (tr[0][0], 2.)] + [q[:2] for q in tr] + [(-1., tr[-1][1])])
        trunk = lambda P: (Y(P) < lf(X(P))) & (X(P) < ls(Y(P))) & (Z(P) > C['trunk_z']) & ((Y(P) > C['tail'][-1][1] + .02) | inside(rp, P[:, [0, 2]])) & ~has('lampR')(P)
        shelf = lambda P: (Y(P) >= lf(X(P))) & (X(P) < ss(Y(P))) & (Y(P) < g0 - .0) & (Z(P) > C['trunk_z']) & ~has('rear')(P)
        roof = lambda P: (Y(P) > g0) & (Y(P) < g1) & (X(P) < gut(Y(P))) & (Z(P) > C['H'] * .75)
    else:
        trunk = lambda P: has('gate')(P) & ~has('rear')(P); shelf = lambda P: np.zeros(len(P), bool)
        roof = lambda P: (Y(P) < g1) & (X(P) < gut(Y(P))) & (Z(P) > C['H'] * .75) & ~has('gate')(P)
    win = lambda P: has('win')(P) & (X(P) > .3); glass = lambda P: has('glass')(P) & (X(P) > .3); at = lambda i, P: posts[i](Z(P)); np_ = len(posts); no = lambda P: np.zeros(len(P), bool)
    body = ('body', lambda P: X(P) > -1); low = lambda top, sg, y: lambda P: (Z(P) < top) & (Y(P) * sg > y * sg); T = lambda *n: [(k, has(k)) for k in n]
    bumpF, bumpR = ('bumpF', low(C['bump_f'] - .004, 1, af)), ('bumpR', low(C['bump_r'] - .004, -1, ar)); names = K.names
    panes = [('gF', (lambda P: glass(P) & (Y(P) > at(0, P))) if np_ else glass), ('gR', (lambda P: glass(P) & (Y(P) < at(1, P)) & ((Y(P) > at(2, P)) if np_ > 2 else True)) if np_ else no), ('gQ', (lambda P: glass(P) & (Y(P) < at(3, P))) if np_ > 3 else no)]
    sides = T('archF', 'archR') + [bumpF, bumpR] + T('head', 'lampR', 'screen', 'rear') + [('roof', roof), ('hood', hood), ('cowl', cowl), ('trunk', trunk), ('shelf', shelf)] + panes + [('qg', has('qg')), ('qb', has('qw')),
             ('postF', lambda P: win(P) & (Y(P) > split(Z(P)))), ('postR', win), ('doorF', lambda P: has('doors')(P) & (Y(P) > split(Z(P)))), ('doorR', has('doors')), body]
    # --- проходы. Торцы заходят за стык с бортом на LAP: поверхность там одна, поэтому щели нет, а нахлёста не видно
    seam = ['seamF', 'seamR'] + ([] if lid else ['seamT']); e_ = .04
    R = K.runs; W = C.get('spread', {}); wide = lambda k, d: box_deg(dict(front=K.front, rear=K.rear)[k], *W.get(k, d))
    R['sd'] = K.go(F, K.side, (y2 - e_, y1 + e_, th(DOWN), th(100)), seam + ['archF', 'archR', 'doors', 'split', 'win', 'glass', 'qw', 'qg', 'post0', 'post1', 'post2', 'post3', 'hoodS', 'hoodB', 'cowlS', 'screen', 'rear', 'gutter', 'lidS', 'lidF', 'shelfS', 'gate', 'bfT', 'brT', 'head', 'lampR'] + edges + belt + sill + shoulder + rail,
                   [('out', lambda P: (Y(P) > y1) | (Y(P) < y2))] + sides, {'body', 'doorF', 'doorR', 'gF', 'gR', 'gQ', 'postF', 'postR', 'qb', 'qg'})
    R['fr'] = K.go(F, K.front, wide('front', (0, 62, -8, 42)), ['overF', 'hoodS', 'hoodF', 'bfT', 'head', 'grille', 'archF', 'turnL'] + edges + prow + shoulder + names['hc'],
                   [('out', lambda P: Y(P) < y1 - LAP)] + T('archF') + [bumpF] + T(*names['hc'], 'grille') + [('turn', lambda P: has('head')(P) & (Y(P) < C.get('turn_y', -9)))] + T('head') + [('hood', hood), body], {'body', 'grille', 'head', 'turn', *names['hc']})
    R['hd'] = K.go(F, K.hood, (0, .90, *box_deg(K.hood, *W.get('hood', (-26, 82)))), ['hoodS', 'hoodB', 'hoodF', 'cowlS', 'screen'] + domes + prow, T('screen') + [('hood', hood), ('cowl', cowl)], {'hood', 'cowl'})
    cells = [(n, lambda P, n=n: has(n)(P) & has('lampR')(P)) for n in names['tc']]
    if lid:
        R['rr'] = K.go(F, K.rear, wide('rear', (0, 66, -8, 42)), ['overR', 'lidS', 'lidR', 'lidZ', 'brT', 'lampR', 'archR'] + edges + back + shoulder + names['tc'],
                       [('out', lambda P: Y(P) > y2 + LAP)] + T('archR') + [bumpR] + cells + T('lampR') + [('trunk', trunk), body], {'body', 'lampR', *names['tc']})
        R['ld'] = K.go(F, K.lid, (0, .80, *box_deg(K.lid, -150, 12)), ['lidS', 'lidR', 'lidF', 'lidZ', 'brT', 'lampR', 'rear', 'shelfS'] + back, T('lampR', 'rear') + [('trunk', trunk), ('shelf', shelf)], {'trunk', 'shelf'})
        R['tp'] = K.go(F, K.top, (0, .80, -1.95, 1.3), ['screen', 'screenG', 'rear', 'rearG', 'gutter'] + rail, T('screenG', 'screen', 'rearG', 'rear') + [('roof', roof)], {'screenG', 'screen', 'rearG', 'rear', 'roof'})
    else:
        R['rr'] = K.go(F, K.rear, wide('rear', (0, 76, -26, 58)), ['overR', 'overT', 'gate', 'rear', 'rearG', 'brT', 'lampR', 'archR', 'gutter', 'qw', 'qg'] + edges + names['tc'] + bands,
                       [('out', lambda P: Y(P) > y2 + LAP)] + T('archR') + [bumpR] + cells + T('lampR', 'rearG', 'rear') + [('qg', has('qg')), ('qb', has('qw')), ('trunk', trunk), ('roof', roof), body], {'body', 'lampR', 'trunk', 'rear', 'rearG', 'roof', 'qg', 'qb', *names['tc']})
        R['tp'] = K.go(F, K.top, (0, .95, y2 - e_, 2.2), seam[1:] + ['screen', 'screenG', 'gutter', 'gate', 'rear', 'rearG'] + rail, [('out', lambda P: Y(P) < y2)] + T('screenG', 'screen', 'rearG', 'rear') + [('trunk', trunk), ('roof', roof)], {'screenG', 'screen', 'roof', 'trunk', 'rear', 'rearG'})
    R['bf'] = K.go(B, K.front, box_deg(K.front, 0, C.get('bump_side', 84)) + box_deg(K.front, -24, 14), ['archFb', 'bfTb', 'botF', 'bf0', 'bf1', 'bf2'] + names['ho'], [('under', lambda P: (Y(P) < af + C['arch'] + .002) & (Z(P) < C['floor'] + .03))] + T('archF', *names['ho']) + [('bumpF', low(C['bump_f'], 1, af))], {'bumpF', *names['ho']})
    R['br'] = K.go(B, K.rear, box_deg(K.rear, 0, C.get('bump_side', 84)) + box_deg(K.rear, C.get('rear_low', -26), 14), ['archRb', 'brTb', 'botR', 'br0', 'br1', 'br2'] + names['to'], [('under', lambda P: (Y(P) > ar - C['arch'] - .002) & (Z(P) < C['floor'] + .03))] + T('archR', *names['to']) + [('bumpR', low(shelf_z, -1, ar))], {'bumpR', *names['to']})
    K.tests = dict(door=has('doors'), hood=hood, trunk=trunk, screen=has('screen'), rear=has('rear'), roof=roof, head=has('head'), lamp=has('lampR'), archF=has('archF'), archR=has('archR'), cowl=cowl, shelf=shelf, bumpF=bumpF[1], bumpR=bumpR[1], win=win, qw=has('qw'), grille=has('grille'))
    return K


def sheets(K, open_=True):
    """Листы в суп: краска, стёкла, кромки. open_ — с изнанкой и проёмами, которые видно, когда дверь открыта или оторвана."""
    C, S, q = K.C, K.half, K.tests; probe = lambda p, i: (p - i * .009)[None]; near = lambda p, i, *n: any(q[k](probe(p, i))[0] for k in n)
    lie = Hem(.0021, .0020, .012); rubber = Hem(.0006, .0016, .010, G.BLACK); lip_arch = Hem(0., .0030, .012, tuck=.004, rings=((.006, .030),)); belt = K.f.belt; jamb = lambda d: Hem(.0021, .0020, d if open_ else .016, hid=1 if open_ else 0)
    trim = C.get('arch_trim')

    def edge(p, i):                                               # кромка кузова: глубина и цвет зависят от того, что за ней
        for names, hem in ((('door',), jamb(.10)), (('hood', 'trunk'), jamb(.045)), (('head', 'lamp'), Hem(.0010, .0014, .020, G.BLACK)), (('archF', 'archR'), lip_arch), (('bumpF', 'bumpR'), Hem(.0021, .0018, .030, G.UNDER)),
                           (('screen', 'rear', 'qw'), rubber), (('roof',), Hem(.0032, .0022, .010, G.BLACK)), (('grille',), Hem(0., .0022, .045, G.BLACK)), (('cowl', 'shelf'), Hem(.0015, .0015, .012, G.BLACK))):
            if near(p, i, *names): return hem
        return Hem(0., .0015, .010, G.UNDER)

    def add(name, src, mat, part, hem, **k):
        r = K.take(name, *src)
        if r: panel(S, *r, mat, part, hem, seams=(C['seam_f'], C['seam_r'], C['seam_f'] - LAP, C['seam_r'] + LAP), **k)
        return r
    skin = lambda d, m=G.PAINT: (d, m) if open_ else None; TK = G.TRUNK
    add('body', ('sd', 'fr', 'rr'), G.PAINT, G.BODY, edge)
    add('roof', ('tp', 'rr'), G.PAINT, G.BODY, lambda p, i: rubber if near(p, i, 'screen', 'rear') else jamb(.045) if near(p, i, 'trunk') else Hem(.0032, .0022, .010, G.BLACK))
    add('hood', ('hd',), G.PAINT, G.HOOD, lie, back=skin(.018)); add('trunk', ('ld', 'rr') if C['kind'] == 'lid' else ('tp', 'rr'), G.PAINT, TK, lambda p, i: rubber if C['kind'] != 'lid' and near(p, i, 'rear') else lie, back=skin(.018))
    for n, part in (('F', FR), ('R', RR)):
        r = K.take('door' + n, 'sd')
        if not r: continue
        P, N, T = r; c = P[T].mean(1); frame = c[:, 2] > belt(c[:, 1]) - .004
        panel(S, P, N, T, G.PAINT, part, lambda p, i: Hem(0., .0015, .008, G.BLACK) if near(p, i, 'win') else Hem(.0021, .0020, .070 if p[2] < belt(p[1]) and open_ else .026 if open_ else .016, hid=1 if open_ else 0))
        for k, d, m in ((~frame, .070, G.INNER), (frame, .026, G.BLACK)) if open_ else ():
            if k.any(): u, inv = np.unique(T[k], return_inverse=True); S.add(P[u] - N[u] * d, -N[u], inv.reshape(-1, 3)[:, ::-1], m, part, 1)
        add('post' + n, ('sd',), G.BLACK, part, Hem(0., .0012, .005, G.BLACK), push=-.0025)
    # --- стёкла: чуть глубже уплотнителя, края заходят под него
    gl = Hem(-.004, 0, .004, G.BLACK); rp = G.BODY if C['kind'] == 'lid' else TK
    K.panes = [(n, part, add(n, src, G.GLASS, part, gl, push=push)) for n, src, part, push in (('gF', ('sd',), FR, -.0065), ('gR', ('sd',), RR, -.0065), ('gQ', ('sd',), RR, -.0065), ('qg', ('sd', 'rr'), G.BODY, -.0065), ('screenG', ('tp',), G.BODY, -.0030), ('rearG', ('tp', 'rr'), rp, -.0030))]
    add('screen', ('tp',), G.BLACK, G.BODY, Hem(0, .0010, .005, G.BLACK), push=-.0022); add('rear', ('tp', 'rr'), G.BLACK, rp, Hem(0, .0010, .005, G.BLACK), push=-.0022); add('qb', ('sd', 'rr'), G.BLACK, G.BODY, Hem(0, .0010, .005, G.BLACK), push=-.0022)
    add('cowl', ('hd',), G.BLACK, G.BODY, Hem(0, .001, .006, G.BLACK), push=-.006); add('shelf', ('ld',), G.BLACK, G.BODY, Hem(0, .001, .006, G.BLACK), push=-.004)
    # --- бамперы: верхняя кромка заходит под кузов
    main = C.get('bump_mat', G.PAINT)
    for name, src, part, top, holes, paint in (('bumpF', 'bf', G.FBUMP, C['bump_f'], K.names['ho'], main), ('bumpR', 'br', G.RBUMP, C['bump_r'], K.names['to'], C.get('bump_mat_r', main))):
        def lip(p, i):
            if p[2] > top - .004: return Hem(.0021, .0030, .055, paint)
            if any(K.cuts[n].has(probe(p, i))[0] for n in holes): return Hem(0., .0035, .050, G.BLACK)
            return lip_arch
        add(name, (src,), paint, part, lip, back=skin(.012, G.BLACK))
    return K
