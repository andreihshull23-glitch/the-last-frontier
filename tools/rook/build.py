# Builds assets/people-rook.json: Rook's mesh skinned to the human family's skeleton, so it plays people-man's clips
# (the pack says clipsFrom: 'man'). Each bone keeps the human rig's rotations and takes Rook's lengths; its bind
# frame is turned onto Rook's limb (the mesh stands arms-down, the rig binds in a T-pose), so the clips fit.
# Colours are the base-colour texture sampled at each vertex, brightened by <lift> (the scan is near black).
#   python3 -I tools/rook/build.py <rook.glb> <weights.json> assets/people-rook.json tools/rook assets/people-man.json 3.0
# then: tools/blender/bake-ao.py assets/people-rook.json 0.45 16
import sys, json, io, base64, numpy as np
sys.path.insert(0, sys.argv[4])
from rigmath import qmat, colmajor, compose
from glbload import load
from joints import J
from PIL import Image
glb, weights_path, out = sys.argv[1], sys.argv[2], sys.argv[3]
man = json.load(open(sys.argv[5]))
H = 1.812
rig = man['rig']; nb = len(rig); idx_of = {b['name']: i for i, b in enumerate(rig)}
Bq = [np.linalg.inv(colmajor(b['inv'])) for b in rig]          # bind (T-pose) frames
Pq = [B[:3, 3] for B in Bq]; Rq = [B[:3, :3] for B in Bq]
# check: rest offsets equal bind offsets in the parent's bind frame
for i, b in enumerate(rig):
    p = b['parent']
    if p >= 0:
        d = Rq[p].T @ (Pq[i] - Pq[p]) - np.array(b['t'])
        if np.abs(d).max() > 2e-3: print('offset differs', b['name'], np.round(d, 3))
def rot_between(a, b):
    a = a / np.linalg.norm(a); b = b / np.linalg.norm(b); v = np.cross(a, b); c = a @ b
    if c < -0.9999: return -np.eye(3)
    K = np.array([[0, -v[2], v[1]], [v[2], 0, -v[0]], [-v[1], v[0], 0]])
    return np.eye(3) + K + K @ K / (1 + c)
MAIN = {'Hips': 'Abdomen', 'Abdomen': 'Torso', 'Torso': 'Chest', 'Chest': 'Neck', 'Neck': 'Head'}
for s in 'LR':
    MAIN.update({f'Shoulder.{s}': f'UpperArm.{s}', f'UpperArm.{s}': f'LowerArm.{s}', f'LowerArm.{s}': f'Wrist.{s}', f'UpperLeg.{s}': f'LowerLeg.{s}', f'LowerLeg.{s}': f'Foot.{s}'})
# where Rook's foot bone sits: on the ground under the ankle, like the human rig's
Jr = dict(J)
for s in 'LR': Jr[f'Foot.{s}'] = (J[f'Foot.{s}'][0], 0.023, J[f'Foot.{s}'][2] + 0.03)
D = [np.eye(3)] * nb; P = [None] * nb
for i, b in enumerate(rig):
    n = b['name']; p = b['parent']
    if n in Jr: P[i] = np.array(Jr[n], float)
    elif p >= 0: P[i] = P[p] + D[p] @ (Pq[i] - Pq[p])
    else: P[i] = Pq[i].copy()
    if n in MAIN: D[i] = rot_between(Pq[idx_of[MAIN[n]]] - Pq[i], np.array(Jr[MAIN[n]]) - np.array(Jr[n]))
    elif n.startswith('Wrist.'): D[i] = rot_between(Rq[i][:, 1], np.array(J['Tip.' + n[-1]]) - np.array(J[n]))
    elif n.startswith('Foot.'): D[i] = rot_between(Rq[i][:, 1], np.array(J['Toe.' + n[-1]]) - np.array(Jr[n]))
    elif p >= 0 and n not in ('Body', 'Head') and not n.startswith('PT.') and not n.startswith('UpperLeg') and rig[p]['name'] != 'Root': D[i] = D[p]
