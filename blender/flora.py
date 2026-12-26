# Деревья, кусты, трава и рожь. Каждое растение выращивается как настоящая модель и снимается один раз спереди:
# в игру едут картинки — цвет и нормали с покрытием. По нормалям фары лепят из плоской карточки объём.
# Запуск: Blender -b -P blender/flora.py            — весь атлас в assets/img
#         Blender -b -P blender/flora.py -- fir pine — только эти клетки, в папку OUT (или во временную)
import bpy
import json
import math
import os
import sys
import tempfile
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
TAU = math.tau


class Plant:
    """Треугольники с цветом и нормалью, которую увидит свет"""

    def __init__(self, seed):
        self.r = np.random.default_rng(seed)
        self.v, self.c, self.n = [], [], []

    def tris(self, p, color, normal):
        """p — (N, 3, 3); цвет и нормаль — по одному на треугольник"""
        k = len(p)
        self.v.append(np.asarray(p, float))
        self.c.append(np.broadcast_to(np.asarray(color, float), (k, 3)).copy())
        self.n.append(np.broadcast_to(np.asarray(normal, float), (k, 3)).copy())

    def tube(self, pts, rad, color, sides=7, jitter=0.12):
        """Ствол или ветка по точкам"""
        pts, rad = np.asarray(pts, float), np.asarray(rad, float)
        d = np.gradient(pts, axis=0)
        d /= np.linalg.norm(d, axis=1, keepdims=True) + 1e-9
        ref = np.where(np.abs(d[:, 2:3]) > 0.9, [[1.0, 0, 0]], [[0, 0, 1.0]])
        a = np.cross(d, ref)
        a /= np.linalg.norm(a, axis=1, keepdims=True) + 1e-9
        b = np.cross(d, a)
        t = np.linspace(0, TAU, sides + 1)[:-1]
        ring = a[:, None] * np.cos(t)[None, :, None] + b[:, None] * np.sin(t)[None, :, None]
        P = pts[:, None] + ring * rad[:, None, None]
        i, j = np.meshgrid(np.arange(len(pts) - 1), np.arange(sides), indexing='ij')
        i, j = i.ravel(), j.ravel()
        k = (j + 1) % sides
        q0, q1, q2, q3 = P[i, j], P[i, k], P[i + 1, k], P[i + 1, j]
        m = (ring[i, j] + ring[i, k]) / 2
        col = color(pts[i], m) if callable(color) else np.broadcast_to(color, (len(i), 3))
        col = col * (1 + jitter * (self.r.random((len(i), 1)) - 0.5) * 2)
        self.tris(np.stack([q0, q1, q2], 1), col, m)
        self.tris(np.stack([q0, q2, q3], 1), col, m)

    def blades(self, at, way, width, color, normal, bend=None):
        """Листья и хвоинки: из точки at вдоль way, шириной width, концы острые"""
        at, way = np.asarray(at, float), np.asarray(way, float)
        k = len(at)
        side = np.cross(way, self.r.normal(size=(k, 3)))
        side /= np.linalg.norm(side, axis=1, keepdims=True) + 1e-9
        w = np.broadcast_to(np.asarray(width, float), (k,))[:, None] / 2
        mid = at + way * 0.45 + (0 if bend is None else bend)
        tip = at + way
        self.tris(np.stack([at, mid + side * w, mid - side * w], 1), color, normal)
        self.tris(np.stack([tip, mid - side * w, mid + side * w], 1), color, normal)

    def stack(self):
        return np.concatenate(self.v), np.concatenate(self.c), np.concatenate(self.n)


def unit(a):
    return a / (np.linalg.norm(a, axis=-1, keepdims=True) + 1e-9)


def lerp(a, b, t):
    return a + (b - a) * t


def tone(r, k, a, b, spread=0.25):
    """k оттенков между a и b"""
    t = r.random((k, 1))
    return lerp(np.array(a), np.array(b), t) * (1 + spread * (r.random((k, 1)) - 0.5) * 2)


# ---------- хвойные


