# Мелочи салона, по которым глаз узнаёт настоящую машину: швы с ниткой, щели между панелями,
# обдув стекла, динамики, бардачок, плафон, кнопки. Всё кладётся на готовые поверхности лучом.
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from cargen import rbox, from_bm

FIX, WHEEL = 0, 1


class Skin:
    """Поверхность, на которую кладём детали: луч из origin вдоль ray."""
    def __init__(self, ob, ray, back=.6):
        me = ob.data; self.ray = Vector(ray).normalized(); self.back = back
        self.t = BVHTree.FromPolygons([v.co[:] for v in me.vertices], [p.vertices[:] for p in me.polygons])

    def at(self, p):
        p = Vector(p); q, n, _, _ = self.t.ray_cast(p - self.ray * self.back, self.ray)
        if q is None: return p, -self.ray
        return q, (n if n.dot(self.ray) < 0 else -n)


def path(skin, pts, step=.012):
    """Ломаная -> равномерные точки на поверхности с нормалями."""
    P = [Vector(p) for p in pts]; out = []
    for a, b in zip(P, P[1:]):
        n = max(1, int((b - a).length / step)); out += [a.lerp(b, k / n) for k in range(n)]
    return [skin.at(p) for p in out + [P[-1]]]


def ribbon(line, w, lift, mat, part=FIX, closed=False, shift=0.):
    """Лента шириной w по поверхности: щель между панелями, полоска, рамка."""
    bm = bmesh.new(); n = len(line); rows = []
    for i, (p, nr) in enumerate(line):
        a = line[(i - 1) % n if closed else max(0, i - 1)][0]; b = line[(i + 1) % n if closed else min(n - 1, i + 1)][0]; t = (b - a).normalized(); s = t.cross(nr).normalized()
        rows.append((bm.verts.new(p + nr * lift + s * (shift - w / 2)), bm.verts.new(p + nr * lift + s * (shift + w / 2))))
    for i in range(n if closed else n - 1):
        a, b = rows[i], rows[(i + 1) % n]; f = bm.faces.new((a[0], b[0], b[1], a[1])); f.normal_update()
        if f.normal.dot(line[i][1]) < 0: f.normal_flip()
    return from_bm(bm, 'ribbon', mat, part)


