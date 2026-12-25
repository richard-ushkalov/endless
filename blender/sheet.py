# Листы кузова: кривые реза, триангуляция развёртки, деление на панели, зазоры с подгибом кромки.
# Soup — «суп» треугольников с нормалями, развёрткой и номерами: в нём собирается вся машина.
import bpy, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.geometry import delaunay_2d_cdt
from form import VIEWS, cast, lift, Form


# ---------------------------------------------------------------- кривые
def rounded(pts, closed=True, turn=8.):
    """Ломаная (a, b[, r]) → точки: у каждой вершины свой радиус скругления, большой радиус даёт плавную кривую.
    turn — на сколько градусов кривая может повернуть между соседними точками."""
    p = [np.array(q[:2], float) for q in pts]; r = [q[2] if len(q) > 2 else 0. for q in pts]; m = len(p); out = []
    for i in range(m):
        if not closed and i in (0, m - 1) or r[i] <= 0: out.append(p[i]); continue
        a, b = p[i - 1] - p[i], p[(i + 1) % m] - p[i]; la, lb = np.linalg.norm(a), np.linalg.norm(b)
        da, db = min(r[i], la * .5), min(r[i], lb * .5); s, e = p[i] + a / la * da, p[i] + b / lb * db
        n = max(3, int(math.ceil(180 - math.degrees(math.acos(np.clip(a @ b / la / lb, -1, 1)))) / turn) + 2)
        for t in np.linspace(0, 1, n): out.append(s * (1 - t) ** 2 + 2 * p[i] * t * (1 - t) + e * t * t)
    return np.array(out)


def dense(q, step, closed=True):
    """Вставить точки так, чтобы отрезки были не длиннее step."""
    out = []; m = len(q)
    for i in range(m if closed else m - 1):
        a, b = q[i], q[(i + 1) % m]; L = np.linalg.norm(b - a)
        if L < 1e-5: continue
        k = max(1, int(math.ceil(L / step)))
        for j in range(k): out.append(a + (b - a) * j / k)
    if not closed: out.append(q[-1])
    return np.array(out)


def inside(poly, q):
    """Какие точки q лежат внутри многоугольника."""
    x, y = q[:, 0], q[:, 1]; r = np.zeros(len(q), bool); a = poly; b = np.roll(poly, -1, 0)
    for (x0, y0), (x1, y1) in zip(a, b):
        c = (y0 > y) != (y1 > y)
        if c.any():
            with np.errstate(divide='ignore', invalid='ignore'): r ^= c & (x < (x1 - x0) * (y - y0) / (y1 - y0) + x0)
    return r


def offset(poly, d):
    """Контур внутрь на d (наружу при d < 0)."""
    a = np.roll(poly, 1, 0); b = np.roll(poly, -1, 0); area = np.sum(poly[:, 0] * b[:, 1] - b[:, 0] * poly[:, 1]); s = 1 if area > 0 else -1
    def nor(v): v = v / np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9); return np.stack([-v[:, 1], v[:, 0]], 1) * s
    n1, n2 = nor(poly - a), nor(b - poly); c = 1 + (n1 * n2).sum(1, keepdims=True)
    return poly + (n1 + n2) / np.maximum(c, .5) * d


