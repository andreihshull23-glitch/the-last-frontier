# Bakes photo-scanned CC0 props (Poly Haven glTF downloads) into a world pack, assets/ph.json, in the
# same format as tools/bake-assets.mjs writes: quantised positions, normals, vertex colours. Each model is
# joined, decimated to its triangle budget, and its colour texture (times the AO in its ARM map) is sampled
# into the vertex colours. Real-world size is kept (Poly Haven models are in metres); the model stands on
# y = 0, centred on x and z. Credits: assets/CREDITS.md.
#
# Run with Blender as a Python module (pip install bpy into a Python 3.11 venv):
#   <venv>/bin/python -I tools/bake-props.py <modelsDir> [out=assets/ph.json]
# [only]: a comma list of names to bake; the pack's other models are kept.
# <modelsDir> holds one folder per Poly Haven id with its 1k glTF (<id>/<id>_1k.gltf, textures/...).
# The list of props, their names in the game and their triangle budgets is PROPS below.
import base64
import json
import os
import sys

import bpy
import numpy as np

PROPS = {
    # game name: (Poly Haven id, triangles)
    'barrel': ('Barrel_01', 1800),
    'barrel-blue': ('Barrel_02', 1800),
    'barrel-rust': ('barrel_03', 1400),
    'trashcan': ('metal_trash_can', 2400),
    'crate-military': ('old_military_crate', 1600),
    'crate-wood': ('wooden_crate_02', 1600),
    'crate-plastic': ('plastic_crate_03', 2400),
    'cardboard': ('cardboard_box_01', 1200),
    'container-ibc': ('industrial_pastic_container', 2400),
    'propane': ('propane_tank', 1800),
    'jerrycan': ('metal_jerrycan', 1600),
    'generator': ('portable_generator', 3000),
    'aircon': ('exterior_aircon_unit', 3000),
    'utility-box': ('utility_box_01', 1600),
    'utility-box-2': ('utility_box_02', 1600),
    'power-box': ('power_box_01', 2400),
    'security-light': ('security_light', 1600),
    'street-lamp': ('street_lamp_01', 3000),
    'hanging-lamp': ('hanging_industrial_lamp', 1800),
    'rack': ('worn_metal_rack', 2400),
    'tool-chest': ('metal_tool_chest', 2400),
    'barrier': ('concrete_road_barrier_02', 2400),
    'tyre': ('old_tyre', 1400),
    'trashbag': ('trashbag', 1400),
    'crt': ('Television_01', 1800),
    'radio': ('vintage_radio_transceiver', 2400),
    'bar-stool': ('bar_chair_round_01', 1800),
    'camera': ('security_camera_01', 1600),
    'wet-sign': ('WetFloorSign_01', 228),
    'crate-ammo': ('wooden_military_crate', 2000),
    'lpg': ('small_lpg_tank', 1800),
}

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'assets/ph.json'
only = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None


def image_array(img, size=256):
    """An image's pixels as a float array (h, w, 4), shrunk so a sample is an average, not a speck."""
    if img is None:
        return None
    img = img.copy()
    if max(img.size) > size:
        img.scale(size, size)
    w, h = img.size
    a = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, img.channels)
    if a.shape[2] < 4:
        a = np.concatenate([a, np.ones((h, w, 4 - a.shape[2]), np.float32)], 2)
    return a


def sample(a, u, v):
    h, w = a.shape[:2]
    x = int((u % 1.0) * w) % w
    y = int((v % 1.0) * h) % h
    return a[y, x]


