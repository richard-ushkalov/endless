# Кабина машины игрока: всё, что видно с нагрудной камеры водителя.
import bpy, bmesh, math
import numpy as np
from mathutils import Matrix, Vector, noise
import cargen as G
import trim
from cargen import rbox, from_bm, merge_bm, join, quad, apply_mods, link, to_object, dup, Surface, lerp, interp

DASH, LOWER, LEATHER, ALU, HEADL, GLOVE, SLEEVE, GLOSS, ICON, GAUGE, MIRROR, RUBBER, RING, RED, PIECE, CLOTH, SCREEN, _BAG, GATES, JEANS = range(20)
THREAD, LENS = 24, 25                                   # 20–23 заняты материалами рук
TRIM = dict(DASH=DASH, LOWER=LOWER, ALU=ALU, GLOSS=GLOSS, RUBBER=RUBBER, THREAD=THREAD, HEADL=HEADL, LENS=LENS)
NAMES = ['DASH','LOWER','LEATHER','ALU','HEADL','GLOVE','SLEEVE','GLOSS','ICON','GAUGE','MIRROR','RUBBER','RING','RED','PIECE','CLOTH','SCREEN','BAG','GATES','JEANS','','','','','THREAD','LENS']
# группы движения: 0 неподвижно, 1 руль, 4 рычаг передач, 5 его чехол, 6 ручник
FIX, WHEEL = range(2); LEVER, BOOT, HBRAKE = 4, 5, 6

TILT = math.radians(24)
WC = Vector((-.370, .285, .772)); WR = .186
AX = Vector((0, -math.cos(TILT), math.sin(TILT)))      # ось руля к водителю
UP = Vector((0, math.sin(TILT), math.cos(TILT)))
XX = Vector((1, 0, 0))


def smooth(a, b, x): t = min(1, max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t)


def dash():
    xs = [-.80, -.765, -.70, -.60, -.555, -.49, -.37, -.25, -.185, -.15, -.05, .05, .15, .22, .36, .50, .64, .73, .775, .80]
    bm = bmesh.new(); fm = bm.faces.layers.int.new('mat'); fp = bm.faces.layers.int.new('part'); cr = bm.edges.layers.float.new('crease_edge')
    rows = []
    for x in xs:
        q = (x / .74) ** 2; yb = .945 - .135 * q; zb = .895 - .022 * q
        w = smooth(-.60, -.50, x) * (1 - smooth(-.24, -.15, x))
        sec = [(yb, zb), (yb - .12, zb + .010), (.70 - .02 * q, .905 - .010 * q + .012 * w), (.585 - .02 * w, .903 - .012 * q + .046 * w), (.510 - .055 * w, .892 - .012 * q + .062 * w),
               (.482 - .058 * w, .868 - .010 * q + .054 * w), (.474 - .02 * w, .815 - .004 * w), (.476, .745), (.500, .670), (.545, .585), (.60, .47)]
        rows.append([bm.verts.new((x, y, z)) for y, z in sec])
    for a in range(len(xs) - 1):
        for k in range(10):
            f = bm.faces.new([rows[a][k], rows[a][k + 1], rows[a + 1][k + 1], rows[a + 1][k]]); f[fm] = DASH if k < 6 else LOWER; f.smooth = True
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum((f.normal.z for f in bm.faces)) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    # ниша приборов
    rec = [f for f in bm.faces if -.55 < f.calc_center_median().x < -.19 and .74 < f.calc_center_median().z < .905 and f.normal.y < -.3]
    r = bmesh.ops.inset_region(bm, faces=rec, thickness=.012, depth=0, use_even_offset=True)
    r2 = bmesh.ops.extrude_face_region(bm, geom=rec); vs = [v for v in r2['geom'] if isinstance(v, bmesh.types.BMVert)]
    bmesh.ops.translate(bm, verts=vs, vec=(0, .075, -.004)); bmesh.ops.delete(bm, geom=[f for f in rec if f.is_valid], context='FACES')
    for v in vs:
        for f in v.link_faces: f[fm] = GLOSS
    o = to_object(bm, 'dash'); s = o.modifiers.new('s', 'SUBSURF'); s.levels = 2; s.render_levels = 2
    return apply_mods(o)