class Cut:
    """Кривая реза: рисуется в одном взгляде (S сбоку, F спереди, R сзади, T сверху) или прямо в развёртке."""

    def __init__(s, view, pts, closed=True, dom=None, step=.045, turn=8.):
        s.view, s.closed, s.dom = view, closed, dom; s.q = rounded(pts, closed, turn) if not isinstance(pts, np.ndarray) else pts; s.d = dense(s.q, step, closed); s.P = None

    def lay(s, F, d): return lift(F, s.dom, d) if s.view == 'D' else cast(F, *VIEWS[s.view](d), 5.)

    def put(s, F, turn=9.):
        """Точки на поверхности F. Там, где поверхность гнётся, их гуще: соседние листы делят эти точки, а не ищут свои."""
        P, ok = s.lay(F, s.d)
        for _ in range(3):
            N = Form.normal(F, P); j = np.arange(len(P)); k = (j + 1) % len(P); c = np.degrees(np.arccos(np.clip((N * N[k]).sum(1), -1, 1))); L = np.linalg.norm(P - P[k], axis=1)
            bad = ok & ok[k] & (c > turn) & (L > .008) & (L < .3)
            if not s.closed: bad[-1] = False
            if not bad.any(): break
            m = (s.d[bad] + s.d[k[bad]]) / 2; q, o = s.lay(F, m); at = j[bad] + 1; s.d, P, ok = np.insert(s.d, at, m, 0), np.insert(P, at, q, 0), np.insert(ok, at, o)
        s.P, s.ok = P, ok
        return s

    def view_of(s, P):
        if s.view == 'D': return s.dom.flat(P)
        return {'S': P[:, [1, 2]], 'F': P[:, [0, 2]], 'R': P[:, [0, 2]], 'T': P[:, [0, 1]]}[s.view]

    def has(s, P):
        r = inside(s.d, s.view_of(P))
        if s.view == 'F': r &= P[:, 1] > .2
        if s.view == 'R': r &= P[:, 1] < -.2
        return r


# ---------------------------------------------------------------- триангуляция развёртки
def pieces(T, hard):
    """Связные куски треугольников, разделённые рёбрами hard (множество пар одним числом)."""
    m = len(T); E = np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1); key = E[:, 0] * 10 ** 7 + E[:, 1]; t = np.tile(np.arange(m), 3)
    o = np.argsort(key, kind='stable'); key, t = key[o], t[o]; j = np.nonzero(key[1:] == key[:-1])[0]; j = j[~np.isin(key[j], hard)]; a, b = t[j], t[j + 1]; l = np.arange(m)
    while True:
        q = np.minimum(l[a], l[b]); n = l.copy(); np.minimum.at(n, a, q); np.minimum.at(n, b, q); np.minimum.at(n, l[a], q); np.minimum.at(n, l[b], q); n = n[n]
        if (n == l).all(): return l
        l = n


