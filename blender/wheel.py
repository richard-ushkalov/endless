# Тела вращения и колесо: шина с канавками, диск со спицами, тормозной диск, суппорт. Ось колеса — вдоль x, наружу +x.
import math
import numpy as np
import cargen as G
from sheet import Soup

ALONG_X = np.array([[0, 0, 1.], [1, 0, 0], [0, 1, 0]])            # местная ось z ложится на x
ALONG_Y = np.array([[1., 0, 0], [0, 0, 1], [0, 1, 0]])            # на y


def lathe(S, prof, mat, part, seg=32, R=ALONG_X, at=(0, 0, 0), sharp=35, hid=0, uv=None, arc=None, squash=(1., 1.)):
    """Профиль (r, h) вокруг оси h. Снаружи идём по h вверх, сверху — к оси: тогда нормали смотрят наружу.
    uv — функция (r, h) → (u, v), arc — (от, до) в градусах вместо полного круга."""
    p = np.array(prof, float); d = np.diff(p, axis=0); n = np.stack([d[:, 1], -d[:, 0]], 1); n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9); m = len(d); c = math.cos(math.radians(sharp)); q = []
    for j in range(m):
        a = n[j - 1] + n[j] if j and n[j - 1] @ n[j] > c else n[j]; b = n[j] + n[j + 1] if j < m - 1 and n[j] @ n[j + 1] > c else n[j]
        q += [(p[j], a / np.linalg.norm(a)), (p[j + 1], b / np.linalg.norm(b))]
    full = arc is None; t = np.linspace(0, 2 * math.pi, seg, endpoint=False) if full else np.radians(np.linspace(*arc, seg)); k = len(q); co, si = np.cos(t), np.sin(t)
    V = np.array([[(v[0] * a * squash[0], v[0] * b * squash[1], v[1]) for v, _ in q] for a, b in zip(co, si)]); W = np.array([[(w[0] * a / squash[0], w[0] * b / squash[1], w[1]) for _, w in q] for a, b in zip(co, si)])
    T = []
    for i in range(seg if full else seg - 1):
        i1 = (i + 1) % seg
        for j in range(0, k, 2):
            a, b, e, f = i * k + j, i1 * k + j, i1 * k + j + 1, i * k + j + 1
            if q[j][0][0] > 1e-5: T.append((a, b, e))
            if q[j + 1][0][0] > 1e-5: T.append((a, e, f))
    P = V.reshape(-1, 3) @ R.T + np.array(at); N = W.reshape(-1, 3); N = N / np.linalg.norm(N, axis=1, keepdims=True) @ R.T; T = np.array(T)
    if np.linalg.det(R) < 0: T = T[:, ::-1]
    U = None if uv is None else np.tile(np.array([uv(*v) for v, _ in q]), (len(t), 1))
    return S.add(P, N, T, mat, part, hid, U)


def grid(S, V, mat, part, closed=False, hid=0, flip=False, uv=None):
    """Сетка точек V[строка, столбец] с нормалями по касательным. closed — столбцы замкнуты в кольцо."""
    a, b = V.shape[:2]; du = np.gradient(V, axis=0); dv = np.roll(V, -1, 1) - np.roll(V, 1, 1) if closed else np.gradient(V, axis=1); N = np.cross(du, dv); l = np.linalg.norm(N, axis=2, keepdims=True); N = N / np.maximum(l, 1e-9)
    for i in range(a):                                            # схлопнутые концы берут нормаль соседа
        if (l[i] < 1e-9).any(): N[i] = N[max(0, min(a - 1, i + (1 if i < a / 2 else -1)))]
    T = []
    for i in range(a - 1):
        for j in range(b if closed else b - 1): j1 = (j + 1) % b; p, q, r, s = i * b + j, (i + 1) * b + j, (i + 1) * b + j1, i * b + j1; T += [(p, q, r), (p, r, s)]
    T = np.array(T)
    if flip: N, T = -N, T[:, ::-1]
    P = V.reshape(-1, 3); keep = np.linalg.norm(np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]]), axis=1) > 1e-10
    return S.add(P, N.reshape(-1, 3), T[keep], mat, part, hid, uv)


