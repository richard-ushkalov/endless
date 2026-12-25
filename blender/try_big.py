# Просмотр фуры и автобуса. blender -b -P try_big.py -- truck out.jpg
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import bpy, time, numpy as np
bpy.ops.wm.read_factory_settings(use_empty=True)
import cargen as G, big, preview
name=sys.argv[sys.argv.index('--')+1]; out=sys.argv[sys.argv.index('--')+2]
t=time.time(); o=getattr(big,name)(); me=o.data; mat=np.zeros(len(me.polygons),int); me.attributes['mat'].data.foreach_get('value',mat)
print('BUILT',name,len(me.vertices),'v',round(time.time()-t,2),'s'); preview.materials(o,G.MATNAMES); me.polygons.foreach_set('material_index',mat)
r=13 if name=='bus' else 17
preview.sheet(out,views=[(35,12,r),(150,10,r),(90,4,r),(178,5,r*.62,(0,-6 if name=='bus' else -8,1.7))],lens=36,target=(0,0,1.5))