def run(F, dom, box, cuts, tests, want=None, h=.08, ang=11., lmin=.014, lmax=.10, rounds=4):
    """Один проход: сетка в прямоугольнике развёртки, кривые cuts в ней — точные рёбра. Каждый кусок между кривыми
    получает имя первого теста, которому отвечает большая часть его площади; гуще сетка только в нужных (want).
    Возвращает точки, нормали, треугольники и имена."""
    a0, a1, b0, b1 = box; pts, edges = [], []
    def chain(q, closed):
        i0 = len(pts); pts.extend(map(tuple, q)); n = len(q); edges.extend((i0 + i, i0 + i + 1) for i in range(n - 1))
        if closed: edges.append((i0 + n - 1, i0))
    chain(dense(np.array([(a0, b0), (a1, b0), (a1, b1), (a0, b1)], float), h * .8), True)
    for c in cuts:
        q = dom.flat(c.P); ok = c.ok & (q[:, 0] > a0 - .3) & (q[:, 0] < a1 + .3) & (q[:, 1] > b0 - .3) & (q[:, 1] < b1 + .3); n = len(q)
        if ok.all(): chain(q, c.closed); continue
        st = [i for i in range(n) if ok[i] and not ok[i - 1]] if c.closed else [i for i in range(n) if ok[i] and (i == 0 or not ok[i - 1])]
        for i in st:                                              # куски, которые попали на поверхность
            k = i; part = []
            while ok[k % n] and len(part) < n and (c.closed or k < n): part.append(q[k % n]); k += 1
            if len(part) > 1: chain(np.array(part), False)
    con = np.array(pts); ys = np.arange(b0 + h * .5, b1, h * .866); free = np.concatenate([np.stack([x, np.full_like(x, y)], 1) for i, y in enumerate(ys) for x in [np.arange(a0 + (h * .5 if i % 2 else h * .15), a1, h)]])
    keep = np.ones(len(free), bool)
    for i in range(0, len(con), 400): keep &= (((free[:, None] - con[None, i:i + 400]) ** 2).sum(2) > (h * .42) ** 2).all(1)
    free = free[keep]; kv, kp, ko = np.zeros(0, np.int64), np.zeros((0, 3)), np.zeros(0, bool)
    for it in range(rounds + 1):
        v, e, f, _, oe, _ = delaunay_2d_cdt([Vector(p) for p in np.concatenate([con, free])], edges, [], 0, 2e-5)
        V = np.array([(p[0], p[1]) for p in v]); T = np.array(f, int); key = np.round(V[:, 0] * 1e6).astype(np.int64) * 10 ** 8 + np.round(V[:, 1] * 1e6).astype(np.int64)
        j = np.minimum(np.searchsorted(kv, key), max(len(kv) - 1, 0)); old = kv[j] == key if len(kv) else np.zeros(len(key), bool); P, ok = np.zeros((len(V), 3)), np.zeros(len(V), bool)   # уже найденные точки не считаем заново
        if old.any(): P[old], ok[old] = kp[j[old]], ko[j[old]]
        if (~old).any(): P[~old], ok[~old] = lift(F, dom, V[~old])
        o = np.argsort(key); kv, kp, ko = key[o], P[o], ok[o]; ok = ok & (V[:, 0] > a0 - 1e-4) & (V[:, 0] < a1 + 1e-4) & (V[:, 1] > b0 - 1e-4) & (V[:, 1] < b1 + 1e-4)
        T = T[ok[T].all(1)]; hard = np.array([min(q) * 10 ** 7 + max(q) for q, o in zip(e, oe) if o], np.int64); comp = pieces(T, hard)
        C = P[T].mean(1); A = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1) + 1e-12; ids, inv = np.unique(comp, return_inverse=True); tot = np.bincount(inv, A); name = np.full(len(ids), None, object)
        for n, t in reversed(tests): name[np.bincount(inv, A * np.broadcast_to(t(C), len(C))) > .5 * tot] = n
        L = name[inv]; N = Form.normal(F, P)
        if want: k = np.isin(L.astype(str), list(want)); T, L = T[k], L[k]
        if it == rounds: break
        E = np.unique(np.sort(np.concatenate([T[:, [0, 1]], T[:, [1, 2]], T[:, [2, 0]]]), 1), axis=0); ln = np.linalg.norm(P[E[:, 0]] - P[E[:, 1]], axis=1); c = np.clip((N[E[:, 0]] * N[E[:, 1]]).sum(1), -1, 1)
        bad = ((ln > lmax) | (np.degrees(np.arccos(c)) > ang) & (ln > lmin * 2)) & ~np.isin(E[:, 0] * 10 ** 7 + E[:, 1], hard)      # линии реза не дробим: они общие у соседей
        if not bad.any(): break
        free = np.concatenate([free, (V[E[bad, 0]] + V[E[bad, 1]]) / 2])
    g = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]); flip = (g * N[T].mean(1)).sum(1) < 0; T[flip] = T[flip][:, ::-1]   # обход против часовой, если смотреть снаружи
    return P, N, T, L


# ---------------------------------------------------------------- суп
class Soup:
    KEYS = ('P', 'N', 'UV', 'T', 'mat', 'part', 'hid')

    def __init__(s): s.P = np.zeros((0, 3)); s.N = np.zeros((0, 3)); s.UV = np.zeros((0, 2)); s.T = np.zeros((0, 3), int); s.mat = np.zeros(0, int); s.part = np.zeros(0, int); s.hid = np.zeros(0, int)

    def add(s, P, N, T, mat, part, hid=0, UV=None):
        T = np.asarray(T, int).reshape(-1, 3); n = len(s.P); m = len(T); full = lambda v: np.full(m, v) if np.isscalar(v) else np.asarray(v, int)
        s.P = np.concatenate([s.P, P]); s.N = np.concatenate([s.N, N]); s.UV = np.concatenate([s.UV, np.zeros((len(P), 2)) if UV is None else UV]); s.T = np.concatenate([s.T, T + n])
        s.mat, s.part, s.hid = np.concatenate([s.mat, full(mat)]), np.concatenate([s.part, full(part)]), np.concatenate([s.hid, full(hid)])
        return s

    def join(s, o): return s.add(o.P, o.N, o.T, o.mat, o.part, o.hid, o.UV)

    def mirror(s, parts=None):
        """Вторая половина: x → −x, правые номера деталей меняются на левые."""
        k = np.array([-1., 1, 1]); q = np.array([(parts or {}).get(p, p) for p in s.part], int); return Soup().add(s.P * k, s.N * k, s.T[:, ::-1], s.mat, q, s.hid, s.UV.copy())

    def move(s, M):
        R = np.array(M.to_3x3()); s.P = s.P @ R.T + np.array(M.translation); s.N = s.N @ R.T; return s

    def set(s, mat=None, part=None, hid=None):
        if mat is not None: s.mat[:] = mat
        if part is not None: s.part[:] = part
        if hid is not None: s.hid[:] = hid
        return s


