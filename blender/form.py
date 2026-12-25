# Форма кузова: сплошное тело F(x, y, z) < 0, собранное из профилей сбоку, сверху и спереди.
# Стыки поверхностей скруглены гладким максимумом, поэтому нормали считаются прямо по F и блики ложатся ровно.
# Оси Blender: x вправо, y вперёд, z вверх, начало на земле под серединой машины. Метры.
import numpy as np


def hermite(X, Y, h, m, hold):
    n = len(X)

    def f(t):
        t = np.asarray(t, float)
        if hold: t = np.clip(t, X[0], X[-1])
        i = np.clip(np.searchsorted(X, t) - 1, 0, n - 2)
        q = np.clip((t - X[i]) / h[i], 0, 1); a, b = Y[i], Y[i + 1]; ma, mb = m[i] * h[i], m[i + 1] * h[i]
        r = a + q * (ma + q * (3 * (b - a) - 2 * ma - mb + q * (2 * (a - b) + ma + mb)))
        return r if hold else r + np.where(t < X[0], (t - X[0]) * m[0], 0) + np.where(t > X[-1], (t - X[-1]) * m[-1], 0)
    return f


def curve(pts, hold=False):
    """Кубический сплайн через точки (аргумент, значение); за краями — прямая или, при hold, крайнее значение."""
    p = sorted((float(a), float(b)) for a, b in pts)
    X, Y = np.array([q[0] for q in p]), np.array([q[1] for q in p])
    n = len(X)
    if n == 1: return lambda t: np.full_like(np.asarray(t, float), Y[0])
    h = np.diff(X); s = np.diff(Y) / h
    if n == 2:
        return lambda t: Y[0] + (np.clip(np.asarray(t, float), X[0], X[-1]) if hold else np.asarray(t, float)) * s[0] - X[0] * s[0]
    if hold:                                                      # без выбросов: между точками только вверх или только вниз
        m = np.zeros(n)
        for i in range(1, n - 1):
            if s[i - 1] * s[i] > 0: m[i] = 2 * s[i - 1] * s[i] / (s[i - 1] + s[i])
        return hermite(X, Y, h, m, True)
    # наклоны по Акиме: сплайн не выбегает за точки там, где профиль ломается
    d = np.concatenate([[2 * s[0] - s[1]], s, [2 * s[-1] - s[-2]]]); d = np.concatenate([[2 * d[0] - d[1]], d, [2 * d[-1] - d[-2]]])
    m = np.empty(n)
    for i in range(n):
        a, b, c, e = d[i:i + 4]
        w1, w2 = abs(e - c) + abs(e + c) / 2, abs(b - a) + abs(b + a) / 2
        m[i] = (w1 * b + w2 * c) / (w1 + w2) if w1 + w2 > 1e-12 else 0.

    return hermite(X, Y, h, m, False)


def smax(a, b, k):
    """Гладкий максимум: ребро превращается в скругление с шириной около четырёх k."""
    return np.maximum(a, b) + k * np.log1p(np.exp(-np.minimum(np.abs(a - b) / k, 60)))


def smin(a, b, k): return -smax(-a, -b, k)


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bend(x, X0, depth, n):
    """Закругление носа и кормы в плане: насколько край отступает от середины на расстоянии x."""
    q = np.minimum(np.abs(x) / X0, .9995)
    return depth * (1 - (1 - q ** n) ** (1 / n)) + np.maximum(np.abs(x) - X0 * .9995, 0) * 6


