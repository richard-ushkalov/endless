# Просмотр: пустой кузов седана без навески. blender -b -P try_shell.py -- out.jpg
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import bpy, time
bpy.ops.wm.read_factory_settings(use_empty=True)
import cargen as G, specs, preview
t=time.time(); o=G.body_shell(specs.SEDAN,2)
me=o.data; print('VERTS',len(me.vertices),'FACES',len(me.polygons),'attrs',[(a.name,a.domain) for a in me.attributes],round(time.time()-t,2))
import numpy as np
mat=np.zeros(len(me.polygons),int); me.attributes['mat'].data.foreach_get('value',mat)
g=np.zeros(len(me.edges),int); me.attributes['gap'].data.foreach_get('value',g); print('gap edges',g.sum())
preview.materials(o,G.MATNAMES)
for p,m in zip(me.polygons,mat): p.material_index=int(m); p.use_smooth=True
preview.sheet(sys.argv[sys.argv.index('--')+1])
print('DONE',round(time.time()-t,2))
