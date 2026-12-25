# Генератор кузовов. Половина машины задаётся грубым каркасом (пояс по периметру + «палуба»
# капот-стекло-крыша-багажник), дальше Catmull-Clark, настоящие зазоры панелей, вырез арок,
# оптика, колёса, салон-силуэт, AO по вершинам и экспорт в компактный бинарник.
# Оси Blender: x вправо, y вперёд, z вверх. Начало координат на земле под серединой машины.
import bpy, bmesh, math
import numpy as np
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

# --- материалы (индекс = id в шейдере игры)
PAINT, GLASS, BLACK, CHROME, HEAD, TAIL, AMBER, PLATE, TIRE, RIM, INNER, UNDER, RETRO, DISC, SKIN, STOP3, CARGO, LITWIN = range(18)
MATNAMES = ['PAINT','GLASS','BLACK','CHROME','HEAD','TAIL','AMBER','PLATE','TIRE','RIM','INNER','UNDER','RETRO','DISC','SKIN','STOP3','CARGO','LITWIN']
# --- детали, которые можно мять, срывать и прятать по отдельности
BODY, HOOD, TRUNK, FBUMP, RBUMP, MIRL, MIRR, WFL, WFR, WRL, WRR, CABIN, LAMPF, LAMPR = range(14)
ENG = 15; ARMS = 16                                                           # моторный отсек; 14 занята подушками в игре

K = 7   # продольные линии палубы: 0 пояс, 1 середина стекла, 2 верх стекла, 3 край крыши/капота, 6 центр
J = 7   # горизонтальные ряды пояса сверху вниз


def lerp(a, b, t): return a + (b - a) * t


def interp(xs, ys, x):
    if x <= xs[0]: return ys[0]
    for a in range(len(xs) - 1):
        if x <= xs[a + 1]:
            t = (x - xs[a]) / (xs[a + 1] - xs[a])
            return lerp(ys[a], ys[a + 1], t)
    return ys[-1]


