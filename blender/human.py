# Люди: водители, прохожие, инспекторы, рабочие. Тело, одежда и волосы — модели MakeHuman (CC0), здесь они сводятся
# в одну фигуру: пропорции, одежда по размеру, скелет, поза, упрощение и общий атлас текстур.
# Исходники лежат в human/src, их скачивает human/fetch.mjs. Оси: x вправо, y вперёд, z вверх, метры.
import bpy, json, math, os
import numpy as np
from bake import bake_ao
from mathutils.bvhtree import BVHTree
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
SRC = os.environ.get('HUMAN_SRC', os.path.join(HERE, 'human', 'src'))
AX = np.array([[-1., 0, 0], [0, 0, 1], [0, 1, 0]]) * .1               # из осей и дециметров MakeHuman в наши


def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
def unit(v): return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


def rot(axis, deg):
    """Матрица поворота вокруг оси."""
    a = unit(np.asarray(axis, float)); t = math.radians(deg); K = np.array([[0, -a[2], a[1]], [a[2], 0, -a[0]], [-a[1], a[0], 0]])
    return np.eye(3) + math.sin(t) * K + (1 - math.cos(t)) * K @ K


def swing(a, b):
    """Кратчайший поворот направления a в b."""
    a, b = unit(np.asarray(a, float)), unit(np.asarray(b, float)); v = np.cross(a, b); s = np.linalg.norm(v)
    return np.eye(3) if s < 1e-9 else rot(v, math.degrees(math.atan2(s, a @ b)))


class Obj:
    """Файл .obj: точки, развёртка, грани с номером группы."""
    def __init__(s, path):
        P, U, F, T, G, names = [], [], [], [], [], ['']; g = 0
        for l in open(path, encoding='utf8'):
            q = l.split()
            if not q: continue
            if q[0] == 'v': P.append([float(x) for x in q[1:4]])
            elif q[0] == 'vt': U.append([float(x) for x in q[1:3]])
            elif q[0] == 'g':
                n = q[1] if len(q) > 1 else ''
                if n not in names: names.append(n)
                g = names.index(n)
            elif q[0] == 'f':
                c = [x.split('/') for x in q[1:]]; F.append([int(x[0]) - 1 for x in c]); T.append([int(x[1]) - 1 if len(x) > 1 and x[1] else 0 for x in c]); G.append(g)
        s.P = np.array(P); s.U = np.array(U) if U else np.zeros((1, 2)); s.F, s.T, s.G, s.names = F, T, np.array(G), names


def target(name, P, k=1.):
    """Прибавить к телу готовую форму: пол, возраст, рост."""
    for l in open(os.path.join(SRC, name + '.target'), encoding='utf8'):
        if l[0] == '#' or not l.strip(): continue
        i, x, y, z = l.split(); P[int(i)] += k * np.array([float(x), float(y), float(z)])


class Piece:
    """Кусок фигуры: точки, грани, развёртка, веса костей, картинка."""
    def __init__(s, name, P, F, T, U, W, tex): s.name, s.P, s.F, s.T, s.U, s.W, s.tex = name, P, F, T, U, W, tex
    def copy(s): return Piece(s.name, s.P.copy(), [list(f) for f in s.F], [list(f) for f in s.T], s.U.copy(), s.W.copy(), s.tex)

    def keep(s, want):
        """Оставить грани, у которых want(центр, номер грани) истинно, и выкинуть лишние точки."""
        c = np.array([s.P[f].mean(0) for f in s.F]); k = [i for i in range(len(s.F)) if want(c[i], i)]; s.F = [s.F[i] for i in k]; s.T = [s.T[i] for i in k]; return s.clean()

    def clean(s):
        u = np.unique(np.concatenate([np.array(f) for f in s.F])) if s.F else np.zeros(0, int); m = np.full(len(s.P), -1); m[u] = np.arange(len(u)); s.P = s.P[u]; s.W = s.W[u]; s.F = [[int(m[i]) for i in f] for f in s.F]; return s


class Human:
    def __init__(s, shapes):
        o = s.base = Obj(os.path.join(SRC, 'base.obj')); s.mh = o.P.copy()
        for n, k in shapes: target(n, s.mh, k)
        k = json.load(open(os.path.join(SRC, 'default.mhskel'))); w = json.load(open(os.path.join(SRC, 'default_weights.mhw')))['weights']
        s.names = []; todo = dict(k['bones'])
        while todo:                                                    # родители раньше детей
            for n in list(todo):
                if not todo[n].get('parent') or todo[n]['parent'] in s.names: s.names.append(n); del todo[n]
        s.id = {n: i for i, n in enumerate(s.names)}; s.up = [s.id.get(k['bones'][n].get('parent'), -1) for n in s.names]
        J = {n: s.mh[v].mean(0) @ AX.T for n, v in k['joints'].items()}
        s.head = np.array([J[k['bones'][n]['head']] for n in s.names]); s.tail = np.array([J[k['bones'][n]['tail']] for n in s.names])
        s.W = np.zeros((len(s.mh), len(s.names)))
        for n, q in w.items():
            for i, x in q: s.W[i, s.id[n]] = x
        t = s.W.sum(1, keepdims=True); s.W = np.where(t > 1e-6, s.W / np.maximum(t, 1e-6), 0); s.W[t[:, 0] < 1e-6, s.id['root']] = 1
        s.hidden = np.zeros(len(s.mh), bool); s.pieces = {}
        s.floor = float((s.mh[:, 1][:13380]).min() * .1)

    def world(s, P): return P @ AX.T - np.array([0, 0, s.floor])

    def body(s, tex):
        g = s.base.names.index('body'); k = np.nonzero(s.base.G == g)[0]; F = [s.base.F[i] for i in k]; T = [s.base.T[i] for i in k]; ok = [i for i, f in enumerate(F) if not s.hidden[f].all()]
        return Piece('body', s.world(s.mh), [F[i] for i in ok], [T[i] for i in ok], s.base.U, s.W, tex).clean()

    def wear(s, path, name, tex=None, hide=True):
        """Одежда, волосы, обувь: каждая точка привязана к трём точкам тела."""
        sc = np.ones(3); V, D, off, cur, objf, mat = [], None, [], None, None, None
        for l in open(os.path.join(SRC, path), encoding='utf8'):
            q = l.split()
            if not q or q[0][0] == '#': continue
            if q[0] in ('x_scale', 'y_scale', 'z_scale'): i = 'xyz'.index(q[0][0]); sc[i] = abs(s.mh[int(q[1]), i] - s.mh[int(q[2]), i]) / float(q[3])
            elif q[0] == 'obj_file': objf = q[1]
            elif q[0] == 'verts': cur = 'v'
            elif q[0] == 'delete_verts': cur = 'd'
            elif cur == 'v' and q[0].lstrip('-').isdigit(): V.append([int(q[0])] * 3 + [1, 0, 0, 0, 0, 0] if len(q) == 1 else [int(x) for x in q[:3]] + [float(x) for x in q[3:9]])
            elif cur == 'd':
                t = ' '.join(q).split(); i = 0
                while i < len(t):
                    if i + 2 < len(t) and t[i + 1] == '-': a, b = int(t[i]), int(t[i + 2]); i += 3
                    else: a = b = int(t[i]) if t[i].isdigit() else -1; i += 1
                    if hide and a >= 0: s.hidden[a:b + 1] = True
        V = np.array(V); idx = V[:, :3].astype(int); w = V[:, 3:6]; d = V[:, 6:9] * sc; o = Obj(os.path.join(SRC, os.path.dirname(path), objf))
        P = (s.mh[idx] * w[..., None]).sum(1) + d; W = np.clip((s.W[idx] * w[..., None]).sum(1), 0, None); W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
        return Piece(name, s.world(P), o.F, o.T, o.U, W, tex)