def fir(seed, H=14.0, wide=2.7, droop=0.5):
    p = Plant(seed)
    r = p.r
    z = np.linspace(0, H, 24)
    sway = 0.05 * np.sin(z * 0.9 + seed)
    bark = lambda q, m: np.array([[0.062, 0.043, 0.030]]) * (0.6 + 0.8 * r.random((len(q), 1)))
    p.tube(np.stack([sway, 0 * z, z], 1), 0.15 * (1 - z / H) ** 1.1 + 0.010, bark, 9)
    h = 0.7
    while h < H - 0.25:
        f = h / H
        for q in range(int(r.integers(8, 12))):
            az = r.random() * TAU
            L = wide * (1 - f) ** 0.82 * r.uniform(0.72, 1.12) + 0.10
            if h < 2.2 and r.random() < 0.45:
                continue
            n = 14
            t = np.linspace(0, 1, n)
            a = lerp(-droop, 0.55, f**1.3) + r.uniform(-0.08, 0.08)
            out = np.array([math.cos(az), math.sin(az), 0.0])
            side = np.array([-math.sin(az), math.cos(az), 0.0])
            curl = r.uniform(-0.12, 0.12)
            line = (
                np.array([0.0, 0, h + r.uniform(-0.09, 0.09)])
                + out * (L * t)[:, None]
                + side * (curl * L * t**2)[:, None]
                + np.array([0, 0, 1.0]) * (L * (a * t + 0.42 * t**2.2))[:, None]
            )
            p.tube(line, 0.022 * (1 - t) * L / 2 + 0.004, [0.050, 0.034, 0.024], 4)
            # веточки в обе стороны, у ели они свисают
            m = max(8, int(L / 0.034))
            u = r.uniform(0.10, 1.0, m)
            base = np.stack([np.interp(u, t, line[:, k]) for k in range(3)], 1)
            sgn = np.where(r.random(m) < 0.5, -1.0, 1.0)[:, None]
            l = (0.44 * L * (1 - u) ** 0.65 + 0.11) * r.uniform(0.55, 1.1, m)
            l = np.minimum(l, 0.62)
            way = unit(out * 0.75 + side * sgn * r.uniform(0.5, 1.0, (m, 1)) + np.array([0, 0, -1.0]) * r.uniform(0.15, 0.75, (m, 1)))
            k = 17
            e = np.repeat(np.arange(m), k)
            g = np.tile(np.linspace(0.02, 1, k), m)
            at = base[e] + way[e] * (l[e] * g)[:, None] + np.array([0, 0, -1.0]) * (0.18 * l[e] * g**2)[:, None]
            need = unit(way[e] * 0.9 + r.normal(size=(m * k, 3)) * 0.55) * r.uniform(0.055, 0.105, (m * k, 1))
            col = tone(r, m * k, [0.016, 0.034, 0.017], [0.036, 0.064, 0.026], 0.3)
            fresh = ((g > 0.8) * (u[e] > 0.7))[:, None]
            col = np.where(fresh, col * [1.6, 1.45, 1.1], col)
            dead = (u[e] < 0.28)[:, None] & (r.random((m * k, 1)) < 0.5)
            col = np.where(dead, [0.040, 0.027, 0.017], col)
            nrm = unit(out * 0.75 + np.array([0, 0, 0.42]) + r.normal(size=(m * k, 3)) * 0.38)
            p.blades(at, need, 0.021, col, nrm)
        h += lerp(0.25, 0.13, f) * r.uniform(0.8, 1.2)
    return p


def pine(seed, H=14.2):
    p = Plant(seed)
    r = p.r
    z = np.linspace(0, H * 0.97, 26)
    x = 0.22 * np.sin(z * 0.33 + seed) * (z / H)
    y = 0.15 * np.sin(z * 0.41 + 2)
    rad = 0.19 * (1 - z / H) ** 0.6 + 0.02

    def bark(q, m):
        f = np.clip((q[:, 2:3] / H - 0.32) / 0.25, 0, 1)
        return lerp(np.array([0.070, 0.052, 0.040]), np.array([0.230, 0.098, 0.040]), f) * (0.6 + 0.8 * r.random((len(q), 1)))

    p.tube(np.stack([x, y, z], 1), rad, bark, 10)
    for q in range(40):
        f = r.uniform(0.50, 0.985)
        h = f * H
        az = r.random() * TAU
        L = 2.7 * math.sin(math.pi * min(1, (f - 0.42) / 0.62)) ** 0.7 * r.uniform(0.6, 1.1) + 0.3
        t = np.linspace(0, 1, 10)
        out = np.array([math.cos(az), math.sin(az), 0])
        line = (
            np.array([np.interp(h, z, x), np.interp(h, z, y), h])
            + out * (L * t)[:, None]
            + r.normal(size=3) * 0.12 * (t**2)[:, None]
            + np.array([0, 0, 1.0]) * (L * (0.12 * t + 0.42 * t**2))[:, None]
        )
        p.tube(line, 0.035 * (1 - t) + 0.008, [0.150, 0.070, 0.034], 5)
        for w in range(int(9 + 11 * L)):
            u = r.uniform(0.32, 1)
            c = np.array([np.interp(u, t, line[:, k]) for k in range(3)])
            d = unit(out * r.uniform(0.1, 0.9) + r.normal(size=3) * 0.8 + np.array([0, 0, 0.35]))
            l = r.uniform(0.18, 0.55)
            p.tube(np.stack([c, c + d * l]), [0.010, 0.005], [0.090, 0.050, 0.030], 3)
            k = 120
            g = r.uniform(0.35, 1.0, k)
            at = c + d * (l * g)[:, None]
            way = unit(d * 0.75 + r.normal(size=(k, 3)) * 0.8) * r.uniform(0.09, 0.15, (k, 1))
            crown = unit(np.array([c[0], c[1], (h - 0.74 * H) * 0.9]) + 1e-6)
            nrm = unit(crown * 0.8 + unit(way) * 0.55 + np.array([0, 0, 0.25]))
            p.blades(at, way, 0.011, tone(r, k, [0.026, 0.048, 0.024], [0.055, 0.085, 0.036]), nrm)
    # сухие сучья под кроной
    for q in range(12):
        h = r.uniform(0.2, 0.52) * H
        az = r.random() * TAU
        l = r.uniform(0.25, 1.0)
        a = np.array([np.interp(h, z, x), np.interp(h, z, y), h])
        p.tube(np.stack([a, a + np.array([math.cos(az) * l, math.sin(az) * l, r.uniform(-0.2, 0.1)])]), [0.018, 0.006], [0.060, 0.050, 0.042], 4)
    return p


# ---------- лиственные: ветви тянутся к точкам в объёме кроны