# the new skeleton: the human rig's rotations, Rook's offsets
newrig = []
for i, b in enumerate(rig):
    p = b['parent']; nbn = dict(b)
    if p >= 0 and rig[p]['name'] != 'Root':
        nbn['t'] = [round(float(v), 5) for v in Rq[p].T @ D[p].T @ (P[i] - P[p])]
    newrig.append(nbn)
# feet hang off Root: put them where the rest-pose shins end
def rest_world(r):
    W = []
    for b in r:
        m = compose(b['t'], b['r'], b['s'])
        if b.get('pre'): m = colmajor(b['pre']) @ m
        if b['parent'] >= 0: m = W[b['parent']] @ m
        W.append(m)
    return W
W = rest_world(newrig)
for s in 'LR':
    f, ll = idx_of[f'Foot.{s}'], idx_of[f'LowerLeg.{s}']
    off = Rq[ll].T @ D[ll].T @ (P[f] - P[ll])
    ank = W[ll] @ np.append(off, 1)
    loc = np.linalg.inv(W[idx_of['Root']]) @ ank
    print('foot', s, 'was', np.round(newrig[f]['t'], 3), 'now', np.round(loc[:3], 3))
    newrig[f]['t'] = [round(float(v), 5) for v in loc[:3]]
for i, b in enumerate(newrig):
    Bn = np.eye(4); Bn[:3, :3] = D[i] @ Rq[i]; Bn[:3, 3] = P[i]
    b['inv'] = [round(float(v), 5) for v in np.linalg.inv(Bn).T.reshape(-1)]
# mesh
j, acc, img = load(glb)
pr = j['meshes'][0]['primitives'][0]
pos = acc(pr['attributes']['POSITION']).astype(float) * H
nrm = acc(pr['attributes']['NORMAL']).astype(float)
uv = acc(pr['attributes']['TEXCOORD_0']).astype(float)
ind = acc(pr['indices']).reshape(-1).astype(np.int64)
tex_i = j['textures'][j['materials'][0]['pbrMetallicRoughness']['baseColorTexture']['index']]['source']
tex = Image.open(io.BytesIO(img(tex_i))).convert('RGB')
print('texture', tex.size)
T = np.asarray(tex.resize((512, 512), Image.LANCZOS), float)
def sample(u, v):
    x = np.clip(u, 0, 1) * 511; y = np.clip(v, 0, 1) * 511
    x0 = np.floor(x).astype(int); y0 = np.floor(y).astype(int); x1 = np.minimum(x0 + 1, 511); y1 = np.minimum(y0 + 1, 511)
    fx = (x - x0)[:, None]; fy = (y - y0)[:, None]
    return (T[y0, x0] * (1 - fx) + T[y0, x1] * fx) * (1 - fy) + (T[y1, x0] * (1 - fx) + T[y1, x1] * fx) * fy
col = sample(uv[:, 0], uv[:, 1])
# the scan is near black; lift the darks so the figure reads under the deck's lights
lin = (col / 255) ** 2.2
lin = lin * float(sys.argv[6]) + 0.004
col = np.clip(lin ** (1 / 2.2) * 255, 0, 255)
print('colour mean', np.round(col.mean(0)), 'p10/p90 lum', np.percentile(col.mean(1), [10, 50, 90]).round())
# weights
wj = json.load(open(weights_path))
assert len(wj) == len(pos)
wp = np.array([w['p'] for w in wj]); assert np.abs(wp - pos).max() < 2e-3, np.abs(wp - pos).max()
sk = np.zeros((len(pos), 3), np.uint8); missing = [k for k, w in enumerate(wj) if not w['w']]
from numpy.linalg import norm
for k, w in enumerate(wj):
    ws = w['w']
    if not ws:
        d = norm(pos - pos[k], axis=1); d[missing] = 1e9; ws = wj[int(d.argmin())]['w']
    a = ws[0]; bb = ws[1] if len(ws) > 1 and ws[1][1] > 0.01 else ws[0]
    w0 = a[1] / (a[1] + (bb[1] if bb is not a else 0)) if bb is not a else 1
    sk[k] = (idx_of[a[0]], idx_of[bb[0]], round(w0 * 255))
