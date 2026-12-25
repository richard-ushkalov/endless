# Просмотр кузова легковой. blender -b -P try_car.py -- sedan out.jpg
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import bpy, time, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
import cargen as G, specs, preview
name=sys.argv[sys.argv.index('--')+1]; out=sys.argv[sys.argv.index('--')+2]
t=time.time(); o=G.build(getattr(specs,name.upper()),2)[0]
me=o.data; mat=np.zeros(len(me.polygons),int); me.attributes['mat'].data.foreach_get('value',mat)
print('BUILT',len(me.vertices),'v',len(me.polygons),'f',round(time.time()-t,2),'s; by mat',{G.MATNAMES[i]:int((mat==i).sum()) for i in range(16)})
preview.materials(o,G.MATNAMES); me.polygons.foreach_set('material_index',mat)
v=None
if 'close' in sys.argv: v=[(150,14,3.4,(-.3,-1.9,.75)),(28,12,3.4,(.3,1.9,.6)),(95,8,3.6,(0,-1.2,.55)),(180,10,4.2,(0,0,.8))]
preview.sheet(out,views=v,lens=44 if v is None else 40)
print('DONE',round(time.time()-t,2))
