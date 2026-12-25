# Экспорт одной модели: blender -b -P export.py -- <имя> <папка>. Оси three.js: вперёд -Z, вверх +Y.
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, math, json, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import cargen as G
from sheet import Soup, soup

name, out = sys.argv[sys.argv.index('--') + 1:][:2]
bpy.ops.wm.read_factory_settings(use_empty=True)
t0 = time.time()
rng = np.random.default_rng(7)


def attr(me, n, dom=None):
    a = np.zeros(len(me.polygons), np.int32); me.attributes[n].data.foreach_get('value', a); return a


def hemi(n):
    """Направления полусферы вокруг +Z с косинусным весом."""
    i = np.arange(n) + .5; r = np.sqrt(i / n); p = i * 2.399963
    return np.stack([r * np.cos(p), r * np.sin(p), np.sqrt(1 - i / n)], 1)


def bake_ao(co, tri, pos, nrm, rays=36, dist=1.2, ground=True, off=.004):
    """Затенение точек: доля неба над ними. co и tri — сетка, которая его загораживает."""
    H = hemi(rays); ao = np.ones(len(pos)); ray = BVHTree.FromPolygons(co.tolist(), tri.tolist(), all_triangles=True).ray_cast
    a = np.where(np.abs(nrm[:, 2:3]) < .9, [[0, 0, 1.]], [[1., 0, 0]]); T = np.cross(a, nrm); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9; B = np.cross(nrm, T)
    for k in range(len(pos)):
        D = H[:, :1] * T[k] + H[:, 1:2] * B[k] + H[:, 2:] * nrm[k]; o = pos[k] + nrm[k] * off; ov = Vector(o); occ = 0.
        for d in D:
            h = ray(ov, Vector(d), dist)[3]
            if h is not None: occ += 1 - .55 * h / dist
            elif ground and d[2] < -.02 and -o[2] / d[2] < dist: occ += .8 * (1 - .6 * (-o[2] / d[2]) / dist)
        ao[k] = 1 - occ / rays
    return np.clip(ao, 0, 1)


def shade(S, pos, nrm, part, hid, rays, dist, ground):
    """Затенение по уникальным точкам. Мотор не затеняет закрытый капот, а капот — открытый мотор."""
    _, f, iv = np.unique(np.concatenate([np.round(pos * 500), np.round(nrm * 6)], 1), axis=0, return_index=True, return_inverse=True); p, n, pt = pos[f].astype(float), nrm[f].astype(float), part[f]
    deep = np.isin(pt, (G.ENG, 25)) | (hid[f] > 0); q = np.ones(len(f)); ins = np.isin(S.part, (G.ENG, 25)); shell = np.isin(S.part, (G.HOOD, G.TRUNK, G.FBUMP, G.RBUMP, 12, 13, 17, 18, 19, 20, 21, 22))
    clear = (S.mat == G.GLASS) & np.isin(S.part, (12, 13, 21, 22))                    # колпак фары света не загораживает
    q[~deep] = bake_ao(S.P, S.T[~ins & ~clear], p[~deep], n[~deep], rays, dist, ground)
    if deep.any(): q[deep] = .22 + .78 * bake_ao(S.P, S.T[~shell], p[deep], n[deep], max(12, rays // 2), dist * .6, ground)
    return q[iv.reshape(-1)]


def pack(S, nm, ao=True, rays=36, dist=1.2, ground=True):
    """Суп → двоичный блок игры: одинаковые углы склеены, числа ужаты до 16 и 8 бит."""
    c = S.T.reshape(-1); m3 = lambda a: np.repeat(a, 3); P, N, UV = S.P[c].astype(np.float32), S.N[c], S.UV[c]; mat, part, hid = m3(S.mat), m3(S.part), m3(S.hid)
    key = np.concatenate([np.round(P * 2e4), np.round(N * 127), np.round(UV * 4096), np.stack([mat, part, hid], 1)], 1).astype(np.int64)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); idx = inv.reshape(-1); pos, nrm, uu, mm, pp, hh = P[first], N[first], UV[first], mat[first], part[first], hid[first]
    a = shade(S, pos, nrm, pp, hh, rays, dist, ground) if ao else np.ones(len(pos))
    seen, at = np.unique(idx, return_index=True); keep = seen[np.argsort(at)]; order = np.empty(len(pos), np.int64); order[keep] = np.arange(len(keep)); idx = order[idx]             # порядок вершин под кэш
    pos, nrm, uu, mm, a = pos[keep], nrm[keep], uu[keep], mm[keep], a[keep]; pp = pp[keep] + 128 * ((hh[keep] > 0) | np.isin(pp[keep], (G.ENG, 25)))                         # старший бит: деталь видна, только когда что-то открылось
    p3 = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], 1); n3 = np.stack([nrm[:, 0], nrm[:, 2], -nrm[:, 1]], 1); sc = float(np.abs(p3).max()); u0, u1 = uu.min(0), uu.max(0); us = np.maximum(u1 - u0, 1e-6); wide = len(p3) > 65535; blob = b''; off = {}
    for k, arr in (('pos', np.round(p3 / sc * 32767).astype('<i2')), ('uv', np.round((uu - u0) / us * 65535).astype('<u2')), ('idx', idx.astype('<u4' if wide else '<u2')), ('nrm', np.round(n3 * 127).astype('i1')), ('ids', np.stack([mm, pp, np.round(a * 255).astype(int)], 1).astype('u1'))):
        blob += b'\0' * (-len(blob) % 4); off[k] = len(blob); blob += arr.tobytes()
    blob += b'\0' * (-len(blob) % 4)
    return dict(name=nm, v=len(p3), i=len(idx), wide=wide, scale=sc, uv0=[float(x) for x in u0], uvs=[float(x) for x in us], off=off, min=p3.min(0).tolist(), max=p3.max(0).tolist()), blob