def grow(r, cloud, trunk, step=0.28, reach=2.4, kill=0.55, turns=140):
    """Скелет дерева. Возвращает точки и номер родителя каждой"""
    pts = [np.array(q, float) for q in trunk]
    par = [i - 1 for i in range(len(trunk))]
    left = cloud.copy()
    for _ in range(turns):
        if not len(left):
            break
        P = np.array(pts)
        d = np.linalg.norm(left[:, None] - P[None], axis=2)
        near = d.argmin(1)
        dist = d[np.arange(len(left)), near]
        ok = dist < reach
        if not ok.any():
            break
        new = {}
        for i, a in zip(near[ok], left[ok]):
            new.setdefault(i, []).append(unit(a - P[i]))
        for i, w in new.items():
            v = unit(np.mean(w, 0) + r.normal(size=3) * 0.12 + np.array([0, 0, 0.03]))
            pts.append(P[i] + v * step)
            par.append(int(i))
        Q = np.array(pts[-len(new):])
        left = left[np.linalg.norm(left[:, None] - Q[None], axis=2).min(1) > kill]
    return np.array(pts), np.array(par)


def limbs(p, pts, par, tip, power, bark):
    """Толщина по закону труб: сечение ветки равно сумме сечений того, что из неё растёт"""
    n = len(pts)
    area = np.full(n, tip**power)
    kids = np.zeros(n, int)
    for i in range(n - 1, 0, -1):
        if kids[i]:
            area[i] -= tip**power
        area[par[i]] += area[i]
        kids[par[i]] += 1
    rad = area ** (1 / power)
    for i in range(1, n):
        a, b = pts[par[i]], pts[i]
        big = rad[i] > 0.03
        p.tube(np.stack([a, b]), [min(rad[par[i]], rad[i] * 1.25), rad[i]], bark, 8 if big else 4)
    return kids, rad


def leafy(seed, H, crown, spread, hues, size, leaves, clear=0.28, lobes=0, bark=(0.070, 0.055, 0.044), points=900, tip=0.0085):
    p = Plant(seed)
    r = p.r
    # облако точек роста: приплюснутый сверху шар из нескольких комьев
    c = np.array([0, 0, H * (clear + 1) / 2])
    q = r.normal(size=(points, 3))
    q = unit(q) * (r.random((points, 1)) ** 0.42)
    lump = 1 + 0.20 * np.sin(q[:, :1] * 5 + seed) * np.cos(q[:, 1:2] * 4 + 1) + 0.12 * np.sin(q[:, 2:3] * 7 + seed * 2)
    cloud = c + q * lump * np.array([crown, crown, H * (1 - clear) / 2])
    trunk = [np.array([0.05 * math.sin(k * 0.7 + seed), 0.04 * math.cos(k * 0.6), k * 0.28]) for k in range(int(H * clear / 0.28) + 2)]
    pts, par = grow(r, cloud, trunk)
    kids, rad = limbs(p, pts, par, tip, 2.2, bark)
    # мелкие веточки: без них голое дерево похоже на проволоку
    thin = np.where(rad < 0.05)[0]
    for i in r.choice(thin, 2600 if not leaves else 900):
        d = unit(r.normal(size=3) + unit(pts[i] - c) * 0.9 + [0, 0, 0.25])
        l = r.uniform(0.15, 0.55)
        bend_ = r.normal(size=3) * 0.12
        p.tube(np.stack([pts[i], pts[i] + d * l * 0.5 + bend_ * l, pts[i] + d * l]), [0.006, 0.004, 0.002], bark, 3)
    if leaves:
        ends = np.where(rad < 0.024)[0]
        e = r.choice(ends, leaves)
        off = r.normal(size=(leaves, 3)) * spread
        at = pts[e] + off
        out = unit(at - c)
        way = unit(r.normal(size=(leaves, 3)) + out * 0.5 + np.array([0, 0, -0.55])) * (size * r.uniform(0.7, 1.25, (leaves, 1)))
        # соседние ветки желтеют и краснеют вместе
        patch = 0.5 + 0.5 * np.sin(at[:, :1] * 1.7 + seed) * np.sin(at[:, 2:3] * 1.9 + 1) * np.cos(at[:, 1:2] * 1.3)
        a, b, d = (np.array(h) for h in hues)
        col = lerp(a, b, patch) * (0.75 + 0.5 * r.random((leaves, 1)))
        col = np.where(r.random((leaves, 1)) < 0.12, d * (0.7 + 0.6 * r.random((leaves, 1))), col)
        nrm = unit(out * 0.9 + unit(way) * 0.35 + r.normal(size=(leaves, 3)) * 0.30)
        if lobes:
            face = unit(np.cross(way, r.normal(size=(leaves, 3))))
            for k in range(lobes):
                a = (k - (lobes - 1) / 2) * 0.72
                w = way * math.cos(a) + np.cross(face, way) * math.sin(a)
                p.blades(at, w * (1 - 0.12 * abs(k - (lobes - 1) / 2)), size * 0.34, col, nrm)
        else:
            p.blades(at, way, size * 0.62, col, nrm)
    return p


