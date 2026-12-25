# Рука водителя. Кисть — открытая модель Amazon (hand/LICENSE.md), всё остальное строится здесь: мужские
# пропорции, поза хвата, костяшки, сухожилия, вены, ногти, запястье, рукав с манжетой и часы.
# Оси кисти: +y от запястья к пальцам, +z тыльная сторона, большой палец смотрит в -x (правая рука).
# Предплечье и плечо уходят в -y. Левая рука — зеркало правой, его делает игра.
import bpy, bmesh, math, os
import numpy as np
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
SKIN, SLEEVE, CUFF, CASE, DIAL, STRAP = range(6)
UPPER, FORE0, FORE1, FORE2, HAND, TH, IX, MD, RGM, RG, LTM, LT = 0, 1, 2, 3, 4, 5, 8, 11, 14, 15, 18, 19
BONES = 22
SIZE = 1.075; FORE = .272; ARM = .322                                  # метры: кисть крупнее исходной, предплечье, плечо
TWIST = math.radians(95)                                               # насколько кисть повёрнута относительно локтя в исходной позе

NAMES = {'wrist': HAND, 'thumb-metacarpal': TH, 'thumb-phalanx-proximal': TH + 1, 'thumb-phalanx-distal': TH + 2, 'thumb-tip': TH + 2}
for f, b, mc in (('index', IX, HAND), ('middle', MD, HAND), ('ring', RG, RGM), ('pinky', LT, LTM)):
    NAMES.update({f'{f}-finger-metacarpal': mc, f'{f}-finger-phalanx-proximal': b, f'{f}-finger-phalanx-intermediate': b + 1, f'{f}-finger-phalanx-distal': b + 2, f'{f}-finger-tip': b + 2})
PARENT = {TH: HAND, TH + 1: TH, TH + 2: TH + 1, IX: HAND, IX + 1: IX, IX + 2: IX + 1, MD: HAND, MD + 1: MD, MD + 2: MD + 1, RGM: HAND, RG: RGM, RG + 1: RG, RG + 2: RG + 1, LTM: HAND, LT: LTM, LT + 1: LT, LT + 2: LT + 1}
CHAIN = [TH, TH + 1, TH + 2, IX, IX + 1, IX + 2, MD, MD + 1, MD + 2, RGM, RG, RG + 1, RG + 2, LTM, LT, LT + 1, LT + 2]
# поза, в которой рука «слеплена»: полусжатый кулак, как на руле (сгиб, вбок, вокруг оси)
POSE = {TH: (10, 8, 0), TH + 1: (16, 0, 0), TH + 2: (24, 0, 0), IX: (36, 1, 0), IX + 1: (50, 0, 0), IX + 2: (28, 0, 0), MD: (40, 0, 0), MD + 1: (52, 0, 0), MD + 2: (30, 0, 0),
        RGM: (4, 0, 0), RG: (42, -1, 0), RG + 1: (52, 0, 0), RG + 2: (30, 0, 0), LTM: (8, 0, 0), LT: (42, -3, 0), LT + 1: (48, 0, 0), LT + 2: (30, 0, 0)}


def H(v): return Vector((-v[1], -v[2], v[0]))                          # из осей файла в оси кисти
def gauss(d, s): return np.exp(-(d / s) ** 2)
def smooth(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)


