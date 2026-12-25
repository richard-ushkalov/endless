# Экспорт одной модели: blender -b -P export.py -- <имя> <папка>. Оси three.js: вперёд -Z, вверх +Y.
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, math, json, time
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
import cargen as G, specs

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


def bake_ao(me, pos, nrm, rays=36, dist=1.2, ground=True, off=.004, skip=(), part=None):
    me.calc_loop_triangles(); bvh = BVHTree.FromPolygons([v.co for v in me.vertices], [tuple(t.vertices) for t in me.loop_triangles if not skip or part[t.polygon_index] not in skip], all_triangles=True)
    H = hemi(rays); ao = np.ones(len(pos))
    a = np.where(np.abs(nrm[:, 2:3]) < .9, [[0, 0, 1.]], [[1., 0, 0]]); T = np.cross(a, nrm); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9; B = np.cross(nrm, T)
    ray = bvh.ray_cast
    for k in range(len(pos)):
        D = H[:, :1] * T[k] + H[:, 1:2] * B[k] + H[:, 2:] * nrm[k]; o = pos[k] + nrm[k] * off; ov = Vector(o); occ = 0.
        for d in D:
            h = ray(ov, Vector(d), dist)[3]
            if h is not None: occ += 1 - .55 * h / dist
            elif ground and d[2] < -.02 and -o[2] / d[2] < dist: occ += .8 * (1 - .6 * (-o[2] / d[2]) / dist)
        ao[k] = 1 - occ / rays
    return np.clip(ao, 0, 1)