def birch(seed, H=13.5):
    def bark(q, m):
        return np.array([[0.46, 0.44, 0.40]])

    p = Plant(seed)
    r = p.r
    z = np.linspace(0, H, 46)
    x = 0.20 * np.sin(z * 0.30 + seed)
    y = 0.12 * np.sin(z * 0.37)

    def skin(q, m):
        k = len(q)
        white = np.array([0.48, 0.46, 0.42]) * (0.8 + 0.3 * r.random((k, 1)))
        mark = r.random((k, 1)) < lerp(0.42, 0.10, np.clip(q[:, 2:3] / 4, 0, 1))
        c = np.where(mark, [0.030, 0.026, 0.024], white)
        return np.where(q[:, 2:3] > H * 0.72, [0.075, 0.052, 0.042], c)

    p.tube(np.stack([x, y, z], 1), 0.115 * (1 - z / H) ** 0.8 + 0.008, skin, 12, 0.05)
    for q in range(74):
        f = r.uniform(0.24, 0.98)
        h = f * H
        az = r.random() * TAU
        L = 2.3 * math.sin(math.pi * min(1, (f - 0.14) / 0.92)) ** 0.8 * r.uniform(0.6, 1.1) + 0.25
        t = np.linspace(0, 1, 12)
        out = np.array([math.cos(az), math.sin(az), 0])
        line = np.array([np.interp(h, z, x), np.interp(h, z, y), h]) + out * (L * t**0.9)[:, None] + np.array([0, 0, 1.0]) * (L * (1.05 * t - 0.95 * t**2.3))[:, None]
        p.tube(line, 0.020 * (1 - t) + 0.004, [0.060, 0.042, 0.036], 4)
        # плакучие концы
        for w in range(int(7 + 8 * L)):
            u = r.uniform(0.35, 1)
            c = np.array([np.interp(u, t, line[:, k]) for k in range(3)])
            l = r.uniform(0.35, 1.35)
            s = np.linspace(0, 1, 7)
            d = unit(out * r.uniform(0.2, 0.9) + r.normal(size=3) * 0.45)
            tw = c + d * (l * 0.42 * s)[:, None] + np.array([0, 0, -1.0]) * (l * s**1.7)[:, None]
            p.tube(tw, 0.004 * (1 - s) + 0.0022, [0.055, 0.036, 0.030], 3)
            k = int(26 * l)
            g = r.uniform(0.1, 1, k)
            at = np.stack([np.interp(g, s, tw[:, j]) for j in range(3)], 1) + r.normal(size=(k, 3)) * 0.05
            way = unit(r.normal(size=(k, 3)) * 0.7 + np.array([0, 0, -0.8])) * r.uniform(0.045, 0.075, (k, 1))
            col = tone(r, k, [0.200, 0.135, 0.018], [0.330, 0.205, 0.030])
            col = np.where(r.random((k, 1)) < 0.25, [0.075, 0.090, 0.020], col)
            nrm = unit(np.array([at[:, 0], at[:, 1], (at[:, 2] - H * 0.6) * 0.5]).T * 0.8 + r.normal(size=(k, 3)) * 0.45)
            p.blades(at, way, 0.042, col, nrm)
    return p


# ---------- низкое


def bush(seed, hues, H=1.9, R=1.05, leaves=17000, size=0.047):
    p = Plant(seed)
    r = p.r
    for q in range(60):
        az = r.random() * TAU
        lean = r.random() ** 0.6
        t = np.linspace(0, 1, 10)
        l = H * r.uniform(0.6, 1.0) * (1 - 0.25 * lean)
        out = np.array([math.cos(az), math.sin(az), 0]) * R * lean
        line = out * (0.12 + t**1.3)[:, None] + np.array([0, 0, 1.0]) * (l * (t - 0.10 * lean * t**2))[:, None]
        line += r.normal(size=3) * 0.10 * (t**2)[:, None]
        p.tube(line, 0.011 * (1 - t) + 0.003, [0.050, 0.036, 0.026], 4)
        k = leaves // 60
        g = r.uniform(0.18, 1, k) ** 0.8
        at = np.stack([np.interp(g, t, line[:, j]) for j in range(3)], 1) + r.normal(size=(k, 3)) * 0.12
        at[:, 2] = np.abs(at[:, 2])
        c = np.array([0, 0, H * 0.45])
        o = unit(at - c)
        way = unit(r.normal(size=(k, 3)) + o * 0.7) * r.uniform(0.7, 1.3, (k, 1)) * size
        a, b = (np.array(h) for h in hues)
        shade = r.random()
        p.blades(at, way, size * 0.6, lerp(a, b, shade) * (0.7 + 0.6 * r.random((k, 1))), unit(o + r.normal(size=(k, 3)) * 0.35))
    return p


def fern(seed, H=1.1):
    p = Plant(seed)
    r = p.r
    for q in range(26):
        az = r.random() * TAU
        l = H * r.uniform(0.75, 1.25)
        t = np.linspace(0, 1, 34)
        out = np.array([math.cos(az), math.sin(az), 0])
        side = np.array([-math.sin(az), math.cos(az), 0])
        up = r.uniform(0.75, 1.0)
        line = out * (l * 0.95 * t**1.15)[:, None] + np.array([0, 0, 1.0]) * (l * up * (2.1 * t - 1.62 * t**2.0))[:, None]
        p.tube(line, 0.006 * (1 - t) + 0.002, [0.090, 0.060, 0.026], 3)
        dry = r.random()
        for s in (-1, 1):
            w = 0.30 * l * np.sin(np.pi * np.clip(t * 0.93 + 0.06, 0, 1)) ** 0.8
            for k in range(3, 33):
                n = 9
                g = np.linspace(0.08, 1, n)
                way = unit(side * s + out * 0.42 + np.array([0, 0, -0.18]))
                at = line[k] + way * (w[k] * g)[:, None]
                leaf = unit(out * 0.9 + way * 0.3)
                d = np.where(np.arange(n)[:, None] % 2, 1.0, -1.0) * leaf * (0.036 * (1.1 - g))[:, None] + way * 0.022
                col = lerp(np.array([0.045, 0.066, 0.018]), np.array([0.200, 0.095, 0.022]), dry) * (0.75 + 0.5 * r.random((n, 1)))
                p.blades(at, d, 0.016, col, unit(np.array([0, 0, 0.9]) + out * 0.5 + r.normal(size=(n, 3)) * 0.25))
    return p