def load():
    """Сетка кисти, веса по нашим костям и суставы раскрытой ладони."""
    bpy.ops.import_scene.gltf(filepath=os.path.join(HERE, 'hand', 'right.glb'))
    rig = next(o for o in bpy.data.objects if o.type == 'ARMATURE'); src = next(o for o in bpy.data.objects if o.type == 'MESH' and len(o.vertex_groups) > 5)
    J = {b.name: rig.matrix_world @ b.matrix_local for b in rig.data.bones}; w0 = H(J['wrist'].translation); frames = {}; tips = {}
    for n, m in J.items():
        c = m.to_3x3(); x, y, z = H(c.col[0]), -H(c.col[2]), H(c.col[1]); M = Matrix((x, y, z)).transposed().to_4x4(); M.translation = (H(m.translation) - w0) * SIZE
        if n.endswith('tip'): tips[NAMES[n]] = M.translation.copy()
        elif n in ('index-finger-metacarpal', 'middle-finger-metacarpal'): continue
        else: frames[NAMES[n]] = M
    # y каждой кости — точно на следующий сустав, x — ось сгиба
    nxt = {TH: TH + 1, TH + 1: TH + 2, IX: IX + 1, IX + 1: IX + 2, MD: MD + 1, MD + 1: MD + 2, RGM: RG, RG: RG + 1, RG + 1: RG + 2, LTM: LT, LT: LT + 1, LT + 1: LT + 2}
    for b, M in frames.items():
        if b == HAND: M.identity(); continue
        y = ((frames[nxt[b]].translation if b in nxt else tips[b]) - M.translation).normalized(); z = M.to_3x3().col[2]; z = (z - y * z.dot(y)).normalized(); x = y.cross(z); t = M.translation.copy(); N = Matrix((x, y, z)).transposed().to_4x4(); N.translation = t; frames[b] = N
    bm = bmesh.new(); bm.from_mesh(src.data); dl = bm.verts.layers.deform.active; bmesh.ops.transform(bm, matrix=src.matrix_world, verts=bm.verts)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5); bmesh.ops.join_triangles(bm, faces=bm.faces, angle_face_threshold=math.radians(60), angle_shape_threshold=math.radians(70), cmp_seam=False, cmp_sharp=False, cmp_uvs=False, cmp_vcols=False, cmp_materials=False)
    gn = [NAMES[g.name] for g in src.vertex_groups]; W = np.zeros((len(bm.verts), BONES)); bm.verts.ensure_lookup_table()
    for i, v in enumerate(bm.verts):
        for g, w in v[dl].items(): W[i, gn[g]] += w
        v.co = (H(v.co) - w0) * SIZE
    bm.verts.layers.deform.remove(dl); num = bm.verts.layers.int.new('num')
    for i, v in enumerate(bm.verts): v[num] = i
    # торец запястья открываем и вытягиваем кожу под рукав
    bm.normal_update(); low = min(v.co.y for v in bm.verts); cap = [f for f in bm.faces if f.calc_center_median().y < low + .012 and f.normal.y < -.75]; bmesh.ops.delete(bm, geom=cap, context='FACES'); bm.verts.ensure_lookup_table(); bm.verts.index_update(); W = W[[v[num] for v in bm.verts]]; bm.verts.layers.int.remove(num)
    bm.normal_update(); return bm, W, frames, tips


def clean(co, W, frames, tips):
    """У исходной модели часть вершин между пальцами привязана к чужому пальцу: оставляем только ближние кости."""
    D = np.full((len(co), BONES), 9.); D[:, HAND] = 0
    for b in CHAIN: D[:, b] = seg(co, frames[b].translation, tips[b] if b in tips else frames[b + 1].translation)[0]
    near = D[:, CHAIN].min(1); W = np.where((D - near[:, None] > .013) & (np.arange(BONES) != HAND), 0, W); lost = W.sum(1) < .05; W[lost, HAND] = 1; return W / W.sum(1, keepdims=True)


def fatten(co, W, frames, tips):
    """Женственная кисть -> мужская: толще пальцы и ладонь."""
    out = co.copy(); k = {TH: 1.10, TH + 1: 1.16, TH + 2: 1.20}
    for b in range(IX, BONES): k[b] = 1.17
    k[RGM] = k[LTM] = 1.0
    for b, M in frames.items():
        if b == HAND or k[b] == 1: continue
        o = np.array(M.translation); y = np.array(M.to_3x3().col[1]); d = co - o; ax = np.outer(d @ y, y); w = W[:, b] * smooth(-.006, .010, d @ y) if b in (TH, IX, MD, RG, LT) else W[:, b]
        out += (d - ax) * (w * (k[b] - 1))[:, None]
    palm = W[:, HAND] + W[:, RGM] + W[:, LTM]; out[:, 2] += co[:, 2] * palm * .10 * smooth(-.02, .03, co[:, 1]); out[:, 0] += co[:, 0] * palm * .05 * smooth(0, .05, co[:, 1]); return out


