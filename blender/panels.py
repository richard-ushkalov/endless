# Навесные детали: двери, капот, крышка багажника, бамперы и фары отделяются от кузова по линиям зазоров.
# У каждой появляется изнанка и торцы, у кузова — проёмы, пороги и средняя стойка: дверь можно открыть и оторвать.
import bpy, bmesh, math
from mathutils import Vector
import cargen as G

FL, FR, RL, RR, LAMPF2, LAMPR2, REAR = 17, 18, 19, 20, 21, 22, 25            # 12 и 13 — левые фара и фонарь, 21 и 22 — правые
DOORS = (FL, FR, RL, RR)
SKIN = {G.HOOD: .018, G.TRUNK: .018, G.FBUMP: .012, G.RBUMP: .012, FL: .075, FR: .075, RL: .075, RR: .075, G.LAMPF: .11, LAMPF2: .11, G.LAMPR: .06, LAMPR2: .06}
JAMB = {G.HOOD: .045, G.TRUNK: .05, G.FBUMP: .03, G.RBUMP: .03, FL: .11, FR: .11, RL: .11, RR: .11, G.LAMPF: .15, LAMPF2: .15, G.LAMPR: .10, LAMPR2: .10}
SWAP = {FR: FL, RR: RL, LAMPF2: G.LAMPF, LAMPR2: G.LAMPR}                    # каркас строится правым, левая половина переименовывается


def sides(bm):
    """После зеркала: детали левой половины получают левые номера."""
    fp = bm.faces.layers.int['part']
    for f in bm.faces:
        if f[fp] in SWAP and f.calc_center_median().x < 0: f[fp] = SWAP[f[fp]]


def split(P, o, surf):
    """Делит кузов на детали. Возвращает размеры петель и стёкол для расчёта аварии."""
    bm = bmesh.new(); bm.from_mesh(o.data); fm, fp = bm.faces.layers.int['mat'], bm.faces.layers.int['part']
    hid = bm.faces.layers.int.new('hid'); seam = bm.edges.layers.int.new('seam')
    for e in bm.edges:
        ps = {f[fp] for f in e.link_faces}
        if len(ps) > 1: e[seam] = 1 + max(ps, key=lambda q: SKIN.get(q, 0) + (1 if q in DOORS else 0))
    for part in SKIN:
        fs = [f for f in bm.faces if f[fp] == part]
        if fs: bmesh.ops.split(bm, geom=fs)
    bm.normal_update(); bm.verts.ensure_lookup_table()
    up = lambda v: (surf.smooth(v.co) or v.normal).copy()
    # --- проёмы кузова: торцы, а под фарами — тёмные гнёзда
    rows = {}
    for e in list(bm.edges):
        if e[seam] and len(e.link_faces) == 1 and e.link_faces[0][fp] == G.BODY: rows.setdefault(e[seam] - 1, []).append(e)
    for part, es in rows.items():
        if part not in JAMB: continue
        lamp = part in (G.LAMPF, LAMPF2, G.LAMPR, LAMPR2); strip(bm, es, JAMB[part], up, G.UNDER if lamp or part in (G.FBUMP, G.RBUMP) else G.PAINT, G.BODY, fm, fp, hid)
    for part in (G.LAMPF, LAMPF2, G.LAMPR, LAMPR2):                            # задняя стенка гнезда
        skin(bm, [f for f in bm.faces if f[fp] == part and not f[hid]], JAMB[part], up, G.UNDER, G.BODY, fm, fp, hid, flip=False, close=False)
    # --- изнанка деталей
    for part, t in SKIN.items():
        fs = [f for f in bm.faces if f[fp] == part and not f[hid]]
        if not fs: continue
        door = part in DOORS; metal = [f for f in fs if not door or f[fm] != G.GLASS and f.calc_center_median().z < belt(P, f)]
        skin(bm, metal, t, up, G.INNER if door else G.BLACK if part in (G.LAMPF, LAMPF2, G.LAMPR, LAMPR2, G.FBUMP, G.RBUMP) else G.PAINT, part, fm, fp, hid)
        if door:
            ms = set(metal); fr = [e for e in bm.edges if len(e.link_faces) == 1 and e.link_faces[0][fp] == part and not e.link_faces[0][hid] and e.link_faces[0] not in ms]
            strip(bm, fr, .028, up, G.BLACK, part, fm, fp, hid)
    info = measure(P, bm, fm, fp, hid); bm.to_mesh(o.data); bm.free(); return info


