# Крупные машины потока: фура и автобус. Коробчатые формы с фасками, без каркаса.
import bpy, bmesh, math
from mathutils import Matrix, Vector
import cargen as G
from cargen import *

RED, WHITE = [(0, 0)] * 4, [(1, 0)] * 4


def box(sx, sy, sz, loc, mat, part=BODY, r=.02, seg=2, rot=None): return from_bm(rbox(sx, sy, sz, loc, r, seg, rot), 'b', mat, part)


def rect(c, u, v, mat, part=BODY, uv=((0, 0), (1, 0), (1, 1), (0, 1))):
    """Прямоугольник по центру и двум полуосям; нормаль = u x v."""
    c, u, v = Vector(c), Vector(u), Vector(v)
    return quad([c - u - v, c + u - v, c + u + v, c - u + v], 'q', mat, part, uv)


def profile(pts, w, mat, part, bev=.05, seg=3):
    """Боковой профиль (y,z), вытянутый по ширине, с фаской."""
    bm = bmesh.new()
    a = [bm.verts.new((-w / 2, y, z)) for y, z in pts]; b = [bm.verts.new((w / 2, y, z)) for y, z in pts]
    n = len(pts); bm.faces.new(a); bm.faces.new(b[::-1])
    for k in range(n): bm.faces.new([a[k], b[k], b[(k + 1) % n], a[(k + 1) % n]])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bev, segments=seg, profile=.5, affect='EDGES', clamp_overlap=True)
    return from_bm(bm, 'prof', mat, part)


def axle(o, y, r, w, x, part, dual=False, style=2, ratio=.56):
    P = dict(wheel_r=r, wheel_w=w, rim_ratio=ratio)
    wh = join(wheel(P, style=style), 'w')
    for sg in (1, -1):
        for d in ((0, -w * 1.12) if dual else (0,)):
            M = Matrix.Translation((sg * (x + d), y, r)) @ (Matrix.Rotation(math.pi, 4, 'Z') if sg < 0 else Matrix())
            o.append(dup(wh, M, part[0] if sg < 0 else part[1]))
    bpy.data.objects.remove(wh)


