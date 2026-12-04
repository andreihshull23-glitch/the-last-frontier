# Reads a Tripo export with its own (non-human) armature and writes what tools/rig/creature.py needs: the bind-pose
# mesh in metres, game axes (y up; the model stood on y = 0, its native size), normals, UVs, every vertex's bone weights,
# and each bone's head, tail and parent in the same space. No animation is read (these exports have none).
#   <venv>/bin/python -I tools/rig/creature_dump.py <model.fbx> <out.json>
import bpy, sys, json
src, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
(bpy.ops.import_scene.fbx if src.lower().endswith('.fbx') else bpy.ops.import_scene.gltf)(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
ob = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
G = lambda v: (v.x, v.z, -v.y)                      # Blender axes -> game axes
mw = ob.matrix_world
z0 = min((mw @ v.co).z for v in ob.data.vertices)
P = lambda v: [round(c, 5) for c in (lambda g: (g[0], g[1] - z0, g[2]))(G(v))]
me = ob.data; uvl = me.uv_layers.active.data
me.calc_loop_triangles()
gname = {g.index: g.name for g in ob.vertex_groups}
verts, key2i, ind = [], {}, []
for tri in me.loop_triangles:
    for li in tri.loops:
        vi = me.loops[li].vertex_index; uv = uvl[li].uv
        key = (vi, round(uv.x, 5), round(uv.y, 5))
        if key not in key2i:
            n = (mw.to_3x3() @ me.loops[li].normal).normalized()
            key2i[key] = len(verts)
            w = {gname[g.group]: round(g.weight, 4) for g in me.vertices[vi].groups if g.weight > 1e-4}
            verts.append({'p': P(mw @ me.vertices[vi].co), 'n': [round(c, 4) for c in G(n)], 'uv': [uv.x, 1 - uv.y], 'w': w, 'v': vi})
        ind.append(key2i[key])
bones = [{'name': b.name, 'parent': b.parent.name if b.parent else None,
          'head': P(arm.matrix_world @ b.head_local), 'tail': P(arm.matrix_world @ b.tail_local)} for b in arm.data.bones]
img = next((n.image.filepath for m in me.materials if m and m.node_tree for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'basecolor' in n.image.name.lower()), None)
print('verts', len(verts), 'tris', len(ind) // 3, 'bones', len(bones))
json.dump({'verts': verts, 'ind': ind, 'bones': bones, 'texture': bpy.path.abspath(img) if img else None}, open(out, 'w'))