def soup(o, sharp=34):
    """Объект Blender → суп: угловые нормали с делением по острым рёбрам."""
    me = o.data; me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(sharp)); me.update(); me.calc_loop_triangles()
    nt, nl = len(me.loop_triangles), len(me.loops); tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl); tp = np.empty(nt, np.int32); me.loop_triangles.foreach_get('polygon_index', tp)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv); co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ln = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', ln); ln = ln.reshape(-1, 3); uv = np.zeros(nl * 2, np.float32)
    if me.uv_layers.get('uv'): me.uv_layers['uv'].data.foreach_get('uv', uv)
    def ids(n):
        a = np.zeros(len(me.polygons), np.int32)
        if me.attributes.get(n): me.attributes[n].data.foreach_get('value', a)
        return a[tp]
    M = np.array(o.matrix_world); P = co[lv] @ M[:3, :3].T + M[:3, 3]; N = ln @ M[:3, :3].T
    return Soup().add(P.astype(float), N.astype(float), tl.reshape(-1, 3), ids('mat'), ids('part'), ids('hid'), uv.reshape(-1, 2).astype(float))


def weld(P, N, T, tol=2e-4):
    """Склеить совпавшие точки одной панели (стыки проходов)."""
    _, f, inv = np.unique(np.round(P / tol).astype(np.int64), axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1); T = inv[T]
    T = T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]
    return P[f], N[f], T


# ---------------------------------------------------------------- панель
class Hem:
    """Кромка: gap — отступ от линии реза, roll — радиус подгиба, deep — глубина торца, mat — чем он покрыт (None — как панель)."""

    def __init__(s, gap=.0022, roll=.0016, deep=.013, mat=None, hid=0, tuck=0., rings=()): s.gap, s.roll, s.deep, s.mat, s.hid, s.tuck, s.rings = gap, roll, deep, mat, hid, tuck, rings