def build_cage(P):
    """Каркас правой половины. Возвращает bmesh с атрибутами граней mat/part и рёбер gap/crease."""
    bm = bmesh.new()
    fm = bm.faces.layers.int.new('mat')
    fp = bm.faces.layers.int.new('part')
    eg = bm.edges.layers.int.new('gap')
    cr = bm.edges.layers.float.new('crease_edge')
    st = P['stations']                 # 1..N-2
    N = len(st) + 2
    fO, rO, sO = P['front_outline'], P['rear_outline'], P['side_outline']

    # столбцы пояса: перед от центра к углу, борт, зад от угла к центру
    cols = []
    for k in range(K - 1, -1, -1): cols.append(('F', k, Vector(fO[k]), P['front_t'][k]))
    for i in range(1, N - 1): cols.append(('S', i, Vector(sO[i - 1]), P['side_t'][i - 1]))
    for k in range(0, K): cols.append(('R', k, Vector(rO[k]), P['rear_t'][k]))
    C = len(cols)
    nrm = []
    for c in range(C):
        a = cols[max(0, c - 1)][2]; b = cols[min(C - 1, c + 1)][2]
        t = (b - a)
        if c == 0: t = Vector((1, 0))
        if c == C - 1: t = Vector((-1, 0))
        n = Vector((-t.y, t.x)); n.normalize()
        if n.dot(cols[c][2] - Vector((0, 0 if cols[c][0] == 'S' else (cols[c][2].y * .5)))) < 0: n = -n
        if c in (0, C - 1): n = Vector((0, 1 if c == 0 else -1))
        nrm.append(n)

    zones = list(range(7))
    deck = [[None] * K for _ in range(N)]
    # внутренние станции палубы
    for i in range(1, N - 1):
        s = st[i - 1]
        (y0, x0, z0), (y2, x2, z2), (y3, x3, z3), (y6, z6) = s['l0'], s['l2'], s['l3'], s['c']
        bul = s.get('bulge', 0.012)
        pts = [None] * K
        pts[0] = (x0, y0, z0)
        pts[1] = (lerp(x0, x2, .5) + bul, lerp(y0, y2, .5), lerp(z0, z2, .5) + s.get('bz', 0))
        pts[2] = (x2, y2, z2)
        pts[3] = (x3, y3, z3)
        for k in (4, 5):
            f = (K - 1 - k) / 3.0
            pw = P.get('crown', 2.1)
            pts[k] = (x3 * f, y6 + (y3 - y6) * f ** 2, z6 - (z6 - z3) * f ** pw)
        pts[6] = (0, y6, z6)
        for k in range(K): deck[i][k] = bm.verts.new(pts[k])
    # передняя и задняя кромки
    for c, (kind, idx, O, t) in enumerate(cols):
        if kind == 'S': continue
        side = 'front' if kind == 'F' else 'rear'
        d0, z0 = P[side + '_top_d'][idx], P[side + '_top_z'][idx]
        p = O - nrm[c] * d0
        deck[0 if kind == 'F' else N - 1][idx] = bm.verts.new((p.x if idx < K - 1 else 0, p.y, z0))

    band = []
    for c, (kind, idx, O, t) in enumerate(cols):
        top = deck[0][idx] if kind == 'F' else deck[N - 1][idx] if kind == 'R' else deck[idx][0]
        col = [top]
        for j in range(J):
            z = interp(zones, [P['ztab'][q][j] for q in zones], t)
            d = interp(zones, [P['dtab'][q][j] for q in zones], t)
            p = O - nrm[c] * d
            col.append(bm.verts.new((0 if (kind != 'S' and idx == K - 1) else p.x, p.y, z)))
        band.append(col)

    def face(vs, m, part=BODY):
        f = bm.faces.new(vs); f[fm] = m; f[fp] = part; f.smooth = True
        return f

    R = P['regions']
    # палуба
    for i in range(N - 1):
        for k in range(K - 1):
            m, part = PAINT, BODY
            if R['ws'][0] <= i < R['ws'][1] and k >= 3: m = GLASS
            if R['rw'][0] <= i < R['rw'][1] and k >= 3 and not R.get('rw_paint'): m = GLASS
            if k < 2 and any(a <= i < b for a, b in R['side']): m = GLASS
            if k < 2 and any(a <= i < b for a, b in R['bpillar']): m = BLACK
            if i < R['hood_end'] and k >= 3: part = HOOD
            if i >= R['trunk'] and k >= 3: part = TRUNK
            if k < 2 and part == BODY:                                # окно и рамка принадлежат двери
                for d, q in zip(range(len(R['doors']) - 1), (18, 20)):
                    if R['doors'][d] <= i < R['doors'][d + 1]: part = q
            face([deck[i][k], deck[i][k + 1], deck[i + 1][k + 1], deck[i + 1][k]], m, part)
    # пояс
    nf = K
    for c in range(C - 1):
        ka, kb = cols[c], cols[c + 1]
        for j in range(J):
            m, part = PAINT, BODY
            front = c < nf - 1; rear = c >= C - nf
            fk = K - 2 - c                       # полоса между линиями fk и fk+1 на передке
            rk = c - (C - nf)
            if front or c == nf - 1:
                kk = fk if front else -1
                if kk <= R['head_k'] and R['head_j'][0] <= j < R['head_j'][1]: m, part = HEAD, 21
                elif front and kk >= R['grille_k'] and R['grille_j'][0] <= j < R['grille_j'][1]: m = BLACK
                elif front and kk >= R['intake_k'] and R['intake_j'][0] <= j < R['intake_j'][1]: m, part = BLACK, FBUMP
                elif j >= R['fb_j']: part = FBUMP
            if rear or c == C - nf - 1:
                kk = rk if rear else -1
                if kk <= R['tail_k'] and R['tail_j'][0] <= j < R['tail_j'][1]: m, part = TAIL, 22
                elif j >= R['rb_j']:
                    part = RBUMP
                    if j >= R.get('rb_black_j', 99): m = BLACK
                elif rear and kk >= 3: part = TRUNK
            if part == BODY and not (front or rear) and j >= R.get('sill_j', 99): m = BLACK
            if part == BODY and not (front or rear) and j < J - 1:
                for d, q in zip(range(len(R['doors']) - 1), (18, 20)):
                    if R['doors'][d] <= c - (nf - 1) < R['doors'][d + 1]: part = q
            face([band[c][j], band[c + 1][j], band[c + 1][j + 1], band[c][j + 1]], m, part)
    # днище
    zb = P.get('floor', .19)
    ctr = [bm.verts.new((0, cols[nf + a][2].y, zb)) for a in range(N - 2)]
    for a in range(N - 3):
        face([band[nf + a][J], band[nf + a + 1][J], ctr[a + 1], ctr[a]], UNDER)
    face([band[c][J] for c in range(nf + 1)] + [ctr[0]], UNDER)
    face([ctr[-1]] + [band[c][J] for c in range(C - nf - 1, C)], UNDER)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    def edge(a, b): return bm.edges.get((a, b))
    def mark(a, b, gap=0, c=None):
        e = edge(a, b)
        if e is None: return
        if gap: e[eg] = gap
        if c is not None: e[cr] = max(e[cr], c)

    # зазоры: капот, багажник, двери, бамперы
    he, tr = R['hood_end'], R['trunk']
    for i in range(0, he): mark(deck[i][3], deck[i + 1][3], 1, .35)
    for k in range(3, K - 1): mark(deck[he][k], deck[he][k + 1], 1, .3); mark(deck[0][k], deck[0][k + 1], 1, .35)
    if tr < N - 1:
        for i in range(tr, N - 1): mark(deck[i][3], deck[i + 1][3], 1, .35)
        for k in range(3, K - 1): mark(deck[tr][k], deck[tr][k + 1], 1, .3)
        rc3 = C - nf + 3
        for j in range(0, R['rb_j']): mark(band[rc3][j], band[rc3][j + 1], 1, .2)
    for i in R['doors']:
        for j in range(0, J - 1): mark(band[nf - 1 + i][j], band[nf - 1 + i][j + 1], 1)
    d0, d1 = R['doors'][0], R['doors'][-1]
    for i in range(d0, d1): mark(band[nf - 1 + i][J - 1], band[nf + i][J - 1], 1, .2)
    for c in range(0, nf + 1): mark(band[c][R['fb_j']], band[c + 1][R['fb_j']], 1, .25)
    for c in range(C - nf - 2, C - 1): mark(band[c][R['rb_j']], band[c + 1][R['rb_j']], 1, .3)
    # рёбра характера
    for c in range(nf - 1, C - nf + 1):
        mark(band[c][2], band[c + 1][2], 0, P.get('crease_char', .45))
        mark(band[c][J - 1], band[c + 1][J - 1], 0, .5)
        mark(band[c][0], band[c + 1][0], 0, P.get('crease_belt', .55))
    for c in range(C - 1): mark(band[c][J], band[c + 1][J], 0, .5)
    for k in range(K - 1): mark(deck[N - 1][k], deck[N - 1][k + 1], 0, P.get('crease_tailedge', .6)); mark(deck[0][k], deck[0][k + 1], 0, .4)
    for i in range(R['ws'][0], R['rw'][1]): mark(deck[i][3], deck[i + 1][3], 0, .3); mark(deck[i][2], deck[i + 1][2], 0, .5)
    # границы материалов делаем плотнее
    for e in bm.edges:
        if len(e.link_faces) == 2:
            a, b = e.link_faces
            if a[fm] != b[fm]: e[cr] = max(e[cr], .75 if (HEAD in (a[fm], b[fm]) or TAIL in (a[fm], b[fm])) else .55)
    return bm


