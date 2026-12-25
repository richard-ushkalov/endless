# Просмотр: машина с распахнутыми дверями, капотом и снятой фарой. blender -b -P try_open.py -- sedan out.jpg
import sys, os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import bpy, math, bmesh
from mathutils import Matrix, Vector
import cargen as G, specs, preview, panels
name, out = sys.argv[sys.argv.index('--') + 1:][:2]; P = getattr(specs, name.upper()); bpy.ops.wm.read_factory_settings(use_empty=True)
o, surf, info = G.build(P, 2); bm = bmesh.new(); bm.from_mesh(o.data); fp = bm.faces.layers.int['part']; fm = bm.faces.layers.int['mat']
def turn(part, c, ax, a, extra=()):
    vs = list({v for f in bm.faces if f[fp] == part or f[fp] in extra for v in f.verts}); bmesh.ops.rotate(bm, verts=vs, cent=c, matrix=Matrix.Rotation(a, 3, ax))
for k, d in info['doors'].items():
    k = int(k); sg = -1 if k in (17, 19) else 1; turn(k, (d['hinge'][0], -d['hinge'][1], 0), 'Z', sg * 1.05, (5,) if k == 17 else (6,) if k == 18 else ())
hy = P['stations'][P['regions']['hood_end'] - 1]['c'][0]; hz = P['stations'][P['regions']['hood_end'] - 1]['c'][1]; turn(1, (0, hy, hz), 'X', .9)
kill = [f for f in bm.faces if f[fp] in (12, 3)]; bmesh.ops.delete(bm, geom=kill, context='FACES')
bm.to_mesh(o.data); bm.free(); preview.materials(o, G.MATNAMES)
for p in o.data.polygons: p.material_index = o.data.attributes['mat'].data[p.index].value
preview.sheet(out, views=[(-52, 16, 6.4), (-128, 14, 6.4), (-22, 12, 4.2, (-.4, 1.6, .6)), (-90, 6, 4.4)], size=(800, 520)); print('OPEN', name, len(o.data.vertices), info['doors'].keys(), [(p['kind'], p['part'], p['area']) for p in info['panes']])