class Pose:
    """Поза: у каждой кости поворот вокруг её начала в осях стоящей фигуры."""
    def __init__(s, man): s.m = man; s.R = [np.eye(3) for _ in man.names]; s.h = man.head - np.array([0, 0, man.floor]); s.t = man.tail - np.array([0, 0, man.floor]); s.move = np.zeros(3)
    def turn(s, bone, axis, deg): i = s.m.id[bone]; s.R[i] = rot(axis, deg) @ s.R[i]; return s

    def solve(s):
        n = len(s.R); s.Q = [None] * n; s.o = np.zeros((n, 3))
        for i in range(n):
            p = s.m.up[i]
            if p < 0: s.Q[i] = s.R[i]; s.o[i] = s.h[i] + s.move
            else: s.Q[i] = s.Q[p] @ s.R[i]; s.o[i] = s.o[p] + s.Q[p] @ (s.h[i] - s.h[p])
        return s

    def at(s, bone): s.solve(); return s.o[s.m.id[bone]].copy()

    def aim(s, bone, end, d, twist=0.):
        """Направить отрезок «начало bone — начало end» вдоль d; twist — поворот вокруг него."""
        s.solve(); i, e = s.m.id[bone], s.m.id[end]; p = s.m.up[i]; Q = s.Q[p]; a = s.h[e] - s.h[i]; b = Q.T @ np.asarray(d, float); s.R[i] = rot(b, twist) @ swing(a, b); return s

    def reach(s, side, wrist, elbow, twist=(0, 0), hand=None):
        """Рука тянется запястьем в точку wrist, локоть смотрит в сторону elbow."""
        U, F, H = f'upperarm01.{side}', f'lowerarm01.{side}', f'wrist.{side}'; o = s.at(U); i = s.m.id; a = np.linalg.norm(s.h[i[F]] - s.h[i[U]]); b = np.linalg.norm(s.h[i[H]] - s.h[i[F]])
        v = np.asarray(wrist, float) - o; l = min(np.linalg.norm(v), (a + b) * .998); v = unit(v); c = np.clip((a * a + l * l - b * b) / (2 * a * l), -1, 1); e = np.asarray(elbow, float); e = unit(e - v * (e @ v)); q = o + a * (c * v + math.sqrt(1 - c * c) * e)
        s.aim(U, F, q - o, twist[0]); s.aim(F, H, o + v * l - q, twist[1]); return s

    def leg(s, side, ankle, knee, foot=None):
        U, F, H = f'upperleg01.{side}', f'lowerleg01.{side}', f'foot.{side}'; o = s.at(U); i = s.m.id; a = np.linalg.norm(s.h[i[F]] - s.h[i[U]]); b = np.linalg.norm(s.h[i[H]] - s.h[i[F]])
        v = np.asarray(ankle, float) - o; l = min(np.linalg.norm(v), (a + b) * .998); v = unit(v); c = np.clip((a * a + l * l - b * b) / (2 * a * l), -1, 1); e = np.asarray(knee, float); e = unit(e - v * (e @ v)); q = o + a * (c * v + math.sqrt(1 - c * c) * e)
        s.aim(U, F, q - o); s.aim(F, H, o + v * l - q)
        if foot is not None: s.aim(H, f'toe1-1.{side}', foot)
        return s

    def curl(s, side, deg, thumb=0., spread=0.):
        """Согнуть пальцы: ось сгиба — поперёк ладони."""
        i = s.m.id; k = np.array([s.h[i[f'finger{f}-1.{side}']] for f in (2, 5)]); w = s.h[i[f'wrist.{side}']]; across = unit(k[0] - k[1]); d = unit(k.mean(0) - w); n = np.cross(across, d) * (1 if side == 'R' else -1)
        g = 1 if side == 'R' else -1
        for f in (2, 3, 4, 5):
            for j, a in enumerate(deg): s.turn(f'finger{f}-{j + 1}.{side}', across * g, a * (1 + .06 * (f - 2)))
        if thumb:
            for j, a in enumerate((.35, .6, .8)): s.turn(f'finger1-{j + 1}.{side}', unit(.4 * n + .56 * across - .42 * d) * g, thumb * a)
        return s

    def grip(s, side):
        """Кисть в текущей позе: запястье, направление к пальцам, к указательному, из ладони."""
        s.solve(); i = s.m.id; w = s.o[i[f'wrist.{side}']].copy(); k = np.array([s.o[i[f'finger{f}-1.{side}']] for f in (2, 5)]); u = unit(k.mean(0) - w); a = k[0] - k[1]; a = unit(a - u * (a @ u)); return w, u, a, np.cross(a, u) * (1 if side == 'R' else -1)

    def palm(s, side, to, wrist=.25):
        """Повернуть кисть так, чтобы указательный палец оказался со стороны to. Крутит в основном предплечье, как у людей."""
        for bone, share in ((f'lowerarm01.{side}', .45), (f'lowerarm02.{side}', .6), (f'wrist.{side}', 1.)):
            _, u, a, _ = s.grip(side); q = np.asarray(to, float); q = unit(q - u * (q @ u)); ang = math.degrees(math.atan2(np.cross(a, q) @ u, a @ q)) * share; i = s.m.id[bone]; e = s.m.id[f'wrist.{side}']; ax = u if share == 1. else unit(s.o[e] - s.o[i]); s.R[i] = s.Q[s.m.up[i]].T @ rot(ax, ang) @ s.Q[i]
        return s

    def skin(s, P, W):
        """Двойные кватернионы: суставы при скручивании не сплющиваются."""
        s.solve(); n = len(s.R); q = np.zeros((n, 4)); t = np.zeros((n, 4))
        for i in range(n):
            M = s.Q[i]; T = s.o[i] - M @ s.h[i]; k = np.sqrt(max(0, 1 + M[0, 0] + M[1, 1] + M[2, 2])) / 2
            if k > .1: a = np.array([k, (M[2, 1] - M[1, 2]) / (4 * k), (M[0, 2] - M[2, 0]) / (4 * k), (M[1, 0] - M[0, 1]) / (4 * k)])
            else:
                j = int(np.argmax(np.diag(M))); u, v = (j + 1) % 3, (j + 2) % 3; r = math.sqrt(max(1e-12, 1 + M[j, j] - M[u, u] - M[v, v])); a = np.zeros(4); a[1 + j] = r / 2; a[0] = (M[v, u] - M[u, v]) / (2 * r); a[1 + u] = (M[u, j] + M[j, u]) / (2 * r); a[1 + v] = (M[v, j] + M[j, v]) / (2 * r)
            q[i] = a; t[i] = .5 * np.concatenate([[-T @ a[1:]], a[0] * T + np.cross(T, a[1:])])
        top = q[W.argmax(1)]; sg = np.where(top @ q.T < 0, -1., 1.) * W; r = sg @ q; d = sg @ t; l = np.linalg.norm(r, axis=1, keepdims=True); r /= l; d /= l
        c, v = r[:, :1], r[:, 1:]; e, f = d[:, :1], d[:, 1:]; out = P + 2 * np.cross(v, np.cross(v, P) + c * P); return out + 2 * (c * f - e * v + np.cross(v, f))


def relax(P, Q, F, n=8, k=.5):
    """Поза испортила складки у суставов: выправляем по исходной форме."""
    me = bpy.data.meshes.new('r'); me.from_pydata(P.tolist(), [], F); ob = bpy.data.objects.new('r', me); bpy.context.scene.collection.objects.link(ob); ob.shape_key_add(name='0'); b = ob.shape_key_add(name='1'); b.data.foreach_set('co', Q.reshape(-1)); b.value = 1
    m = ob.modifiers.new('c', 'CORRECTIVE_SMOOTH'); m.factor = k; m.iterations = n; m.use_pin_boundary = True; bpy.context.view_layer.update(); e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); out = np.empty(len(P) * 3); e.vertices.foreach_get('co', out); bpy.data.objects.remove(ob); return out.reshape(-1, 3)


# ---------- упрощение
def triangles(F, T):
    A = [(f[0], f[i], f[i + 1]) for f in F for i in range(1, len(f) - 1)]; B = [(t[0], t[i], t[i + 1]) for t in T for i in range(1, len(t) - 1)]; return np.array(A), np.array(B)


def normals(P, A):
    N = np.zeros_like(P); a, b, c = P[A[:, 0]], P[A[:, 1]], P[A[:, 2]]; f = np.cross(b - a, c - a)
    for i in range(3): np.add.at(N, A[:, i], f)
    return unit(N)


def islands(B):
    """Куски развёртки: треугольники с общими точками развёртки — один кусок."""
    up = np.arange(B.max() + 1)
    def top(i):
        while up[i] != i: up[i] = up[up[i]]; i = up[i]
        return i
    for a, b, c in B: a, b, c = top(a), top(b), top(c); up[b] = a; up[c] = a
    r = np.array([top(i) for i in B[:, 0]]); return np.unique(r, return_inverse=True)[1]