def rigged(bm, W, frames, tips):
    """Арматура, поза хвата, исправление складок. Возвращает раскрытую и сжатую сетки одной топологии."""
    me = bpy.data.meshes.new('hand'); bm.to_mesh(me); ob = bpy.data.objects.new('hand', me); bpy.context.scene.collection.objects.link(ob)
    for b in range(BONES):
        g = ob.vertex_groups.new(name=str(b))
        for i in np.nonzero(W[:, b] > 1e-4)[0]: g.add([int(i)], float(W[i, b]), 'REPLACE')
    ad = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', ad); bpy.context.scene.collection.objects.link(rig); bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT'); eb = {}
    for b in [HAND] + CHAIN:
        e = ad.edit_bones.new(str(b)); M = frames[b]; e.head = M.translation; ln = .05 if b == HAND else max(.008, ((tips[b] if b in tips else frames[b + 1].translation) - M.translation).length); e.tail = M.translation + M.to_3x3().col[1] * ln; e.align_roll(M.to_3x3().col[2]); eb[b] = e
        if b in PARENT: e.parent = eb[PARENT[b]]
    bpy.ops.object.mode_set(mode='OBJECT')
    for b, (fl, dv, tw) in POSE.items(): p = rig.pose.bones[str(b)]; p.rotation_mode = 'ZXY'; p.rotation_euler = (math.radians(-fl), math.radians(tw), math.radians(dv))
    m = ob.modifiers.new('a', 'ARMATURE'); m.object = rig; m.use_deform_preserve_volume = True; s = ob.modifiers.new('c', 'CORRECTIVE_SMOOTH'); s.factor = .5; s.iterations = 14; s.use_pin_boundary = True
    bpy.context.view_layer.update(); dg = bpy.context.evaluated_depsgraph_get(); ev = ob.evaluated_get(dg).to_mesh(); grip = np.array([v.co[:] for v in ev.vertices]); rest = {b: rig.pose.bones[str(b)].matrix.copy() for b in [HAND] + CHAIN}
    ob.modifiers.clear(); return ob, grip, rest


def dense(ob, co, levels=2):
    me = ob.data.copy(); me.vertices.foreach_set('co', co.reshape(-1)); d = bpy.data.objects.new('d', me); bpy.context.scene.collection.objects.link(d)
    if not d.vertex_groups:
        for g in ob.vertex_groups: d.vertex_groups.new(name=g.name)
    s = d.modifiers.new('s', 'SUBSURF'); s.levels = levels; s.boundary_smooth = 'PRESERVE_CORNERS'; bpy.context.view_layer.update(); m = d.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh(); out = m.copy(); bpy.data.objects.remove(d); return out


def weights(me):
    W = np.zeros((len(me.vertices), BONES))
    for v in me.vertices:
        for g in v.groups: W[v.index, g.group] = g.weight
    return W / np.maximum(W.sum(1, keepdims=True), 1e-9)


def seg(p, a, b):
    a, b = np.array(a), np.array(b); d = b - a; t = np.clip(((p - a) @ d) / (d @ d), 0, 1); return np.linalg.norm(p - a - t[:, None] * d, axis=1), t


