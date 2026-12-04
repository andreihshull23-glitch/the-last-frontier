# Reads an unrigged Tripo export (FBX or GLB) and writes its mesh for tools/rig/turret.py: positions in metres with the
# model stood on y = 0 and scaled to <height>, game axes (y up, facing +z), normals, UVs and the base-colour texture's path.
#   <venv>/bin/python -I tools/rig/static_dump.py <model.fbx> <out.json> <height>
import bpy, sys, json
src, out, height = sys.argv[1], sys.argv[2], float(sys.argv[3])
bpy.ops.wm.read_factory_settings(use_empty=True)
(bpy.ops.import_scene.fbx if src.lower().endswith('.fbx') else bpy.ops.import_scene.gltf)(filepath=src)
ob = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
G = lambda v: (v.x, v.z, -v.y)                      # Blender axes -> glTF / game axes
mw = ob.matrix_world
zs = [(mw @ v.co).z for v in ob.data.vertices]
k = height / (max(zs) - min(zs)); z0 = min(zs)
me = ob.data; uvl = me.uv_layers.active.data
me.calc_loop_triangles()
verts, key2i, ind = [], {}, []
for tri in me.loop_triangles:
    for li in tri.loops:
        vi = me.loops[li].vertex_index; uv = uvl[li].uv
        key = (vi, round(uv.x, 5), round(uv.y, 5))
        if key not in key2i:
            p = mw @ me.vertices[vi].co; g = G(p)
            n = (mw.to_3x3() @ me.loops[li].normal).normalized()
            key2i[key] = len(verts)
            verts.append({'p': [round(g[0] * k, 5), round((p.z - z0) * k, 5), round(g[2] * k, 5)], 'n': [round(c, 4) for c in G(n)], 'uv': [uv.x, 1 - uv.y]})
        ind.append(key2i[key])
img = next((n.image.filepath for m in me.materials if m and m.node_tree for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'basecolor' in n.image.name.lower()), None)
print('verts', len(verts), 'tris', len(ind) // 3, 'scale', round(k, 4))
json.dump({'verts': verts, 'ind': ind, 'texture': bpy.path.abspath(img) if img else None}, open(out, 'w'))