def bary(p, T):
    A, B, C = T; v0, v1, v2 = B - A, C - A, p - A; d00, d01, d11, d20, d21 = v0 @ v0, v0 @ v1, v1 @ v1, v2 @ v0, v2 @ v1; q = d00 * d11 - d01 * d01
    if abs(q) < 1e-18: return np.array([1., 0, 0])
    v = (d11 * d20 - d01 * d21) / q; w = (d00 * d21 - d01 * d20) / q; b = np.clip([1 - v - w, v, w], 0, 1); return b / b.sum()


class Mesh:
    """Готовые треугольники: у каждого угла точка, нормаль, развёртка, веса и метки (вид поверхности, набор)."""
    def __init__(s, P, N, U, W, T, zone, kit): s.P, s.N, s.U, s.W, s.T = P, N, U, W, T; s.zone = np.full(len(P), zone) if np.isscalar(zone) else zone; s.kit = np.full(len(P), kit) if np.isscalar(kit) else kit

    @staticmethod
    def join(L):
        b = np.cumsum([0] + [len(m.P) for m in L]); return Mesh(*[np.concatenate([getattr(m, k) for m in L]) for k in ('P', 'N', 'U', 'W')], np.concatenate([m.T + b[i] for i, m in enumerate(L)]), np.concatenate([m.zone for m in L]), np.concatenate([m.kit for m in L]))


def thin(p, count, zone, kit, tile=None, keep=None, near=None):
    """Кусок фигуры → Mesh примерно из count треугольников. Нормали, развёртку и веса берём с подробной сетки, причём
    с того же куска развёртки: иначе на швах картинка рвётся. keep(P) — где подробности важнее, near — чужая исходная сетка"""
    A, B = triangles(p.F, p.T); N = normals(p.P, A); q = near or p; k = min(1., count / len(A)); V, t = p.P, A
    if k < .98:
        me = bpy.data.meshes.new('t'); me.from_pydata(p.P.tolist(), [], A.tolist()); ob = bpy.data.objects.new('t', me); bpy.context.scene.collection.objects.link(ob); d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = k; d.use_collapse_triangulate = True
        if keep is not None:
            g = ob.vertex_groups.new(name='k'); w = np.clip(keep(p.P), 0, 1)
            for i in np.nonzero(w > .01)[0]: g.add([int(i)], float(w[i]), 'REPLACE')
            d.vertex_group = 'k'; d.invert_vertex_group = True; d.vertex_group_factor = 1.
        e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); e.calc_loop_triangles(); V = np.array([v.co[:] for v in e.vertices]); t = np.array([x.vertices[:] for x in e.loop_triangles]); bpy.data.objects.remove(ob)
    isl = islands(B); trees = {}; whole = BVHTree.FromPolygons(p.P.tolist(), A.tolist(), all_triangles=True); out = []; tag = []
    if k < .98: V = np.array([x + np.clip(np.array(whole.find_nearest(Vector(x))[0]) - x, -.02, .02) * .8 for x in V])      # упроститель иногда выбрасывает вершину наружу
    def tree(i):
        if i not in trees: s = np.nonzero(isl == i)[0]; trees[i] = (BVHTree.FromPolygons(p.P.tolist(), A[s].tolist(), all_triangles=True), s)
        return trees[i]
    for f in t:
        c = V[f]; m = c.mean(0); h = whole.find_nearest(Vector(m)); bv, s = tree(isl[h[2]])
        for v, x in zip(f, c):
            r = bv.find_nearest(Vector(x * .97 + m * .03)); j = s[r[2]]; b = bary(np.array(r[0]), p.P[A[j]]); out.append((x, b @ N[A[j]], b @ p.U[B[j]], b @ p.W[A[j]])); tag.append((int(v), int(isl[h[2]])))
    # одна вершина — одна точка развёртки на куске. Две их только там, где кусок сшит сам с собой
    P, N, U, W = [np.array([o[i] for o in out]) for i in range(4)]; seen = {}; inv = np.zeros(len(out), int); own = []
    for i, g in enumerate(tag):
        for q in seen.setdefault(g, []):
            if np.abs(U[own[q][0]] - U[i]).max() < .035: own[q].append(i); inv[i] = q; break
        else: seen[g].append(len(own)); inv[i] = len(own); own.append([i])
    P, N, U, W = [np.array([a[q].mean(0) for q in own]) for a in (P, unit(N), U, W)]; return Mesh(P, unit(N), U if tile is None else tile(U), W, inv.reshape(-1, 3), zone, kit)


# ---------- кости, которые крутит игра
BONES = ['hips', 'waist', 'chest', 'neck', 'head', 'clavL', 'armL', 'foreL', 'handL', 'clavR', 'armR', 'foreR', 'handR', 'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR', 'prop']
UP = [-1, 0, 1, 2, 3, 2, 5, 6, 7, 2, 9, 10, 11, 0, 13, 14, 15, 0, 17, 18, 19, 12]
HEAD = {'hips': 'spine05', 'waist': 'spine04', 'chest': 'spine02', 'neck': 'neck01', 'head': 'head', 'clav': 'clavicle', 'arm': 'upperarm01', 'fore': 'lowerarm01', 'hand': 'wrist', 'thigh': 'upperleg01', 'shin': 'lowerleg01', 'foot': 'foot', 'toe': 'toe1-1'}


def bone(n):
    """К какой игровой кости относится кость исходного скелета."""
    s = n[-1] if n[-2:] in ('.L', '.R') else ''; b = n[:-2] if s else n; i = BONES.index
    if b in ('root', 'pelvis', 'spine05'): return i('hips')
    if b in ('spine04', 'spine03'): return i('waist')
    if b in ('spine02', 'spine01', 'breast'): return i('chest')
    if b.startswith('neck'): return i('neck')
    if b in ('clavicle', 'shoulder01'): return i('clav' + s)
    if b.startswith('upperarm'): return i('arm' + s)
    if b.startswith('lowerarm'): return i('fore' + s)
    if b.startswith(('wrist', 'metacarpal', 'finger')): return i('hand' + s)
    if b.startswith('upperleg'): return i('thigh' + s)
    if b.startswith('lowerleg'): return i('shin' + s)
    if b == 'foot': return i('foot' + s)
    if b.startswith('toe'): return i('toe' + s)
    return i('head')


def few(man, W):
    """Веса ста шестидесяти костей → веса игровых."""
    M = np.zeros((len(man.names), len(BONES))); M[np.arange(len(man.names)), [bone(n) for n in man.names]] = 1; return W @ M
def one(n, k): W = np.zeros((n, len(BONES))); W[:, BONES.index(k)] = 1; return W


# ---------- то, чего у MakeHuman нет: капюшон, жилет, фуражка, каска, зонт, полы плаща, телефон, жезл
def shell(P, voxel=.012, grow=.012, soft=8):
    """Гладкая оболочка вокруг точек."""
    import bmesh
    bm = bmesh.new(); [bm.verts.new(p) for p in P]; r = bmesh.ops.convex_hull(bm, input=bm.verts); bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context='VERTS'); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new('s'); bm.to_mesh(me); bm.free(); return remesh(me, voxel, grow, soft)


def remesh(me, voxel, grow, soft):
    ob = bpy.data.objects.new('s', me); bpy.context.scene.collection.objects.link(ob); a = ob.modifiers.new('r', 'REMESH'); a.mode = 'VOXEL'; a.voxel_size = voxel; b = ob.modifiers.new('s', 'SMOOTH'); b.iterations = soft; b.factor = .5; c = ob.modifiers.new('d', 'DISPLACE'); c.strength = grow; c.mid_level = 0
    e = ob.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); V = np.array([v.co[:] for v in e.vertices]); F = [list(p.vertices) for p in e.polygons]; bpy.data.objects.remove(ob); return V, F