def to_object(bm, name):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old)
    return o


def body_shell(P, levels=2):
    o = to_object(build_cage(P), 'body')
    mi = o.modifiers.new('m', 'MIRROR'); mi.use_axis = (True, False, False); mi.use_clip = True; mi.merge_threshold = .0005
    ss = o.modifiers.new('s', 'SUBSURF'); ss.levels = levels; ss.render_levels = levels; ss.use_limit_surface = True
    return apply_mods(o)


# ---------------------------------------------------------------- детализация
def _new(bm, name): return bm.faces.layers.int[name]


def inset_mat(bm, mat, thick, depth, rim=BLACK, sel=None):
    """Утопить область материала и окантовать её (резинка стекла, рамка фары)."""
    fm, fp = _new(bm, 'mat'), _new(bm, 'part')
    faces = [f for f in bm.faces if f[fm] == mat and (sel is None or sel(f))]
    if not faces: return
    r = bmesh.ops.inset_region(bm, faces=faces, thickness=thick, depth=-depth, use_even_offset=True, use_boundary=True, use_interpolate=True)
    for f in r['faces']: f[fm] = rim; f.smooth = True


def cut_gaps(bm, width=.007, depth=.011):
    eg = bm.edges.layers.int['gap']; fm = _new(bm, 'mat')
    edges = [e for e in bm.edges if e[eg]]
    r = bmesh.ops.bevel(bm, geom=edges, offset=width / 2, offset_type='OFFSET', segments=2, profile=.5, affect='EDGES', clamp_overlap=True, loop_slide=True, material=-1)
    fs = set(r['faces'])
    bm.normal_update()
    for v in r['verts']:
        if v.link_faces and all(f in fs for f in v.link_faces): v.co -= v.normal * depth
    for f in fs: f[fm] = UNDER
    return fs


def prim(name): return bpy.data.objects.new(name, bpy.data.meshes.new(name))


def link(o): bpy.context.scene.collection.objects.link(o); return o


def tag(o, mat, part):
    me = o.data
    for n, v in (('mat', mat), ('part', part)):
        a = me.attributes.get(n) or me.attributes.new(n, 'INT', 'FACE')
        a.data.foreach_set('value', [v] * len(me.polygons))
    return o


def from_bm(bm, name, mat, part, smooth=True):
    if smooth:
        for f in bm.faces: f.smooth = True
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    return tag(link(bpy.data.objects.new(name, me)), mat, part)


def cyl(r, x0, x1, y, z, seg=48):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=x1 - x0)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    bmesh.ops.translate(bm, verts=bm.verts, vec=((x0 + x1) / 2, y, z))
    return bm


def rbox(sx, sy, sz, loc, r=.02, seg=2, rot=None):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1)
    bmesh.ops.scale(bm, verts=bm.verts, vec=(sx, sy, sz))
    if r > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(r, .49 * min(sx, sy, sz)), segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    if rot: bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(rot[1], 3, rot[0]))
    bmesh.ops.translate(bm, verts=bm.verts, vec=loc)
    return bm


def merge_bm(dst, src):
    me = bpy.data.meshes.new('t'); src.to_mesh(me); src.free(); dst.from_mesh(me); bpy.data.meshes.remove(me)


def subsurf_box(pts_fn, name, mat, part, levels=2):
    o = from_bm(pts_fn, name, mat, part); s = o.modifiers.new('s', 'SUBSURF'); s.levels = levels; s.render_levels = levels
    return apply_mods(o)