def spoke(S, ang, r0, r1, w, h, shift, part, mat=G.RIM, n=7, twist=0.):
    """Спица: лоток из n сечений от ступицы к ободу. w, h, shift — функции доли пути 0…1: ширина, высота лица, увод вбок."""
    rows = []
    for t in np.linspace(0, 1, n):
        r = r0 + (r1 - r0) * t; hw = w(t) / 2; top = h(t); u0 = shift(t); a = ang + twist * t; c, s = math.cos(a), math.sin(a); th = .030 - .010 * t
        sec = [(-hw * .80, top - th), (-hw, top - .009), (-hw * .86, top - .0015), (-hw * .5, top), (hw * .5, top), (hw * .86, top - .0015), (hw, top - .009), (hw * .80, top - th)]
        rows.append([(z, r * c - (u + u0) * s, r * s + (u + u0) * c) for u, z in sec])
    V = np.array(rows)
    for j in range(V.shape[1] - 1): grid(S, V[:, j:j + 2], mat, part)   # грани плоские: блик на фаске отдельный


def wheel(C, part, full=True, lean=False):
    """Колесо целиком. lean — для машин потока, full=False — для дальних моделей."""
    S = Soup(); R, w = C['wheel_r'], C['wheel_w']; rr = C.get('rim_r', R * .70); side = R - rr; style = C.get('rim', 'twin'); seg = (40 if lean else 56) if full else 20
    half = [(rr - .003, -.41 * w), (rr + .006, -.465 * w), (rr + .016, -.474 * w), (rr + .32 * side, -.503 * w), (rr + .58 * side, -.508 * w), (rr + .82 * side, -.484 * w), (R - .010, -.452 * w), (R - .003, -.418 * w), (R, -.37 * w)]
    tread = []
    if full:
        for g in (-.17, .17) if lean else (-.25, -.085, .085, .25): x = g * w; tread += [(R, x - .0045), (R - .0065, x - .0035), (R - .0065, x + .0035), (R, x + .0045)]
    else: half = half[::2]
    lathe(S, half + tread + [(r, -x) for r, x in reversed(half)], G.TIRE, part, seg, sharp=30)
    lip = .41 * w; b = -.38 * w; rim = C.get('rim_mat', G.RIM)
    # обод: закраина, полка и бочка до внутреннего края
    lathe(S, [(rr - .004, lip - .004), (rr + .0035, lip + .004), (rr + .002, lip + .009), (rr - .006, lip + .009), (rr - .012, lip + .002), (rr - .015, lip - .020), (rr - .026, lip - .040), (rr - .030, b), (rr - .004, b)][: 8 if full else 6], rim, part, seg, sharp=30)
    face = lip - C.get('dish', .030); hub = face - .012; ro = rr - .012
    if not full:
        lathe(S, [(ro, face - .012), (.05, hub), (.0001, hub)], rim, part, seg, sharp=80); return S
    dish = lambda t: hub + (lip - .004 - hub) * t ** C.get('bow', 1.6) - .006 * math.sin(math.pi * t)
    k = 2 * math.pi
    if style == 'twin':                                           # пять пар параллельных спиц
        for i in range(5):
            for s in (-1, 1): spoke(S, k * i / 5 + .3, .045, ro, lambda t: .030 - .008 * math.sin(math.pi * min(1, t * 1.1)) + .010 * max(0, t - .85) / .15, dish, lambda t, s=s: s * (.021 + .013 * t), part)
    elif style == 'star':                                         # пять широких спиц
        m = C.get('spokes', 5); q = 5 / m
        for i in range(m): spoke(S, k * i / m + .3, .045, ro, lambda t: q * (.066 - .026 * math.sin(math.pi * t * .8) + .024 * max(0, t - .8) / .2), dish, lambda t: 0, part)
    elif style == 'ten':
        m = C.get('spokes', 10)
        for i in range(m): spoke(S, k * i / m, .050, ro, lambda t: .26 / m - .006 * math.sin(math.pi * t) + .010 * max(0, t - .85) / .15, dish, lambda t: 0, part)
    elif style == 'mesh':                                         # семь раздвоенных
        for i in range(7):
            for s in (-1, 1): spoke(S, k * i / 7, .050, ro, lambda t: .022, dish, lambda t, s=s: s * (.004 + .026 * t ** 1.4), part)
    elif style == 'steel':                                        # штампованный диск с окнами
        lathe(S, [(ro, face - .030), (ro - .020, face - .034), (ro - .045, face - .018), (.095, face - .010), (.080, face - .022), (.0001, face - .022)], rim, part, 40, sharp=50)
        for i in range(12):
            a = k * i / 12; r = ro - .040
            lathe(S, [(.0001, .0008), (.013, .0008)][::-1], G.UNDER, part, 12, at=(face - .0205, r * math.cos(a), r * math.sin(a)))
    elif style == 'cap':                                          # пластиковый колпак
        lathe(S, [(ro + .004, face - .004), (ro - .006, face + .004), (.080, face + .012), (.060, face + .012), (.0001, face + .006)], rim, part, 40, sharp=50)
        for i in range(9): spoke(S, k * i / 9, .070, ro - .010, lambda t: .030 + .012 * t, lambda t: face + .016 - .006 * t, lambda t: 0, part)
        for i in range(9):
            a = k * (i + .5) / 9; r = ro - .036; lathe(S, [(.013, .0010), (.0001, .0010)], G.UNDER, part, 10, at=(face + .0062, r * math.cos(a), r * math.sin(a)))
    if C.get('hub_cap'): lathe(S, [(.052, face - .024), (.050, face - .004), (.040, face + .006), (.020, face + .010), (.0001, face + .011)], G.CHROME, part, 28, sharp=40)
    if style not in ('steel', 'cap'):
        lathe(S, [(.066, hub - .040), (.067, hub - .004), (.062, hub + .001), (.036, hub + .002), (.034, hub - .006), (.0305, hub - .006), (.0300, hub + .004), (.020, hub + .0065), (.0001, hub + .0072)], rim, part, 36, sharp=40)
        for i in range(5):
            a = k * (i + .5) / 5 + .3; c = (0, .049 * math.cos(a), .049 * math.sin(a)); lathe(S, [(.0092, hub + .0012), (.0088, hub - .010), (.0001, hub - .010)], G.UNDER, part, 10, at=c); lathe(S, [(.0066, hub - .012), (.0066, hub - .002), (.0055, hub - .0005), (.0001, hub - .0005)], G.CHROME, part, 6, at=c)
    dr = min(rr - .045, C.get('disc_r', .165)); x = -.10 * w                                                                    # тормозной диск
    lathe(S, [(dr - .001, x - .014), (dr, x - .012), (dr, x + .012), (dr - .001, x + .013), (.098, x + .013), (.094, x + .016), (.084, x + .030), (.0001, x + .030)], G.DISC, part, 44, sharp=40); lathe(S, [(.0001, x - .030), (rr - .034, x - .030)], G.UNDER, part, 24)
    return S


def caliper(C, part, front=True):
    """Суппорт: поворачивает с колесом, но не вращается. Спереди стоит сзади оси, сзади — спереди."""
    S = Soup(); rr = C.get('rim_r', C['wheel_r'] * .70); dr = min(rr - .045, C.get('disc_r', .165)); x = -.10 * C['wheel_w']; a = 180 if front else 0; h = 34 if front else 28; r0, r1 = dr - .058, dr + .014
    lathe(S, [(r0, x + .012), (r0 + .004, x + .032), (r0 + .016, x + .040), (r1 - .014, x + .040), (r1, x + .030), (r1 + .002, x - .030), (r0, x - .034)], G.RETRO if C.get('red_calipers') else G.RIM, part, 12, arc=(a - h, a + h), sharp=25)
    return S