def ring(R, prof, seg, M, mat, part, name='ring', a0=0, a1=360, radf=None):
    """Тело вращения вокруг оси; prof — список (dr, da)."""
    bm = bmesh.new(); full = abs(a1 - a0) >= 359.9; n = seg if full else seg + 1; rs = []
    for a in range(n):
        t = math.radians(a0 + (a1 - a0) * a / seg); k = radf(math.degrees(t)) if radf else 1
        rs.append([bm.verts.new(M @ Vector(((R + dr * k) * math.cos(t), (R + dr * k) * math.sin(t), da * k))) for dr, da in prof])
    m = len(prof)
    for a in range(seg if full else seg):
        A, B = rs[a], rs[(a + 1) % n]
        for k in range(m): bm.faces.new([A[k], B[k], B[(k + 1) % m], A[(k + 1) % m]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return from_bm(bm, name, mat, part)


def frame(c, ax, up):
    z = ax.normalized(); y = (up - z * up.dot(z)).normalized(); x = y.cross(z)
    M = Matrix((x, y, z)).transposed().to_4x4(); M.translation = c; return M


def wheel():
    M = frame(WC, AX, UP); o = []
    prof = [(.0165 * math.cos(t), .0148 * math.sin(t)) for t in [2 * math.pi * k / 12 for k in range(12)]]
    bump = lambda d: 1 + .14 * (math.exp(-((d - 38) / 11) ** 2) + math.exp(-((d - 142) / 11) ** 2))
    o.append(ring(WR, prof, 72, M, LEATHER, WHEEL, 'rim', radf=bump))
    def part(bm, mat, lv=2):
        bmesh.ops.transform(bm, matrix=M, verts=bm.verts); q = from_bm(bm, 'sw', mat, WHEEL)
        if lv: s = q.modifiers.new('s', 'SUBSURF'); s.levels = lv; q = apply_mods(q)
        return q
    # ступица
    bm = bmesh.new(); pts = [(-.070, .050), (.070, .050), (.078, .010), (.052, -.052), (0, -.066), (-.052, -.052), (-.078, .010)]
    a = [bm.verts.new((x, y, -.030)) for x, y in pts]; b = [bm.verts.new((x * .96, y * .96, -.002)) for x, y in pts]; c = [bm.verts.new((x * .72, y * .72, .010)) for x, y in pts]
    for r0, r1 in ((a, b), (b, c)):
        for k in range(7): bm.faces.new([r0[k], r0[(k + 1) % 7], r1[(k + 1) % 7], r1[k]])
    bm.faces.new(c); bm.faces.new(a[::-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(part(bm, DASH))
    # спицы
    for sg in (1, -1):
        bm = bmesh.new(); R = []
        for x, h, z, th in ((.055, .030, -.012, .016), (.100, .024, -.016, .012), (.150, .018, -.010, .010), (.180, .017, -.002, .010)):
            R.append([bm.verts.new((sg * x, y + .012, zz)) for y, zz in ((-h, z - th), (h, z - th), (h, z), (-h, z))])
        for q in range(3):
            for k in range(4): bm.faces.new([R[q][k], R[q][(k + 1) % 4], R[q + 1][(k + 1) % 4], R[q + 1][k]])
        bm.faces.new(R[0]); bm.faces.new(R[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(part(bm, ALU))
        for dy, m in ((.017, ICON), (-.003, ICON)):
            o.append(part(rbox(.026, .013, .006, (sg * .098, .012 + dy, -.0135), .002, 1), GLOSS, 0))
    bm = bmesh.new(); R = []
    for y, h, z, th in ((-.045, .024, -.012, .016), (-.100, .017, -.018, .012), (-.150, .015, -.010, .010), (-.182, .016, -.002, .010)):
        R.append([bm.verts.new((x, y, zz)) for x, zz in ((-h, z - th), (h, z - th), (h, z), (-h, z))])
    for q in range(3):
        for k in range(4): bm.faces.new([R[q][k], R[q][(k + 1) % 4], R[q + 1][(k + 1) % 4], R[q + 1][k]])
    bm.faces.new(R[0]); bm.faces.new(R[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(part(bm, ALU))
    # эмблема: шашка с короной-кольцами
    E = M @ Matrix.Translation((0, .004, .0085))
    o.append(ring(.0145, [(0, 0), (0, .004), (-.0035, .0042), (-.0035, .0025)], 32, E, RING, WHEEL)); o.append(ring(.0068, [(0, .001), (0, .0036), (-.002, .0036), (-.002, .001)], 24, E, RING, WHEEL))
    # колонка и подрулевые рычаги
    o.append(from_bm(_cone(WC + AX * -.02, WC + AX * -.26, .052, .066, 24), 'col', LOWER, FIX))
    for sg, ln, dz in ((-1, .150, .030), (1, .145, .030)):
        a = WC + AX * -.075 + XX * sg * .045 + UP * dz; b = a + XX * sg * ln + UP * .022 + AX * .018
        o.append(from_bm(_cone(a, b, .0065, .0085, 12), 'stalk', GLOSS, FIX)); o.append(from_bm(_cone(b, b + (b - a).normalized() * .028, .0098, .0080, 12), 'stalk', LOWER, FIX))
    return o


def _cone(a, b, r0, r1, seg):
    a, b = Vector(a), Vector(b); d = b - a; bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r0, radius2=r1, depth=d.length)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=d.to_track_quat('Z', 'Y').to_matrix()); bmesh.ops.translate(bm, verts=bm.verts, vec=(a + b) / 2)
    return bm


# ---------------------------------------------------------------- рычаги и ноги
# Рычаг стоит на приподнятой консоли, как в спортивных машинах: рука рядом с рулём и видна с места водителя
PIVOT = Vector((0, .278, .558)); KNOB = Vector((0, .236, .778))              # ось качания рычага и центр набалдашника
BASE = Vector((0, .274, .5905))                                               # где чехол входит в консоль
HB = Vector((.062, -.115, .560))                                              # ось ручника


def turned(prof, seg, M, mat, part, squash=None):
    """Тело вращения вокруг z: prof — список (радиус, высота)."""
    bm = bmesh.new(); R = [[bm.verts.new(M @ Vector((r * math.cos(t) * (squash or 1), r * math.sin(t), z))) for t in [2 * math.pi * k / seg for k in range(seg)]] for r, z in prof]
    for a in range(len(R) - 1):
        for k in range(seg): bm.faces.new([R[a][k], R[a][(k + 1) % seg], R[a + 1][(k + 1) % seg], R[a + 1][k]])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); return from_bm(bm, 'turned', mat, part)


def console():
    """Приподнятая консоль под рычагом: из тоннеля вырастает к рычагу и опускается к блоку печки."""
    bm = bmesh.new(); R = []; top = BASE.z - .001
    for y, z, hw in ((.045, .522, .108), (.085, .536, .114), (.140, .572, .118), (.185, top, .120), (.210, top, .120), (.345, top, .120), (.372, top - .004, .120), (.410, .566, .120), (.462, .556, .120)):
        R.append([bm.verts.new((x, y, h)) for x, h in ((-hw, .490), (-hw, z - .020), (-hw, z - .008), (-hw + .008, z), (-hw + .022, z), (hw - .022, z), (hw - .008, z), (hw, z - .008), (hw, z - .020), (hw, .490))])
    for a in range(len(R) - 1):
        for k in range(9): bm.faces.new([R[a][k], R[a][k + 1], R[a + 1][k + 1], R[a + 1][k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    for f in bm.faces: f.smooth = True
    o = from_bm(bm, 'console', LOWER, FIX); s = o.modifiers.new('s', 'SUBSURF'); s.levels = 1; o = apply_mods(o)
    return [o] + [from_bm(rbox(.0030, .150, .0040, (sg * .1195, .278, BASE.z - .010), .001, 1), 'trim', ALU, FIX) for sg in (-1, 1)]


def lever():
    o = []; ax = (KNOB - PIVOT).normalized(); M = frame(KNOB, ax, Vector((0, 1, 0)))
    # чехол: снизу прямоугольник с рамкой, кверху собран гармошкой вокруг штока
    bm = bmesh.new(); seg = 56; R = []
    for u in [k / 26 for k in range(27)]:
        e = u * u * (3 - 2 * u); c = (BASE + Vector((0, 0, .0020))).lerp(PIVOT + ax * .160, u ** 1.15); row = []
        for k in range(seg):
            t = 2 * math.pi * k / seg; ct, st = math.cos(t), math.sin(t); sq = 1 / (abs(ct) ** 5 + abs(st) ** 5) ** .2; r = lerp(sq * (.0475 if abs(ct) > abs(st) else .0475), .0118, e ** .62); pl = .0052 * math.sin(u * 3.4 * 2 * math.pi + .5 * math.sin(2 * t)) * math.sin(math.pi * min(1, u * 1.02)) + .0022 * math.sin(5 * t + u * 9) * math.sin(math.pi * u)
            row.append(bm.verts.new(c + Vector((ct * (r + pl), st * (r * lerp(1.12, 1, e) + pl), 0))))
        R.append(row)
    for a in range(26):
        for k in range(seg): bm.faces.new([R[a][k], R[a][(k + 1) % seg], R[a + 1][(k + 1) % seg], R[a + 1][k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'boot', LEATHER, BOOT))
    bm = bmesh.new(); rs = []
    for d, z in ((.058, -.0015), (.057, .0040), (.052, .0060), (.0485, .0035), (.047, -.0015)):
        rs.append([bm.verts.new((math.cos(t) * d * q, BASE.y + math.sin(t) * d * q * 1.12, BASE.z + z)) for t in [2 * math.pi * k / seg for k in range(seg)] for q in [1 / (abs(math.cos(t)) ** 5 + abs(math.sin(t)) ** 5) ** .2]])
    for a in range(4):
        for k in range(seg): bm.faces.new([rs[a][k], rs[a][(k + 1) % seg], rs[a + 1][(k + 1) % seg], rs[a + 1][k]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'frame', ALU, FIX))
    o.append(from_bm(_cone(PIVOT + ax * .12, KNOB - ax * .020, .0058, .0058, 16), 'rod', ALU, LEVER))
    o.append(turned([(.0001, -.0265), (.0092, -.0265), (.0102, -.0255), (.0102, -.0215), (.0095, -.0205)], 32, M, ALU, LEVER))
    o.append(turned([(.0095, -.0215), (.0130, -.0195), (.0185, -.0120), (.0228, -.0030), (.0245, .0055), (.0240, .0130), (.0215, .0185), (.0172, .0212)], 40, M, LEATHER, LEVER)); o.append(turned([(.0172, .0212), (.0166, .0222), (.0158, .0222), (.0152, .0216)], 40, M, ALU, LEVER))
    q = [M @ Vector((.0153 * math.cos(t), .0153 * math.sin(t), .0217)) for t in [2 * math.pi * k / 32 for k in range(32)]]
    o.append(quad(q, 'gates', GATES, LEVER, [(.5 + .5 * math.cos(t), .5 + .5 * math.sin(t)) for t in [2 * math.pi * k / 32 for k in range(32)]]))
    # ручник
    tip = HB + Vector((0, .205, .022)); d = (tip - HB).normalized(); F = frame(HB, d, Vector((0, 0, 1)))
    o.append(turned([(.0001, .0), (.0085, .001), (.0090, .085), (.0125, .092), (.0150, .110), (.0152, .165), (.0145, .190), (.0125, .197), (.0001, .1975)], 26, F, LEATHER, HBRAKE)); o.append(turned([(.0001, .1965), (.0062, .1965), (.0062, .206), (.0050, .2075), (.0001, .2075)], 20, F, ALU, HBRAKE)); o.append(from_bm(rbox(.044, .13, .034, (HB.x, HB.y + .012, HB.z - .020), .010, 3), 'hb', LOWER, FIX))
    return o


def legs():
    """Ноги в джинсах: бёдра под рулём, колени и голени к педалям."""
    o = []
    for sg, P in ((-1, ((-.455, -.30, .505), (-.500, -.02, .560), (-.530, .215, .560), (-.505, .43, .440), (-.480, .62, .270))), (1, ((-.285, -.30, .505), (-.262, -.02, .548), (-.250, .225, .545), (-.268, .45, .430), (-.285, .66, .275)))):
        P = [Vector(p) for p in P]; rad = (.092, .080, .064, .056, .046); bm = bmesh.new(); n, m = 46, 22; rows = []
        def at(u):
            i = min(3, int(u * 4)); t = u * 4 - i; a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(4, i + 2)]; pos = .5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3); return pos, lerp(rad[i], rad[i + 1], t)
        for k in range(n + 1):
            u = k / n; c, r = at(u); d = (at(min(1, u + .01))[0] - at(max(0, u - .01))[0]).normalized(); x = Vector((1, 0, 0)); x = (x - d * x.dot(d)).normalized(); y = d.cross(x); knee = math.exp(-((u - .50) / .10) ** 2); row = []
            for q in range(m):
                t = 2 * math.pi * q / m; v = x * math.cos(t) + y * math.sin(t); p = c + v * r; f = noise.noise(p * 9); w = math.sin((u * 46 + 2.2 * f + 1.1 * math.sin(t + sg))) * max(0, noise.noise(p * 13 + Vector((4, 2, sg))) + .15)
                row.append(bm.verts.new(p + v * (.0090 * w * (.35 + 1.2 * knee) + .006 * f)))
            rows.append(row)
        for k in range(n):
            for q in range(m): bm.faces.new([rows[k][q], rows[k][(q + 1) % m], rows[k + 1][(q + 1) % m], rows[k + 1][q]])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'leg', JEANS, FIX))
    return o


# ---------------------------------------------------------------- остальной салон
def stack():
    o = []; c = Vector((.0, .468, .70)); M = Matrix.Translation(c) @ Matrix.Rotation(math.radians(-9), 4, 'X') @ Matrix.Rotation(math.radians(-6), 4, 'Z')
    def add(bm, mat, part=FIX): bmesh.ops.transform(bm, matrix=M, verts=bm.verts); o.append(from_bm(bm, 'st', mat, part))
    add(rbox(.300, .07, .390, (0, .020, -.005), .016, 3), LOWER)
    for x in (-.072, .072):                                             # дефлекторы
        add(rbox(.126, .012, .066, (x, -.017, .142), .008, 2), GLOSS)
        for k in range(5): add(rbox(.112, .012, .0035, (x, -.024, .118 + k * .012), .001, 1, ('X', .5)), LOWER)
        add(rbox(.006, .012, .016, (x + .012, -.030, .142), .002, 1), ALU)
    add(rbox(.020, .008, .014, (0, -.021, .142), .003, 1), RED)
    add(rbox(.262, .012, .070, (0, -.017, .055), .005, 2), GLOSS)       # магнитола
    for x in (-.110, .110): add(_cone((x, -.022, .055), (x, -.040, .055), .0135, .0120, 20), LOWER); add(_cone((x, -.040, .055), (x, -.0405, .055), .0100, .0100, 20), ALU)
    for k in range(6): add(rbox(.0185, .006, .008, (-.0525 + k * .021, -.0245, .030), .0015, 1), LOWER)
    add(rbox(.262, .012, .078, (0, -.017, -.040), .005, 2), GLOSS)
    for x in (-.084, 0, .084): add(_cone((x, -.022, -.040), (x, -.044, -.040), .0245, .0215, 28), LOWER); add(rbox(.0035, .004, .016, (x, -.0452, -.030), .001, 1), RED)
    add(rbox(.24, .010, .032, (0, -.017, -.110), .004, 1), GLOSS)
    for k in range(5): add(rbox(.040, .006, .022, (-.092 + k * .046, -.0225, -.110), .003, 1), LOWER)
    scr = [M @ Vector(q) for q in ((-.090, -.0237, .038), (.090, -.0237, .038), (.090, -.0237, .078), (-.090, -.0237, .078))]
    o.append(quad(scr, 'radio', SCREEN, FIX, ((0, 0), (1, 0), (1, 1), (0, 1))))
    ic = [M @ Vector(q) for q in ((-.115, -.0237, -.123), (.115, -.0237, -.123), (.115, -.0237, -.097), (-.115, -.0237, -.097))]
    o.append(quad(ic, 'icons', ICON, FIX, ((0, 0), (1, 0), (1, 1), (0, 1))))
    # тоннель, рычаг
    o.append(from_bm(rbox(.26, .95, .20, (0, .02, .43), .04, 3), 'tun', LOWER, FIX))
    return o


def doors(surf):
    o = []
    for sg in (-1, 1):
        # панель двери: сечение от стекла вниз
        ys = [.88, .74, .55, .30, .05, -.20, -.48, -.75]; bm = bmesh.new(); rows = []
        for y in ys:
            f = smooth(.95, .60, y)
            sec = [(.835, .905), (.812, .915), (.785, .900), (.770, .855), (.772 - .004 * f, .800), (.768 - .012 * f, .745), (.722 - .050 * f + .05, .715), (.715 - .050 * f + .05, .690), (.765, .660), (.778, .560), (.770, .42), (.74, .30)]
            rows.append([bm.verts.new((sg * x, y, z)) for x, z in sec])
        for a in range(len(ys) - 1):
            for k in range(len(rows[0]) - 1): bm.faces.new([rows[a][k], rows[a + 1][k], rows[a + 1][k + 1], rows[a][k + 1]] if sg > 0 else [rows[a][k], rows[a][k + 1], rows[a + 1][k + 1], rows[a + 1][k]])
        fm = bm.faces.layers.int.new('mat'); bm.faces.layers.int.new('part')
        for f in bm.faces:
            z = f.calc_center_median().z; f[fm] = DASH if z > .85 else CLOTH if .73 < z < .85 else LOWER; f.smooth = True
        bm.normal_update(); c = sum((f.normal.x for f in bm.faces)) * sg
        if c > 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
        d = to_object(bm, 'door'); s = d.modifiers.new('s', 'SUBSURF'); s.levels = 2; d = apply_mods(d); o.append(d); o += trim.door_trim(d, sg, TRIM)
        o.append(from_bm(rbox(.012, .105, .022, (sg * .764, .42, .825), .005, 2), 'dh', ALU, FIX)); o.append(from_bm(rbox(.018, .080, .010, (sg * .705, .36, .7215), .003, 1), 'sw', GLOSS, FIX))
        o.append(from_bm(rbox(.006, 1.10, .008, (sg * .771, .10, .862), .002, 1), 'trim', ALU, FIX))
        # боковой дефлектор
        F = Matrix.Translation((sg * .655, .462, .838)) @ Matrix.Rotation(sg * -.12, 4, 'Z')
        for bmx, m in ((rbox(.118, .020, .060, (0, 0, 0), .010, 2), GLOSS),): bmesh.ops.transform(bmx, matrix=F, verts=bmx.verts); o.append(from_bm(bmx, 'v', m, FIX))
        for k in range(4): b = rbox(.102, .012, .0035, (0, -.010, -.018 + k * .012), .001, 1, ('X', .5)); bmesh.ops.transform(b, matrix=F, verts=b.verts); o.append(from_bm(b, 'v', LOWER, FIX))
    return o


def pillars(shell):
    """Обшивка стоек и потолок: внутренняя копия кузова со смещением и толщиной."""
    bm = bmesh.new(); bm.from_mesh(shell.data); fm = bm.faces.layers.int['mat']; fp = bm.faces.layers.int['part']
    kill = [f for f in bm.faces if f[fm] == G.GLASS or f[fp] != G.BODY or f.calc_center_median().z < .895 or f.calc_center_median().y > .80 or f.calc_center_median().y < -1.70 or (f[fm] not in (G.PAINT, G.BLACK))]
    bmesh.ops.delete(bm, geom=kill, context='FACES'); bm.normal_update()
    # внутренний слой
    r = bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=.034)
    bm.normal_update()
    for f in bm.faces: f[fm] = HEADL; f[fp] = FIX; f.smooth = True
    return to_object(bm, 'pillars')


def mirror():
    o = []; c = Vector((.0, .305, 1.236)); look = (Vector((-.37, -.33, 1.08)) - c).normalized(); n = (look + Vector((.0, -1, .02))).normalized(); M = frame(c, n, Vector((0, 0, 1)))
    w, h = .126, .034; pts = []
    for cx, cy, a0 in ((w - .022, h - .022, 0), (-w + .022, h - .022, 90), (-w + .022, -h + .022, 180), (w - .022, -h + .022, 270)):
        for k in range(6): t = math.radians(a0 + 90 * k / 5); pts.append((cx + .022 * math.cos(t), cy + .022 * math.sin(t)))
    bm = bmesh.new(); L = []
    for s, z in ((1.0, .0045), (1.045, .003), (1.055, -.004), (.98, -.020), (.75, -.030)): L.append([bm.verts.new(M @ Vector((x * (1 + (s - 1) * .35 if s > 1 else s), y * s, z))) for x, y in pts])
    for a in range(len(L) - 1):
        for k in range(len(pts)): bm.faces.new([L[a][k], L[a][(k + 1) % len(pts)], L[a + 1][(k + 1) % len(pts)], L[a + 1][k]])
    bm.faces.new(L[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'mir', LOWER, FIX))
    q = [M @ Vector((x, y, .0035)) for x, y in pts]; o.append(quad(q, 'mg', MIRROR, FIX, [(.5 + x / (2 * w), .5 + y / (2 * h)) for x, y in pts]))
    o.append(from_bm(_cone(c - n * .022, Vector((.0, .400, 1.262)), .011, .015, 14), 'stem', LOWER, FIX)); o.append(from_bm(rbox(.050, .060, .014, (0, .405, 1.258), .006, 2, ('X', -.40)), 'base', LOWER, FIX))
    for sg in (-1, 1): o.append(from_bm(rbox(.44, .165, .018, (sg * .345, .085, 1.292), .008, 2, ('X', .30)), 'visor', HEADL, FIX))
    return o, M, (w, h)


def piece():
    """Шашка на шнурке: рифлёная кромка, кольца на торцах. Центр в нуле, шнурок по +z."""
    o = []; R, h = .0245, .0052; seg = 72; bm = bmesh.new(); rings = []
    M = Matrix.Rotation(math.pi / 2, 4, 'X')
    prof = [(0.0001, h - .0016), (.0070, h - .0016), (.0078, h - .0002), (.0098, h - .0002), (.0108, h - .0018), (.0178, h - .0018), (.0190, h), (R - .0012, h), (R, h - .0012), (R, -h + .0012), (R - .0012, -h), (.0190, -h), (.0178, -h + .0018), (.0108, -h + .0018), (.0098, -h + .0002), (.0078, -h + .0002), (.0070, -h + .0016), (0.0001, -h + .0016)]
    for a in range(seg):
        t = 2 * math.pi * a / seg; g = 1 - (.030 if a % 2 else 0)
        rings.append([bm.verts.new(M @ Vector((r * (g if r > R - .0005 else 1) * math.cos(t), r * (g if r > R - .0005 else 1) * math.sin(t), z))) for r, z in prof])
    for a in range(seg):
        for k in range(len(prof) - 1): bm.faces.new([rings[a][k], rings[(a + 1) % seg][k], rings[(a + 1) % seg][k + 1], rings[a][k + 1]])
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=.00012); bmesh.ops.recalc_face_normals(bm, faces=bm.faces); o.append(from_bm(bm, 'pc', PIECE, FIX))
    o.append(from_bm(_cone((0, 0, R - .002), (0, 0, .105), .0009, .0009, 6), 'str', LOWER, FIX))
    return join(o, 'piece')


def seats():
    o = []
    for x in (.37, -.37):
        bm = rbox(.52, .52, .15, (x, -.02 - .20, .40), .05, 3); merge_bm(bm, rbox(.52, .13, .66, (x, -.60, .72), .055, 3, ('X', .24)))
        for s in (-1, 1): merge_bm(bm, rbox(.09, .46, .19, (x + s * .235, -.22, .43), .040, 3)); merge_bm(bm, rbox(.09, .18, .52, (x + s * .235, -.53, .70), .040, 3, ('X', .24)))
        merge_bm(bm, rbox(.27, .10, .17, (x, -.70, 1.12), .045, 3)); o.append(from_bm(bm, 'seat', CLOTH, FIX))
    return o


def squeeze(o, f):
    """Вписать деталь салона в кузов: по бокам сжать до двери, под лобовым отодвинуть от стекла."""
    me = o.data; V = np.empty(len(me.vertices) * 3, np.float32); me.vertices.foreach_get('co', V); V = V.reshape(-1, 3).astype(float); M = np.array(o.matrix_world); V = V @ M[:3, :3].T + M[:3, 3]
    x = np.abs(V[:, 0]); k = (f.waist(np.clip(V[:, 1], -.9, .95)) - .016 - .55) / (.835 - .55); V[:, 0] = np.sign(V[:, 0]) * np.where(x > .55, .55 + (x - .55) * k, x)
    for _ in range(60):
        bad = (V[:, 1] > .40) & (V[:, 2] > .72) & (f.body(np.abs(V[:, 0]), V[:, 1], V[:, 2]) > -.018)
        if not bad.any(): break
        V[bad, 1] -= .006
    V = (V - M[:3, 3]) @ np.linalg.inv(M[:3, :3]).T; me.vertices.foreach_set('co', V.reshape(-1).astype(np.float32)); me.update()


def build(C):
    import coach, fit
    K = coach.shape(C, 1.6); f = K.f; shell = fit.shell(K); surf = Surface(shell)
    d = dash(); o = [d] + trim.dash_trim(d, TRIM) + wheel() + trim.wheel_trim(WC, XX, UP, AX, WR, TRIM) + stack() + doors(surf) + seats() + trim.roof_trim(TRIM)
    m, MM, msz = mirror(); o += m
    o += console() + lever() + legs()
    o.append(from_bm(rbox(1.5, .02, .55, (0, .66, .30), .01, 1), 'fire', LOWER, FIX)); o.append(from_bm(rbox(1.6, 2.4, .03, (0, -.4, .235), .01, 1), 'floor', LOWER, FIX))
    # пластина приборов
    cl = frame(Vector((-.370, .512, .8150)), Vector((0, -1, .20)).normalized(), Vector((0, 0, 1))); hw, hh = .158, .0555
    o.append(quad([cl @ Vector(q) for q in ((-hw, -hh, 0), (hw, -hh, 0), (hw, hh, 0), (-hw, hh, 0))], 'cluster', GAUGE, FIX))
    gx = .066
    for x, r in ((-gx, .0485), (gx, .0485)): o.append(ring(r, [(0, 0), (.0018, .003), (0, .006), (-.0016, .003)], 48, cl @ Matrix.Translation((x, .001, 0)), RING, FIX))
    # лобовое и боковые стёкла: сетка с метрической развёрткой
    glass = {}; x = np.linspace(0, .66, 24); e = np.array([q[:2] for q in C['screen'][1:4]]); yb = np.interp(x, e[:, 0], e[:, 1]); zb = K.at('T', np.stack([x, yb], 1))[0][:, 2]; q = (x / .732) ** 2; A = np.stack([np.ones_like(q), q], 1); (y0, y1), (z0, z1) = np.linalg.lstsq(A, yb, rcond=None)[0], np.linalg.lstsq(A, zb, rcond=None)[0]
    base = lambda c: (y0 + y1 * (c.x / .732) ** 2, z0 + z1 * (c.x / .732) ** 2)                    # нижний край лобового: от него вверх идёт развёртка
    me = shell.data; mat = np.zeros(len(me.polygons), int); me.attributes['mat'].data.foreach_get('value', mat)
    for nm, sel in (('ws', lambda c: c.y > .08 and abs(c.x) < .75 and c.z > .9), ('gl', lambda c: c.x < -.64 and c.y > -1.1), ('gr', lambda c: c.x > .64 and c.y > -1.1), ('gb', lambda c: c.y < -.95 and abs(c.x) < .75)):
        ids = [p for p in me.polygons if mat[p.index] == G.GLASS and sel(p.center) and (nm != 'ws' or abs(p.normal.x) < .6) and (nm not in ('gl', 'gr') or abs(p.normal.x) > .6)]
        vs = sorted({v for p in ids for v in p.vertices}); ix = {v: k for k, v in enumerate(vs)}
        m2 = bpy.data.meshes.new(nm); m2.from_pydata([me.vertices[v].co - me.vertices[v].normal * .004 for v in vs], [], [[ix[v] for v in p.vertices] for p in ids])
        uv = m2.uv_layers.new(name='uv')
        for l in m2.loops:
            c = m2.vertices[l.vertex_index].co
            uv.data[l.index].uv = (c.x, math.hypot(c.y - base(c)[0], c.z - base(c)[1])) if nm == 'ws' else (c.y, c.z) if nm != 'gb' else (c.x, c.z)
        g = link(bpy.data.objects.new(nm, m2)); G.tag(g, 0, 0); glass[nm] = g
        for p in m2.polygons: p.use_smooth = True
    for q in o: squeeze(q, f)
    ck = join(o + [pillars(shell)], 'cockpit')
    info = dict(wheel_c=list(WC), wheel_ax=list(AX), wheel_up=list(UP), wheel_r=WR, pivot=list(PIVOT), knob=list(KNOB), hbrake=list(HB), cluster=[list(r) for r in cl], gx=gx, chalf=[hw, hh], mirror=[list(r) for r in MM], msize=list(msz))
    return ck, piece(), glass, shell, info