class Surface:
    """Лучи по гладкому кузову: где поверхность и куда смотрит нормаль."""
    def __init__(s, o):
        me = o.data; s.co = [v.co.copy() for v in me.vertices]; s.n = [v.normal.copy() for v in me.vertices]
        me.calc_loop_triangles(); s.tri = [tuple(t.vertices) for t in me.loop_triangles]
        s.bvh = BVHTree.FromPolygons(s.co, s.tri, all_triangles=True)

    def side(s, y, z, sgn=1):
        h = s.bvh.ray_cast(Vector((2 * sgn, y, z)), Vector((-sgn, 0, 0)))
        return h[0] if h[0] else None

    def ray(s, o, d):
        h = s.bvh.ray_cast(Vector(o), Vector(d).normalized()); return h[0], h[1]

    def smooth(s, p):
        loc, n, i, d = s.bvh.find_nearest(p)
        if loc is None: return None
        a, b, c = (s.co[k] for k in s.tri[i]); na, nb, nc = (s.n[k] for k in s.tri[i])
        v0, v1, v2 = b - a, c - a, loc - a
        d00, d01, d11, d20, d21 = v0.dot(v0), v0.dot(v1), v1.dot(v1), v2.dot(v0), v2.dot(v1)
        q = d00 * d11 - d01 * d01
        if abs(q) < 1e-14: return n
        v = (d11 * d20 - d01 * d21) / q; w = (d00 * d21 - d01 * d20) / q
        return (na * (1 - v - w) + nb * v + nc * w).normalized()


def arch_lips(P, surf):
    """Отбортовка арок: полоса, которая идёт по вырезу и закрывает его кромку."""
    bm = bmesh.new(); R = P['arch']; zc = P['wheel_r'] + P.get('arch_dz', 0)
    for sg in (1, -1):
        for y in (P['axle_f'], P['axle_r']):
            rows = []
            n = 40
            for a in range(n + 1):
                th = math.radians(lerp(-24, 204, a / n)); c, s_ = math.cos(th), math.sin(th)
                row = []
                for dr, dx in ((.024, -.001), (.018, .005), (.004, .008), (-.006, .004), (-.008, -.012), (-.006, -.05)):
                    r = R + dr; yy, zz = y + r * c, zc + r * s_
                    q = y + (R + .02) * c, zc + (R + .02) * s_
                    h = surf.side(q[0], max(q[1], P['floor'] + .035), sg)
                    x = (abs(h.x) if h else P['W'] / 2) + dx
                    row.append(bm.verts.new((sg * x, yy, zz)))
                rows.append(row)
            for a in range(n):
                for k in range(5):
                    f = [rows[a][k], rows[a + 1][k], rows[a + 1][k + 1], rows[a][k + 1]]
                    bm.faces.new(f if sg < 0 else f[::-1])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.0002)
    return from_bm(bm, 'lips', P.get('lip_mat', PAINT), BODY)