def panel(S, P, N, T, mat, part, hem, push=0., back=None, UV=None, plane=True, seams=()):
    """Панель в суп S. hem(p_середины, нормаль внутрь) → Hem или None для каждого краевого ребра.
    push — сдвиг по нормали, back = (толщина, материал) — изнанка, seams — стыки проходов y = const: там кромки нет.
    Возвращает краевые рёбра."""
    P = P + N * push; m = len(P); E = {}
    for t in T:
        for k in range(3): E[(int(t[k]), int(t[(k + 1) % 3]))] = 1
    rim = [(a, b) for (a, b) in E if (b, a) not in E]
    if plane: rim = [(a, b) for a, b in rim if not (P[a, 0] < 1e-4 and P[b, 0] < 1e-4)]
    for y in seams: rim = [(a, b) for a, b in rim if not (abs(P[a, 1] - y) < .0024 and abs(P[b, 1] - y) < .0024)]
    if not rim:
        S.add(P, N, T, mat, part, 0, UV); return rim
    st = {}; inn = {}
    for a, b in rim:
        t = P[b] - P[a]; t /= max(np.linalg.norm(t), 1e-9); n = N[a] + N[b]; n /= np.linalg.norm(n); i = np.cross(n, t); i /= max(np.linalg.norm(i), 1e-9); st[(a, b)] = hem((P[a] + P[b]) / 2, i) if callable(hem) else hem; inn.setdefault(a, []).append((i, st[(a, b)])); inn.setdefault(b, []).append((i, st[(a, b)]))
    dirs, flat = {}, {}
    for v, l in inn.items():
        l = [q for q in l if q[1]] or l; i = sum(q[0] for q in l); c = np.linalg.norm(i) / len(l); i = i / max(np.linalg.norm(i), 1e-9) / max(c, .55)
        if plane and P[v, 0] < 1e-4: i[0] = 0
        g = max((q[1].gap for q in l if q[1]), default=0); r = max((q[1].roll for q in l if q[1]), default=0); dirs[v] = (i, g, r); flat[v] = c > .9 and len({id(q[1]) for q in l}) == 1
    Q = P.copy()
    for v, (i, g, r) in dirs.items(): Q[v] = P[v] + i * (g + r)
    S.add(Q, N, T, mat, part, 0, UV)
    for a, b in rim:                                              # подгиб и торец
        h = st[(a, b)]
        if not h: continue
        rows = []; mm = mat if h.mat is None else h.mat
        for v in (a, b):
            i, g, r = dirs[v]; u = i / np.linalg.norm(i); n = N[v]; q = [(Q[v], n)]
            if r > 0: q.append((P[v] + i * (g + r * .3) - n * r * .3, n * .72 - u * .69))
            q.append((P[v] + i * g - n * r, -u * .97 + n * .24)); q.append((P[v] + i * (g + h.tuck * flat[v]) - n * h.deep, -u))
            for dg, dd in h.rings: q.append((P[v] + i * (g + dg * flat[v]) - n * dd, -u))
            rows.append(q)
        k = len(rows[0]); V = np.array([q[0] for q in rows[0]] + [q[0] for q in rows[1]]); W = np.array([q[1] for q in rows[0]] + [q[1] for q in rows[1]]); W /= np.maximum(np.linalg.norm(W, axis=1, keepdims=True), 1e-9); t, mt, hd = [], [], []
        for j in range(k - 1):
            t += [(k + j, j, k + j + 1), (j, j + 1, k + j + 1)]; deep = j >= k - 1 - max(1, len(h.rings)); mt += [mm if deep else mat] * 2; hd += [h.hid if deep else 0] * 2
        S.add(V, W, t, mt, part, hd)
    if back:
        d, bm = back; S.add(Q - N * d, -N, T[:, ::-1], bm, part, 1)
    return rim


def ribbon(S, pts, nrm, w, h, mat, part, closed=True, side=0., lift_=0.):
    """Накладка вдоль кривой: полоса шириной w и высотой h (хром, уплотнитель, молдинг)."""
    P = np.asarray(pts, float); N = np.asarray(nrm, float); n = len(P); T0 = np.roll(P, -1, 0) - np.roll(P, 1, 0)
    if not closed: T0[0], T0[-1] = P[1] - P[0], P[-1] - P[-2]
    T0 /= np.maximum(np.linalg.norm(T0, axis=1, keepdims=True), 1e-9); B = np.cross(N, T0); B /= np.maximum(np.linalg.norm(B, axis=1, keepdims=True), 1e-9)
    prof = [(-.5, 0., -.95, .3), (-.36, .82, -.6, .8), (0, 1., 0, 1), (.36, .82, .6, .8), (.5, 0., .95, .3)]; k = len(prof)
    V = np.concatenate([P + B * (side + a * w) + N * (lift_ + b * h) for a, b, _, _ in prof]); W = np.concatenate([B * c + N * d for _, _, c, d in prof]); W /= np.linalg.norm(W, axis=1, keepdims=True); t = []
    for j in range(k - 1):
        for i in range(n if closed else n - 1): a, b = j * n + i, j * n + (i + 1) % n; t += [(a, b, a + n), (b, b + n, a + n)]
    t = np.array(t); g = np.cross(V[t[:, 1]] - V[t[:, 0]], V[t[:, 2]] - V[t[:, 0]]); f = (g * W[t].mean(1)).sum(1) < 0; t[f] = t[f][:, ::-1]
    return S.add(V, W, t, mat, part)