def sculpt(op, W, frames, tips):
    """Рельеф по раскрытой ладони: высота вдоль нормали и краски (ногти, румянец, складки кожи)."""
    n = len(op); h = np.zeros(n); blush = np.zeros(n); crease = np.zeros(n); nail = np.full(n, 1.); uv = np.zeros((n, 2)); near = np.full(n, 9.); F = {}
    for b, M in frames.items(): F[b] = (op - np.array(M.translation)) @ np.array(M.to_3x3())
    back = smooth(-.002, .007, op[:, 2] + .004); hand = W[:, HAND] + W[:, RGM] + W[:, LTM]
    # бугры ладони и мышца между большим и указательным
    c = (np.array(frames[TH].translation) * .45 + np.array(frames[IX].translation) * .55) + np.array((.004, .002, .004)); h += .0030 * gauss(np.linalg.norm(op - c, axis=1), .014) * back
    c = np.array(frames[TH].translation) * .6 + np.array(frames[TH + 1].translation) * .4 + np.array((.010, -.004, -.010)); h += .0026 * gauss(np.linalg.norm(op - c, axis=1), .016) * (1 - back)
    c = np.array((.026, .034, -.020)); h += .0020 * gauss(np.linalg.norm(op - c, axis=1), .018) * (1 - back)
    h += .0030 * gauss(np.linalg.norm((op - np.array((.021, -.016, .012))) * np.array((1, .8, 1)), axis=1), .009)             # головка локтевой кости
    xy = op[:, :2]
    for b, x0, a in ((IX, -.006, .9), (MD, -.001, 1.05), (RG, .004, .95), (LT, .008, .7)):                                       # сухожилия разгибателей
        k = np.array(frames[b].translation)[:2]; d, t = seg(xy, (x0, .006), k); h += .0011 * a * gauss(d, .0021) * back * smooth(.10, .35, t) * (1 - .35 * smooth(.85, 1, t)) * smooth(.4, .9, hand + W[:, b])
        d, t = seg(xy, (x0 + .004, .02), k + np.array((.0095, -.012))); h -= .0007 * gauss(d, .0045) * back * smooth(.35, .8, t) * hand
    for P in (((.024, .012), (.019, .036), (.0235, .058), (.0225, .074)), ((.019, .036), (.0085, .052), (.0095, .074)), ((-.012, .022), (-.0065, .044), (-.0120, .064), (-.0115, .078)), ((-.0065, .044), (.0035, .056), (-.0010, .076))):    # вены
        d = np.min([seg(xy, np.array(P[i]) * SIZE, np.array(P[i + 1]) * SIZE)[0] for i in range(len(P) - 1)], 0); h += .00075 * gauss(d, .0017) * back * smooth(.5, .95, hand)
    for b, k in ((IX, 1.), (MD, 1.1), (RG, .95), (LT, .8)):
        for j, (amp, sx, sy, red) in enumerate(((.0021, .0088, .0110, .55), (.0013, .0075, .0062, .60), (.0005, .0060, .0045, .35))):
            l = F[b + j]; w = W[:, b + j] + W[:, PARENT[b + j]]; top = smooth(-.004, .009, l[:, 2]); g = gauss(l[:, 1] - (.001 if j == 0 else 0), sy) * smooth(.5, .9, w)
            h += amp * k * g * gauss(l[:, 0], sx) * top; blush = np.maximum(blush, red * g * top)
            if j: h += .0004 * g; crease = np.maximum(crease, (1. if j == 1 else .65) * gauss(l[:, 1], .0068 if j == 1 else .0042) * smooth(.6, .9, w) * smooth(-.003, .004, l[:, 2])); s = np.abs(l[:, 1]) + (1 - np.clip(w, 0, 1)) * .1; m = s < near; near[m] = s[m]; uv[m, 0] = l[m, 0]; uv[m, 1] = l[m, 1]
        ln = (tips[b + 2] - frames[b + 2].translation).length; l = F[b + 1]; h -= .0004 * gauss(l[:, 1] - .013, .006) * W[:, b + 1]                                                                 # перехват между суставами
    for b in (TH + 1, TH + 2):
        l = F[b]; w = W[:, b] + W[:, b - 1]; g = gauss(l[:, 1], .0065) * smooth(.5, .9, w); top = smooth(-.001, .006, l[:, 2]); h += (.0018 if b == TH + 1 else .0010) * g * top; blush = np.maximum(blush, .5 * g * top); c1 = (.4 if b == TH + 1 else .9) * g * smooth(-.003, .004, l[:, 2]); crease = np.maximum(crease, c1); s = np.abs(l[:, 1]) + (1 - np.clip(w, 0, 1)) * .1; m = s < near; near[m] = s[m]; uv[m, 0] = l[m, 0]; uv[m, 1] = l[m, 1]
    for b in (TH + 2, IX + 2, MD + 2, RG + 2, LT + 2):                                                                             # ногти
        l = F[b]; own = W[:, b] > .55; ln = (tips[b] - frames[b].translation).length; end = l[own, 1].max(); th = b == TH + 2; hw, hl = (.0078, .0078) if th else ((.0062, .0066) if b != LT + 2 else (.0052, .0056)); cy = end - hl * (1.05 if th else 1.02)
        q = np.stack([np.abs(l[:, 0]) - (hw - .003), np.abs(l[:, 1] - cy) - (hl - .003)], 1); sd = np.linalg.norm(np.maximum(q, 0), axis=1) + np.minimum(q.max(1), 0) - .003; up = own & (l[:, 2] > -.001); nail[up] = np.minimum(nail[up], sd[up]); uv[up, 0] = l[up, 0]; uv[up, 1] = l[up, 1] - cy
        h[up] += (-.00055 * gauss(sd[up] - .0007, .0010) + .00035 * smooth(.0004, -.0010, sd[up])); blush = np.maximum(blush, .75 * W[:, b] * smooth(end - .016, end - .003, l[:, 1]))
    return h, blush, np.clip(crease, 0, 1), nail, uv