def wheel(P, name='wheel', style=0):
    """Колесо в нуле: ось вдоль x, внешняя сторона +x."""
    r, w = P['wheel_r'], P['wheel_w']; rr = r * P.get('rim_ratio', .675)
    objs = []
    # шина: профиль вращения
    prof = [(rr - .004, -w * .40), (rr + .012, -w * .47), (r - .045, -w * .515), (r - .014, -w * .46), (r - .002, -w * .33), (r, -w * .12), (r - .006, -w * .115), (r - .006, -w * .095), (r, -w * .09),
            (r, w * .09), (r - .006, w * .095), (r - .006, w * .115), (r, w * .12), (r - .002, w * .33), (r - .014, w * .46), (r - .045, w * .515), (rr + .012, w * .47), (rr - .004, w * .40)]
    def lathe(prof, seg, mat, nm):
        bm = bmesh.new(); rings = []
        for a in range(seg):
            t = 2 * math.pi * a / seg
            rings.append([bm.verts.new((x, q * math.cos(t), q * math.sin(t))) for q, x in prof])
        for a in range(seg):
            A, B = rings[a], rings[(a + 1) % seg]
            for k in range(len(prof) - 1): bm.faces.new([A[k], A[k + 1], B[k + 1], B[k]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return from_bm(bm, nm, mat, WFR)
    objs.append(lathe(prof, 40, TIRE, name + 't'))
    lip = w * .40
    objs.append(lathe([(rr - .004, lip), (rr + .002, lip + .006), (rr - .008, lip + .008), (rr - .016, lip - .002), (rr - .022, lip - .05), (rr - .03, -lip * .7)], 40, RIM, name + 'r'))
    objs.append(lathe([(.0001, -lip * .35), (rr - .03, -lip * .35)], 24, UNDER, name + 'b'))       # тёмный задник
    objs.append(lathe([(.075, .0), (rr * .80, .0), (rr * .80, -.012), (.075, -.012)], 32, DISC, name + 'd'))
    # спицы
    bm = bmesh.new(); ns = [5, 7, 10, 6][style % 4]; split = style % 4 in (0, 3)
    face_x = lip - .012
    def spoke(ang, w0, w1, skew=0.0):
        rows = []
        for q in range(5):
            t = q / 4; rad = lerp(.045, rr - .012, t); hw = lerp(w0, w1, t) * .5 * (1 - .28 * math.sin(math.pi * t))
            dep = face_x - .030 * (1 - t) ** 1.5 * 1.0 - .006 * math.sin(math.pi * t); th = lerp(.034, .020, t); a = ang + skew * t
            c, s_ = math.cos(a), math.sin(a)
            pts = [(-hw, dep - th), (-hw, dep - .006), (-hw * .72, dep), (hw * .72, dep), (hw, dep - .006), (hw, dep - th)]
            rows.append([bm.verts.new((x, rad * c - u * s_, rad * s_ + u * c)) for u, x in pts])
        for q in range(4):
            for k in range(5): bm.faces.new([rows[q][k], rows[q][k + 1], rows[q + 1][k + 1], rows[q + 1][k]])
    for a in range(ns):
        t = 2 * math.pi * a / ns
        if split:
            spoke(t, .040, .026, .13); spoke(t, .040, .026, -.13)
        else: spoke(t, .050 if ns < 10 else .034, .034 if ns < 10 else .022)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    objs.append(from_bm(bm, name + 's', RIM, WFR, smooth=False))
    # ступица
    objs.append(lathe([(.0001, face_x - .020), (.028, face_x - .021), (.034, face_x - .026), (.066, face_x - .032), (.070, face_x - .06)], 24, RIM, name + 'h'))
    return objs


def join(objs, name):
    """Склейка с сохранением атрибутов mat/part."""
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.join(); o = bpy.context.view_layer.objects.active; o.name = name
    return o


def dup(o, mtx, part=None, flip=False):
    me = o.data.copy(); me.transform(mtx)
    if flip: me.flip_normals()
    d = link(bpy.data.objects.new(o.name + '_', me))
    if part is not None: me.attributes['part'].data.foreach_set('value', [part] * len(me.polygons))
    return d


def quad(p, name, mat, part, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    me = bpy.data.meshes.new(name); me.from_pydata([tuple(q) for q in p], [], [tuple(range(len(p)))])
    l = me.uv_layers.new(name='uv')
    for k, c in enumerate(uv): l.data[k].uv = c
    return tag(link(bpy.data.objects.new(name, me)), mat, part)


def outline_uv(P, me, mats):
    """Развёртка фар: u вдоль контура от центра к борту, v по высоте. Одна для левой и правой."""
    lay = me.uv_layers.get('uv') or me.uv_layers.new(name='uv', do_init=False)
    mat = np.zeros(len(me.polygons), int); me.attributes['mat'].data.foreach_get('value', mat)
    for m, line in mats.items():
        acc = [0]
        for a, b in zip(line, line[1:]): acc.append(acc[-1] + math.dist(a, b))
        def s_of(x, y):
            best = (1e9, 0)
            for k in range(len(line) - 1):
                a, b = np.array(line[k]), np.array(line[k + 1]); d = b - a
                t = float(np.clip(np.dot(np.array([x, y]) - a, d) / np.dot(d, d), 0, 1)); q = a + d * t
                e = (q[0] - x) ** 2 + (q[1] - y) ** 2
                if e < best[0]: best = (e, acc[k] + t * (acc[k + 1] - acc[k]))
            return best[1]
        loops, vals = [], []
        for p in me.polygons:
            if mat[p.index] != m: continue
            for li in p.loop_indices:
                c = me.vertices[me.loops[li].vertex_index].co; loops.append(li); vals.append((s_of(abs(c.x), c.y), c.z))
        if not loops: continue
        v = np.array(vals); lo, hi = v.min(0), v.max(0); v = (v - lo) / np.maximum(hi - lo, 1e-6)
        for li, q in zip(loops, v): lay.data[li].uv = q


def cabin(P):
    """Салон-силуэт для вида снаружи: кресла, водитель, руль, торпедо."""
    c = P['cabin']; o = []
    def seat(x, y, w=.50):
        bm = rbox(w, .50, .16, (x, y, c['seat_z']), .05, 3); merge_bm(bm, rbox(w, .14, .62, (x, y - .30, c['seat_z'] + .33), .05, 3, ('X', .24)))
        merge_bm(bm, rbox(.27, .10, .17, (x, y - .42, c['seat_z'] + .75), .045, 3)); return bm
    for x in (-.37, .37): o.append(from_bm(seat(x, c['front_y']), 'seat', INNER, CABIN))
    if c.get('rear_y') is not None:
        bm = rbox(1.25, .50, .16, (0, c['rear_y'], c['seat_z']), .05, 3); merge_bm(bm, rbox(1.25, .14, .55, (0, c['rear_y'] - .30, c['seat_z'] + .30), .05, 3, ('X', .30)))
        for x in (-.38, .38): merge_bm(bm, rbox(.25, .09, .14, (x, c['rear_y'] - .42, c['seat_z'] + .64), .04, 3))
        o.append(from_bm(bm, 'rear', INNER, CABIN))
    o.append(from_bm(rbox(1.42, .42, .26, (0, c['dash_y'], c['dash_z']), .08, 3), 'dash', INNER, CABIN))
    # водитель: голова с волосами, шея, плечи, руки к рулю
    hx, hy, hz = -.37, c['front_y'] - .22, c['seat_z'] + .80
    def ball(sx, sy, sz, x, y, z, m, seg=18, cut=None):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=12, radius=1)
        if cut: bmesh.ops.delete(bm, geom=[v for v in bm.verts if cut(v.co)], context='VERTS')
        bmesh.ops.scale(bm, verts=bm.verts, vec=(sx, sy, sz)); bmesh.ops.translate(bm, verts=bm.verts, vec=(x, y, z)); o.append(from_bm(bm, 'man', m, CABIN))
    if P['name'] == 'hero':                                                                                            # балаклава и щель для глаз
        ball(.078, .097, .116, hx, hy, hz, BLACK, 24); ball(.070, .076, .078, hx, hy + .020, hz - .052, BLACK, 20); ball(.016, .024, .026, hx, hy + .088, hz - .018, BLACK, 12); ball(.052, .030, .017, hx, hy + .073, hz + .016, SKIN, 16)
    else:
        ball(.074, .094, .108, hx, hy, hz, SKIN, 20); ball(.064, .068, .072, hx, hy + .022, hz - .052, SKIN); ball(.012, .017, .024, hx, hy + .092, hz - .016, SKIN, 8)
        ball(.084, .104, .116, hx, hy - .010, hz + .012, BLACK, 24, lambda v: v.y > .52 and v.z < .56 or v.z < -.60 or v.y > .05 and v.z < .0)                                                  # волосы
    o.append(from_bm(rbox(.105, .11, .14, (hx, hy - .02, hz - .15), .045, 3), 'neck', BLACK if P['name'] == 'hero' else SKIN, CABIN))
    ball(.225, .135, .30, hx, hy - .02, hz - .42, INNER); ball(.215, .095, .085, hx, hy - .025, hz - .225, INNER)
    for sg in (1, -1):
        for a, b, r in (((hx + sg * .20, hy, hz - .26), (hx + sg * .25, hy + .26, hz - .42), .050), ((hx + sg * .25, hy + .26, hz - .42), (hx + sg * .15, hy + .50, hz - .22), .042)):
            a, b = Vector(a), Vector(b); d = b - a; bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=r, radius2=r * .85, depth=d.length)
            bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()); o.append(from_bm(bm, 'arm', INNER, ARMS))
    return o


