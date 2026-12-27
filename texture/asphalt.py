# Асфальт: квадрат 2×2 м, 1024 точки, без шва. Щебень 4–17 мм разложен в битуме по размерам, верх укатан колёсами,
# кое-где камень выкрошился. Из высоты в миллиметрах получаются уклоны, поэтому вода и блики ложатся по-настоящему.
# python3 -m venv .venv && .venv/bin/pip install numpy pillow && .venv/bin/python texture/asphalt.py
# asphalt-n.webp: высота, уклон вправо, уклон вниз; asphalt-c.webp: красный и синий относительно среднего, шероховатость.
import os

import numpy as np
from PIL import Image

N, SIZE = 1024, 2.0  # точек и метров в стороне квадрата
MM = SIZE * 1000 / N  # миллиметров в точке
AREA = SIZE * SIZE
SLOPE = 0.45  # во сколько ужат уклон, чтобы влез в 0…1; обратное число — в asphalt() из src/road/shade/road.js
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '../assets/img')


def fbm(cells, seed):
    """Плавный шум без шва: cells — сколько клеток на стороне у каждого слоя."""
    r, out, total = np.random.default_rng(seed), np.zeros((N, N), np.float32), 0
    for i, f in enumerate(cells):
        g, a = r.random((f, f)).astype(np.float32), 0.55**i
        x = np.arange(N) * f / N
        k = x.astype(int)
        u = (x - k).astype(np.float32)
        u = u * u * (3 - 2 * u)
        nxt = (k + 1) % f
        row = g[:, k] * (1 - u) + g[:, nxt] * u
        out += a * (row[k] * (1 - u)[:, None] + row[nxt] * u[:, None])
        total += a
    return out / total


def smooth(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


# битум: лежит ниже камней, чуть шершавый
height = -1.0 + 0.35 * (fbm([64, 128, 256], 1) - 0.5)
albedo = 0.040 * (0.8 + 0.4 * fbm([128, 256, 512], 2))
rough = np.full((N, N), 0.62, np.float32)
tint = np.ones((N, N, 3), np.float32) * np.array([1.0, 0.985, 0.96], np.float32)


def window(x, y, q):
    """Квадрат ±q точек вокруг места, с переходом через край."""
    dy, dx = np.mgrid[-q : q + 1, -q : q + 1]
    return dx, dy, (int(y) + dy) % N, (int(x) + dx) % N


def stones(per_m2, dmin, dmax, top, spread, seed):
    """Камни одного размера: d — мм, top — насколько верх ниже поверхности, мм."""
    r = np.random.default_rng(seed)
    count = int(per_m2 * AREA)
    cx, cy = r.random(count) * N, r.random(count) * N
    size = dmin + (dmax - dmin) * r.random(count) ** 1.6
    for x, y, d in zip(cx, cy, size):
        a, squash, turn = d / 2 / MM, r.uniform(0.62, 1.0), r.uniform(0, np.pi)
        dx, dy, iy, ix = window(x, y, int(np.ceil(a + 1.5)))
        fx, fy = dx - (x - int(x)), dy - (y - int(y))
        u = (fx * np.cos(turn) + fy * np.sin(turn)) / a
        v = (-fx * np.sin(turn) + fy * np.cos(turn)) / (a * squash)
        # гранёный камень: пересечение полуплоскостей вместо круга
        edge = np.hypot(u, v) * 0.86
        for t in np.sort(r.random(r.integers(5, 8))) * 2 * np.pi:
            edge = np.maximum(edge, (u * np.cos(t) + v * np.sin(t)) * r.uniform(1.0, 1.25))
        dome = smooth((1.0 - edge) / 0.34)
        tilt = (u * r.normal(0, 0.10) + v * r.normal(0, 0.10)) * d * 0.10
        h = top + r.normal(0, spread) + tilt - (1 - dome) * 1.15
        on = (h > height[iy, ix]) & (dome > 0.02)
        kind = r.random()  # серый гранит, редкий светлый кварц, тёмный базальт
        base = r.uniform(0.060, 0.105) if kind < 0.70 else r.uniform(0.11, 0.19) if kind < 0.86 else r.uniform(0.032, 0.055)
        warm, film = r.normal(0, 0.05), 0.35 + 0.65 * dome  # по краям камень затёрт битумом
        height[iy, ix] = np.where(on, h, height[iy, ix])
        albedo[iy, ix] = np.where(on, 0.045 * (1 - film) + base * film, albedo[iy, ix])
        rough[iy, ix] = np.where(on, 0.62 - 0.22 * dome + r.normal(0, 0.03), rough[iy, ix])
        tint[iy, ix] = np.where(on[..., None], np.array([1.02 + warm, 1.0, 0.97 - warm], np.float32), tint[iy, ix])


stones(30000, 3.6, 6.5, -0.45, 0.18, 11)
stones(9500, 6.5, 10.5, -0.22, 0.15, 12)
stones(3300, 10.5, 17.0, -0.06, 0.10, 13)
height = np.minimum(height, 0.06) + 0.05 * (fbm([256, 512], 5) - 0.5)  # верх укатан колёсами

r = np.random.default_rng(21)
for _ in range(int(60 * AREA)):  # выкрошенные камни
    a = r.uniform(3, 7) / MM
    dx, dy, iy, ix = window(r.integers(N), r.integers(N), int(a + 2))
    w = smooth(1 - np.hypot(dx, dy * r.uniform(0.8, 1.2)) / a)
    height[iy, ix] -= 1.4 * w
    albedo[iy, ix] *= 1 - 0.45 * w
    rough[iy, ix] = rough[iy, ix] * (1 - w) + 0.8 * w

gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * MM)
gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * MM)
lo, hi = np.percentile(height, [0.5, 99.5])
rel = albedo / albedo.mean() * 0.25  # четверть шкалы — средний цвет, иначе светлый камень не поместится


def save(name, *planes):
    img = (np.clip(np.dstack(planes), 0, 1) * 255 + 0.5).astype(np.uint8)
    path = f'{OUT}/{name}.webp'
    Image.fromarray(img).save(path, quality=88, method=6)
    print(f'{name}.webp {os.path.getsize(path) // 1024} КБ')


save('asphalt-n', (height - lo) / (hi - lo), 0.5 + gx * SLOPE, 0.5 + gy * SLOPE)
save('asphalt-c', rel * tint[..., 0], rel * tint[..., 2], rough)