def pack(o, nm, ao=True, rays=36, dist=1.2, ground=True, sharp=34, surf=None, P=None, uvf=False):
    me = o.data
    me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); me.set_sharp_from_angle(angle=math.radians(sharp)); me.update()
    me.calc_loop_triangles(); nt = len(me.loop_triangles); nl = len(me.loops)
    tl = np.empty(nt * 3, np.int32); me.loop_triangles.foreach_get('loops', tl); tp = np.empty(nt, np.int32); me.loop_triangles.foreach_get('polygon_index', tp)
    lv = np.empty(nl, np.int32); me.loops.foreach_get('vertex_index', lv); co = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
    ln = np.empty(nl * 3, np.float32); me.corner_normals.foreach_get('vector', ln); ln = ln.reshape(-1, 3)
    uv = np.zeros(nl * 2, np.float32)
    if me.uv_layers.get('uv'): me.uv_layers['uv'].data.foreach_get('uv', uv)
    uv = uv.reshape(-1, 2); mat, part = attr(me, 'mat'), attr(me, 'part'); hid = attr(me, 'hid') if me.attributes.get('hid') else np.zeros(len(me.polygons), np.int32); lp = np.empty(nl, np.int32)
    ls = np.empty(len(me.polygons), np.int32); lt = np.empty(len(me.polygons), np.int32); me.polygons.foreach_get('loop_start', ls); me.polygons.foreach_get('loop_total', lt); lp[:] = np.repeat(np.arange(len(ls)), lt)
    if surf is not None:                                             # сглаживаем нормали у кромок вырезов
        zc = P['wheel_r'] + P.get('arch_dz', 0); c = co[lv]
        d = np.minimum(np.hypot(c[:, 1] - P['axle_f'], c[:, 2] - zc), np.hypot(c[:, 1] - P['axle_r'], c[:, 2] - zc))
        m = (d < P['arch'] + .10) & (d > P['arch'] - .004) & np.isin(mat[lp], (G.PAINT, G.BLACK)) & (np.abs(c[:, 0]) > P['W'] * .40) & ((part[lp] < 5) | (part[lp] > 16)) & (hid[lp] == 0)
        for i in np.nonzero(m)[0]:
            n = surf.smooth(Vector(c[i]))
            if n is not None and n.dot(Vector(ln[i])) > .55: ln[i] = n
    q = np.round(ln * 127).astype(np.int8); quv = np.round(uv * 4096).astype(np.int32)
    key = np.stack([lv, q[:, 0], q[:, 1], q[:, 2], quv[:, 0], quv[:, 1], mat[lp], part[lp], hid[lp]], 1)
    _, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
    pos, nrm, uu, mm, pp, hh = co[lv[first]], ln[first], uv[first], mat[lp][first], part[lp][first], hid[lp][first]
    a = np.ones(len(pos))
    if ao:
        ukey = np.unique(np.concatenate([np.round(pos * 500), np.round(nrm * 6)], 1), axis=0, return_index=True, return_inverse=True); f, iv = ukey[1], ukey[2].reshape(-1)
        pf, nf, eng = pos[f].astype(float), nrm[f].astype(float), (pp[f] == G.ENG) | (pp[f] == 25) | (hh[f] > 0); q = np.ones(len(f))  # мотор не затеняет закрытый капот, а капот — открытый мотор
        q[~eng] = bake_ao(me, pf[~eng], nf[~eng], rays, dist, ground, skip=(G.ENG, 25), part=part)
        if eng.any(): q[eng] = .22 + .78 * bake_ao(me, pf[eng], nf[eng], max(12, rays // 2), dist * .6, ground, skip=(G.HOOD, G.TRUNK, G.FBUMP, G.RBUMP, 12, 13, 17, 18, 19, 20, 21, 22), part=part)
        a = q[iv]
    idx = inv[tl]
    # порядок вершин под кэш и меньшие дельты
    order = np.full(len(pos), -1, np.int64); seen = np.unique(idx, return_index=True); order[seen[0][np.argsort(seen[1])]] = np.arange(len(seen[0])); keep = seen[0][np.argsort(seen[1])]
    idx = order[idx]; pos, nrm, uu, mm, pp, a = pos[keep], nrm[keep], uu[keep], mm[keep], pp[keep] + 128 * ((hh[keep] > 0) | (pp[keep] == G.ENG) | (pp[keep] == 25)), a[keep]  # старший бит: деталь видна, только когда что-то открылось
    p3 = np.stack([pos[:, 0], pos[:, 2], -pos[:, 1]], 1); n3 = np.stack([nrm[:, 0], nrm[:, 2], -nrm[:, 1]], 1)
    sc = float(np.abs(p3).max()); u0, u1 = uu.min(0), uu.max(0); us = np.maximum(u1 - u0, 1e-6)
    P16 = np.round(p3 / sc * 32767).astype('<i2'); N8 = np.round(n3 * 127).astype('i1'); U16 = np.round((uu - u0) / us * 65535).astype('<u2'); ID = np.stack([mm, pp, np.round(a * 255).astype(int)], 1).astype('u1')
    wide = len(p3) > 65535; I = idx.astype('<u4' if wide else '<u2')
    blob = b''; off = {}
    for k, arr in (('pos', P16), ('uv', U16), ('idx', I), ('nrm', N8), ('ids', ID)):
        blob += b'\0' * (-len(blob) % 4); off[k] = len(blob); blob += arr.tobytes()
    blob += b'\0' * (-len(blob) % 4)
    return dict(name=nm, v=len(p3), i=len(idx), wide=wide, scale=sc, uv0=[float(x) for x in u0], uvs=[float(x) for x in us], off=off, min=p3.min(0).tolist(), max=p3.max(0).tolist()), blob


def drop(o):  # вдали моторный отсек не нужен
    if not o.data.attributes.get('part'): return
    b = bpy.context.evaluated_depsgraph_get and __import__('bmesh').new(); b.from_mesh(o.data); k = b.faces.layers.int['part']; __import__('bmesh').ops.delete(b, geom=[f for f in b.faces if f[k] == G.ENG], context='FACES'); b.to_mesh(o.data); b.free()


def lod(o, ratio):
    d = G.link(bpy.data.objects.new(o.name + '_lod', o.data.copy())); drop(d); m = d.modifiers.new('d', 'DECIMATE'); m.ratio = ratio; m.use_collapse_triangulate = True
    return G.apply_mods(d)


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
    N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12); me = bpy.data.meshes.new('all'); me.from_pydata(P.tolist(), [], T.tolist()); ao = bake_ao(me, P, N, rays=22, dist=.06, ground=False, off=.0012); y = np.clip((P[:, 1] + .044) / .020, 0, 1); skin = mat == 0; ao[skin & (P[:, 1] < -.02)] = (.35 + .65 * y)[skin & (P[:, 1] < -.02)]  # у манжеты тень ложится плавно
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
    ck, pc, gl, sh, info = C.build(specs.HERO)
    res.append(pack(ck, 'cockpit', rays=40, dist=.55, ground=False, sharp=38)); res.append(pack(pc, 'piece', rays=16, dist=.03, ground=False, sharp=30))
    for k, g in gl.items(): res.append(pack(g, 'glass_' + k, ao=False))
    # поверхность лобового: y,z как многочлен от u (вбок) и v (вверх по стеклу)
    m = gl['ws'].data; U = np.array([d.uv[:] for d in m.uv_layers['uv'].data]); L = np.array([l.vertex_index for l in m.loops]); X = np.array([v.co[:] for v in m.vertices])[L]
    B = lambda u, v: np.stack([np.ones_like(u), v, v * v, v ** 3, u * u, u * u * v, u * u * v * v, u ** 4], 1)
    A = B(U[:, 0], U[:, 1]); cy, e1 = np.linalg.lstsq(A, X[:, 1], rcond=None)[:2]; cz, e2 = np.linalg.lstsq(A, X[:, 2], rcond=None)[:2]
    f = lambda p: [p[0], p[2], -p[1]]
    meta = {k: ([f(r[:3]) + [r[3]] for r in v] if False else v) for k, v in info.items()}
    meta['glass'] = dict(y=cz.tolist(), z=(-cy).tolist(), vmax=float(U[:, 1].max()), umax=float(np.abs(U[:, 0]).max()), err=[float(np.sqrt(e1[0] / len(L))) if len(e1) else 0, float(np.sqrt(e2[0] / len(L))) if len(e2) else 0])
elif name in ('truck', 'bus'):
    import big
    o = getattr(big, name)(); res.append(pack(o, name, rays=26, dist=2.0)); res.append(pack(lod(o, .30), name + '_lod', rays=14, dist=2.0)); res.append(pack(lod(o, .10), name + '_far', rays=14, dist=2.0))
    v = np.array([x.co[:] for x in o.data.vertices]); meta = dict(L=float(np.ptp(v[:, 1])), W=2.55, H=float(v[:, 2].max()), wheel_r=.50 if name == 'truck' else .48)
else:
    P = getattr(specs, name.upper()); o, surf, info = G.build(P, 2); res.append(pack(o, name, rays=36, surf=surf, P=P)); bpy.data.objects.remove(o)
    far, _, _ = G.build(P, 2, open_=False); res.append(pack(lod(far, .22), name + '_lod', rays=14)); res.append(pack(lod(far, .065), name + '_far', rays=14))
    meta = {k: P[k] for k in ('L', 'W', 'H', 'wheel_r', 'axle_f', 'axle_r', 'track')}; meta.update(info)
blob = b''; man = []
for h, b in res: h['base'] = len(blob); blob += b; man.append(h)
open(os.path.join(out, name + '.bin'), 'wb').write(blob); json.dump(dict(meta=meta, meshes=man), open(os.path.join(out, name + '.json'), 'w'))
print('EXPORT', name, [(h['name'], h['v'], h['i'] // 3) for h, _ in res], len(blob) // 1024, 'KB', round(time.time() - t0, 1), 's', meta.get('glass', {}).get('err', ''))