def mirrors(P, surf):
    m = P['mirror']; res = []
    for sg, part in ((1, MIRR), (-1, MIRL)):
        h = surf.side(m['y'], m['z'], sg); xs = abs(h.x) if h else P['W'] / 2 - .08
        x0 = max(xs + .045, m.get('x', 0)); w, hh, d = m['w'], m['h'], m['d']
        bm = bmesh.new(); rows = []
        # сечения корпуса от двери наружу: (доля ширины, высота, глубина, сдвиг вверх)
        for t, sz, sy, up in ((0, .80, .62, -.004), (.12, .98, .86, 0), (.55, 1.0, 1.0, .004), (.88, .92, .86, .006), (1.0, .70, .60, .006)):
            x = x0 + t * w; hz = hh / 2 * sz; dd = d * sy; zc = m['z'] + up
            rows.append([bm.verts.new((sg * x, m['y'] + dy, zc + dz)) for dy, dz in ((0, -hz), (dd * .45, -hz * .98), (dd * .92, -hz * .55), (dd, 0), (dd * .90, hz * .60), (dd * .42, hz), (0, hz))])
        for a in range(len(rows) - 1):
            for k in range(7): bm.faces.new([rows[a][k], rows[a][(k + 1) % 7], rows[a + 1][(k + 1) % 7], rows[a + 1][k]])
        bm.faces.new(rows[0]); bm.faces.new(rows[-1][::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        cl = bm.edges.layers.float.new('crease_edge')
        for a in range(len(rows) - 1):
            for k in (0, 6): e = bm.edges.get((rows[a][k], rows[a + 1][k])); e[cl] = .85
        for r in (rows[0], rows[-1]):
            e = bm.edges.get((r[6], r[0])); e[cl] = .8
        o = from_bm(bm, 'mir', m.get('mat', PAINT), part); q = o.modifiers.new('s', 'SUBSURF'); q.levels = 2; res.append(apply_mods(o))
        xa, xb = x0 + .012, x0 + w - .014; hz = hh / 2 - .014; y = m['y'] - .0015; n = 5
        ring = []
        for cx, cz, a0 in ((xb - .03, hz - .03, 0), (xa + .03, hz - .03, 90), (xa + .03, -hz + .03, 180), (xb - .03, -hz + .03, 270)):
            for a in range(n): t = math.radians(a0 + 90 * a / (n - 1)); ring.append((sg * (cx + .03 * math.cos(t)), y, m['z'] + cz + .03 * math.sin(t)))
        uv = [((abs(p[0]) - xa) / (xb - xa), (p[2] - m['z'] + hz) / (2 * hz)) for p in ring]
        if sg > 0: ring, uv = ring[::-1], uv[::-1]
        res.append(quad(ring, 'mg', CHROME, part, uv))
        res.append(from_bm(rbox(x0 - xs + .06, .075, .032, (sg * (xs + x0 + .02) / 2, m['y'] + d * .45, m['z'] - hh * .42), .012, 2), 'stalk', BLACK, part))
    return res


def finish_body(P, o, surf):
    """Зазоры, рамки, вырез арок."""
    bm = bmesh.new(); bm.from_mesh(o.data)
    fm = _new(bm, 'mat')
    inset_mat(bm, GLASS, .013, .005)
    inset_mat(bm, HEAD, .006, .006); inset_mat(bm, TAIL, .005, .004)
    side_black = lambda f: abs(f.calc_center_median().y) > P['L'] / 2 - .45
    inset_mat(bm, BLACK, .010, .022, rim=P.get('grille_rim', CHROME), sel=lambda f: side_black(f) and f.calc_center_median().y > 0 and f.calc_center_median().z > .52)
    cut_gaps(bm)
    bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts) > 4])
    bm.to_mesh(o.data); bm.free()
    cut = bmesh.new(); zc = P['wheel_r'] + P.get('arch_dz', 0)
    for sg in (1, -1):
        for y in (P['axle_f'], P['axle_r']):
            a, b = sorted((sg * P.get('well', .50), sg * 1.3)); merge_bm(cut, cyl(P['arch'], a, b, y, zc, 64))
    cu = from_bm(cut, 'cut', UNDER, BODY)
    m = o.modifiers.new('b', 'BOOLEAN'); m.operation = 'DIFFERENCE'; m.object = cu; m.solver = P.get('solver', 'EXACT')
    apply_mods(o); bpy.data.objects.remove(cu)
    return o