def lod(S, count, drop=(G.ENG,)):
    """Упрощённая копия на count треугольников: каждое вещество отдельно, нормали берём у исходной поверхности."""
    k = ~np.isin(S.part, drop) & (S.hid == 0); T, mat, part = S.T[k], S.mat[k], S.part[k]; ratio = count / len(T); R = Soup()
    for g in np.unique(mat * 64 + part):
        m, p = int(g) // 64, int(g) % 64; t = T[(mat == m) & (part == p)]; u, inv = np.unique(np.round(S.P[t.reshape(-1)] * 5e3), axis=0, return_inverse=True); inv = inv.reshape(-1, 3); first = np.zeros(len(u), int); first[inv.reshape(-1)] = t.reshape(-1); V = S.P[first]
        inv = inv[(inv[:, 0] != inv[:, 1]) & (inv[:, 1] != inv[:, 2]) & (inv[:, 0] != inv[:, 2])]
        if not len(inv): continue
        me = bpy.data.meshes.new('lod'); me.from_pydata(V.tolist(), [], inv.tolist()); o = G.link(bpy.data.objects.new('lod', me)); d = o.modifiers.new('d', 'DECIMATE'); keep = {G.TIRE: 1.4, G.RIM: 1.2, G.HEAD: 1.3, G.TAIL: 1.3, G.GLASS: .7, G.INNER: .5, G.UNDER: .6}.get(m, 1.); d.ratio = min(1, max(ratio * keep, 14 / len(inv))); d.use_collapse_triangulate = True; o = G.apply_mods(o); me = o.data; me.calc_loop_triangles()
        q = np.array([v.co[:] for v in me.vertices]); f = np.array([x.vertices[:] for x in me.loop_triangles]).reshape(-1, 3); bpy.data.objects.remove(o)
        if not len(f): continue
        tree = BVHTree.FromPolygons(S.P.tolist(), t.tolist(), all_triangles=True); c = q[f]; fn = np.cross(c[:, 1] - c[:, 0], c[:, 2] - c[:, 0]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12); P, N, U = [], [], []
        for i in range(len(f)):
            for j in range(3):
                x = c[i, j] * .985 + c[i].mean(0) * .015; h = tree.find_nearest(Vector(x)); w = t[h[2]]; A = S.P[w]; b = np.linalg.lstsq(np.vstack([A.T, np.ones(3)]), np.append(np.array(h[0]), 1), rcond=None)[0]; b = np.clip(b, 0, 1); b /= b.sum(); n = b @ S.N[w]; n /= max(np.linalg.norm(n), 1e-9)
                P.append(c[i, j]); N.append(n if n @ fn[i] > .2 else fn[i]); U.append(b @ S.UV[w])
        R.add(np.array(P), np.array(N), np.arange(len(P)).reshape(-1, 3), m, p, 0, np.array(U))
    return R


