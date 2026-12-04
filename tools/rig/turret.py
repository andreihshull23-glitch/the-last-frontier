# Builds assets/people-turret.json: an unrigged Tripo turret (dumped by static_dump.py) cut into rigid parts on a
# four-bone rig of its own, so actors.js can turn it without any animation clips:
#   Root      the base, which stays put however the figure faces (actors.js turns it back)
#   Turn      everything above the turntable cut (`turn` metres up, on a crease the cut can follow), yawing about the dome's centre with the figure
#   Gun       everything above `gun` metres: slides back along -z when it fires (recoil)
#   Muzzle    no vertices: the barrel's mouth, where shots start (the family's `hand`)
# Colours are the base-colour texture at each vertex, levelled like the cast (build.py's auto_level). Seam copies are
# welded. The pack has its own one-frame Idle clip and no clipsFrom.
#   python3 -I tools/rig/turret.py <mesh.json> <basecolor.png> assets/people-turret.json [turn 0.37] [gun 0.55]
# then: <venv>/bin/python -I tools/blender/bake-ao.py assets/people-turret.json 0.45 16
import sys, json, base64, numpy as np
from PIL import Image
src, texp, out = sys.argv[1:4]
TURN = float(sys.argv[4]) if len(sys.argv) > 4 else 0.37
GUN = float(sys.argv[5]) if len(sys.argv) > 5 else 0.55
d = json.load(open(src))
V = d['verts']
pos = np.array([v['p'] for v in V], float); nrm = np.array([v['n'] for v in V], float); uv = np.array([v['uv'] for v in V], float)
ind = np.array(d['ind'], np.int64)

T = np.asarray(Image.open(texp).convert('RGB').resize((1024, 1024), Image.LANCZOS), float)
x = np.clip(uv[:, 0], 0, 1) * 1023; y = np.clip(uv[:, 1], 0, 1) * 1023
col = T[np.round(y).astype(int), np.round(x).astype(int)]

def auto_level(col, median=0.25, p90=0.55, gmax=1.15):   # as in tools/rook/build.py
    L = np.maximum(col @ np.array([0.2126, 0.7152, 0.0722]), 1e-4)
    m0, p0 = np.percentile(L, 50), np.percentile(L, 90)
    g = float(np.clip(np.log(p90 / median) / np.log(p0 / m0), 0.5, gmax)) if p0 > m0 * 1.01 else 1.0
    a = median / m0 ** g; L2 = a * L ** g
    k = 0.6; hi = L2 > k; L2[hi] = k + (1 - k) * np.tanh((L2[hi] - k) / (1 - k))
    return np.clip(col * (L2 / L)[:, None], 0, 1)
col = auto_level(col / 255) * 255

# the turntable's axis: the middle of the ring just under the cut
ring = pos[np.abs(pos[:, 1] - TURN) < 0.03]
cx, cz = (ring[:, 0].min() + ring[:, 0].max()) / 2, (ring[:, 2].min() + ring[:, 2].max()) / 2
# the gun's mouth: the front of the part above GUN, at the barrel's height (the forward-most tenth of the gun)
g = pos[pos[:, 1] > GUN]; zf = g[:, 2].max(); tip = g[g[:, 2] > zf - 0.06]
mouth = [float(tip[:, 0].mean()), float(tip[:, 1].mean()), float(zf)]
print('axis', round(cx, 3), round(cz, 3), 'mouth', np.round(mouth, 3))

# each triangle goes whole to one part, by its centre's height, so the cut follows triangle edges
tris = ind.reshape(-1, 3); cy = pos[tris][:, :, 1].mean(1)
part = np.where(cy > GUN, 2, np.where(cy > TURN, 1, 0))
# a vertex shared by two parts is copied, so every part stays rigid (the copies stay together at rest)
key = {}; P, N, C, S, I = [], [], [], [], []
for t, p in zip(tris, part):
    for v in t:
        k = (int(v), int(p))
        if k not in key:
            key[k] = len(P); P.append(pos[v]); N.append(nrm[v]); C.append(col[v]); S.append(p + 0)
        I.append(key[k])
P = np.array(P); N = np.array(N); C = np.array(C); S = np.array(S); I = np.array(I, np.int64)
# weld the UV-seam copies within each part
k2 = np.concatenate([np.round(P / 1e-5).astype(np.int64), S[:, None], np.round(N * 3).astype(np.int64)], 1)
_, first, inv = np.unique(k2, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
n = len(first); cnt = np.bincount(inv, minlength=n)[:, None]
Cw = np.zeros((n, 3)); np.add.at(Cw, inv, C); Cw /= cnt
Nw = np.zeros((n, 3)); np.add.at(Nw, inv, N); Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)
P, S, C, N = P[first], S[first], Cw, Nw
tri = inv[I].reshape(-1, 3); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]; I = tri.reshape(-1)
assert len(P) < 65535
print('vertices', len(P), 'triangles', len(I) // 3, 'per part', np.bincount(S))

# the rig: plain translations; inverse binds undo them, so the mesh is stored in model space
Q = [0, 0, 0, 1]; ONE = [1, 1, 1]
world = {'Root': [0, 0, 0], 'Turn': [cx, TURN, cz], 'Gun': [cx, GUN, cz], 'Muzzle': mouth}
parent = {'Root': -1, 'Turn': 0, 'Gun': 1, 'Muzzle': 2}
names = ['Root', 'Turn', 'Gun', 'Muzzle']
rig = []
for nm in names:
    w = world[nm]; pw = world[names[parent[nm]]] if parent[nm] >= 0 else [0, 0, 0]
    inv4 = np.eye(4); inv4[:3, 3] = -np.array(w)
    rig.append({'name': nm, 'parent': parent[nm], 't': [round(float(a - b), 5) for a, b in zip(w, pw)], 'r': Q, 's': ONE,
                'inv': [round(float(v), 5) for v in inv4.T.reshape(-1)]})
skin = np.stack([S, S, np.full(len(S), 255)], 1).astype(np.uint8)
q = int(32767 // np.abs(P).max())
h = P[:, 1].max() - P[:, 1].min()
model = {'vo': 0, 'vc': len(P), 'io': 0, 'ic': len(I), 'q': q, 'scale': round(1.0 / h, 4), 'base': round(float(P[:, 1].min()), 4)}
buf = b''.join([np.round(P * q).astype('<i2').tobytes(), I.astype('<u2').tobytes(),
                np.clip(np.round(N * 127), -127, 127).astype(np.int8).tobytes(),
                np.concatenate([np.round(C), np.full((len(P), 1), 255)], 1).astype(np.uint8).tobytes(), skin.tobytes()])
pack = {'id': 'turret', 'models': {'Turret': model}, 'rig': rig, 'turret': {'turn': 'Turn', 'gun': 'Gun', 'muzzle': 'Muzzle'},
        'clips': {'Idle': {'frames': 1, 'dur': 1, 'tracks': []}}, 'verts': len(P), 'indices': len(I), 'bin': base64.b64encode(buf).decode()}
json.dump(pack, open(out, 'w'), separators=(',', ':'))
print('wrote', out, model)