def ring_at(P, y, n):
    """Сечение запястья при данном y: полуоси и центр."""
    q = P[np.abs(P[:, 1] - y) < n]; return (q[:, 0].min() + q[:, 0].max()) / 2, (q[:, 2].min() + q[:, 2].max()) / 2, np.ptp(q[:, 0]) / 2, np.ptp(q[:, 2]) / 2


def tube(n, m, f):
    """Сетка n+1 колец по m точек: f(u, угол) -> точка. Углы идут от тыльной стороны."""
    P = np.array([[f(k / n, 2 * math.pi * q / m) for q in range(m)] for k in range(n + 1)]).reshape(-1, 3); T = []
    for k in range(n):
        for q in range(m): a, b = k * m + q, k * m + (q + 1) % m; T += [(a, b, b + m), (a, b + m, a + m)]
    return P, np.array(T)


def normals(P, T, weld=None):
    N = np.zeros_like(P); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; n = np.cross(b - a, c - a)
    for i in range(3): np.add.at(N, T[:, i], n)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)


def fore(y):
    """Веса предплечья и плеча по расстоянию от запястья."""
    W = np.zeros((len(y), BONES)); t = np.clip(-y / FORE, 0, 1); el = smooth(-FORE + .078, -FORE - .078, y); a = np.clip(1 - np.abs(t - .06) / .47, 0, 1); a[t < .06] = 1; c = np.clip(1 - np.abs(t - .53) / .47, 0, 1); b = np.clip((t - .53) / .47, 0, 1); s = a + b + c
    W[:, FORE2], W[:, FORE1], W[:, FORE0] = a / s * (1 - el), c / s * (1 - el), b / s * (1 - el); W[:, UPPER] = el; return W


def folds():
    r = np.random.default_rng(11); out = []
    for y0, y1, n, am, wd in ((.092, .135, 13, .0062, .0058), (.130, .215, 10, .0036, .0085), (.215, .315, 17, .0066, .0082), (.31, .46, 13, .0040, .0100), (.46, .56, 8, .0050, .0110)):
        for k in range(n): out.append((y0 + (y1 - y0) * (k + r.random()) / n, r.random() * 2 * math.pi, r.normal(0, .010), .45 + .75 * r.random(), wd * (.75 + .6 * r.random()), am * (.55 + .6 * r.random())))
    return out


FOLDS = folds()


def sleeve(wr):
    """Рукав: манжета в резинку, над ней ткань собрана складками, дальше ложится по руке."""
    cx, cz, rx, rz = wr; y0, yc = -.044, -.078
    def f(u, a):
        y = -.040 - (FORE + ARM - .010) * u
        t = -y / FORE; c, s = math.cos(a), math.sin(a); k = lambda *q: float(np.interp(-y, *q)); X = k((.04, .075, .10, .16, .24, .30, .45, .56), (rx + .0052, rx + .0062, .0445, .0490, .0535, .0560, .0585, .070)); Z = k((.04, .075, .10, .16, .24, .30, .45, .56), (rz + .0050, rz + .0062, .0405, .0455, .0525, .0560, .0600, .072))
        bag = float(smooth(-yc, -yc + .030, -y)); d = 0.
        for y0_, a0, sk, ln, wd, am in FOLDS:                                    # складка: дуга поперёк рукава, гребень круглый, по бокам пологие впадины
            da = (a - a0 + math.pi) % (2 * math.pi) - math.pi
            if abs(da) > ln * 1.6: continue
            v = (-y - y0_ - sk * da - .006 * math.sin(da * 2.1 + a0)) / wd
            if abs(v) < 3.2: d += am * math.exp(-(da / ln) ** 2) * (math.exp(-v * v) - .42 * math.exp(-((v - 1.25) / .9) ** 2) - .30 * math.exp(-((v + 1.35) / 1.0) ** 2))
        fold = d + .0030 * noise.noise(Vector((c * .9 + 2, s * .9, y * 7))) + .0010 * noise.noise(Vector((c * 2.0, s * 2.0, y * 19 + 9)))
        d = fold * bag; return ((cx * (1 - min(1, t)) + (X + d) * s), y, cz * (1 - min(1, t)) + (Z + d) * c)
    P, T = tube(132, 56, f)
    # манжета: край подвёрнут внутрь
    def g(u, a):
        K = ((.0010, -.050), (.0012, y0), (.0030, y0 + .0016), (.0052, y0 + .0004), (.0060, y0 - .003), (.0062, y0 - .012), (.0060, yc + .003), (.0050, yc), (.0030, yc - .003)); i = min(len(K) - 1, round(u * (len(K) - 1))); d, y = K[i]; return (cx + (rx + d) * math.sin(a), y, cz + (rz + d) * math.cos(a))
    Q, U = tube(8, 56, g); return (P, T[:, ::-1]), (Q, U[:, ::-1])