def grass(seed, H, R, count, hues, width=0.012, lean=0.5, plume=0.0):
    p = Plant(seed)
    r = p.r
    a, b = (np.array(h) for h in hues)
    for q in range(count):
        az = r.random() * TAU
        base = np.array([r.normal() * R * 0.42, r.normal() * R * 0.42, 0])
        l = H * r.uniform(0.5, 1.0)
        t = np.linspace(0, 1, 9)
        out = np.array([math.cos(az), math.sin(az), 0])
        k = lean * r.uniform(0.3, 1.3)
        line = base + out * (l * k * t**2)[:, None] + np.array([0, 0, 1.0]) * (l * (t - 0.32 * k * t**2.6))[:, None]
        w = width * (1 - t) ** 0.6 * r.uniform(0.7, 1.3) + 0.0012
        side = np.array([-math.sin(az), math.cos(az), 0]) * 0.6 + r.normal(size=3) * 0.4
        side = unit(side)
        L, Rr = line - side * w[:, None], line + side * w[:, None]
        col = lerp(a, b, r.random()) * (0.65 + 0.55 * t[:-1, None]) * r.uniform(0.8, 1.2)
        nrm = unit(out * 0.5 + np.array([0, 0, 0.7]) + r.normal(size=3) * 0.3)
        p.tris(np.stack([L[:-1], Rr[:-1], Rr[1:]], 1), col, nrm)
        p.tris(np.stack([L[:-1], Rr[1:], L[1:]], 1), col, nrm)
        if plume and r.random() < plume:
            k = 46
            g = r.uniform(0.80, 1.0, k)
            at = np.stack([np.interp(g, t, line[:, j]) for j in range(3)], 1)
            way = unit(r.normal(size=(k, 3)) * 0.5 + np.array([0, 0, 0.9]) + out * 0.5) * r.uniform(0.03, 0.08, (k, 1))
            p.blades(at, way, 0.007, tone(r, k, [0.30, 0.22, 0.13], [0.42, 0.32, 0.20]), unit(r.normal(size=(k, 3)) + [0, 0, 1]))
    return p