def truck():
    o = []
    # --- полуприцеп
    y0, y1 = 5.35, -8.22; L = y0 - y1; yc = (y0 + y1) / 2; zb, zt = 1.22, 3.98
    o.append(box(2.50, L - .02, zt - zb, (0, yc, (zb + zt) / 2), UNDER, r=.03))
    for sg in (1, -1):                                             # тент: 0..1 вдоль борта, для ливреи
        n = 34; bm = bmesh.new(); uvl = bm.loops.layers.uv.new('uv'); rows = []
        for a in range(n + 1):
            y = y0 - .10 - (L - .20) * a / n; w = .007 * math.sin(a * math.pi) + (.010 if a % 2 else 0)
            rows.append([bm.verts.new((sg * (1.262 + w), y, z)) for z in (zb + .07, zb + .9, zt - .8, zt - .07)])
        for a in range(n):
            for k in range(3):
                q = [rows[a][k], rows[a + 1][k], rows[a + 1][k + 1], rows[a][k + 1]]
                f = bm.faces.new(q if sg < 0 else q[::-1])
                for l in f.loops:
                    c = l.vert.co; t = (y0 - c.y) / L; l[uvl].uv = (t if sg > 0 else 1 - t, (c.z - zb) / (zt - zb))
        bm.normal_update(); ob = from_bm(bm, 'tent', CARGO, TRUNK); o.append(ob)
        o.append(box(.03, L - .04, .10, (sg * 1.268, yc, zb + .03), CHROME, r=.008, seg=1)); o.append(box(.03, L - .04, .07, (sg * 1.268, yc, zt - .03), CHROME, r=.008, seg=1))
        for a in range(6): o.append(rect((sg * 1.286, y0 - 1.0 - a * 2.25, zb + .03), (0, sg * .62, 0), (0, 0, .025), RETRO, uv=WHITE))
        for a in range(7): o.append(box(.02, .10, .045, (sg * 1.284, y0 - .6 - a * 2.05, zb - .06), AMBER, r=.006, seg=1))
        for z in (.55, .82): o.append(box(.03, 4.6, .11, (sg * 1.21, .35, z), CHROME, r=.01, seg=1))                    # боковая защита
        for y in (2.4, .8, -.8, -1.8): o.append(box(.05, .06, .62, (sg * 1.18, y, .86), UNDER, r=.01, seg=1))
        for y in (-3.95, -6.45): o.append(box(.42, 1.12, .05, (sg * 1.0, y - .65, 1.12), BLACK, r=.02, seg=1))
        o.append(box(.44, .03, .55, (sg * .98, -8.02, .56), BLACK, RBUMP, r=.005, seg=1))                                   # брызговик
        o.append(box(.12, .12, .75, (sg * .75, 3.0, .62), UNDER, r=.01, seg=1))
    # задние ворота
    ye = y1 - .005
    for sg in (1, -1):
        o.append(box(1.20, .035, 2.52, (sg * .615, ye - .012, (zb + zt) / 2), CARGO, RBUMP, r=.012, seg=2))
        for x in (.28, .88):
            o.append(from_bm(_rod((sg * x, ye - .055, zb + .05), (sg * x, ye - .055, zt - .05), .014), 'rod', CHROME, RBUMP))
            o.append(box(.18, .03, .035, (sg * (x + .05), ye - .070, zb + .72), CHROME, RBUMP, r=.008, seg=1))
        for z in (zb + .25, zb + .95, zt - .95, zt - .25): o.append(box(.10, .03, .07, (sg * 1.18, ye - .04, z), CHROME, RBUMP, r=.008, seg=1))
        o.append(rect((sg * 1.225, ye - .036, (zb + zt) / 2), (.025, 0, 0), (0, 0, 1.22), RETRO, RBUMP, RED))                # контурная лента
        o.append(rect((sg * .62, ye - .036, zt - .05), (.56, 0, 0), (0, 0, .025), RETRO, RBUMP, RED)); o.append(rect((sg * .62, ye - .036, zb + .06), (.56, 0, 0), (0, 0, .025), RETRO, RBUMP, RED))
        # фонари
        o.append(box(.50, .07, .16, (sg * .93, y1 - .02, .98), BLACK, RBUMP, r=.015)); 
        o.append(rect((sg * .93, y1 - .058, .98), (.225, 0, 0), (0, 0, .058), TAIL, LAMPR, ((0, 0), (1, 0), (1, 1), (0, 1)) if sg > 0 else ((1, 0), (0, 0), (0, 1), (1, 1))))
        o.append(box(.05, .03, .05, (sg * 1.20, ye - .03, zt - .02), RETRO, RBUMP, r=.008, seg=1))
    o.append(box(2.46, .10, .20, (0, y1 + .02, 1.12), UNDER, RBUMP, r=.015)); o.append(box(2.40, .10, .14, (0, y1 + .05, .60), CHROME, RBUMP, r=.02))
    for a in range(8): o.append(rect((-1.05 + a * .3, y1 - .002, .60), (.15, 0, 0), (0, 0, .05), RETRO, RBUMP, RED if a % 2 else WHITE))
    o.append(rect((0, y1 - .075, 1.12), (.26, 0, 0), (0, 0, .056), PLATE, RBUMP)); o.append(box(.55, .02, .135, (0, y1 - .062, 1.12), BLACK, RBUMP, r=.004, seg=1))
    for x in (-.42, .42): o.append(box(.12, 12.6, .30, (x, -1.2, 1.02), UNDER, r=.01, seg=1))
    for y in (-4.05, -5.36, -6.67): axle(o, y, .50, .36, 1.02, (WRL, WRR), style=1)
    # --- тягач
    pts = [(8.10, .42), (8.20, .62), (8.20, 1.30), (8.15, 1.92), (7.94, 3.02), (7.62, 3.30), (6.55, 3.92), (6.02, 3.92), (5.98, 1.02), (6.40, 1.02), (6.45, .60), (7.35, .52), (7.40, .42)]
    o.append(profile(pts, 2.48, PAINT, BODY, .06, 3))
    o.append(quad([(1.08, 8.172, 1.98), (-1.08, 8.172, 1.98), (-1.04, 7.975, 2.98), (1.04, 7.975, 2.98)], 'ws', GLASS, BODY))
    for sg in (1, -1):
        q = [(sg * 1.246, 7.92, 1.98), (sg * 1.246, 7.02, 1.90), (sg * 1.246, 7.02, 2.86), (sg * 1.246, 7.72, 2.90)]
        o.append(quad(q if sg < 0 else q[::-1], 'sw', GLASS, BODY))
        o.append(box(.66, .06, .31, (sg * .885, 8.262, .80), BLACK, FBUMP, r=.045, seg=3)); o.append(box(.20, .03, .07, (sg * .62, 8.262, .535), CHROME, FBUMP, r=.015))
        o.append(rect((sg * .885, 8.2955, .80), (-.285, 0, 0), (0, 0, .112), HEAD, LAMPF, ((0, 0), (1, 0), (1, 1), (0, 1)) if sg < 0 else ((1, 0), (0, 0), (0, 1), (1, 1))))
        o.append(box(.22, .10, .52, (sg * 1.46, 7.72, 2.32), BLACK, MIRR if sg > 0 else MIRL, r=.03)); o.append(box(.30, .04, .04, (sg * 1.36, 7.76, 2.60), BLACK, r=.01, seg=1))
        o.append(box(.55, 1.15, .06, (sg * .98, 3.42, 1.16), BLACK, r=.03)); o.append(box(.50, 1.3, .62, (sg * .95, 5.05, .78), CHROME if sg > 0 else UNDER, r=.10, seg=3))
        o.append(box(.42, .62, .03, (sg * 1.02, 6.62, .74), BLACK, r=.01, seg=1))
    o.append(box(1.95, .05, .62, (0, 8.195, 1.52), BLACK, r=.03)); 
    # бампер, ступени, двери, дворники: без них морда фуры выглядит голой
    o.append(box(2.50, .16, .56, (0, 8.18, .70), BLACK, FBUMP, r=.055, seg=3)); o.append(box(2.40, .05, .05, (0, 8.27, .995), CHROME, FBUMP, r=.015)); o.append(box(.34, .02, .07, (0, 8.225, 1.925), CHROME, r=.01))
    for sg in (1, -1):
        for z in (.55, .92): o.append(box(.06, .52, .07, (sg * 1.232, 7.76, z), BLACK, r=.012, seg=1))
        for y in (7.985, 6.985): o.append(box(.006, .012, 1.72, (sg * 1.2435, y, 1.98), UNDER, r=.001, seg=1))
        o.append(box(.006, 1.0, .012, (sg * 1.2435, 7.485, 1.12), UNDER, r=.001, seg=1)); o.append(box(.03, .20, .045, (sg * 1.25, 7.12, 1.74), BLACK, r=.012))
        o.append(box(.20, .09, .20, (sg * 1.46, 7.70, 2.73), BLACK, MIRR if sg > 0 else MIRL, r=.03)); o.append(box(.05, .60, 1.55, (sg * 1.225, 5.72, 1.95), BLACK, r=.02))
        o.append(from_bm(_rod((sg * .10 - .30, 8.195, 1.975), (sg * .10 + .32, 8.115, 2.35), .012), 'wip', BLACK, BODY)); o.append(from_bm(_rod((sg * .10 + .02, 8.150, 2.17), (sg * .10 - .30, 8.195, 1.93), .010), 'wip', BLACK, BODY))
    for a in range(5): o.append(box(1.80, .03, .035, (0, 8.225, 1.30 + a * .11), CHROME, r=.008, seg=1))
    o.append(rect((0, 8.268, .60), (-.26, 0, 0), (0, 0, .056), PLATE, FBUMP))
    o.append(box(2.42, .20, .10, (0, 7.98, 3.16), BLACK, r=.03))
    for x in (-.8, -.27, .27, .8): o.append(box(.12, .05, .045, (x, 7.86, 3.24), AMBER, r=.01, seg=1))
    for x in (-.42, .42): o.append(box(.12, 5.4, .26, (x, 5.2, .92), UNDER, r=.01, seg=1))
    axle(o, 6.95, .50, .32, 1.04, (WFL, WFR), style=1); axle(o, 3.42, .50, .29, 1.06, (WRL, WRR), dual=True, style=1)
    for x in (-.46, .46):
        bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=8, radius=.13); bmesh.ops.translate(bm, verts=bm.verts, vec=(x, 7.1, 2.45)); o.append(from_bm(bm, 'h', SKIN, CABIN)) if x < 0 else bm.free()
    return join(o, 'truck')