def details(P, surf):
    o = []; W, L = P['W'], P['L']
    for y in P.get('handles', []):
        for sg in (1, -1):
            h = surf.side(y, P['handle_z'], sg)
            n = P['handles'].index(y)
            if h: o.append(from_bm(rbox(.030, .20, .030, (sg * (abs(h.x) + .010), y, P['handle_z']), .013, 3), 'handle', P.get('handle_mat', PAINT), ((17, 18), (19, 20))[n][sg > 0]))
    p = P['plate_r']; o.append(from_bm(rbox(.55, .012, .135, (0, p[0] + .004, p[1]), .004, 1, ('X', p[2] if len(p) > 2 else 0)), 'pf', BLACK, RBUMP))
    o.append(quad([(-.26, p[0] - .004, p[1] - .056), (.26, p[0] - .004, p[1] - .056), (.26, p[0] - .004, p[1] + .056), (-.26, p[0] - .004, p[1] + .056)], 'pr', PLATE, RBUMP))
    p = P['plate_f']; o.append(from_bm(rbox(.55, .012, .135, (0, p[0] - .004, p[1]), .004, 1), 'pf', BLACK, FBUMP))
    o.append(quad([(.26, p[0] + .004, p[1] - .056), (-.26, p[0] + .004, p[1] - .056), (-.26, p[0] + .004, p[1] + .056), (.26, p[0] + .004, p[1] + .056)], 'pr', PLATE, FBUMP))
    for x, y, z, r in P.get('exhaust', []):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=False, segments=20, radius1=r, radius2=r, depth=.30); ge = bm.faces[:]
        bmesh.ops.solidify(bm, geom=ge, thickness=.004); bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X')); bmesh.ops.translate(bm, verts=bm.verts, vec=(x, y, z))
        o.append(from_bm(bm, 'ex', CHROME, RBUMP))
        q = [(x + r * .9 * math.cos(t), y - .10, z + r * .9 * math.sin(t)) for t in [2 * math.pi * a / 12 for a in range(12)]]
        o.append(quad(q, 'exh', UNDER, RBUMP, [(0, 0)] * 12))
    ex = P.get('exhaust', [])
    if ex: # глушитель: труба выходит из него, а не висит в воздухе
        xs = [q[0] for q in ex]; x0, x1, y, z = min(xs), max(xs), ex[0][1], ex[0][2]; w = max(.46, x1 - x0 + .22)
        o.append(from_bm(rbox(w, .26, .150, ((x0 + x1) / 2, y + .20, z + .035), .05, 3), 'muf', UNDER, RBUMP))
        for q in ex: o.append(from_bm(rbox(.05, .12, .06, (q[0], q[1] + .06, q[2] + .055), .01, 1), 'hng', UNDER, RBUMP))
    for x, y, z, w, h in P.get('reflectors', []):
        for sg in (1, -1): o.append(from_bm(rbox(w, .012, h, (sg * x, y, z), .004, 1), 'rf', RETRO, RBUMP))
    if 'stop3' in P:
        x, y, z = P['stop3']; o.append(from_bm(rbox(.30, .025, .016, (0, y, z), .005, 1), 's3', STOP3, BODY))
    if 'fin' in P:
        y, z = P['fin']; bm = bmesh.new()
        a = [bm.verts.new(q) for q in ((-.018, y + .07, z - .01), (.018, y + .07, z - .01), (.022, y - .07, z - .014), (-.022, y - .07, z - .014), (0, y - .055, z + .052), (0, y - .02, z + .035))]
        for f in ((0, 1, 5), (1, 2, 4, 5), (2, 3, 4), (3, 0, 5, 4), (3, 2, 1, 0)): bm.faces.new([a[k] for k in f])
        fo = from_bm(bm, 'fin', PAINT, BODY); s = fo.modifiers.new('s', 'SUBSURF'); s.levels = 1; o.append(apply_mods(fo))
    # полосы днища, чтобы под машиной не было пусто
    o.append(from_bm(rbox(W * .62, L * .78, .05, (0, 0, P['floor'] - .02), .01, 1), 'ub', UNDER, BODY))
    return o