def clip(V, F, W, field):
    """Срезать сетку там, где field(точка) меньше нуля. Край выходит ровным, а не лесенкой по граням."""
    V, W = [list(map(np.asarray, x)) for x in (V, W)]; s = [float(field(p)) for p in V]; new = {}; out = []
    def mid(a, b):
        k = (min(a, b), max(a, b))
        if k not in new: t = s[a] / (s[a] - s[b]); V.append(V[a] + (V[b] - V[a]) * t); W.append(W[a] + (W[b] - W[a]) * t); new[k] = len(V) - 1
        return new[k]
    for f in F:
        g = []
        for a, b in zip(f, f[1:] + f[:1]):
            if s[a] >= 0: g.append(a)
            if (s[a] >= 0) != (s[b] >= 0): g.append(mid(a, b))
        if len(g) > 2: out.append(g)
    return np.array(V), out, np.array(W)


def piece(name, V, F, W, uv, tex=None):
    """Своя сетка → Piece: развёртка задана функцией от точки, у каждой грани она своя, чтобы не рвалась на швах."""
    U = []; T = []
    for f in F:
        c = V[f].mean(0); T.append(list(range(len(U), len(U) + len(f)))); U += [uv(V[i], c) for i in f]
    # одинаковые точки развёртки склеиваем: по ним ищутся куски
    U = np.array(U); q, inv = np.unique(np.round(U, 5), axis=0, return_inverse=True); inv = inv.reshape(-1); return Piece(name, V, F, [[int(inv[i]) for i in t] for t in T], q, W, tex)


def lathe(prof, a, b, n, c=(0, 0, 0), arc=(0, 360)):
    """Тело вращения с овальным сечением: профиль (радиус, высота)."""
    V = []; F = []; m = len(prof); full = arc[1] - arc[0] >= 360; k = n if full else n + 1
    for i in range(k):
        t = math.radians(arc[0] + (arc[1] - arc[0]) * i / n)
        for r, z in prof: V.append((c[0] + a * r * math.cos(t), c[1] + b * r * math.sin(t), c[2] + z))
    for i in range(n):
        for j in range(m - 1): p, q = i * m + j, (i + 1) % k * m + j; F.append([p, q, q + 1, p + 1])
    return np.array(V), F


def tube(P, r, n=8):
    """Трубка вдоль ломаной."""
    P = np.array(P, float); V = []; F = []; D = unit(np.gradient(P, axis=0)); a = np.array([1., 0, 0]) if abs(D[0][0]) < .9 else np.array([0, 1., 0]); r = np.broadcast_to(r, len(P))
    for i, p in enumerate(P):
        a = unit(a - D[i] * (a @ D[i])); b = np.cross(D[i], a); V += [p + r[i] * (math.cos(t) * a + math.sin(t) * b) for t in np.arange(n) * 2 * math.pi / n]
    for i in range(len(P) - 1):
        for j in range(n): F.append([i * n + j, i * n + (j + 1) % n, (i + 1) * n + (j + 1) % n, (i + 1) * n + j])
    F += [list(range(n))[::-1], [(len(P) - 1) * n + j for j in range(n)]]; return np.array(V), F


# ---------- фигуры
ZONE = dict(face=0, hand=1, eye=2, hair=3, top=4, pants=5, shoe=6, vest=7, cap=8, brolly=9, dark=10, glow=11, rod=12, shirt=13)
KIT = dict(all=0, jacket=1, suit=2, hairA=3, hairB=4, hood=5, cap=6, helmet=7, vest=8, skirt=9, brolly=10, phone=11, rod=12, beanie=13)
CLOTHES = 'pack/clothes/'; HAIR = 'pack/hair/'; SKIN = 'pack/skins/'
# клетки атласа 4×3: что где лежит. Лица и причёски стоят рядом, чтобы игра меняла их сдвигом
TILES = dict(jacket=0, suit=1, cloth=2, small=3, faceA=4, faceB=5, faceC=6, faceD=7, short=8, slick=9, bob=10, long=11)
FACE = (.641, .149, .994, .818); PALM = {'R': (.36, .01, .556, .198), 'L': (.568, .01, .764, .198)}
MAN = [('universal-male-young-averagemuscle-averageweight', 1), ('caucasian-male-young', 1)]
WOMAN = [('universal-female-young-averagemuscle-averageweight', 1), ('caucasian-female-young', 1)]


def cell(name, box=(0, 0, 1, 1), sub=(0, 0, 1, 1)):
    """Развёртка куска → клетка атласа: box — какая часть исходной картинки нужна, sub — куда внутри клетки."""
    i = TILES[name]; x, y = i % 4, i // 4; m = .004
    def f(U):
        q = (U - np.array(box[:2])) / (np.array(box[2:]) - np.array(box[:2])); q = np.clip(q, 0, 1) * (1 - 2 * m) + m; q = np.array(sub[:2]) + q * (np.array(sub[2:]) - np.array(sub[:2])); return (np.array([x, y]) + q) / [4, 3]
    return f
def flat(name, sub): c = cell(name, sub=sub); return lambda U: c(np.full((len(U), 2), .5))


def parts(p):
    """Номер связного куска для каждой грани."""
    up = np.arange(len(p.P))
    def top(i):
        while up[i] != i: up[i] = up[up[i]]; i = up[i]
        return i
    for f in p.F:
        a = top(f[0])
        for i in f[1:]: up[top(i)] = a
    r = np.array([top(f[0]) for f in p.F]); return np.unique(r, return_inverse=True)[1]
def only(p, k): q = p.copy(); i = np.nonzero(k)[0]; q.F = [q.F[j] for j in i]; q.T = [q.T[j] for j in i]; return q.clean()


class Figure:
    """Одетый человек: все варианты одежды сразу. kit отличает, что из этого надето."""
    def __init__(s, woman):
        s.woman = woman; m = s.man = Human(WOMAN if woman else MAN); C = CLOTHES; s.raw = {}
        w = lambda n, k, **a: s.raw.__setitem__(k, m.wear(f'{n}/{n.split("/")[-1]}.mhclo', k, **a))
        w(C + 'male_casualsuit05', 'jacket'); w(C + ('shoes06' if woman else 'shoes03'), 'shoes')
        if not woman: w(C + 'male_elegantsuit01', 'suit', hide=False)
        for k, n in (('hairA', 'ponytail01' if woman else 'short02'), ('hairB', 'long01' if woman else 'short04')): w(HAIR + n, k, hide=False)
        w('pack/eyes/low-poly', 'eyes', hide=False); b = m.body(None); g = few(m, b.W).argmax(1); f0 = np.array([f[0] for f in b.F]); hand = np.isin(g[f0], [BONES.index(k) for k in ('handL', 'handR', 'foreL', 'foreR')])
        isl = np.array([t[0] for t in b.T]); u = b.U[isl]; face = ~hand & ((u[:, 0] > .6) & (u[:, 1] > .14) | (u[:, 1] > .87))          # рот и глазницы изнутри не нужны
        s.raw['face'] = only(b, face); s.raw['handR'] = only(b, hand & (b.P[f0, 0] > 0)); s.raw['handL'] = only(b, hand & (b.P[f0, 0] < 0)); s.lift = -min(0, s.raw['shoes'].P[:, 2].min())

    def pose(s, p):
        """Все куски в позе p. Возвращает новые куски с весами игровых костей."""
        out = {}
        for k, q in s.raw.items():
            r = q.copy(); r.P = p.skin(q.P, q.W)
            if k in ('jacket', 'suit', 'handR', 'handL', 'face'): r.P = relax(q.P, r.P, q.F, 10)
            r.P[:, 2] += s.lift; r.W = few(s.man, q.W); out[k] = r
        return out

    def stand(s):
        """Стоит расслабленно, руки вдоль тела, кисти полусогнуты: из этой позы игра выводит шаг."""
        p = Pose(s.man)
        for d, k in (('R', 1), ('L', -1)):
            p.turn(f'clavicle.{d}', (0, 1, 0), k * 5); p.aim(f'upperarm01.{d}', f'lowerarm01.{d}', (k * (.10 if s.woman else .13), -.03, -1)); p.aim(f'lowerarm01.{d}', f'wrist.{d}', (k * .02, .17, -1))
            p.aim(f'upperleg01.{d}', f'lowerleg01.{d}', (k * -.015, .035, -1)); p.aim(f'lowerleg01.{d}', f'foot.{d}', (k * -.01, -.045, -1)); p.aim(f'foot.{d}', f'toe1-1.{d}', (k * .16, 1, -.26))
            p.palm(d, (k * -.35, 1, 0)); p.curl(d, (34, 46, 28) if d == 'R' else (20, 30, 18), 26 if d == 'R' else 14)
        low = min(p.at('foot.R')[2], p.at('foot.L')[2]); p.move[2] = s.man.head[s.man.id['foot.R']][2] - s.man.floor - low; return p.solve()

    def sit(s, recline=21., wheel=(0., .40, .345), radius=.185, tilt=24., hands=True):
        """За рулём. Начало координат — середина между тазобедренными суставами; wheel — центр руля от неё."""
        p = Pose(s.man); hip = (p.at('upperleg01.R') + p.at('upperleg01.L')) / 2; p.move = -hip; p.turn('root', (1, 0, 0), recline); p.turn('spine03', (1, 0, 0), -4); p.turn('spine01', (1, 0, 0), -7); p.turn('neck01', (1, 0, 0), -5); p.turn('head', (1, 0, 0), -recline + 13)
        for d, k in (('R', 1), ('L', -1)): p.leg(d, (k * .16, .74, -.26), (k * .35, .3, 1), (k * .1, .75, .5))
        C = np.array(wheel); a = math.radians(tilt); X = np.array([1., 0, 0]); V = np.array([0, math.sin(a), math.cos(a)]); Nn = np.array([0, -math.cos(a), math.sin(a)])
        for d, k in (('R', 1), ('L', -1)):
            if hands:
                r = C + radius * (k * math.cos(.26) * X + math.sin(.26) * V); p.reach(d, r + Nn * .055 + X * k * .022 - V * .035, (k * .75, -.2, -.75)); s.hold(p, d, k, r, V, Nn)
            else: p.reach(d, (k * .11, .27, .125), (k * .9, -.5, -.2)); p.aim(f'wrist.{d}', f'finger3-1.{d}', (k * -.35, .9, -.12)); p.palm(d, (k * -1, 0, .2)); p.curl(d, (16, 26, 16), 10)
        return p.solve()

    def hold(s, p, d, k, r, V, Nn):
        """Кисть обхватывает обод: ладонь лежит на нём сбоку, пальцы за ободом, большой палец сверху."""
        w = p.grip(d)[0]; p.aim(f'wrist.{d}', f'finger3-1.{d}', unit(r + V * .020 - Nn * .012 + np.array([k * .016, 0, 0]) - w)); p.palm(d, V * .9 + np.array([-k * .35, 0, 0])); p.curl(d, (52, 74, 46), 34)


