# Затенение точек: сколько неба над ними видно. Общий расчёт для машин, рук и людей.
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree


def hemi(n):
    """Направления полусферы вокруг +Z с косинусным весом."""
    i = np.arange(n) + .5; r = np.sqrt(i / n); p = i * 2.399963
    return np.stack([r * np.cos(p), r * np.sin(p), np.sqrt(1 - i / n)], 1)


def bake_ao(co, tri, pos, nrm, rays=36, dist=1.2, ground=True, off=.004):
    """Затенение точек: доля неба над ними. co и tri — сетка, которая его загораживает."""
    H = hemi(rays); ao = np.ones(len(pos)); ray = BVHTree.FromPolygons(co.tolist(), tri.tolist(), all_triangles=True).ray_cast
    a = np.where(np.abs(nrm[:, 2:3]) < .9, [[0, 0, 1.]], [[1., 0, 0]]); T = np.cross(a, nrm); T /= np.linalg.norm(T, axis=1, keepdims=True) + 1e-9; B = np.cross(nrm, T)
    for k in range(len(pos)):
        D = H[:, :1] * T[k] + H[:, 1:2] * B[k] + H[:, 2:] * nrm[k]; o = pos[k] + nrm[k] * off; ov = Vector(o); occ = 0.
        for d in D:
            h = ray(ov, Vector(d), dist)[3]
            if h is not None: occ += 1 - .55 * h / dist
            elif ground and d[2] < -.02 and -o[2] / d[2] < dist: occ += .8 * (1 - .6 * (-o[2] / d[2]) / dist)
        ao[k] = 1 - occ / rays
    return np.clip(ao, 0, 1)
