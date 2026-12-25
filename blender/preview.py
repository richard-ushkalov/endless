# Быстрый просмотр: четыре ракурса одним листом.
import bpy, math, sys
from mathutils import Vector
import numpy as np


def look(cam, frm, to):
    cam.location = frm; cam.rotation_euler = (Vector(to) - Vector(frm)).to_track_quat('-Z', 'Y').to_euler()


COLORS = {0: (.32, .33, .36, 1), 1: (.03, .04, .05, 1), 2: (.02, .02, .02, 1), 3: (.8, .8, .82, 1), 4: (.75, .8, .85, 1), 5: (.55, .02, .02, 1),
          6: (.8, .35, .02, 1), 7: (.8, .8, .75, 1), 8: (.025, .025, .025, 1), 9: (.55, .56, .58, 1), 10: (.03, .03, .035, 1), 11: (.015, .015, .015, 1),
          12: (.9, .1, .05, 1), 13: (.3, .3, .3, 1), 14: (.5, .33, .25, 1), 15: (.6, .02, .02, 1), 16: (.5, .52, .55, 1), 17: (.9, .75, .5, 1)}


def materials(o, names):
    o.data.materials.clear()
    for i, n in enumerate(names):
        m = bpy.data.materials.get('M_' + n) or bpy.data.materials.new('M_' + n)
        m.use_nodes = True; b = m.node_tree.nodes.get('Principled BSDF')
        b.inputs['Base Color'].default_value = COLORS[i]
        b.inputs['Roughness'].default_value = {0: .28, 1: .05, 2: .6, 3: .15, 4: .08, 5: .12, 9: .3, 8: .8}.get(i, .6)
        b.inputs['Metallic'].default_value = {0: .5, 3: 1, 9: .9, 13: .9}.get(i, 0)
        m.diffuse_color = COLORS[i]; m.metallic = .2; m.roughness = .35
        o.data.materials.append(m)


def sheet(path, views=None, size=(720, 440), engine='BLENDER_EEVEE', target=(0, 0, .65), r=6.2, lens=62):
    sc = bpy.context.scene
    if not sc.camera:
        c = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', c); sc.collection.objects.link(co); sc.camera = co
        w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
        w.node_tree.nodes['Background'].inputs[0].default_value = (.22, .25, .3, 1); w.node_tree.nodes['Background'].inputs[1].default_value = .8
        for loc, en, sz, rot in (((0, 0, 6), 500, 7, (0, 0, 0)), ((6, 5, 4), 500, 4, None), ((-6, -5, 3), 380, 4, None)):
            l = bpy.data.lights.new('l', 'AREA'); l.energy = en; l.size = sz; lo = bpy.data.objects.new('l', l); sc.collection.objects.link(lo)
            lo.location = loc
            if rot is None: lo.rotation_euler = (Vector((0, 0, .5)) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        me = bpy.data.meshes.new('ground'); me.from_pydata([(-20, -20, 0), (20, -20, 0), (20, 20, 0), (-20, 20, 0)], [], [(0, 1, 2, 3)])
        g = bpy.data.objects.new('ground', me); sc.collection.objects.link(g)
        gm = bpy.data.materials.new('G'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (.12, .12, .13, 1); me.materials.append(gm)
    sc.render.engine = engine; sc.render.resolution_x, sc.render.resolution_y = size; sc.render.film_transparent = False
    try: sc.eevee.taa_render_samples = 16
    except Exception: pass
    sc.camera.data.lens = lens
    views = views or [(35, 14), (145, 12), (90, 3), (180, 8)]     # азимут от носа, высота
    imgs = []
    for n, v in enumerate(views):
        az, el = v[0], v[1]; rr = v[2] if len(v) > 2 else r; tg = v[3] if len(v) > 3 else target
        a, e = math.radians(az), math.radians(el)
        frm = (tg[0] + rr * math.sin(a) * math.cos(e), tg[1] + rr * math.cos(a) * math.cos(e), tg[2] + rr * math.sin(e))
        look(sc.camera, frm, tg)
        sc.render.filepath = path + f'.{n}.png'; bpy.ops.render.render(write_still=True)
        im = bpy.data.images.load(path + f'.{n}.png'); a = np.array(im.pixels[:], dtype=np.float32).reshape(size[1], size[0], 4); imgs.append(a); bpy.data.images.remove(im)
    cols = 2; rows = (len(imgs) + 1) // 2
    out = np.zeros((rows * size[1], cols * size[0], 4), np.float32); out[..., 3] = 1
    for n, a in enumerate(imgs):
        r0 = rows - 1 - n // 2; c0 = n % 2
        out[r0 * size[1]:(r0 + 1) * size[1], c0 * size[0]:(c0 + 1) * size[0]] = a
    im = bpy.data.images.new('sheet', cols * size[0], rows * size[1]); im.pixels = out.ravel(); im.filepath_raw = path; im.file_format = 'JPEG' if path.endswith('jpg') else 'PNG'; im.save()
    import os
    for n in range(len(imgs)): os.remove(path + f'.{n}.png')