def thin(P, T, N, UV, W, tone, ao, mat, keep={0: .30, 1: .42}):
    """Меньше треугольников там, где ровно. Всё остальное переносим с подробной сетки по ближайшей точке."""
    out = [[] for _ in range(8)]; base = 0
    for m in np.unique(mat):
        s = np.nonzero(mat == m)[0]; new = np.full(len(P), -1); new[s] = np.arange(len(s)); t = new[T[mat[T[:, 0]] == m]]; p, a = P[s], [N[s], UV[s], W[s], tone[s], ao[s]]
        if m in keep:
            me = bpy.data.meshes.new('thin'); me.from_pydata(p.tolist(), [], t.tolist()); ob = G.link(bpy.data.objects.new('thin', me)); g = ob.vertex_groups.new(name='k'); q = np.clip(tone[s][:, 2] * .6 + np.abs(tone[s][:, 0] - .5) * -1.2 + .6, 0, 1) if m == 0 else np.zeros(len(s))
            for i in range(len(s)): g.add([i], float(q[i]), 'REPLACE')
            d = ob.modifiers.new('d', 'DECIMATE'); d.ratio = keep[m]; d.use_collapse_triangulate = True; d.vertex_group = 'k'; d.invert_vertex_group = True; d.vertex_group_factor = .5; ob = G.apply_mods(ob); me = ob.data; tree = BVHTree.FromPolygons(p.tolist(), t.tolist(), all_triangles=True)
            pn = np.array([v.co[:] for v in me.vertices]); me.calc_loop_triangles(); tn = np.array([x.vertices[:] for x in me.loop_triangles]); B = np.zeros((len(pn), 3)); K = np.zeros((len(pn), 3), int)
            for i, x in enumerate(pn):
                c, _, k, _ = tree.find_nearest(Vector(x)); K[i] = t[k]; A = np.stack([p[j] for j in t[k]], 1); b = np.linalg.lstsq(np.vstack([A, np.ones(3)]), np.append(np.array(c), 1), rcond=None)[0]; b = np.clip(b, 0, 1); B[i] = b / b.sum()
            a = [(x[K] * B.reshape(len(pn), 3, *([1] * (x.ndim - 1)))).sum(1) for x in a]; p, t = pn, tn
        for o, x in zip(out, (p, t + base, a[0], a[1], a[2], a[3], a[4], np.full(len(p), m))): o.append(x)
        base += len(p)
    P, T, N, UV, W, tone, ao, mat = [np.concatenate(o) for o in out]; return P, T, N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-9), UV, W, tone, ao, mat


def pack_arm(parts):
    """Рука со скелетом: координаты, нормали, развёртка, краски, четыре кости с весами. Рельеф живёт в нормалях, поэтому сетку можно облегчить."""
    P = np.concatenate([p['P'] for p in parts]).astype(float); UV = np.concatenate([p['uv'] for p in parts]); W = np.concatenate([p['W'] for p in parts]); n = [len(p['P']) for p in parts]; base = np.cumsum([0] + n)
    T = np.concatenate([p['T'] + base[i] for i, p in enumerate(parts)]); mat = np.concatenate([np.full(c, p['mat']) for c, p in zip(n, parts)]); tone = np.concatenate([p.get('tone', np.zeros((c, 3))) for c, p in zip(n, parts)])
    N = np.zeros_like(P); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; f = np.cross(b - a, c - a)
    for i in range(3): np.add.at(N, T[:, i], f)
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12); ao = bake_ao(P, T, P, N, rays=22, dist=.06, ground=False, off=.0012); y = np.clip((P[:, 1] + .044) / .020, 0, 1); skin = mat == 0; ao[skin & (P[:, 1] < -.02)] = (.35 + .65 * y)[skin & (P[:, 1] < -.02)]  # у манжеты тень ложится плавно
    P, T, N, UV, W, tone, ao, mat = thin(P, T, N, UV, W, tone, ao, mat)
    I = np.argsort(-W, axis=1)[:, :4]; w = np.take_along_axis(W, I, 1); w /= w.sum(1, keepdims=True); q = np.round(w * 255).astype(int); q[:, 0] += 255 - q.sum(1)
    sc = float(np.abs(P).max()); u0, u1 = UV.min(0), UV.max(0); us = np.maximum(u1 - u0, 1e-6); blob = b''; off = {}
    for k, arr in (('pos', np.round(P / sc * 32767).astype('<i2')), ('nrm', np.round(N * 127).astype('i1')), ('uv', np.round((UV - u0) / us * 65535).astype('<u2')), ('idx', T.reshape(-1).astype('<u2')), ('tone', np.concatenate([np.round(tone * 255), np.round(ao * 255)[:, None]], 1).astype('u1')), ('si', I.astype('u1')), ('sw', q.astype('u1')), ('mat', mat.astype('u1'))):
        blob += b'\0' * (-len(blob) % 4); off[k] = len(blob); blob += arr.tobytes()
    blob += b'\0' * (-len(blob) % 4); return dict(name='arm', skin=True, v=len(P), i=len(T) * 3, wide=False, scale=sc, uv0=[float(x) for x in u0], uvs=[float(x) for x in us], off=off), blob