def belt(P, f):
    y = f.calc_center_median().y; st = P['stations']; best = min(st, key=lambda s: abs(s['l0'][0] - y)); return best['l0'][2] + .004


def strip(bm, edges, t, up, mat, part, fm, fp, hid):
    """Торец: полоса от кромки вглубь."""
    low = {}
    def deep(v):
        if v not in low: low[v] = bm.verts.new(v.co - up(v) * t)
        return low[v]
    for e in edges:
        a, b = e.verts; f0 = e.link_faces[0]; l = [q for q in f0.loops if q.edge == e][0]
        if l.vert == a: a, b = b, a
        try: f = bm.faces.new([b, a, deep(a), deep(b)][::-1])
        except ValueError: continue
        f[fm] = mat; f[fp] = part; f[hid] = 1; f.smooth = True


def skin(bm, faces, t, up, mat, part, fm, fp, hid, flip=True, close=True):
    """Изнанка: копия поверхности, сдвинутая внутрь, и торцы по краю."""
    if not faces: return
    low = {}; fs = set(faces); rim = [e for e in {e for f in faces for e in f.edges} if sum(g in fs for g in e.link_faces) == 1]
    def deep(v):
        if v not in low: low[v] = bm.verts.new(v.co - up(v) * t)
        return low[v]
    for f in faces:
        vs = [deep(v) for v in f.verts]
        try: g = bm.faces.new(vs[::-1] if flip else vs)
        except ValueError: continue
        g[fm] = mat; g[fp] = part; g[hid] = 1; g.smooth = True
    if not close: return
    edge = G.BLACK if mat == G.BLACK else G.PAINT
    for e in rim:
        f0 = [g for g in e.link_faces if g in fs][0]; l = [q for q in f0.loops if q.edge == e][0]; a, b = l.vert, l.link_loop_next.vert
        try: g = bm.faces.new([b, a, deep(a), deep(b)])
        except ValueError: continue
        g[fm] = edge; g[fp] = part; g[hid] = 1; g.smooth = True


def measure(P, bm, fm, fp, hid):
    """Петли, замки и углы стёкол. Оси игры: x вправо, y вверх, z назад."""
    T = lambda c: [round(c[0], 4), round(c[2], 4), round(-c[1], 4)]; info = dict(doors={}, panes=[])
    for part in DOORS:
        vs = [v.co for f in bm.faces if f[fp] == part and not f[hid] for v in f.verts]
        if not vs: continue
        low = [c for c in vs if .45 < c.z - P['floor'] + .19 < .95]; ys = [c.y for c in low]; y1, y0 = max(ys), min(ys); sg = -1 if part in (FL, RL) else 1
        hx = max(abs(c.x) for c in low if c.y > y1 - .10); lx = max(abs(c.x) for c in low if c.y < y0 + .10); zz = [c.z for c in vs]
        info['doors'][str(part)] = dict(hinge=[round(sg * (hx - .035), 4), round(-(y1 - .015), 4)], latch=[round(sg * (lx - .03), 4), round(-(y0 + .03), 4)], y=[round(min(zz), 4), round(max(zz), 4)])
    # стёкла: по связным кускам
    seen = set()
    for f in bm.faces:
        if f[fm] != G.GLASS or f in seen: continue
        st, isle = [f], []; seen.add(f)
        while st:
            g = st.pop(); isle.append(g)
            for e in g.edges:
                for h in e.link_faces:
                    if h[fm] == G.GLASS and h not in seen: seen.add(h); st.append(h)
        vs = list({v for g in isle for v in g.verts}); c = sum((v.co for v in vs), Vector()) / len(vs); part = isle[0][fp]
        n = sum((g.normal * g.calc_area() for g in isle), Vector()).normalized()
        kind = 'side' if abs(n.x) > .6 else 'front' if c.y > -.2 else 'rear'; a = Vector((0, 1, 0)) if kind == 'side' else Vector((1, 0, 0)); b = Vector((0, 0, 1))
        pts = []
        for i in range(8):
            t = math.pi * 2 * i / 8 + .39; d = a * math.cos(t) + b * math.sin(t); pts.append(T(max(vs, key=lambda v: (v.co - c).dot(d)).co))
        info['panes'].append(dict(kind=kind, part=part, c=T(c), pts=pts, area=round(sum(g.calc_area() for g in isle), 3)))
    return info