def hoods(q, woman):
    """Капюшон вокруг головы и шапка: оболочка головы, у которой вырезано лицо."""
    f = q['face']; z0 = f.P[:, 2].max(); c = f.P[f.P[:, 2] > z0 - .24]; cy = float(np.median(c[:, 1])); neck = f.P[f.P[:, 2] < z0 - .235]; back = np.array([(x, cy - .105 + abs(x) * .25, z0 - .275) for x in np.linspace(-.115, .115, 9)]); low = np.array([(x, cy + .02, z0 - .27) for x in (-.105, .105)])
    V, F = shell(np.concatenate([c, back, low, c[c[:, 2] > z0 - .05] + np.array([0, -.012, .014])]), .011, .013, 10); W = np.zeros((len(V), len(BONES))); h = smooth(z0 - .27, z0 - .17, V[:, 2]); W[:, BONES.index('head')] = h; W[:, BONES.index('neck')] = (1 - h) * .55; W[:, BONES.index('chest')] = (1 - h) * .45
    front = cy + .073; V, F, W = clip(V, F, W, lambda c: front - .050 * (1 - smooth(z0 - .23, z0 - .09, c[2])) + .010 * smooth(z0 - .07, z0, c[2]) - c[1]); hood = piece('hood', V, F, W, lambda p, c: (.5 + p[0] * 1.1 + (p[1] - cy) * .8, .5 + (p[2] - z0 + .14) * 1.4)).clean()
    brow = z0 - .098; V, F = shell(c, .011, .006, 8); V, F, W = clip(V, F, one(len(V), 'head'), lambda c: c[2] - brow - (c[1] - cy) * .16 + .03); cap = piece('beanie', V, F, W, lambda p, c: (.5 + math.atan2(p[0], p[1] - cy) / 6.5, .5 + (p[2] - z0 + .06) * 3)).clean()
    return hood, cap, (cy, z0)


def hats(q, at):
    """Фуражка инспектора и каска дорожника."""
    cy, z0 = at; f = q['face']; b = f.P[np.abs(f.P[:, 2] - (z0 - .085)) < .012]; a, d = np.abs(b[:, 0]).max() + .008, (b[:, 1].max() - b[:, 1].min()) / 2 + .010; y = (b[:, 1].max() + b[:, 1].min()) / 2; z = z0 - .085
    V, F = lathe([(1.0, 0), (1.01, .034), (1.10, .046), (1.27, .074), (1.26, .082), (.9, .100), (.45, .104), (.02, .104)], a, d, 28, (0, y, z)); V[:, 2] += (V[:, 1] - y) * .22 * smooth(z + .03, z + .08, V[:, 2])
    N = len(V); arc = np.linspace(math.radians(18), math.radians(162), 13); vis = [(a * k * math.cos(t), y + d * k * math.sin(t) + o * math.sin(t), z + .004 - o * .55 * math.sin(t)) for t in arc for k, o in ((1.0, 0), (1.0, .028), (.98, .052))]; V = np.concatenate([V, np.array(vis)]); F = F + [[N + i * 3 + j, N + i * 3 + j + 1, N + i * 3 + j + 4, N + i * 3 + j + 3] for i in range(12) for j in range(2)]
    cap = piece('cap', V, F, one(len(V), 'head'), lambda p, c: (.25 if c[2] > z + .036 or c[1] < y + d * .98 and c[2] > z + .03 else .75 if c[2] > z + .002 and c[1] < y + d + .01 else .5, .5))
    V, F = lathe([(1.10, -.004), (1.16, -.002), (1.10, .010), (1.08, .05), (.97, .085), (.74, .112), (.40, .127), (.02, .131)], a + .012, d + .014, 26, (0, y, z - .004)); fr = V[:, 1] > y + d * .9; V[fr & (V[:, 2] < z + .008), 1] += .030; hel = piece('helmet', V, F, one(len(V), 'head'), lambda p, c: (.25, .5)); return cap, hel


def vests(q):
    """Светоотражающий жилет: свободная оболочка туловища поверх куртки, вырезы для головы и рук."""
    j = q['jacket']; arm = j.W[:, [BONES.index(k) for k in ('armL', 'armR', 'foreL', 'foreR', 'handL', 'handR')]].sum(1); top = j.P[:, 2].max(); hem = j.P[(arm > .9), 2].min(); half = np.abs(j.P[(arm < .05) & (np.abs(j.P[:, 2] - (top - .32)) < .03), 0]).max(); low = top - .66
    P = j.P[(arm < .45) & (j.P[:, 2] > low) & (np.abs(j.P[:, 0]) < half + .012) & (j.P[:, 2] < top - .035)]; V, F = shell(P, .016, .011, 7); near = np.array([int(np.argmin(np.linalg.norm(j.P - p, axis=1))) for p in V]); cy = (V[:, 1].max() + V[:, 1].min()) / 2; z0, z1 = V[:, 2].min(), V[:, 2].max()
    def field(c):
        x, z = abs(c[0]), c[2]; neck = .30 if c[1] > cy else .085; hole = x - .030 - .075 * smooth(z1 - neck - .02, z1 - .02, z) if z > z1 - neck - .02 else 1; edge = half - .034 - .012 * smooth(top - .30, top - .2, z) - x if z > top - .32 else 1
        return min(z - z0 - .012, hole, edge, 1)
    V, F, W = clip(V, F, j.W[near], field); return piece('vest', V, F, W, lambda p, c: ((.25 if c[1] > cy else .75) + p[0] * (1.05 if c[1] > cy else -1.05), (p[2] - z0) / (z1 - z0))).clean()