def engine(P, surf):
    """Моторный отсек и усилитель бампера: в игре спрятаны, пока не сорвало капот или бампер."""
    o = []; W, ya, yf = P['W'], P['axle_f'], P['L'] / 2
    def top(x, y):
        h = surf.ray((x, y, 3), (0, 0, -1))[0]; return h.z if h else .8
    box = lambda sx, sy, sz, x, y, z, m, r=.02, rot=None: o.append(from_bm(rbox(sx, sy, sz, (x, y, z), r, 2, rot), 'eng', m, ENG))
    def tube(r, a, b, m, seg=14):
        a, b = Vector(a), Vector(b); d = b - a; bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
        bmesh.ops.transform(bm, verts=bm.verts, matrix=Matrix.Translation((a + b) / 2) @ d.to_track_quat('Z', 'Y').to_matrix().to_4x4()); o.append(from_bm(bm, 'eng', m, ENG))
    yr = yf - .33; yc = min(ya + .10, yr - .42); tc = min(top(x, yc + d) for x in (-.28, 0, .32) for d in (-.29, 0, .29)) - .095; tr = top(0, yr) - .06
    box(W * .54, .05, tr - .34, 0, yr, (tr + .28) / 2, UNDER, .008)                                      # радиатор
    for sg in (1, -1): tube(.165, (sg * .19, yr - .03, (tr + .28) / 2), (sg * .19, yr - .075, (tr + .28) / 2), BLACK, 22)
    box(W * .66, .06, .05, 0, yr + .02, tr - .02, PAINT, .012)                                            # верхняя поперечина
    box(.60, .58, .10, .02, yc, tc, BLACK, .035)                                                          # крышка мотора
    for k in range(4): box(.42, .022, .018, .02, yc - .17 + k * .11, tc + .052, BLACK, .008)
    box(.13, .05, .012, .02, yc + .23, tc + .052, CHROME, .004)
    box(.48, .60, .36, 0, yc, tc - .24, RIM, .03); box(.36, .10, .30, .02, yc + .33, tc - .24, BLACK, .03)
    tube(.055, (.14, yc + .38, tc - .16), (.14, yc + .41, tc - .16), RIM); tube(.075, (-.10, yc + .38, tc - .28), (-.10, yc + .41, tc - .28), RIM)
    xa = W * .5 - .42; za = min(top(s * (xa + .10), yc + d) for s in (1, -1) for d in (-.10, .30)) - .15
    box(.25, .32, .17, -xa, yc + .12, za, BLACK, .03); tube(.040, (-xa + .10, yc + .02, za + .03), (-.20, yc - .10, tc + .01), BLACK)       # фильтр и патрубок
    box(.18, .25, .19, xa, yc + .16, za - .01, BLACK, .012); box(.03, .03, .03, xa - .04, yc + .09, za + .095, CHROME, .006); box(.03, .03, .03, xa - .04, yc + .23, za + .095, AMBER, .006)  # аккумулятор
    box(.15, .17, .13, xa + .02, yc - .10, za + .01, CARGO, .035); tube(.022, (xa + .02, yc - .10, za + .07), (xa + .02, yc - .10, za + .095), BLACK)              # бачок
    tube(.024, (.20, yr - .04, tr - .07), (.16, yc + .22, tc - .03), BLACK); tube(.024, (-.24, yr - .04, tr - .12), (-.16, yc + .30, tc - .18), BLACK)
    for sg in (1, -1):
        xs = sg * (P['track'] - .20); zt = top(xs, ya) - .05; tube(.095, (xs, ya, zt - .22), (xs, ya, zt), PAINT, 20); tube(.035, (xs, ya, zt), (xs, ya, zt + .02), UNDER)
        box(.05, yr - ya + .55, .10, sg * W * .355, (yr + ya) / 2 - .24, top(sg * W * .355, ya + .1) - .12, PAINT, .012)       # внутренний край крыла
        box(.075, yr - ya + .20, .11, sg * .43, (yr + ya) / 2, .44, PAINT, .012)                          # лонжероны
    box(W * .74, .03, .44, 0, ya - .40, top(0, ya - .40) - .28, PAINT, .01)                               # моторный щит
    box(W * .60, .055, .11, 0, yf - .215, .50, RIM, .012); [box(.09, .09, .09, sg * .43, yf - .28, .50, PAINT, .01) for sg in (1, -1)]                         # усилитель бампера
    return o


def build(P, levels=2, open_=True):
    """open_ — с отделёнными дверями, изнанкой и проёмами; иначе цельный кузов для дальнего вида."""
    import panels
    shell = body_shell(P, levels); surf = Surface(shell)
    bm = bmesh.new(); bm.from_mesh(shell.data); panels.sides(bm); bm.to_mesh(shell.data); bm.free()
    body = finish_body(P, shell, surf); info = panels.split(P, body, surf) if open_ else None
    parts = [body, arch_lips(P, surf)] + mirrors(P, surf) + details(P, surf) + cabin(P) + (engine(P, surf) + panels.frame(P, surf) + panels.trim(P, surf) if open_ else [])
    wh = join(wheel(P, style=P.get('rim', 0)), 'wheel')
    for sg, yk, part in ((-1, 'axle_f', WFL), (1, 'axle_f', WFR), (-1, 'axle_r', WRL), (1, 'axle_r', WRR)):
        M = Matrix.Translation((sg * P['track'], P[yk], P['wheel_r'])) @ (Matrix.Rotation(math.pi, 4, 'Z') if sg < 0 else Matrix())
        parts.append(dup(wh, M, part))
    bpy.data.objects.remove(wh)
    outline_uv(P, body.data, {HEAD: P['front_outline'][::-1] + P['side_outline'][:2], TAIL: P['rear_outline'][::-1] + P['side_outline'][::-1][:2]})
    for q in parts:                                                              # hid: что не видно, пока всё закрыто
        if not q.data.attributes.get('hid'): q.data.attributes.new('hid', 'INT', 'FACE')
    car = join(parts, P['name'])
    return car, surf, info