def material_maps(mat):
    """(base colour image array, colour factor, ARM image array) for a Principled material."""
    if not mat or not mat.use_nodes:
        return None, (0.6, 0.6, 0.6, 1), None
    bsdf = next((n for n in mat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED'), None)
    base, factor, arm = None, (1, 1, 1, 1), None
    if bsdf:
        inp = bsdf.inputs['Base Color']
        factor = tuple(inp.default_value)
        if inp.is_linked:
            n = inp.links[0].from_node
            while n and n.type != 'TEX_IMAGE' and n.inputs and any(i.is_linked for i in n.inputs):
                n = next(i for i in n.inputs if i.is_linked).links[0].from_node
            if n and n.type == 'TEX_IMAGE':
                base = image_array(n.image)
                factor = (1, 1, 1, 1)
    for n in mat.node_tree.nodes:
        if n.type == 'TEX_IMAGE' and n.image and ('_arm' in n.image.name.lower() or '_ao' in n.image.name.lower()):
            arm = image_array(n.image, 128)
    return base, factor, arm


def bake(mid, tris):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    path = os.path.join(src, mid, f'{mid}_1k.gltf')
    bpy.ops.import_scene.gltf(filepath=path)
    meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    if not meshes:
        raise SystemExit('no mesh in ' + mid)
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    if len(meshes) > 1:
        bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # gather maps before the mesh changes
    maps = [material_maps(s.material) for s in ob.material_slots] or [(None, (0.6, 0.6, 0.6, 1), None)]
    n0 = sum(len(p.vertices) - 2 for p in ob.data.polygons)
    if n0 > tris:
        mod = ob.modifiers.new('dec', 'DECIMATE')
        mod.ratio = tris / n0
        mod.use_collapse_triangulate = True
        bpy.ops.object.modifier_apply(modifier=mod.name)
    tri = ob.modifiers.new('tri', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=tri.name)
    me = ob.data
    uvl = me.uv_layers.active.data if me.uv_layers.active else None
    try:
        me.calc_normals_split()
    except AttributeError:
        pass
    verts = {}
    pos, nrm, col, idx = [], [], [], []
    for poly in me.polygons:
        base, factor, arm = maps[min(poly.material_index, len(maps) - 1)]
        for li in poly.loop_indices:
            lp = me.loops[li]
            co = me.vertices[lp.vertex_index].co
            n = lp.normal if hasattr(lp, 'normal') else poly.normal
            c = np.array(factor[:3], np.float32)
            if uvl is not None and base is not None:
                u, v = uvl[li].uv
                c = sample(base, u, v)[:3] * np.array(factor[:3])
                if arm is not None:
                    c = c * (0.45 + 0.55 * sample(arm, u, v)[0])
            elif base is None:
                c = np.array(factor[:3]) ** (1 / 2.2)   # a plain colour is linear; the game wants sRGB
            rgb = tuple(int(max(0, min(255, round(x * 255)))) for x in c)
            # Blender Z-up -> game Y-up
            p = (co.x, co.z, -co.y)
            nn = (n[0], n[2], -n[1])
            key = (lp.vertex_index, rgb[0] >> 3, rgb[1] >> 3, rgb[2] >> 3, round(nn[0] * 8), round(nn[1] * 8), round(nn[2] * 8))
            k = verts.get(key)
            if k is None:
                k = len(pos)
                verts[key] = k
                pos.append(p); nrm.append(nn); col.append(rgb)
            idx.append(k)
    P = np.array(pos, np.float64)
    lo, hi = P.min(0), P.max(0)
    P -= np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    return P, np.array(nrm, np.float64), np.array(col, np.uint8), np.array(idx, np.int64), n0


posb, idxb, nrmb, colb = bytearray(), bytearray(), bytearray(), bytearray()
models, vo, io = {}, 0, 0
# baking a subset (the third argument) into an existing pack keeps the pack's other models as they are
if only and os.path.exists(out):
    old = json.load(open(out))
    ob = base64.b64decode(old['bin'])
    V, I0 = old['verts'], old['indices']
    o_pos, o_idx, o_nrm, o_col = 0, V * 6, V * 6 + I0 * 2, V * 6 + I0 * 2 + V * 3
    for name, m in old['models'].items():
        if name in only:
            continue
        a, n, b, k = m['vo'], m['vc'], m['io'], m['ic']
        models[name] = {**m, 'vo': vo, 'io': io}
        posb += ob[o_pos + a * 6:o_pos + (a + n) * 6]
        idxb += ob[o_idx + b * 2:o_idx + (b + k) * 2]
        nrmb += ob[o_nrm + a * 3:o_nrm + (a + n) * 3]
        colb += ob[o_col + a * 4:o_col + (a + n) * 4]
        vo += n; io += k
    print('kept', len(models), 'models from', out)
for name, (mid, tris) in PROPS.items():
    if only and name not in only:
        continue
    P, Nn, C, I, n0 = bake(mid, tris)
    n = len(P)
    if n > 65535:
        raise SystemExit('too many vertices: ' + name)
    q = min(8192, int(32767 / max(np.abs(P).max(), 1e-6)))
    bb = [*P.min(0), *P.max(0)]
    models[name] = {'vo': vo, 'vc': n, 'io': io, 'ic': len(I), 'q': q, 'bb': [round(float(v), 3) for v in bb], 'src': mid}
    posb += np.round(P * q).astype('<i2').tobytes()
    idxb += I.astype('<u2').tobytes()
    nl = np.linalg.norm(Nn, axis=1, keepdims=True)
    nrmb += np.clip(np.round(Nn / np.maximum(nl, 1e-6) * 127), -127, 127).astype('i1').tobytes()
    colb += np.concatenate([C, np.full((n, 1), 255, np.uint8)], 1).tobytes()
    vo += n; io += len(I)
    print(f'{name:<15} {mid:<28} {n0:>7} -> {len(I) // 3:>5} tris, {n:>5} verts, {bb[3] - bb[0]:.2f} x {bb[4] - bb[1]:.2f} x {bb[5] - bb[2]:.2f} m')
buf = bytes(posb + idxb + nrmb + colb)
json.dump({'v': 1, 'id': 'ph', 'verts': vo, 'indices': io, 'models': models, 'bin': base64.b64encode(buf).decode()}, open(out, 'w'))
print('wrote', out, os.path.getsize(out) // 1024, 'KB')
# the boxes the level generators place clutter by (js/data/ph.js), so they need not load the pack
boxes = os.path.join(os.path.dirname(os.path.abspath(out)), '..', 'js', 'data', 'ph.js')
with open(boxes, 'w') as f:
    f.write("// Generated by tools/bake-props.py from assets/ph.json: each scanned prop's bounding box in metres,\n"
            "// [minX, minY, minZ, maxX, maxY, maxZ] (centred on x and z, standing on y = 0). The level generators read it to\n"
            "// place and stamp clutter (js/gen/dress.js) without loading the pack.\nexport const PH_BOX = {\n")
    for k, v in models.items():
        f.write(f"  '{k}': [{', '.join(str(x) for x in v['bb'])}],\n")
    f.write('};\n')
print('wrote', boxes)