def skirts(q):
    """Полы плаща: продолжают подол куртки почти до колен."""
    j = q['jacket']; hem = .80 if j.P[:, 2].max() > 1.45 else .76; P = j.P[(j.P[:, 2] > hem + .02) & (j.P[:, 2] < hem + .17) & (np.abs(j.P[:, 0]) < .24)]; k = j.W[:, [BONES.index(x) for x in ('armL', 'armR', 'foreL', 'foreR', 'handL', 'handR')]].sum(1); P = j.P[(j.P[:, 2] > hem) & (j.P[:, 2] < hem + .2) & (k < .1)]
    n = 30; t = np.linspace(0, 2 * math.pi, n, endpoint=False); D = np.stack([np.cos(t), np.sin(t)], 1); c = P[:, :2].mean(0); r = np.array([((P[:, :2] - c) @ d).max() for d in D]); R = np.array([min(r[i] / max(1e-3, D[i] @ d) for i in range(n) if D[i] @ d > .4) for d in D]) + .010; z1 = hem + .19; V = []; W = []; I = BONES.index; m = 9
    for a in range(m):
        k = a / (m - 1); z = z1 - (z1 - .50) * k; fold = .010 * k * np.sin(t * 7 + 1.3) + .007 * k * np.sin(t * 12)
        for i in range(n):
            x, y = c + D[i] * (R[i] * (1 + .16 * k) + fold[i]); V.append((x, y, z)); w = np.zeros(len(BONES)); leg = smooth(0, .55, k) * .92; s = float(smooth(-.10, .10, x)); low = .45 * smooth(.62, 1., k); w[I('hips')] = 1 - leg; w[I('thighR')] = leg * s * (1 - low); w[I('thighL')] = leg * (1 - s) * (1 - low); w[I('shinR')] = leg * s * low; w[I('shinL')] = leg * (1 - s) * low; W.append(w)
    F = [[a * n + i, a * n + (i + 1) % n, (a + 1) * n + (i + 1) % n, (a + 1) * n + i][::-1] for a in range(m - 1) for i in range(n)]; V = np.array(V); W = np.array(W)
    return piece('skirt', V, F, W, lambda p, c: (.5 + p[0] * 1.3, (p[2] - .48) * 1.7))


def things(q, p, man, lift):
    """Зонт на своей кости, телефон в левой руке, жезл в правой."""
    up = np.array([0, 0, lift]); H = {d: (lambda g: (g[0] + up, *g[1:]))(p.grip(d)) for d in 'RL'}      # запястье, к пальцам, к указательному, из ладони
    w, u, a, n = H['R']; grip = w + u * .092 + n * .026; o = {}
    # зонт: купол из восьми клиньев, спицы, ручка. Стоит вертикально в кулаке
    R = .53; V = [(0, 0, .80)]; F = []; m = 6; k = 48
    for r in range(1, m + 1):
        for i in range(k):
            t = i / k * 2 * math.pi; e = abs((i / k * 8) % 1 - .5) * 2; x = r / m; V.append((R * x * math.cos(t) * (1 - .055 * (1 - e) * x), R * x * math.sin(t) * (1 - .055 * (1 - e) * x), .80 - .20 * x ** 2.2 - .018 * (1 - e) * x))
    for i in range(k): F.append([0, 1 + i, 1 + (i + 1) % k])
    for r in range(m - 1):
        for i in range(k): F.append([1 + r * k + i, 1 + (r + 1) * k + i, 1 + (r + 1) * k + (i + 1) % k, 1 + r * k + (i + 1) % k])
    V = np.array(V) + grip; o['brolly'] = piece('brolly', V, F, one(len(V), 'prop'), lambda p, c: (.5, .5)); L = [tube([(0, 0, -.10), (0, 0, .84)], .005, 6), tube([(0, 0, -.12), (0, 0, .03)], .013, 8)]; V = []; F = []; b = 0
    for v, f in L: V.append(v); F += [[i + b for i in g] for g in f]; b += len(v)
    V = np.concatenate(V) + grip; o['pole'] = piece('pole', V, F, one(len(V), 'prop'), lambda p, c: (.5, .5))
    # жезл
    v, f = tube([grip - a * .07, grip + a * .06, grip + a * .07, grip + a * .46, grip + a * .47], [.013, .013, .017, .017, .008], 10); o['rod'] = piece('rod', v, f, one(len(v), 'handR'), lambda p, c: (float((c - grip) @ a), .5))
    # телефон
    w, u, a, n = H['L']; c = w + u * .105 + n * .030; B = np.array([a * .037, u * .077, n * .004]); v = np.array([c + sx * B[0] + sy * B[1] + sz * B[2] for sz in (-1, 1) for sy in (-1, 1) for sx in (-1, 1)]); f = [[0, 2, 3, 1], [0, 1, 5, 4], [2, 6, 7, 3], [0, 4, 6, 2], [1, 3, 7, 5]]
    o['phone'] = piece('phone', v, f, one(8, 'handL'), lambda p, c: (.5, .5)); v = np.array([c + sx * B[0] * .94 + sy * B[1] * .96 + n * .0045 for sx, sy in ((-1, -1), (1, -1), (1, 1), (-1, 1))]); o['screen'] = piece('screen', v, [[0, 1, 2, 3]], one(4, 'handL'), lambda p, q: ((p - c) @ a / .074 + .5, (p - c) @ u / .154 + .5)); return o, grip, H


# ---------- атлас
def image(path):
    im = bpy.data.images.load(os.path.join(SRC, path), check_existing=True); w, h = im.size; a = np.empty(w * h * 4, np.float32); im.pixels.foreach_get(a); return a.reshape(h, w, 4)
def shrink(a, w, h):
    """Среднее по площади: мелкая фактура не рябит."""
    H, W = a.shape[:2]; c = np.zeros((H + 1, W + 1, a.shape[2])); c[1:, 1:] = a.astype(np.float64).cumsum(0).cumsum(1); y = np.linspace(0, H, h + 1); x = np.linspace(0, W, w + 1); y0, x0 = np.minimum(np.round(y[:-1]).astype(int), H - 1), np.minimum(np.round(x[:-1]).astype(int), W - 1); y1, x1 = np.maximum(np.round(y[1:]).astype(int), y0 + 1), np.maximum(np.round(x[1:]).astype(int), x0 + 1); s = c[y1][:, x1] - c[y0][:, x1] - c[y1][:, x0] + c[y0][:, x0]; return (s / ((y1 - y0)[:, None] * (x1 - x0)[None])[..., None]).astype(np.float32)
def crop(a, box): H, W = a.shape[:2]; return a[int(box[1] * H):int(math.ceil(box[3] * H)), int(box[0] * W):int(math.ceil(box[2] * W))]


def letters(text, w, h):
    """Надпись трафаретом: 1 — буква."""
    c = bpy.data.curves.new('t', 'FONT'); c.body = text; o = bpy.data.objects.new('t', c); bpy.context.scene.collection.objects.link(o); e = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); e.calc_loop_triangles(); V = np.array([v.co[:2] for v in e.vertices]); T = [t.vertices[:] for t in e.loop_triangles]; bpy.data.objects.remove(o)
    V = (V - V.min(0)) / (V.max(0) - V.min(0)) * [w, h]; y, x = np.mgrid[0:h, 0:w] + .5; out = np.zeros((h, w), np.float32)
    for t in T:
        a, b, c = V[list(t)]; d = lambda p, q: (q[0] - p[0]) * (y - p[1]) - (q[1] - p[1]) * (x - p[0]); s = np.stack([d(a, b), d(b, c), d(c, a)]); out[(s >= 0).all(0) | (s <= 0).all(0)] = 1
    return out


def brows(a, fig, path):
    """Брови лежат отдельной карточкой: переносим их на кожу."""
    m = fig.man; p = m.wear(path, 'brow', hide=False); im = image(os.path.splitext(path)[0] + '.png'); A, B = triangles(p.F, p.T); tree = BVHTree.FromPolygons(p.P.tolist(), A.tolist(), all_triangles=True); f = fig.raw['face']; FA, FB = triangles(f.F, f.T); lo, hi = p.P.min(0) - .006, p.P.max(0) + .006; H, W = a.shape[:2]
    for t, u in zip(FA, FB):
        c = f.P[t]
        if (c.max(0) < lo).any() or (c.min(0) > hi).any(): continue
        q = f.U[u] * [W, H]; x0, y0 = np.floor(q.min(0)).astype(int); x1, y1 = np.ceil(q.max(0)).astype(int)
        for y in range(max(0, y0), min(H, y1 + 1)):
            for x in range(max(0, x0), min(W, x1 + 1)):
                b = bary(np.array([x + .5, y + .5, 0]), np.concatenate([q, np.zeros((3, 1))], 1)); h = tree.find_nearest(Vector(b @ c))
                if h[0] is None or h[3] > .0055: continue
                k = bary(np.array(h[0]), p.P[A[h[2]]]); v = k @ p.U[B[h[2]]]; z = im[min(im.shape[0] - 1, int(v[1] % 1 * im.shape[0])), min(im.shape[1] - 1, int(v[0] % 1 * im.shape[1]))]; a[y, x, :3] = a[y, x, :3] * (1 - z[3] * .55) + np.array([.16, .11, .08]) * z[3] * .55


