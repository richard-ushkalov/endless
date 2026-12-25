# Общие детали для всех моделей: номера материалов и частей, простые тела, салон-силуэт и моторный отсек.
# Кузова легковых строит fit.py по размерам из cars.py, фуру и автобус — big.py.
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


def to_object(bm, name):
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(o)
    return o


def apply_mods(o):
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    o.modifiers.clear(); old = o.data; o.data = me; bpy.data.meshes.remove(old)
    return o


# ---------------------------------------------------------------- детализация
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