def seam(line, w, lift, mat, part=FIX, closed=False, step=.0092):
    """Шов: лента с развёрткой в метрах. Канавку и стежки рисует шейдер: вблизи видна нитка, вдали нет ряби."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.new('uv'); n = len(line); rows = []; run = [0.]
    for i, (p, nr) in enumerate(line):
        a = line[(i - 1) % n if closed else max(0, i - 1)][0]; b = line[(i + 1) % n if closed else min(n - 1, i + 1)][0]; t = (b - a).normalized(); s = t.cross(nr).normalized()
        rows.append((bm.verts.new(p + nr * lift - s * w / 2), bm.verts.new(p + nr * lift + s * w / 2))); run.append(run[-1] + (line[(i + 1) % n][0] - p).length)
    k = round(run[-1] / step) * step / run[-1] if closed else 1.
    for i in range(n if closed else n - 1):
        a, b = rows[i], rows[(i + 1) % n]; f = bm.faces.new((a[0], b[0], b[1], a[1]))
        for l, q in zip(f.loops, ((run[i], -w / 2), (run[i + 1], -w / 2), (run[i + 1], w / 2), (run[i], w / 2))): l[uv].uv = (q[0] * k, q[1])
        f.normal_update()
        if f.normal.dot(line[i][1]) < 0: f.normal_flip()
    return from_bm(bm, 'seam', mat, part)


def rounded(cx, cy, w, h, r, k=5):
    """Скруглённый прямоугольник в плоскости панели."""
    out = []
    for sx, sy, a0 in ((1, 1, 0), (-1, 1, 90), (-1, -1, 180), (1, -1, 270)):
        for i in range(k + 1): t = math.radians(a0 + 90 * i / k); out.append((cx + sx * (w / 2 - r) + r * math.cos(t), cy + sy * (h / 2 - r) + r * math.sin(t)))
    return out


def loop(skin, pts, step=.012): return path(skin, list(pts) + [pts[0]], step)[:-1]


def letters(text, size, skin, at, right, up, mat, lift=.0004):
    """Тиснёная надпись на поверхности."""
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = text; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.resolution_u = 2; ob = bpy.data.objects.new('t', cu); bpy.context.collection.objects.link(ob)
    me = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); bm = bmesh.new(); bm.from_mesh(me); R, U = Vector(right), Vector(up); c = Vector(at)
    for v in bm.verts: p, n = skin.at(c + R * v.co.x + U * v.co.y); v.co = p + n * lift
    bmesh.ops.triangulate(bm, faces=bm.faces); bm.normal_update()
    if sum(f.normal.dot(-skin.ray) for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bpy.data.objects.remove(ob); return from_bm(bm, 'text', mat, FIX)


def dash_trim(dash, M):
    """M — номера материалов: DASH, LOWER, ALU, GLOSS, RUBBER, THREAD."""
    o = []; top = Skin(dash, (0, 0, -1)); face = Skin(dash, (0, 1, 0)); arc = lambda y, k: (lambda x: y - k * (x / .74) ** 2)
    # шов по кромке накладки: канавка и две строчки
    e = arc(.606, .004); L = path(top, [(x, e(x), 1.0) for x in np.linspace(-.735, .735, 60)], .010)
    o.append(seam(L, .0150, .0003, M['THREAD']))
    # обдув лобового: чёрная щель с рёбрами в светлой рамке
    d = arc(.872, .118); L = path(top, [(x, d(x), 1.0) for x in np.linspace(-.52, .52, 50)], .010); o.append(ribbon(L, .038, .0004, M['LOWER'])); o.append(ribbon(L, .030, .0008, M['RUBBER']))
    bm = bmesh.new()
    for p, n in path(top, [(x, d(x), 1.0) for x in np.linspace(-.512, .512, 50)], .0095):
        A = Vector((0, 1, 0)); A = (A - n * A.dot(n)).normalized(); B = A.cross(n)
        q = [bm.verts.new(p + A * (a * .0150) + B * (b * .0011) + n * z) for z in (.0006, .0032) for a, b in ((-1, -1), (1, -1), (1, 1), (-1, 1))]
        for f in ((4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)): bm.faces.new([q[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'ribs', M['LOWER'], FIX))
    # крышка подушки пассажира
    o.append(ribbon(loop(top, [(x, y, 1.0) for x, y in rounded(.395, .700, .40, .135, .022)]), .0018, .0003, M['RUBBER'], closed=True))
    o.append(letters('AIRBAG', .0135, top, (.53, .652, 1.0), (1, 0, 0), (0, 1, 0), M['LOWER']))
    # динамики в углах: кольца
    for sg in (-1, 1):
        for r in (.040, .033, .026, .019, .012): o.append(ribbon(loop(top, [(sg * .635 + r * 1.35 * math.cos(t), .728 + r * math.sin(t), 1.0) for t in np.linspace(0, 2 * math.pi, 25)[:-1]], .02), .0036, .0004, M['RUBBER'], closed=True))
    # датчик света и лампочка сигнализации у стекла
    p, n = top.at((0, .900, 1.0)); o.append(from_bm(rbox(.030, .024, .008, p + n * .002, .004, 2), 'sens', M['GLOSS'], FIX))
    # полоска по торпедо и бардачок с ручкой
    L = path(face, [(x, 0, .846 - .004 * (x / .74) ** 2) for x in np.linspace(.170, .735, 30)], .012); o.append(ribbon(L, .0075, .0006, M['ALU'])); L = path(face, [(x, 0, .846 - .004 * (x / .74) ** 2) for x in np.linspace(-.735, -.585, 12)], .012); o.append(ribbon(L, .0075, .0006, M['ALU']))
    o.append(ribbon(loop(face, [(x, 0, z) for x, z in rounded(.425, .690, .470, .200, .020)]), .0030, .0004, M['RUBBER'], closed=True)); p, n = face.at((.425, 0, .762)); o.append(from_bm(rbox(.088, .012, .020, p + n * .003, .004, 2), 'latch', M['GLOSS'], FIX)); o.append(from_bm(rbox(.074, .010, .006, p + n * .009 + Vector((0, 0, -.004)), .002, 1), 'latch', M['ALU'], FIX))
    return o


def wheel_trim(C, X, U, A, R, M):
    """Прострочка по внутренней стороне обода и щель вокруг крышки подушки. X, U, A — вправо, вверх, к водителю."""
    ring = []
    for t in np.linspace(0, 2 * math.pi, 181)[:-1]:
        d = X * math.cos(t) + U * math.sin(t); n = (A * .62 - d * .78).normalized(); ring.append((C + d * (R - .0165 * .78) + A * .0148 * .62, n))
    ring.append(ring[0]); return [seam(ring[:-1], .0080, .0003, M['THREAD'], WHEEL, closed=True, step=.0078)]


def door_trim(door, sg, M):
    """Кнопки стеклоподъёмников, строчка по верхней кромке, динамик внизу."""
    o = []; side = Skin(door, (sg, 0, 0), .5)
    for k in range(4 if sg < 0 else 1): o.append(from_bm(rbox(.0145, .0145, .0065, (sg * (.7035 - .000), .390 - k * .0195, .7275), .002, 2, ('X', -.10)), 'win', M['LOWER'], FIX))
    L = path(side, [(sg * .5, y, .872) for y in np.linspace(-.60, .74, 60)], .012); o.append(seam(L, .0150, .0003, M['THREAD']))
    for r in (.066, .056, .046, .036, .026, .016): o.append(ribbon(loop(side, [(sg * .5, .52 + r * 1.1 * math.cos(t), .545 + r * math.sin(t)) for t in np.linspace(0, 2 * math.pi, 29)[:-1]], .02), .0050, .0005, M['RUBBER'], closed=True))
    return o


def roof_trim(M):
    """Плафон между козырьками: корпус, два стекла, три кнопки; прострочка козырьков."""
    c = Vector((0, .105, 1.296)); T = Matrix.Translation(c) @ Matrix.Rotation(.10, 4, 'X'); o = []
    def add(w, d, h, p, b, k, m): bm = rbox(w, d, h, p, b, k); bmesh.ops.transform(bm, matrix=T, verts=bm.verts); o.append(from_bm(bm, 'dome', m, FIX))
    add(.165, .170, .030, (0, 0, 0), .012, 3, M['HEADL'])
    for sg in (-1, 1): add(.052, .072, .008, (sg * .044, .026, -.0150), .010, 2, M['LENS'])
    for k in range(3): add(.030, .016, .008, (-.040 + k * .040, -.048, -.0160), .003, 1, M['LOWER'])
    return o