def weave(n=512):
    """Гладкая ткань плаща с мягкими складками и вязка шапки."""
    y, x = (np.mgrid[0:n, 0:n] + .5) / n; r = np.random.default_rng(5); s = np.sin; T = 2 * math.pi; f = .345 + .055 * s(T * (x * 6 + .35 * s(T * y * .8))) + .04 * s(T * (x * 13 + .3 * s(T * y * 1.3 + 1))) + r.normal(0, .012, (n, n)); f -= .10 * np.exp(-((x - .25) / .003) ** 2)
    k = .46 + .15 * s(T * x * 44) + .05 * s(T * (y * 60 + .5 * (np.floor(x * 44) % 2))) + r.normal(0, .015, (n, n)); return np.repeat(np.where(x < .5, f, k)[..., None], 3, 2).astype(np.float32)


def atlas(figs, size=2048):
    """Краска всех фигур. У волос покрытие лежит в зелёном."""
    q = size // 4; C = np.zeros((q * 3, size, 4), np.float32); C[..., 3] = 1
    def put(name, a, sub=(0, 0, 1, 1)):
        i = TILES[name]; x, y = i % 4 * q, i // 4 * q; X0, Y0, X1, Y1 = [int(round(v * q)) for v in sub]; C[y + Y0:y + Y1, x + X0:x + X1, :a.shape[2]] = shrink(a, X1 - X0, Y1 - Y0)
    def wash(a, k):                                                    # красим одежду в игре, поэтому своего цвета у неё почти нет
        l = a[..., :3] @ np.array([.3, .6, .1], np.float32); a = a.copy(); a[..., :3] = a[..., :3] * (1 - k) + l[..., None] * k; return a
    for k, n in (('jacket', 'male_casualsuit05'), ('suit', 'male_elegantsuit01')):
        a = image(f'{CLOTHES}{n}/{n}_diffuse.png'); f = f'{CLOTHES}{n}/{n}_ao.png'
        if os.path.exists(os.path.join(SRC, f)): o = shrink(image(f)[..., :1], 512, 512); a = shrink(a, 512, 512); a[..., :3] *= .45 + .55 * o
        put(k, wash(a, .25))
    for k, n, fig, br in (('faceA', 'young_caucasian_male/young_lightskinned_male_diffuse', 0, 'eyebrow009'), ('faceB', 'middleage_caucasian_male/middleage_lightskinned_male_diffuse', 0, 'eyebrow006'), ('faceC', 'young_asian_male/young_lightskinned_male_diffuse3', 0, 'eyebrow001'), ('faceD', 'young_caucasian_female/young_lightskinned_female_diffuse', 1, 'eyebrow005')):
        a = shrink(image(f'{SKIN}{n}.png'), 2048, 2048); brows(a, figs[fig], f'pack/eyebrows/{br}/{br}.mhclo'); put(k, crop(a, FACE), (0, 0, 1, .86)); put(k, crop(a, NECK), (0, .87, 1, 1))
        if k in ('faceA', 'faceD'): i = k == 'faceD'; put('small', crop(a, PALM['R']), (.5 * i, 0, .5 * i + .25, .5)); put('small', crop(a, PALM['L']), (.5 * i + .25, 0, .5 * i + .5, .5))
    for k, n in (('short', 'short02/short02'), ('slick', 'short04/short04'), ('bob', 'ponytail01/ponytail01'), ('long', 'long01/long01')):
        a = image(f'{HAIR}{n}_diffuse.png').copy(); al = a[..., 3:]; l = (a[..., :3] @ np.array([.3, .6, .1], np.float32))[..., None]; m = float((l * al).sum() / al.sum()); a = np.concatenate([np.clip(l / m * .42, 0, 1) * al + .3 * (1 - al), al, np.clip(l / m * .42, 0, 1) * al + .3 * (1 - al)], 2); put(k, a)          # прядь в красном, покрытие в зелёном: его WebP не размывает
    put('small', image(f'{CLOTHES}shoes03/shoes03_diffuse.png'), (0, .5, .25, .75)); put('small', wash(image(f'{CLOTHES}shoes06/shoes06_diffuse.png'), .8), (.25, .5, .5, .75)); put('small', image('pack/eyes/materials/brown_eye.png'), (.5, .5, .75, .75))
    # жилет: слева перед, справа спина; лимонная ткань, две серые ленты и надпись
    v = np.zeros((128, 256, 4), np.float32); v[..., :3] = (.62, .80, .05); v[..., 3] = 1; Y = (np.arange(128) + .5) / 128; band = ((np.abs(Y - .24) < .065) | (np.abs(Y - .52) < .065)); v[band, :, :3] = .72; v[:, 126:130, :3] *= .5; v[:, 63:65, :3] *= .55; v2 = v.copy(); s = letters('ДПС', 58, 22); v[82:104, 163:221, :3] = v[82:104, 163:221, :3] * (1 - s[..., None]) + np.array([.02, .03, .12]) * s[..., None]; put('small', v, (0, .75, .5, 1)); g = np.abs(v2[..., 0] - v2[..., 2]) > .1; v2[g, :3] = v2[g, :3] * np.array([1.45, .32, .3]); put('small', v2, (.5, .75, 1, 1))
    c = np.zeros((64, 64, 4), np.float32); c[..., 3] = 1; c[:, :32, :3] = (.055, .062, .095); c[:, 32:, :3] = (.012, .012, .013); put('small', np.repeat(np.repeat(c, 2, 0), 2, 1), (.75, .5, 1, .75)); put('cloth', weave()); return C


NECK = (.262, .870, .499, .984)
def fresh(f, zone_top=True):
    """Развёртки кусков → клетки атласа: {имя: (функция, вид поверхности, набор)}."""
    w = f.woman; Z, K = ZONE, KIT; i = .5 * w; face = cell('faceD' if w else 'faceA', FACE, (0, 0, 1, .86)); neck = cell('faceD' if w else 'faceA', NECK, (0, .87, 1, 1)); skin = lambda U: np.where((U[:, 1] > .86)[:, None] & (U[:, 0] < .6)[:, None], neck(U), face(U)); hand = lambda s, x: lambda U: cell('small', PALM[s], (x, 0, x + .25, .5))(np.where(U[:, 1:] > .2, [[.51 if s == 'R' else .614, .122]], U)); r, l = hand('R', i), hand('L', i + .25)
    return dict(face=(skin, Z['face'], K['all']), handR=(r, Z['hand'], K['all']), handL=(l, Z['hand'], K['all']), eyes=(cell('small', sub=(.5, .5, .75, .75)), Z['eye'], K['all']), shoes=(cell('small', sub=(.25, .5, .5, .75) if w else (0, .5, .25, .75)), Z['shoe'], K['all']), jacket=(cell('jacket'), Z['top'], K['jacket']), suit=(cell('suit'), Z['top'], K['suit']),
                hairA=(cell('bob' if w else 'short'), Z['hair'], K['hairA']), hairB=(cell('long' if w else 'slick'), Z['hair'], K['hairB']), hood=(cell('cloth', sub=(0, 0, .5, 1)), Z['top'], K['hood']), beanie=(cell('cloth', sub=(.5, 0, 1, 1)), Z['cap'], K['beanie']), skirt=(cell('cloth', sub=(0, 0, .5, 1)), Z['top'], K['skirt']), vest=(cell('small', sub=(0, .75, .5, 1)), Z['vest'], K['vest']), cap=(cell('small', sub=(.75, .5, 1, .75)), Z['cap'], K['cap']), helmet=(cell('small', sub=(.75, .5, 1, .75)), Z['cap'], K['helmet']),
                brolly=(cell('small', sub=(.75, .5, 1, .75)), Z['brolly'], K['brolly']), pole=(cell('small', sub=(.75, .5, 1, .75)), Z['dark'], K['brolly']), phone=(cell('small', sub=(.75, .5, 1, .75)), Z['dark'], K['phone']), screen=(cell('small'), Z['glow'], K['phone']), rod=(cell('small'), Z['rod'], K['rod']))


