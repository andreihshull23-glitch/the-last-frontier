# Skin weights for Rook's mesh (a static GLB, e.g. from Tripo): bones are laid along the joints in joints.py,
# Blender's heat weighting runs on a welded copy of the mesh (it fails on the raw, seam-split one) and the
# weights are copied back to every original vertex.
#   <venv>/bin/python -I tools/rook/weights.py <rook.glb> <weights.json> tools/rook merge
import bpy, sys, json
sys.path.insert(0, sys.argv[3])
from joints import J, SEG
if len(sys.argv) > 5:
    J = dict(json.load(open(sys.argv[5]))['joints']); hy = (J['UpperLeg.L'][1] + J['UpperLeg.R'][1]) / 2
    J['Pelvis'] = [J['Hips'][0], hy - 0.16, J['Hips'][2]]   # the hip bone covers the seat, as in joints.py
glb, out = sys.argv[1], sys.argv[2]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
ob = [o for o in bpy.context.scene.objects if o.type == 'MESH'][0]
ob.scale = (float(sys.argv[6]) if len(sys.argv) > 6 else 1.812,) * 3
bpy.context.view_layer.objects.active = ob; ob.select_set(True)
bpy.ops.object.transform_apply(scale=True)
print('verts', len(ob.data.vertices))
B = lambda p: (p[0], -p[2], p[1])
arm = bpy.data.armatures.new('rig'); ao = bpy.data.objects.new('rig', arm); bpy.context.scene.collection.objects.link(ao)
bpy.context.view_layer.objects.active = ao; bpy.ops.object.mode_set(mode='EDIT')
for name, (h, t) in SEG.items():
    e = arm.edit_bones.new(name); e.head = B(J[h]); e.tail = B(J[t])
bpy.ops.object.mode_set(mode='OBJECT')
mode = sys.argv[4]
px = ob.copy(); px.data = ob.data.copy(); bpy.context.scene.collection.objects.link(px)
bpy.ops.object.select_all(action='DESELECT'); px.select_set(True); bpy.context.view_layer.objects.active = px
if mode == 'merge':
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.remove_doubles(threshold=0.0008); bpy.ops.object.mode_set(mode='OBJECT')
else:
    m = px.modifiers.new('r', 'REMESH'); m.mode = 'VOXEL'; m.voxel_size = float(mode); bpy.ops.object.modifier_apply(modifier='r')
print('proxy verts', len(px.data.vertices))
bpy.ops.object.select_all(action='DESELECT'); px.select_set(True); ao.select_set(True); bpy.context.view_layer.objects.active = ao
bpy.ops.object.parent_set(type='ARMATURE_AUTO')
print('proxy groups', len(px.vertex_groups), 'weighted', sum(1 for v in px.data.vertices if v.groups))
for g in px.vertex_groups: ob.vertex_groups.new(name=g.name)
dt = ob.modifiers.new('dt', 'DATA_TRANSFER'); dt.object = px; dt.use_vert_data = True; dt.data_types_verts = {'VGROUP_WEIGHTS'}
dt.vert_mapping = 'POLYINTERP_NEAREST'; dt.layers_vgroup_select_src = 'ALL'; dt.layers_vgroup_select_dst = 'NAME'
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
bpy.ops.object.modifier_apply(modifier='dt')
names = {g.index: g.name for g in ob.vertex_groups}
res = []; empty = 0
for v in ob.data.vertices:
    ws = sorted(((names[g.group], g.weight) for g in v.groups if g.weight > 0.001), key=lambda x: -x[1])[:4]
    if not ws: empty += 1
    res.append({'p': [round(c, 5) for c in (v.co.x, v.co.z, -v.co.y)], 'w': ws})
print('unweighted', empty)
json.dump(res, open(out, 'w'))