# a connected piece of mesh belongs to one limb: a fingertip that touches a thigh pouch must not follow the leg
def limb(name):
    if name.startswith(('Shoulder', 'UpperArm', 'LowerArm', 'Wrist')): return 'arm' + name[-1]
    if name.startswith(('UpperLeg', 'LowerLeg', 'Foot')): return 'leg' + name[-1]
    return 'trunk'
names = [b['name'] for b in rig]
key = np.round(pos / 2e-4).astype(np.int64); _, weld = np.unique(key, axis=0, return_inverse=True); weld = weld.reshape(-1)
par = np.arange(weld.max() + 1)
def find(a):
    while par[a] != a: par[a] = par[par[a]]; a = par[a]
    return a
tri = weld[ind].reshape(-1, 3)
for a, b2, c in tri:
    ra, rb, rc = find(a), find(b2), find(c)
    par[rb] = ra; par[find(rc)] = ra
comp = np.array([find(w) for w in weld])
lim = np.array([limb(names[sk[k, 0]]) for k in range(len(pos))])
fixed = 0
for cid in np.unique(comp):
    vs = np.where(comp == cid)[0]
    groups, counts = np.unique(lim[vs], return_counts=True)
    if len(groups) < 2: continue
    major = groups[counts.argmax()]
    if major == 'trunk': continue
    bad = [v for v in vs if lim[v] != major and lim[v] != 'trunk']
    good = np.array([v for v in vs if lim[v] == major])
    for v in bad:
        n = good[np.linalg.norm(pos[good] - pos[v], axis=1).argmin()]; sk[v] = sk[n]; fixed += 1
# and no triangle may join an arm to a leg: move the odd vertex to its neighbours' limb
lim = np.array([limb(names[sk[k, 0]]) for k in range(len(pos))])
for t in ind.reshape(-1, 3):
    ls = lim[t]
    if len(set(ls)) == 3 or (len(set(ls)) == 2 and 'trunk' not in ls):
        for v in t:
            others = [o for o in t if o != v and lim[o] != lim[v]]
            if len(others) == 2 and lim[others[0]] == lim[others[1]]: sk[v] = sk[others[0]]; lim[v] = lim[others[0]]; fixed += 1
print('limb fixes', fixed)
# rest-pose height, as the bake measures it
Wr = rest_world(newrig)
M = [Wr[i] @ colmajor(newrig[i]['inv']) for i in range(nb)]
y = np.array([(M[sk[k, 0]] @ np.append(pos[k], 1))[1] for k in range(len(pos))])
y0, y1 = y.min(), y.max(); print('rest height', round(y1 - y0, 3), 'base', round(y0, 3))
q = int(32767 // np.abs(pos).max())
model = {'vo': 0, 'vc': len(pos), 'io': 0, 'ic': len(ind), 'q': q, 'scale': round(1.8 / (y1 - y0), 4), 'base': round(float(y0), 4)}
buf = b''.join([np.round(pos * q).astype('<i2').tobytes(), ind.astype('<u2').tobytes(),
                np.clip(np.round(nrm * 127), -127, 127).astype(np.int8).tobytes(),
                np.concatenate([np.round(col), np.full((len(pos), 1), 255)], 1).astype(np.uint8).tobytes(), sk.tobytes()])
outj = {'id': 'rook', 'models': {'Rook': model}, 'rig': newrig, 'clips': None, 'clipsFrom': 'man', 'verts': len(pos), 'indices': len(ind), 'bin': base64.b64encode(buf).decode()}
json.dump(outj, open(out, 'w'), separators=(',', ':'))
print('wrote', out, len(pos), 'verts', len(ind) // 3, 'tris', model)