def _rod(a, b, r, seg=8):
    a, b = Vector(a), Vector(b); d = b - a
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r, depth=d.length)
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=d.to_track_quat('Z', 'Y').to_matrix()); bmesh.ops.translate(bm, verts=bm.verts, vec=(a + b) / 2)
    return bm


def bus():
    o = []; L, W = 11.9, 2.52; h = L / 2
    pts = [(h - .10, .34), (h, .50), (h, 1.05), (h - .05, 1.55), (h - .22, 2.86), (h - .45, 3.05), (-h + .30, 3.05), (-h + .10, 2.88), (-h, 1.40), (-h, .48), (-h + .08, .36)]
    body = profile(pts, W, PAINT, BODY, .085, 4); 
    bm = bmesh.new(); bm.from_mesh(body.data); bm.to_mesh(body.data); bm.free(); o.append(body)
    cu = bmesh.new()
    for y in (3.35, -2.55):
        for sg in (1, -1): a, b = sorted((sg * .75, sg * 1.5)); merge_bm(cu, cyl(.56, a, b, y, .48, 40))
    cu = from_bm(cu, 'cut', UNDER, BODY); m = body.modifiers.new('b', 'BOOLEAN'); m.object = cu; m.operation = 'DIFFERENCE'; m.solver = 'EXACT'; apply_mods(body); bpy.data.objects.remove(cu)
    zl, zh = 1.36, 2.62
    for sg in (1, -1):
        ys = [5.30, 3.95, 2.45, .95, -.55, -2.05, -3.55, -5.35] if sg < 0 else [5.62, 4.55, 3.05, 1.55, .15, -1.35, -2.85, -5.35]
        x = sg * (W / 2 + .004)
        o.append(box(.012, 11.0, zh - zl + .14, (sg * (W / 2 - .001), 0, (zl + zh) / 2), BLACK, r=.004, seg=1))
        for a, b in zip(ys, ys[1:]):
            q = [(x + sg * .004, a - .05, zl), (x + sg * .004, b + .05, zl), (x + sg * .004, b + .05, zh), (x + sg * .004, a - .05, zh)]
            o.append(quad(q if sg < 0 else q[::-1], 'w', LITWIN, BODY))
        if sg > 0:                                                  # двери
            for y in (4.95, .85, -3.9):
                o.append(box(.014, 1.16, 2.18, (x, y, 1.46), BLACK, r=.004, seg=1))
                for d in (.29, -.29):
                    q = [(x + .010, y + d + .24, .52), (x + .010, y + d - .24, .52), (x + .010, y + d - .24, 2.46), (x + .010, y + d + .24, 2.46)]; o.append(quad(q[::-1], 'd', LITWIN, BODY))
        for a in range(5): o.append(box(.02, .10, .04, (sg * (W / 2 + .004), 4.6 - a * 2.3, .62), AMBER, r=.006, seg=1))
        o.append(box(.16, .10, .42, (sg * 1.44, h - .02, 2.25), BLACK, MIRR if sg > 0 else MIRL, r=.03)); o.append(box(.28, .05, .05, (sg * 1.30, h - .10, 2.50), BLACK, r=.015, seg=1))
        o.append(box(.52, .05, .30, (sg * .95, h - .002, .84), BLACK, FBUMP, r=.04, seg=3)); o.append(rect((sg * .95, h + .0245, .84), (-.225, 0, 0), (0, 0, .108), HEAD, LAMPF, ((0, 0), (1, 0), (1, 1), (0, 1)) if sg < 0 else ((1, 0), (0, 0), (0, 1), (1, 1))))
        o.append(box(.20, .03, .56, (sg * 1.08, -h - .006, 1.02), BLACK, RBUMP, r=.02)); o.append(rect((sg * 1.08, -h - .026, 1.02), (.075, 0, 0), (0, 0, .245), TAIL, LAMPR, ((0, 0), (0, 1), (1, 1), (1, 0))))
        o.append(rect((sg * 1.02, -h - .010, .50), (.09, 0, 0), (0, 0, .025), RETRO, RBUMP, RED))
    f = lambda z: h + .010 - max(0, z - 1.05) * .115
    o.append(quad([(1.14, f(1.32), 1.32), (-1.14, f(1.32), 1.32), (-1.10, f(2.52), 2.52), (1.10, f(2.52), 2.52)], 'ws', LITWIN, BODY))
    o.append(quad([(.80, f(2.60) + .02, 2.60), (-.80, f(2.60) + .02, 2.60), (-.80, f(2.84) + .02, 2.84), (.80, f(2.84) + .02, 2.84)], 'route', PLATE, CABIN))     # табло маршрута
    g = lambda z: -h - .008 + max(0, z - 1.40) * .0676
    o.append(quad([(-1.02, g(1.72), 1.72), (1.02, g(1.72), 1.72), (.98, g(2.60), 2.60), (-.98, g(2.60), 2.60)], 'rw', LITWIN, BODY))
    o.append(box(1.62, .03, .62, (0, -h - .004, 1.02), BLACK, r=.02)); 
    for a in range(5): o.append(box(1.50, .025, .03, (0, -h - .024, .80 + a * .11), UNDER, r=.006, seg=1))
    o.append(rect((0, -h - .012, .56), (.26, 0, 0), (0, 0, .056), PLATE, RBUMP)); o.append(box(2.38, .05, .26, (0, h - .002, .50), BLACK, FBUMP, r=.04, seg=3)); o.append(rect((0, h + .0265, .50), (-.26, 0, 0), (0, 0, .056), PLATE, FBUMP)); o.append(box(.30, .02, .07, (0, h - .002, 1.14), CHROME, r=.01))
    for x in (-.55, .45): o.append(from_bm(_rod((x, h + .020, 1.30), (x + .62, h - .012, 1.62), .013), 'wip', BLACK, BODY)); o.append(from_bm(_rod((x + .30, h + .010, 1.46), (x + .12, h + .025, 1.20), .011), 'wip', BLACK, BODY))
    o.append(box(.40, .03, .03, (0, -h + .16, 2.84), STOP3, r=.006, seg=1)); o.append(box(1.9, 10.6, .10, (0, 0, .33), UNDER, r=.02, seg=1)); o.append(box(1.7, 3.0, .26, (0, -1.5, 3.12), PAINT, r=.09, seg=3))
    axle(o, 3.35, .48, .29, 1.06, (WFL, WFR), style=1); axle(o, -2.55, .48, .27, 1.09, (WRL, WRR), dual=True, style=1)
    return join(o, 'bus')
