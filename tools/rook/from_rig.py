# Reads a rigged Tripo export (FBX or GLB with a Mixamo-named skeleton) and writes what build.py needs:
# the mesh split at UV seams, its joints renamed to the game's human rig, and its skin weights moved onto
# the game's bones (fingers fold into the wrist, toes into the foot).
#   <venv>/bin/python -I tools/rook/from_rig.py <rigged.fbx> <out.json> <height>
import bpy, sys, json
from mathutils import Vector
src, out, height = sys.argv[1], sys.argv[2], float(sys.argv[3])
bpy.ops.wm.read_factory_settings(use_empty=True)
(bpy.ops.import_scene.fbx if src.lower().endswith('.fbx') else bpy.ops.import_scene.gltf)(filepath=src)
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
ob = next(o for o in bpy.context.scene.objects if o.type == 'MESH')
G = lambda v: (v.x, v.z, -v.y)                      # Blender axes -> glTF / game axes
bone = {b.name.split(':')[-1]: arm.matrix_world @ b.head_local for b in arm.data.bones}
tail = {b.name.split(':')[-1]: arm.matrix_world @ b.tail_local for b in arm.data.bones}
mw = ob.matrix_world
ys = [(mw @ v.co).z for v in ob.data.vertices]
k = height / (max(ys) - min(ys)); y0 = min(ys)
def P(v):
    g = G(v); return [round(g[0] * k, 5), round((g[1] - y0 * k / k) * k if False else (v.z - y0) * k, 5), round(g[2] * k, 5)]
J = {}
for s, side in (('L', 'Left'), ('R', 'Right')):
    J.update({f'Shoulder.{s}': side + 'Shoulder', f'UpperArm.{s}': side + 'Arm', f'LowerArm.{s}': side + 'ForeArm', f'Wrist.{s}': side + 'Hand',
              f'Tip.{s}': side + 'HandMiddle4', f'UpperLeg.{s}': side + 'UpLeg', f'LowerLeg.{s}': side + 'Leg', f'Foot.{s}': side + 'Foot', f'Toe.{s}': side + 'Toe_End'})
J.update({'Hips': 'Hips', 'Body': 'Hips', 'Abdomen': 'Spine', 'Torso': 'Spine1', 'Chest': 'Spine2', 'Neck': 'Neck', 'Head': 'Head', 'HeadTop': 'HeadTop_End'})
joints = {q: P(bone[m]) for q, m in J.items()}
MAP = {'Hips': 'Hips', 'Spine': 'Abdomen', 'Spine1': 'Torso', 'Spine2': 'Chest', 'Neck': 'Neck', 'Head': 'Head', 'HeadTop_End': 'Head'}
for s, side in (('L', 'Left'), ('R', 'Right')):
    MAP.update({side + 'Shoulder': f'Shoulder.{s}', side + 'Arm': f'UpperArm.{s}', side + 'ForeArm': f'LowerArm.{s}', side + 'Hand': f'Wrist.{s}',
                side + 'UpLeg': f'UpperLeg.{s}', side + 'Leg': f'LowerLeg.{s}', side + 'Foot': f'Foot.{s}', side + 'ToeBase': f'Foot.{s}', side + 'Toe_End': f'Foot.{s}'})
def qbone(name):
    n = name.split(':')[-1]
    if n in MAP: return MAP[n]
    if 'Hand' in n: return ('Wrist.L' if n.startswith('Left') else 'Wrist.R')
    raise KeyError(n)
gname = {g.index: qbone(g.name) for g in ob.vertex_groups}
me = ob.data; uvl = me.uv_layers.active.data
me.calc_loop_triangles()
verts, key2i, ind = [], {}, []
for tri in me.loop_triangles:
    for li in tri.loops:
        vi = me.loops[li].vertex_index; uv = uvl[li].uv
        key = (vi, round(uv.x, 5), round(uv.y, 5))
        if key not in key2i:
            v = me.vertices[vi]; w = {}
            for g in v.groups:
                if g.weight > 0.001: w[gname[g.group]] = w.get(gname[g.group], 0) + g.weight
            n = (mw.to_3x3() @ me.loops[li].normal if hasattr(me.loops[li], 'normal') else mw.to_3x3() @ v.normal).normalized()
            key2i[key] = len(verts)
            verts.append({'p': P(mw @ v.co), 'n': [round(c, 4) for c in G(n)], 'uv': [uv.x, 1 - uv.y], 'w': sorted(w.items(), key=lambda x: -x[1])[:4]})
        ind.append(key2i[key])
img = next((n.image.filepath for m in me.materials if m and m.node_tree for n in m.node_tree.nodes if n.type == 'TEX_IMAGE' and n.image and 'basecolor' in n.image.name.lower()), None)
print('verts', len(verts), 'tris', len(ind) // 3, 'texture', img, 'scale', round(k, 4))
for q in ('Hips', 'Chest', 'Head', 'UpperArm.L', 'Wrist.L', 'Wrist.R', 'Foot.L'): print(q, joints[q])
json.dump({'joints': joints, 'verts': verts, 'ind': ind, 'texture': bpy.path.abspath(img) if img else None}, open(out, 'w'))