def rye(seed, H=1.55, R=0.60, count=100, lean=0.10):
    p = Plant(seed)
    r = p.r
    for q in range(count):
        x0 = r.uniform(-R, R)
        # у краёв клетки колосья клонятся внутрь: край карточки не должен их резать
        az = r.normal() * 0.9 + (math.pi if r.random() < 0.5 + 0.5 * x0 / R else 0)
        base = np.array([x0, r.uniform(-0.25, 0.25), 0])
        l = H * r.uniform(0.80, 1.03)
        t = np.linspace(0, 1, 12)
        out = np.array([math.cos(az), math.sin(az), 0])
        k = lean * r.uniform(0.4, 1.8)
        nod = r.uniform(0.02, 0.16)
        line = base + out * (l * (k * t**2 + nod * np.clip((t - 0.80) / 0.20, 0, 1) ** 2))[:, None]
        line += np.array([0, 0, 1.0]) * (l * (t - 0.30 * k * t**2 - nod * 0.55 * np.clip((t - 0.84) / 0.16, 0, 1) ** 2))[:, None]
        straw = lerp(np.array([0.260, 0.180, 0.066]), np.array([0.400, 0.290, 0.125]), r.random())
        p.tube(line, np.full(12, 0.0028), lambda q_, m: np.broadcast_to(straw, (len(q_), 3)) * (0.35 + 0.65 * np.clip(q_[:, 2:3] / H, 0, 1)), 3)
        # лист
        for w in range(2):
            u = r.uniform(0.15, 0.62)
            c = np.array([np.interp(u, t, line[:, j]) for j in range(3)])
            d = unit(r.normal(size=3) * [1, 1, 0.2] + np.array([0, 0, 0.5]))
            s = np.linspace(0, 1, 6)
            ll = r.uniform(0.16, 0.34)
            lf = c + d * (ll * s)[:, None] + np.array([0, 0, -1.0]) * (ll * 0.8 * s**2)[:, None]
            sd = unit(np.cross(d, [0, 0, 1.0])) * (0.006 * (1 - s) + 0.001)[:, None]
            p.tris(np.stack([lf[:-1] - sd[:-1], lf[:-1] + sd[:-1], lf[1:] + sd[1:]], 1), straw * 0.62, [0, -0.5, 0.8])
            p.tris(np.stack([lf[:-1] - sd[:-1], lf[1:] + sd[1:], lf[1:] - sd[1:]], 1), straw * 0.62, [0, -0.5, 0.8])
        # колос: зёрна в два ряда и ости
        k = 34
        g = np.repeat(np.linspace(0.900, 1.0, k // 2), 2)
        at = np.stack([np.interp(g, t, line[:, j]) for j in range(3)], 1)
        tip = unit(line[-1] - line[-2])
        sd = unit(np.cross(tip, [0.2, 1.0, 0.1])) * np.where(np.arange(k)[:, None] % 2, 1.0, -1.0)
        p.blades(at, tip * 0.017 + sd * 0.0065, 0.0095, tone(r, k, [0.38, 0.26, 0.10], [0.54, 0.40, 0.18]), unit(sd + np.array([0, -0.8, 0.4])))
        p.blades(at, tip * r.uniform(0.05, 0.09, (k, 1)) + sd * 0.020, 0.0022, [0.50, 0.38, 0.18], unit(sd + np.array([0, -0.8, 0.4])))
    return p


def hogweed(seed, H=2.5):
    """Сухой борщевик: зонтики на обочине"""
    p = Plant(seed)
    r = p.r
    C = np.array([0.120, 0.082, 0.050])
    for q in range(3):
        x0 = (q - 1) * 0.42 + r.uniform(-0.1, 0.1)
        h = H * r.uniform(0.66, 1.0)
        t = np.linspace(0, 1, 14)
        lean = r.uniform(-0.16, 0.16)
        line = np.stack([x0 + lean * h * t**2, 0.10 * np.sin(t * 4 + q), h * t], 1)
        p.tube(line, 0.020 * (1 - t) + 0.007, lambda a, m: np.broadcast_to(C, (len(a), 3)), 7, 0.3)
        heads = [(line[-1], 0.44)] + [(line[int(9 + k)], 0.26) for k in range(2)]
        for k, (c, R) in enumerate(heads):
            if k:
                az = r.random() * TAU
                e = c + np.array([math.cos(az) * 0.42, math.sin(az) * 0.42, r.uniform(0.35, 0.60)])
                p.tube(np.stack([c, (c + e) / 2 + [0, 0, -0.05], e]), [0.009, 0.007, 0.005], C, 5)
                c = e
            for w in range(34):
                az = r.random() * TAU
                b = math.sqrt(r.random())
                e = c + np.array([math.cos(az) * R * b, math.sin(az) * R * b, R * (0.62 - 0.42 * b**2)])
                p.tube(np.stack([c, (c + e) / 2 + [0, 0, 0.02], e]), [0.004, 0.003, 0.002], C * 1.1, 3)
                k2 = 26
                d = unit(r.normal(size=(k2, 3)) * [1, 1, 0.4] + [0, 0, 0.8]) * 0.055
                p.blades(np.broadcast_to(e, (k2, 3)), d, 0.004, C * 1.2, unit(d + [0, -0.5, 0]))
                p.blades(e + d, unit(d) * 0.012, 0.011, C * 0.9, unit(d))
    return p


MAPLE_R = ([0.160, 0.012, 0.006], [0.300, 0.036, 0.009], [0.330, 0.110, 0.014])
MAPLE_O = ([0.300, 0.075, 0.009], [0.360, 0.150, 0.016], [0.200, 0.020, 0.006])
GREEN = ([0.022, 0.044, 0.012], [0.050, 0.082, 0.020], [0.110, 0.095, 0.020])

# имя: (как вырастить, ширина и высота клетки в метрах, размер в пикселях)
CELLS = {
    'fir': (lambda: fir(3), 6.4, 14.4, 512, 1024),
    'fir2': (lambda: fir(8, 14.0, 1.85, 0.62), 4.7, 14.4, 512, 1024),
    'pine': (lambda: pine(4), 6.8, 15.4, 512, 1024),
    'birch': (lambda: birch(5), 6.2, 14.4, 512, 1024),
    'maple': (lambda: leafy(12, 9.2, 3.1, 0.15, MAPLE_R, 0.085, 30000, 0.24, 5, points=1300), 7.4, 9.8, 512, 1024),
    'gold': (lambda: leafy(27, 10.4, 3.0, 0.15, MAPLE_O, 0.082, 30000, 0.26, 5, points=1300), 7.2, 11.0, 512, 1024),
    'bare': (lambda: leafy(33, 11.0, 3.0, 0.1, GREEN, 0.07, 0, 0.26, points=2300), 7.2, 11.6, 512, 1024),
    'oak': (lambda: leafy(41, 11.5, 3.6, 0.17, GREEN, 0.105, 46000, 0.2, points=1500, tip=0.0115), 9.0, 12.4, 512, 1024),
    'bush': (lambda: bush(2, ([0.020, 0.038, 0.012], [0.052, 0.075, 0.020])), 2.6, 2.1, 512, 512),
    'rowan': (lambda: bush(6, ([0.120, 0.016, 0.008], [0.240, 0.085, 0.014]), 2.0, 1.1, 15000), 2.8, 2.2, 512, 512),
    'fern': (lambda: fern(9), 2.5, 1.0, 512, 512),
    'reed': (lambda: grass(10, 1.55, 0.9, 260, ([0.200, 0.140, 0.062], [0.340, 0.250, 0.120]), 0.007, 0.35, 0.4), 2.2, 1.65, 512, 512),
    'turf': (lambda: grass(11, 0.52, 1.0, 620, ([0.045, 0.058, 0.018], [0.170, 0.125, 0.050]), 0.006, 0.75), 1.9, 0.60, 512, 512),
    'rye': (lambda: rye(21), 1.55, 1.75, 512, 512),
    'rye2': (lambda: rye(22, lean=0.30), 1.75, 1.70, 512, 512),
    'hogweed': (lambda: hogweed(14), 2.3, 3.0, 512, 512),
}
COLS, W, H = 8, 4096, 2048
LINE = 1536  # с какой строки начинается стена дальнего леса: она замкнута по ширине атласа и повторяется


# ---------- съёмка


def stage():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    s.cycles.device = 'CPU'
    s.cycles.samples = 24
    s.cycles.use_denoising = False
    s.cycles.max_bounces = 0
    s.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
    s.cycles.filter_width = 1.2
    s.render.film_transparent = True
    s.render.image_settings.file_format = 'OPEN_EXR'
    s.render.image_settings.color_mode = 'RGBA'
    s.render.image_settings.color_depth = '16'
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.type = 'ORTHO'
    cam.rotation_euler = (math.pi / 2, 0, 0)
    cam.data.clip_end = 100
    s.collection.objects.link(cam)
    s.camera = cam
    return s, cam


def material(name, layer, ao):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    t = m.node_tree
    t.nodes.clear()
    out = t.nodes.new('ShaderNodeOutputMaterial')
    em = t.nodes.new('ShaderNodeEmission')
    at = t.nodes.new('ShaderNodeAttribute')
    at.attribute_name = layer
    t.links.new(em.outputs[0], out.inputs[0])
    if ao:
        # внутри кроны темно: без этого карточка плоская
        o = t.nodes.new('ShaderNodeAmbientOcclusion')
        o.samples = 6
        o.inputs['Distance'].default_value = ao
        k = t.nodes.new('ShaderNodeMath')
        k.operation = 'MULTIPLY_ADD'
        k.inputs[1].default_value = 0.86
        k.inputs[2].default_value = 0.14
        x = t.nodes.new('ShaderNodeVectorMath')
        x.operation = 'SCALE'
        t.links.new(o.outputs['AO'], k.inputs[0])
        t.links.new(at.outputs['Color'], x.inputs[0])
        t.links.new(k.outputs[0], x.inputs['Scale'])
        t.links.new(x.outputs[0], em.inputs[0])
    else:
        t.links.new(at.outputs['Color'], em.inputs[0])
    return m


def shoot(plant, w, h, px, py, name, tmp):
    s, cam = stage()
    v, c, n = plant.stack()
    k = len(v)
    # нормали у плоских листьев смотрят на зрителя, у стволов — как есть
    n = unit(n)
    n = np.where(n[:, 1:2] > 0.25, n * [1, -0.3, 1], n)
    n = unit(n)
    me = bpy.data.meshes.new(name)
    me.vertices.add(k * 3)
    me.vertices.foreach_set('co', v.reshape(-1))
    me.loops.add(k * 3)
    me.loops.foreach_set('vertex_index', np.arange(k * 3))
    me.polygons.add(k)
    me.polygons.foreach_set('loop_start', np.arange(0, k * 3, 3))
    for layer, val in (('tint', c), ('bend', n * 0.5 + 0.5)):
        a = me.color_attributes.new(layer, 'FLOAT_COLOR', 'CORNER')
        a.data.foreach_set('color', np.repeat(np.c_[val, np.ones(k)], 3, 0).reshape(-1))
    me.update()
    ob = bpy.data.objects.new(name, me)
    s.collection.objects.link(ob)
    s.render.resolution_x, s.render.resolution_y = px, py
    cam.location = (0, -40, h / 2)
    # клетка может быть вытянута иначе, чем картинка: растягиваем пиксель
    cam.data.sensor_fit = 'HORIZONTAL'
    cam.data.ortho_scale = w
    s.render.pixel_aspect_x = 1
    s.render.pixel_aspect_y = 1
    ob.scale = (1, 1, (py / px) * (w / h))
    cam.location.z = h / 2 * ob.scale[2]
    shots = []
    for layer, ao in (('tint', 0.16 * h if h > 4 else 0.35 * h), ('bend', 0)):
        ob.data.materials.clear()
        ob.data.materials.append(material(layer, layer, ao))
        path = os.path.join(tmp, f'{name}-{layer}.exr')
        s.render.filepath = path
        bpy.ops.render.render(write_still=True)
        img = bpy.data.images.load(path)
        img.colorspace_settings.name = 'Non-Color'
        a = np.empty(px * py * 4, np.float32)
        img.pixels.foreach_get(a)
        bpy.data.images.remove(img)
        shots.append(a.reshape(py, px, 4)[::-1])
    return shots, k


def spill(rgb, a, turns=24):
    """Растечься цветом за край листьев: иначе уменьшенные копии темнеют по краям"""
    col = np.where(a > 0.02, rgb / np.maximum(a, 0.02), 0)
    w = (a > 0.02).astype(np.float32)
    for _ in range(turns):
        s, k = np.zeros_like(col), np.zeros_like(w)
        for ax, d in ((0, 1), (0, -1), (1, 1), (1, -1)):
            s += np.roll(col * w, d, ax)
            k += np.roll(w, d, ax)
        fill = (w < 0.5) & (k > 0)
        col = np.where(fill, s / np.maximum(k, 1e-6), col)
        w = np.where(fill, 1.0, w)
    mean = (col * w).sum((0, 1)) / max(w.sum(), 1)
    return np.where(w > 0.5, col, mean)


def small(a, h, w):
    """Уменьшить картинку усреднением: клетка дерева — в размер стены леса"""
    y = np.linspace(0, a.shape[0], h + 1).astype(int)
    x = np.linspace(0, a.shape[1], w + 1).astype(int)
    s = np.add.reduceat(np.add.reduceat(a, y[:-1], 0), x[:-1], 1)
    return s / (np.diff(y)[:, None, None] * np.diff(x)[None, :, None])


def treeline(cells, seed=17, h=512):
    """Стена леса: три слоя деревьев, дальние темнее. 64 м на ширину атласа, 16 м в высоту"""
    r = np.random.default_rng(seed)
    col = np.zeros((h, W, 3), np.float32)
    nrm = np.zeros((h, W, 3), np.float32)
    nrm[...] = (0.5, 0, 0.5)
    cov = np.zeros((h, W, 1), np.float32)
    layers = [(120, 0.30, (0.78, 1.0)), (90, 0.55, (0.62, 0.95)), (64, 0.95, (0.45, 0.85))]
    kinds = ['fir', 'fir2', 'fir', 'pine', 'fir2', 'birch', 'fir', 'pine', 'bare', 'fir2']
    for count, light, (lo, hi) in layers:
        for i in range(count):
            name = kinds[int(r.integers(len(kinds)))]
            tint, nm = cells[name]
            _, w, hh, _, _ = CELLS[name]
            k = r.uniform(lo, hi) * 1.04
            ph = min(h, int(hh * k * h / 16))
            pw = max(8, int(w * k * W / 64))
            t, n = small(tint, ph, pw), small(nm, ph, pw)
            if r.random() < 0.5:
                t, n = t[:, ::-1], n[:, ::-1].copy()
                n[..., 0] = n[..., 3] - n[..., 0]
            x = (int((i + r.random()) * W / count) + np.arange(pw) - pw // 2) % W
            y = slice(h - ph, h)
            a = np.clip(t[..., 3:4] * 1.25, 0, 1)
            m = np.maximum(t[..., 3:4], 1e-3)
            col[y, x] = col[y, x] * (1 - a) + t[..., :3] / m * light * a
            nn = np.concatenate([n[..., 0:1], np.zeros_like(a), n[..., 2:3]], 2) / m
            nrm[y, x] = nrm[y, x] * (1 - a) + nn * a
            cov[y, x] = 1 - (1 - cov[y, x]) * (1 - a)
    return col, nrm, cov


def save(rgb, path, quality):
    h, w = rgb.shape[:2]
    img = bpy.data.images.new('out', w, h, alpha=False)
    img.colorspace_settings.name = 'Non-Color'
    px = np.ones((h, w, 4), np.float32)
    px[..., :3] = np.clip(rgb[::-1], 0, 1)
    img.pixels.foreach_set(px.reshape(-1))
    s = bpy.context.scene
    s.view_settings.view_transform = 'Raw'
    s.render.image_settings.file_format = 'WEBP' if path.endswith('webp') else 'PNG'
    s.render.image_settings.color_mode = 'RGB'
    s.render.image_settings.color_depth = '8'
    s.render.image_settings.quality = quality
    img.save_render(path, scene=s)
    bpy.data.images.remove(img)


def srgb(x):
    x = np.clip(x, 0, 1)
    return np.where(x < 0.0031308, x * 12.92, 1.055 * x ** (1 / 2.4) - 0.055)


def main():
    argv = sys.argv[sys.argv.index('--') + 1 :] if '--' in sys.argv else []
    only = [a for a in argv if a in CELLS]
    tmp = tempfile.mkdtemp()
    out = os.environ.get('OUT') or (tmp if only else os.path.join(ROOT, 'assets', 'img'))
    color = np.zeros((H, W, 3), np.float32)
    bend = np.zeros((H, W, 3), np.float32)
    bend[...] = (0.5, 0, 0.5)
    meta, cells = {}, {}
    for i, (name, (make, w, h, px, py)) in enumerate(CELLS.items()):
        col, row = i % COLS, i // COLS
        x, y = col * 512, 0 if row == 0 else 1024
        meta[name] = [x / W, 1 - (y + py) / H, (x + px) / W, 1 - y / H, w, h]
        if only and name not in only:
            continue
        (tint, nrm), k = shoot(make(), w, h, px, py, name, tmp)
        cells[name] = (tint, nrm)
        a = tint[..., 3:4]
        c = srgb(spill(tint[..., :3], a))
        n = spill(nrm[..., :3], nrm[..., 3:4])
        # покрытие — в зелёном: WebP бережёт яркость и размывает цвет, а край листвы должен быть резким
        cell = np.concatenate([n[..., 0:1], a, n[..., 2:3]], 2)
        # до самого края клетки листва не доходит, иначе соседи просвечивают в уменьшенных копиях
        cell[:, :3, 1] = cell[:, -3:, 1] = cell[:3, :, 1] = 0
        color[y : y + py, x : x + px] = c
        bend[y : y + py, x : x + px] = cell
        print(f'{name}: {k} треугольников, покрытие {a.mean():.2f}, цвет {np.round((tint[..., :3].sum((0, 1)) / a.sum()), 3)}')
        if only:
            grey = np.array([0.10, 0.12, 0.15])
            save(c * a + grey * (1 - a), os.path.join(out, f'{name}.png'), 95)
            lit = np.clip(n[..., :3] * 2 - 1, -1, 1)
            L = unit(np.array([-0.5, -0.7, 0.35]))
            d = np.clip((lit * L).sum(-1, keepdims=True), 0, 1)
            save(srgb(spill(tint[..., :3], a) * d * 5) * a + grey * (1 - a), os.path.join(out, f'{name}-lit.png'), 95)
    if not only:
        c, n, a = treeline(cells)
        color[LINE:] = srgb(spill(c * a, a))
        n[..., 1:2] = a
        bend[LINE:] = n
        meta['line'] = [0, 1 - H / H, 1, 1 - LINE / H, 64, 16]
        save(color, os.path.join(out, 'flora.webp'), 84)
        save(bend, os.path.join(out, 'flora-n.webp'), 74)
        with open(os.path.join(ROOT, 'assets', 'img', 'flora.json'), 'w') as f:
            json.dump(meta, f)
    print('готово:', out)


main()