def zones(p, m, f):
    """У куртки и костюма верх и низ красятся по-разному: какой треугольник чей, видно по связному куску."""
    n = p.name
    if n not in ('jacket', 'suit'): return m
    k = parts(p); A, _ = triangles(p.F, p.T); own = np.concatenate([[k[i]] * (len(g) - 2) for i, g in enumerate(p.F)]); lo = {i: p.P[A[own == i].reshape(-1), 2].min() for i in np.unique(own)}; hi = {i: p.P[A[own == i].reshape(-1), 2].max() for i in np.unique(own)}; leg = [i for i in lo if lo[i] < .3]; big = max((i for i in lo if i not in leg), key=lambda i: (own == i).sum(), default=-1)
    tree = BVHTree.FromPolygons(p.P.tolist(), A.tolist(), all_triangles=True); z = np.array([own[tree.find_nearest(Vector(x))[2]] for x in m.P]); m.zone = np.where(np.isin(z, leg), ZONE['pants'], np.where(z == big, ZONE['top'], ZONE['shirt'])); return m


# сколько треугольников у куска в подробной, средней и дальней копии
COUNT = dict(face=(1200, 420, 90), handR=(330, 110, 24), handL=(330, 110, 24), eyes=(90, 0, 0), shoes=(380, 150, 40), jacket=(1900, 700, 240), suit=(1750, 680, 230), hairA=(850, 330, 80), hairB=(600, 260, 70), hood=(480, 200, 60), beanie=(200, 80, 30), skirt=(420, 200, 80), vest=(460, 180, 70), cap=(380, 160, 50), helmet=(300, 140, 50), brolly=(330, 150, 48), pole=(36, 36, 18), phone=(10, 10, 0), screen=(2, 2, 0), rod=(84, 40, 20))


def build(f, q, names, lod):
    """Куски q → одна сетка нужной подробности."""
    U = fresh(f); L = []
    for n in names:
        c = COUNT[n][lod]
        if not c or n not in q: continue
        p = q[n]; p.name = n; uv, z, k = U[n]; keep = None
        if n == 'face' and lod == 0: top = p.P[:, 2].max(); y = p.P[:, 1].max(); keep = lambda P, top=top, y=y: smooth(top - .235, top - .20, P[:, 2]) * (1 - smooth(top - .10, top - .085, P[:, 2])) * smooth(y - .085, y - .045, P[:, 1])
        L.append(zones(p, thin(p, c, z, k, uv, keep), f))
    return Mesh.join(L)


def people(f):
    """Прохожий, дорожник, инспектор: одна сетка со всеми вариантами одежды. Возвращает копии трёх подробностей и точки костей."""
    p = f.stand(); q = f.pose(p); q['hood'], q['beanie'], at = hoods(q, f.woman); q['cap'], q['helmet'] = hats(q, at); q['vest'] = vests(q); q['skirt'] = skirts(q); o, grip, H = things(q, p, f.man, f.lift); q.update(o)
    names = ['face', 'handR', 'handL', 'eyes', 'shoes', 'jacket', *([] if f.woman else ['suit']), 'hairA', 'hairB', 'hood', 'beanie', 'skirt', *([] if f.woman else ['vest', 'cap', 'helmet', 'rod']), 'brolly', 'pole', 'phone', 'screen']
    up = np.array([0, 0, f.lift]); J = []
    for b in BONES:
        s = b[-1] if b[-1] in 'LR' else ''; J.append(grip if b == 'prop' else p.at(HEAD[b[:-1] if s else b] + ('.' + s if s else '')) + up)
    return [build(f, q, names, i) for i in range(3)], np.array(J), {d: [grip if d == 'R' else H[d][0] + H[d][1] * .092 + H[d][3] * .026, H[d][1], H[d][2]] for d in 'RL'}


def shadow(L):
    """Затенение: у каждого комплекта своё, иначе раскрытый зонт темнил бы плечи и тем, кто его не носит."""
    K = KIT; m = L[0]; k = m.kit[m.T[:, 0]]; O = {x: m.T[np.isin(k, (K['all'], K['suit'] if x == K['suit'] else K['jacket'], x))] for x in np.unique(m.kit)}
    for m in L:
        m.ao = np.ones(len(m.P))
        for x, t in O.items():
            s = m.kit == x
            if s.any(): m.ao[s] = bake_ao(L[0].P, t, m.P[s], m.N[s], rays=22, dist=.40, ground=False, off=.006)


def pack(m, nm):
    """Сетка → двоичный блок игры, как у руки: координаты, нормали, развёртка, вид поверхности и набор, четыре кости с весами."""
    idx = m.T.reshape(-1); seen, at = np.unique(idx, return_index=True); keep = seen[np.argsort(at)]; order = np.zeros(len(m.P), int); order[keep] = np.arange(len(keep)); idx = order[idx]; P, N, U, W = m.P[keep], m.N[keep], m.U[keep], m.W[keep]; f = lambda a: np.stack([a[:, 0], a[:, 2], -a[:, 1]], 1); P, N = f(P), f(N)
    I = np.argsort(-W, axis=1)[:, :4]; w = np.take_along_axis(W, I, 1); w /= w.sum(1, keepdims=True); w = np.round(w * 255).astype(int); w[:, 0] += 255 - w.sum(1); I[w == 0] = 0; sc = float(np.abs(P).max()); u0, u1 = U.min(0), U.max(0); us = np.maximum(u1 - u0, 1e-6); blob = b''; off = {}
    for k, a in (('pos', np.round(P / sc * 32767).astype('<i2')), ('nrm', np.round(N * 127).astype('i1')), ('uv', np.round((U - u0) / us * 65535).astype('<u2')), ('idx', idx.astype('<u2')), ('tone', np.stack([m.zone[keep], m.kit[keep], np.round(m.ao[keep] * 255), m.ao[keep] * 0], 1).astype('u1')), ('si', I.astype('u1')), ('sw', w.astype('u1'))):
        blob += b'\0' * (-len(blob) % 4); off[k] = len(blob); blob += a.tobytes()
    return dict(name=nm, skin=True, v=len(P), i=len(idx), wide=False, scale=sc, uv0=[float(x) for x in u0], uvs=[float(x) for x in us], off=off), blob + b'\0' * (-len(blob) % 4)


def picture(rgb, path, quality):
    h, w = rgb.shape[:2]; im = bpy.data.images.new('out', w, h, alpha=False); im.colorspace_settings.name = 'Non-Color'; px = np.ones((h, w, 4), np.float32); px[..., :3] = np.clip(rgb[..., :3], 0, 1); im.pixels.foreach_set(px.reshape(-1)); s = bpy.context.scene; s.view_settings.view_transform = 'Raw'; r = s.render.image_settings; r.file_format = 'WEBP'; r.color_mode = 'RGB'; r.color_depth = '8'; r.quality = quality; im.save_render(path, scene=s); bpy.data.images.remove(im)


def export(img):
    """Обе фигуры в трёх подробностях, скелет и атлас. Зовёт export.py."""
    figs = [Figure(False), Figure(True)]; picture(atlas(figs), os.path.join(img, 'people.webp'), 82); res = []; v = lambda a: [round(float(x), 4) for x in (a[0], a[2], -a[1])]; meta = dict(bones=BONES, up=UP, kit=KIT, zone=ZONE)
    for f, nm in zip(figs, ('man', 'woman')):
        L, J, H = people(f); shadow(L); res += [pack(m, 'people_' + nm + s) for m, s in zip(L, ('', '_lod', '_far'))]; meta[nm] = dict(rest=[v(j) for j in J], hand={d: [v(a) for a in h] for d, h in H.items()}, top=round(float(L[0].P[L[0].kit == 0, 2].max()), 3))
    return res, meta