def frame(P, surf):
    """Что видно в открытый проём: средняя стойка, пол, задняя стенка, полость багажника, балка под бампером."""
    o = []; W, L, z0 = P['W'], P['L'], P['floor'] + .055; D = P['regions']['doors']; st = P['stations']; so = P['side_outline']
    def add(bm, m, part=G.BODY): o.append(G.from_bm(bm, 'fr', m, part))
    if len(D) > 2:                                                            # средняя стойка
        s, y = st[D[1] - 1], so[D[1] - 1][1]; top = s['l2'][2] - .02
        for sg in (1, -1):
            bm = bmesh.new(); rows = []
            for i in range(9):
                z = G.lerp(z0, top, i / 8); h = surf.side(y, z, sg); x = (abs(h.x) if h else W / 2) - .088; w = G.lerp(.105, .050, i / 8); yy = G.lerp(y, s['l2'][0], max(0, (z - .8) / max(.1, top - .8)))
                rows.append([bm.verts.new((sg * (x + dx), yy + dy, z)) for dx, dy in ((0, w), (0, -w), (-.07, -w * .8), (-.07, w * .8))])
            for i in range(8):
                for k in range(4): bm.faces.new([rows[i][k], rows[i][(k + 1) % 4], rows[i + 1][(k + 1) % 4], rows[i + 1][k]])
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces); add(bm, G.PAINT)
    c = P['cabin']; ya, yb = c['dash_y'] + .25, (c['rear_y'] or c['front_y']) - .45
    add(G.rbox(W * .80, ya - yb, .03, (0, (ya + yb) / 2, z0), .01, 1), G.INNER); add(G.rbox(.24, ya - yb, .16, (0, (ya + yb) / 2, z0 + .08), .05, 2), G.INNER)      # пол и тоннель
    add(G.rbox(W * .78, .03, c['dash_z'] - z0, (0, ya, (c['dash_z'] + z0) / 2), .01, 1), G.INNER)
    if P['name'] != 'van':
        zt = surf.ray((0, -L / 2 + .42, 3), (0, 0, -1))[0]; zt = zt.z - .09 if zt else .85; y0, y1 = -L / 2 + .16, max(yb - .05, -L / 2 + 1.05)
        add(G.rbox(W * .62, .05, .11, (0, -L / 2 + .13, .52), .012, 2), G.RIM, REAR)                                                                             # балка бампера
        add(G.rbox(W * .78, .025, zt - .30, (0, y0, (zt + .30) / 2), .01, 1), G.PAINT, REAR)
        add(G.rbox(W * .60, y1 - y0, .02, (0, (y0 + y1) / 2, .36), .004, 1), G.INNER, REAR)
        for sg in (1, -1): add(G.rbox(.02, y1 - y0, zt - .38, (sg * W * .31, (y0 + y1) / 2, (zt + .34) / 2), .004, 1), G.INNER, REAR)
        add(G.rbox(W * .60, .02, zt - .38, (0, y1, (zt + .34) / 2), .004, 1), G.INNER, REAR); add(G.rbox(.30, .22, .16, (-.22, y0 + .42, .45), .03, 2, ('Z', .3)), G.BLACK, REAR)
    return o


def trim(P, surf):
    """Обивка двери: подлокотник, ручка, карман, динамик."""
    o = []; D = P['regions']['doors']; so = P['side_outline']
    for d, (pl, pr) in zip(range(len(D) - 1), ((FL, FR), (RL, RR))):
        ya, yb = so[D[d] - 1][1], so[D[d + 1] - 1][1]; y = (ya + yb) / 2; w = ya - yb; zb = P['stations'][D[d] - 1]['l0'][2]
        if d: y += .10; w -= .22
        for sg, part in ((-1, pl), (1, pr)):
            def box(sx, sy, sz, dy, z, m, r=.02, dx=0):
                h = surf.side(y + dy, z, sg)
                if h: o.append(G.from_bm(G.rbox(sx, sy, sz, (sg * (abs(h.x) - .075 - sx / 2 + .004 - dx), y + dy, z), r, 2), 'tr', m, part))
            box(.060, w * .56, .055, -.04, zb - .245, G.BLACK, .022); box(.034, .13, .028, w * .26, zb - .16, G.CHROME, .010); box(.050, w * .52, .15, .02, P['floor'] + .22, G.BLACK, .02)
            box(.012, .17, .17, w * .30, P['floor'] + .27, G.BLACK, .06); box(.030, .09, .12, w * .14, zb - .17, G.BLACK, .014)
    return o