def watch(wr):
    cx, cz, rx, rz = wr; y = -.0265; out = []
    def band(u, a): K = ((.0004, -.0098), (.0024, -.0102), (.0030, -.0085), (.0030, .0085), (.0024, .0102), (.0004, .0098)); d, dy = K[min(5, round(u * 5))]; nar = 1 - .16 * (1 - math.cos(a)) / 2; return (cx + (rx + d) * math.sin(a), y + dy * nar, cz + (rz + d) * math.cos(a))
    P, T = tube(5, 64, band); out.append((P, T[:, ::-1], STRAP, None)); top = cz + rz
    def case(u, a): K = ((.0150, .0005), (.0196, .0012), (.0204, .0030), (.0204, .0082), (.0196, .0100), (.0182, .0106), (.0172, .0104), (.0168, .0092)); r, z = K[min(7, round(u * 7))]; return (cx + r * math.sin(a), y + r * math.cos(a), top + z)
    P, T = tube(7, 48, case); out.append((P, T, CASE, None)); a = np.linspace(0, 2 * math.pi, 41)[:-1]; P = np.concatenate([[(cx, y, top + .0092)], np.stack([cx + .0169 * np.sin(a), y + .0169 * np.cos(a), np.full(40, top + .0092)], 1)]); T = np.array([(0, i + 1, (i + 1) % 40 + 1) for i in range(40)]); uv = np.concatenate([[(.5, .5)], np.stack([.5 + .5 * np.sin(a), .5 + .5 * np.cos(a)], 1)]); out.append((P, T[:, ::-1], DIAL, uv)); return out