class Form:
    """Тело машины по числам из cars.py. body — кузов, bump — тот же кузов с выступающими бамперами."""

    def __init__(s, C):
        s.C = C
        c = lambda k, d=None, hold=False: curve(C[k] if k in C else d, hold)
        s.deck, s.crown = c('deck'), c('crown', hold=True)
        s.roof, s.vault = c('roof'), c('vault', [(0, .14)], True)
        s.plan, s.sect = c('plan'), c('sect')
        s.crease, s.belt = c('crease', [(0, 9)]), c('belt')
        s.nose, s.tail = c('nose'), c('tail')
        s.waist, s.tumble = c('waist'), c('tumble')
        s.k_deck, s.k_union = c('k_deck', [(0, .03)], True), c('k_union', [(0, .012)], True)
        s.nose_b, s.tail_b = c('nose_b', C['nose']), c('tail_b', C['tail'])
        s.flank = c('flank', [(0, 0)])

    def side(s, y, z, wide=0.):
        """Полуширина борта: план сверху плюс сечение по высоте, подштамповка и бугры над колёсами."""
        C = s.C; zc = s.crease(y); g = C.get('crease_cut', .5); k = C.get('crease_k', .006)
        x = s.plan(y) + s.sect(z) + s.flank(y) * step(.30, .55, z) * step(.95, .7, z)
        t = (z - zc) / k
        x = x - g * k * np.where(t > 40, t, np.log1p(np.exp(np.minimum(t, 40))))
        for (yc, A) in C.get('swell', []):
            r = np.hypot(y - yc, z - C['wheel_r'])
            x = x + A * step(C['arch'] + C.get('swell_w', .17), C['arch'] - .02, r) * step(.16, .36, z)
        return x + wide

    def _sd(s, x, y, z, wide=0.):
        e = 2e-3; S = s.side(y, z, wide)
        g = np.sqrt(1 + ((s.side(y + e, z, wide) - S) / e) ** 2 + ((s.side(y, z + e, wide) - S) / e) ** 2)
        return (np.abs(x) - S) / g

    def deck_z(s, x, y):
        """Капот и крышка багажника: профиль по оси, скат к бортам, рёбра капота."""
        C = s.C; w = s.plan(y); z = s.deck(y) - s.crown(y) * np.minimum(np.abs(x) / w, 1.25) ** C.get('crown_n', 2.3)
        for d in C.get('dome', []):
            xh = np.interp(y, d['y'][::-1] if d['y'][0] > d['y'][-1] else d['y'], d['x'][::-1] if d['y'][0] > d['y'][-1] else d['x'])
            z = z + d['h'] / (1 + np.exp(-np.clip((xh - np.abs(x)) / d.get('s', .008), -40, 40))) * step(d['y'][-1] - .10, d['y'][-1] + .15, y) * step(d['y'][0] + .06, d['y'][0] - .14, y)
        return z

    def _hf(s, fn, x, y, z):
        e = 2e-3; h = fn(x, y)
        g = np.sqrt(1 + ((fn(x + e, y) - h) / e) ** 2 + ((fn(x, y + e) - h) / e) ** 2)
        return (z - h) / g

    def roof_z(s, x, y): return s.roof(y) - s.vault(y) * x * x

    def cab_side(s, x, y, z):
        C = s.C; e = 2e-3
        S = lambda yy, zz: s.waist(yy) - s.tumble(zz - s.belt(yy))
        q = S(y, z); g = np.sqrt(1 + ((S(y + e, z) - q) / e) ** 2 + ((S(y, z + e) - q) / e) ** 2)
        return (np.abs(x) - q) / g

    def cab(s, x, y, z):
        return smax(s.cab_side(x, y, z), s._hf(s.roof_z, x, y, z), s.C.get('k_rail', .022))

    def _end(s, fn, bn, x, y, z, sg):
        e = 2e-3; f = lambda xx, zz: fn(zz) * sg - bend(xx, *bn)
        q = f(x, z); g = np.sqrt(1 + np.clip((f(x + e, z) - q) / e, -8, 8) ** 2 + np.clip((f(x, z + e) - q) / e, -8, 8) ** 2)
        return (y * sg - q) / g

    def low(s, x, y, z): return smax(s._sd(x, y, z), s._hf(s.deck_z, x, y, z), s.k_deck(y))

    def stern(s, x, y, z): return s._end(s.tail, s.C['tail_plan'], x, y, z, -1)

    def prow(s, x, y, z): return s._end(s.nose, s.C['nose_plan'], x, y, z, 1)

    def body(s, x, y, z, bump=False):
        C = s.C; wide = 0.
        if bump: wide = C.get('bump_wide', 0.) * np.maximum(step(C['axle_f'] + .1, C['axle_f'] + .45, y), step(C['axle_r'] - .1, C['axle_r'] - .45, y))
        lo = s._sd(x, y, z, wide)
        if not bump or not C.get('bump_top'): lo = smax(lo, s._hf(s.deck_z, x, y, z), s.k_deck(y))
        f = lo if bump else smin(lo, s.cab(x, y, z), s.k_union(y))
        k = C.get('k_ends', (.035, .03))
        f = smax(f, s._end(s.nose_b if bump else s.nose, C['nose_plan'], x, y, z, 1), k[0])
        f = smax(f, s._end(s.tail_b if bump else s.tail, C['tail_plan'], x, y, z, -1), k[1])
        return smax(f, C['floor'] - z, C.get('k_floor', .012))

    def bumper(s, x, y, z): return s.body(x, y, z, True)

    @staticmethod
    def normal(F, P, e=6e-4):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]
        n = np.stack([F(x + e, y, z) - F(x - e, y, z), F(x, y + e, z) - F(x, y - e, z), F(x, y, z + e) - F(x, y, z - e)], 1)
        n[np.abs(x) < 1e-5, 0] = 0
        return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


