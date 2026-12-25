# Просмотр салона с места водителя. blender -b -P try_cock.py -- out.jpg
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
import bpy, time, math, numpy as np
from mathutils import Vector
bpy.ops.wm.read_factory_settings(use_empty=True)
import cargen as G, cockpit as C, specs, preview
t=time.time(); ck,pc,gl,sh,info=C.build(specs.HERO); print('BUILT cockpit',len(ck.data.vertices),'v piece',len(pc.data.vertices),{k:len(g.data.vertices) for k,g in gl.items()},round(time.time()-t,2))
col=[(.05,.05,.055),(.09,.09,.095),(.03,.03,.032),(.55,.55,.57),(.42,.42,.40),(.035,.03,.028),(.10,.12,.15),(.01,.01,.012),(.1,.5,.4),(.02,.02,.02),(.6,.7,.8),(.02,.02,.02),(.7,.7,.72),(.7,.03,.02),(.82,.77,.66),(.13,.13,.14),(.1,.8,.6)]
me=ck.data; me.materials.clear()
for n,c in zip(C.NAMES,col):
    m=bpy.data.materials.new(n); m.use_nodes=True; b=m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value=(*c,1); b.inputs['Roughness'].default_value={'ALU':.35,'RING':.2,'GLOSS':.15,'GLOVE':.45,'LEATHER':.45,'MIRROR':.05}.get(n,.7); b.inputs['Metallic'].default_value=1 if n in('ALU','RING','MIRROR') else 0
    me.materials.append(m); pc.data.materials.append(m)
mat=np.zeros(len(me.polygons),int); me.attributes['mat'].data.foreach_get('value',mat); me.polygons.foreach_set('material_index',mat)
mp=np.zeros(len(pc.data.polygons),int); pc.data.attributes['mat'].data.foreach_get('value',mp); pc.data.polygons.foreach_set('material_index',mp); pc.location=(0,.292,1.105)
for g in gl.values(): g.hide_render=True
sh.hide_render=True
out=sys.argv[sys.argv.index('--')+1]
sc=bpy.context.scene; preview.sheet(out+'.x.png',views=[(0,0)],size=(64,40))
sc.world.node_tree.nodes['Background'].inputs[1].default_value=1.4
cam=sc.camera; cam.data.clip_start=.02
sc.render.resolution_x,sc.render.resolution_y=1280,720
cam.data.sensor_width=36; cam.data.lens=36/(2*math.tan(math.radians(104)/2))
preview.look(cam,(-.37,-.36,1.085),(-.33,.6,.955)); sc.render.filepath=out; sc.render.image_settings.file_format='JPEG'; bpy.ops.render.render(write_still=True)
if 'extra' in sys.argv:
    cam.data.lens=40; preview.look(cam,(-.30,-.25,1.12),(-.40,.35,.80)); sc.render.filepath=out.replace('.jpg','_b.jpg'); bpy.ops.render.render(write_still=True)
print('DONE',round(time.time()-t,2))