res, meta = [], {}
if name == 'arm':
    import arm
    parts, meta = arm.build(); res.append(pack_arm(parts))
elif name == 'cockpit':
    import cockpit as C
    import cars
    ck, pc, gl, sh, info = C.build(cars.HERO)
    res.append(pack(soup(ck, 38), 'cockpit', rays=40, dist=.55, ground=False)); res.append(pack(soup(pc, 30), 'piece', rays=16, dist=.03, ground=False))
    for k, g in gl.items(): res.append(pack(soup(g), 'glass_' + k, ao=False))
    # поверхность лобового: y,z как многочлен от u (вбок) и v (вверх по стеклу)
    m = gl['ws'].data; U = np.array([d.uv[:] for d in m.uv_layers['uv'].data]); L = np.array([l.vertex_index for l in m.loops]); X = np.array([v.co[:] for v in m.vertices])[L]
    B = lambda u, v: np.stack([np.ones_like(u), v, v * v, v ** 3, u * u, u * u * v, u * u * v * v, u ** 4], 1)
    A = B(U[:, 0], U[:, 1]); cy, e1 = np.linalg.lstsq(A, X[:, 1], rcond=None)[:2]; cz, e2 = np.linalg.lstsq(A, X[:, 2], rcond=None)[:2]
    f = lambda p: [p[0], p[2], -p[1]]
    meta = {k: ([f(r[:3]) + [r[3]] for r in v] if False else v) for k, v in info.items()}
    meta['glass'] = dict(y=cz.tolist(), z=(-cy).tolist(), vmax=float(U[:, 1].max()), umax=float(np.abs(U[:, 0]).max()), err=[float(np.sqrt(e1[0] / len(L))) if len(e1) else 0, float(np.sqrt(e2[0] / len(L))) if len(e2) else 0])
elif name in ('truck', 'bus'):
    import big
    S = soup(getattr(big, name)()); res.append(pack(S, name, rays=26, dist=2.0)); res.append(pack(lod(S, len(S.T) * .30), name + '_lod', rays=14, dist=2.0)); res.append(pack(lod(S, len(S.T) * .10), name + '_far', rays=14, dist=2.0))
    meta = dict(L=float(np.ptp(S.P[:, 1])), W=2.55, H=float(S.P[:, 2].max()), wheel_r=.50 if name == 'truck' else .48)
else:
    import cars, fit
    C = cars.CARS[name]; S, K, info = fit.car(C, 1. if name == 'hero' else 1.45); res.append(pack(S, name)); far = fit.car(C, 2.4, False)[0]; res.append(pack(lod(far, 11000), name + '_lod', rays=14)); res.append(pack(lod(far, 3400), name + '_far', rays=14))
    meta = {k: C[k] for k in ('L', 'W', 'H', 'wheel_r', 'axle_f', 'axle_r', 'track')}; meta.update(info)
blob = b''; man = []
for h, b in res: h['base'] = len(blob); blob += b; man.append(h)
open(os.path.join(out, name + '.bin'), 'wb').write(blob); json.dump(dict(meta=meta, meshes=man), open(os.path.join(out, name + '.json'), 'w'))
print('EXPORT', name, [(h['name'], h['v'], h['i'] // 3) for h, _ in res], len(blob) // 1024, 'KB', round(time.time() - t0, 1), 's', meta.get('glass', {}).get('err', ''))