class Domain:
    """Развёртка: точка (a, b) задаёт луч изнутри кузова наружу. Масштаб такой, чтобы единица была около метра."""

    def __init__(s, kind, o=(0, 0, 0), R=1.): s.kind, s.o, s.R = kind, o, R

    def ray(s, q):
        a, b = q[:, 0], q[:, 1]; O = np.zeros((len(q), 3)); D = np.zeros((len(q), 3)); ox, oy, oz = s.o
        if s.kind == 'side':      # поперечные сечения: a = y, b = угол от горизонтали
            t = b / s.R; O[:] = np.stack([np.full_like(a, ox), a, np.full_like(a, oz)], 1); D[:, 0], D[:, 2] = np.cos(t), np.sin(t)
        elif s.kind == 'pitch':   # продольные сечения: a = x, b = угол от вертикали вперёд
            t = b / s.R; O[:] = np.stack([a, np.full_like(a, oy), np.full_like(a, oz)], 1); D[:, 1], D[:, 2] = np.sin(t), np.cos(t)
        elif s.kind == 'ball':    # нос и корма: a — азимут от оси, b — высота; o[3] = 1 вперёд, −1 назад
            p, t = a / s.R, b / s.R; O[:] = (0, oy, oz); c = np.cos(t); D[:] = np.stack([np.sin(p) * c, s.sg * np.cos(p) * c, np.sin(t)], 1)
        else:                     # сверху: a = x, b = y
            O[:] = np.stack([a, b, np.full_like(a, oz)], 1); D[:, 2] = 1
        return O, D

    sg = 1

    def flat(s, P):
        x, y, z = P[:, 0], P[:, 1], P[:, 2]; ox, oy, oz = s.o
        if s.kind == 'side': return np.stack([y, np.arctan2(z - oz, x - ox) * s.R], 1)
        if s.kind == 'pitch': return np.stack([x, np.arctan2(y - oy, z - oz) * s.R], 1)
        if s.kind == 'ball':
            dy = (y - oy) * s.sg
            return np.stack([np.arctan2(x, dy) * s.R, np.arctan2(z - oz, np.hypot(x, dy)) * s.R], 1)
        return np.stack([x, y], 1)


def ball(oy, oz, sg, R=1.):
    d = Domain('ball', (0, oy, oz), R); d.sg = sg
    return d


VIEWS = {  # взгляд, в котором нарисована кривая: координаты точки → луч снаружи внутрь
    'S': (lambda q: (np.stack([np.full(len(q), 2.), q[:, 0], q[:, 1]], 1), np.array([-1., 0, 0]))),
    'F': (lambda q: (np.stack([q[:, 0], np.full(len(q), 4.), q[:, 1]], 1), np.array([0, -1., 0]))),
    'R': (lambda q: (np.stack([q[:, 0], np.full(len(q), -4.), q[:, 1]], 1), np.array([0, 1., 0]))),
    'T': (lambda q: (np.stack([q[:, 0], q[:, 1], np.full(len(q), 3.)], 1), np.array([0, 0, -1.])))}


def cast(F, O, D, far, n=72):
    """Первый вход луча в тело. Возвращает точки и маску попаданий."""
    D = np.broadcast_to(D, O.shape); m = len(O); t0 = np.zeros(m); hit = np.zeros(m, bool); t1 = np.zeros(m); ts = np.linspace(0, far, n)
    prev = F(*O.T) < 0
    for i in range(1, n):
        P = O + D * ts[i]; now = F(*P.T) < 0; new = now & ~prev & ~hit
        t0[new], t1[new] = ts[i - 1], ts[i]; hit |= new; prev = now
    for _ in range(26):
        tm = (t0 + t1) / 2; ins = F(*(O + D * tm[:, None]).T) < 0; t1 = np.where(ins, tm, t1); t0 = np.where(ins, t0, tm)
    return O + D * t1[:, None], hit


def lift(F, dom, q, far=2.2):
    """Точки развёртки → точки на поверхности: луч изнутри до выхода."""
    O, D = dom.ray(np.asarray(q, float)); m = len(O); ok = F(*O.T) < 0; ts = np.linspace(0, far, 40); t0 = np.zeros(m); t1 = np.full(m, far); out = np.zeros(m, bool)
    for i in range(1, len(ts)):
        now = F(*(O + D * ts[i]).T) >= 0; new = now & ~out
        t0[new], t1[new] = ts[i - 1], ts[i]; out |= new
    for _ in range(28):
        tm = (t0 + t1) / 2; ins = F(*(O + D * tm[:, None]).T) < 0; t0 = np.where(ins, tm, t0); t1 = np.where(ins, t1, tm)
    return O + D * ((t0 + t1) / 2)[:, None], ok & out