def build():
    bm, W, frames, tips = load(); co = np.array([v.co[:] for v in bm.verts]); W = clean(co, W, frames, tips)
    fat = fatten(co, W, frames, tips)
    for v, c in zip(bm.verts, fat): v.co = c
    # кожа под рукавом: вытягиваем кромку запястья
    num = bm.verts.layers.int.new('num')
    for i, v in enumerate(bm.verts): v[num] = i
    edge = [e for e in bm.edges if e.is_boundary]; ym = min(v.co.y for v in bm.verts)
    for dy, k in ((-.020, 1.06), (-.024, 1.10), (-.026, 1.10)):
        r = bmesh.ops.extrude_edge_only(bm, edges=edge); vs = [g for g in r['geom'] if isinstance(g, bmesh.types.BMVert)]; edge = [g for g in r['geom'] if isinstance(g, bmesh.types.BMEdge) and all(v in vs for v in g.verts)]; ym += dy; c = sum((v.co for v in vs), Vector()) / len(vs)
        for v in vs: v.co = Vector((c.x + (v.co.x - c.x) * k, ym, c.z + (v.co.z - c.z) * k)); v[num] = -1
    # новые вершины занимают места удалённых, поэтому веса раздаём по номерам, а не по порядку
    bm.verts.ensure_lookup_table(); bm.verts.index_update(); W = np.concatenate([W, np.eye(BONES)[HAND][None]])[[v[num] for v in bm.verts]]; bm.verts.layers.int.remove(num); y = np.array([v.co.y for v in bm.verts])
    k = smooth(.016, -.034, y)[:, None]; W = W * (1 - k) + fore(y) * k; bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob, grip, rest = rigged(bm, W, frames, tips); op = np.array([v.co[:] for v in ob.data.vertices]); A = dense(ob, op); B = dense(ob, grip); Wd = weights(B)
    pa = np.array([v.co[:] for v in A.vertices]); pb = np.array([v.co[:] for v in B.vertices]); h, blush, crease, nail, uv = sculpt(pa, Wd, frames, tips); B.update(); nb = np.array([v.normal[:] for v in B.vertices]); E = np.array([e.vertices[:] for e in B.edges]); deg = np.maximum(np.bincount(E.reshape(-1), minlength=len(pb)), 1)
    def relax(x, k):                                                         # чуть размыть по соседям: без ступенек на рельефе
        for _ in range(k): a = np.zeros_like(x); np.add.at(a, E[:, 0], x[E[:, 1]]); np.add.at(a, E[:, 1], x[E[:, 0]]); x = x * .5 + .5 * (a.T / deg).T
        return x
    knob = np.linalg.norm(pa - np.array(frames[IX].translation) - np.array((-.006, .001, .003)), axis=1); m = np.maximum(gauss(knob, .011), gauss(pb[:, 1] + .008, .014))[:, None]; pb = pb * (1 - m) + relax(pb, 26) * m; pb += nb * relax(h, 2)[:, None]
    B.calc_loop_triangles(); T = np.array([t.vertices[:] for t in B.loop_triangles]); wr = ring_at(pb, -.030, .004)
    parts = [dict(P=pb, T=T, W=Wd, mat=SKIN, uv=uv, tone=np.stack([np.clip(.5 + nail / .004, 0, 1), blush, crease], 1))]
    (P, Ts), (Q, Tc) = sleeve(wr); ang = lambda p, m: np.tile(np.arange(m) / m, len(p) // m)
    parts.append(dict(P=P, T=Ts, W=fore(P[:, 1]), mat=SLEEVE, uv=np.stack([ang(P, 56), P[:, 1]], 1))); parts.append(dict(P=Q, T=Tc, W=fore(Q[:, 1]), mat=CUFF, uv=np.stack([ang(Q, 56), Q[:, 1]], 1)))
    for p, t, m, u in watch(wr): parts.append(dict(P=p, T=t, W=fore(np.full(len(p), -.0265)), mat=m, uv=u if u is not None else np.zeros((len(p), 2))))
    # суставы: в позе хвата (к ней привязана сетка) и раскрытые относительно родителя (от них считаются углы)
    I = Matrix.Identity(4); Tw = Matrix.Rotation(TWIST, 4, 'Y'); bind = {b: I for b in range(BONES)}; bind.update(rest)
    for b in (FORE0, FORE1, FORE2): bind[b] = Matrix.Translation((0, -FORE, 0)) @ Tw
    bind[UPPER] = Matrix.Translation((0, -FORE - ARM, 0)) @ Tw; local = {b: frames[PARENT[b]].inverted() @ frames[b] for b in CHAIN}
    row = lambda M: [round(float(x), 6) for r in M for x in r]; rad = {}
    for b in [TH, TH + 1, TH + 2, IX, IX + 1, IX + 2, MD, MD + 1, MD + 2, RG, RG + 1, RG + 2, LT, LT + 1, LT + 2]:  # толщина фаланги со стороны ладони
        l = (pa - np.array(frames[b].translation)) @ np.array(frames[b].to_3x3()); ln = ((tips[b] if b in tips else frames[b + 1].translation) - frames[b].translation).length; m = (Wd[:, b] > .6) & (l[:, 1] > ln * .3) & (l[:, 1] < ln * .8) & (np.abs(l[:, 0]) < .004) & (l[:, 2] < 0); rad[b] = [round(float(ln), 5), round(float(-np.median(l[m, 2])) if m.any() else .008, 5)]
    palm = [i for i in np.nonzero((Wd[:, HAND] + Wd[:, RGM] + Wd[:, LTM] > .6) & (nb[:, 2] < -.45) & (pb[:, 1] > .018))[0]][::23]
    meta = dict(bones=BONES, fore=FORE, arm=ARM, twist=TWIST, bind=[row(bind[b]) for b in range(BONES)], open={str(b): row(local[b]) for b in CHAIN}, link={str(b): v for b, v in rad.items()}, palm=[[round(float(x), 5) for x in pb[i]] for i in palm], pose={str(b): v for b, v in POSE.items()}, wrist=[round(float(x), 5) for x in wr])
    return parts, meta
