# Builds a people pack for a creature or machine on a rig of its own (not the human skeleton), from a Tripo export
# dumped by tools/rig/creature_dump.py. The export's own armature and weights are only a reference: Tripo's auto-rig
# tangles the limbs of a many-armed machine, so the rig is written by hand in the model's config
# (tools/rig/models/<id>.json, `creature` block) and the weights come from the geometry:
#   - the model is turned to face +z (`yaw`, degrees) and scaled to `height` metres (its real size: look.scale 1);
#   - each bone has a pivot `at` and, if it carries any of the shell, a segment `seg` [[a], [b]] (default: from its
#     pivot to its first child's) and an optional `r` (how far it reaches, a soft cap); a vertex leans to the bones
#     whose segments are nearest (`sigma` metres of softness), only among bones allowed in its `zones` if any;
#   - tools/rook/plates.py turns that into rigid plates: each triangle rides one bone whole, the cut lines follow the
#     shell's creases, and only the ring of triangles on a cut bends.
# The rig's rest pose is translations only (every bone's frame is the figure's own axes at its pivot), so actors.js
# can turn any bone about the figure's x/y/z axes directly. Colours: the base-colour texture at each vertex, levelled
# like the cast (auto_level, as in tools/rook/build.py). UV-seam copies are welded. One-frame Idle clip, no clipsFrom.
#   python3 -I tools/rig/creature.py <dump.json> <config.json> assets/people-<id>.json [probe.png] [--tex=<basecolor.png>]
# then: <venv>/bin/python -I tools/blender/bake-ao.py assets/people-<id>.json 0.45 16
import sys, os, json, base64, numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'rook'))
from plates import plates

TEX = next((a.split('=', 1)[1] for a in sys.argv if a.startswith('--tex=')), None)   # the base colour, if the dump found none
args = [a for a in sys.argv[1:] if not a.startswith('--')]
src, cfgp, out = args[:3]
probe = args[3] if len(args) > 3 else None
cfg = json.load(open(cfgp)); C = cfg['creature']
d = json.load(open(src))
V = d['verts']
pos = np.array([v['p'] for v in V], float); nrm = np.array([v['n'] for v in V], float); uv = np.array([v['uv'] for v in V], float)
ind = np.array(d['ind'], np.int64)

# face +z, stand on y = 0, real size
th = np.radians(C.get('yaw', 0)); c, s = np.cos(th), np.sin(th)
R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]])
pos = pos @ R.T; nrm = nrm @ R.T
pos[:, [0, 2]] -= (pos[:, [0, 2]].min(0) + pos[:, [0, 2]].max(0)) / 2 if C.get('centre', True) else 0
pos[:, 1] -= pos[:, 1].min()
k = C['height'] / pos[:, 1].max(); pos *= k
print('scale', round(k, 4), 'extent', np.round(pos.min(0), 3), np.round(pos.max(0), 3))

# colours
texp = TEX or d['texture']
T = np.asarray(Image.open(texp).convert('RGB').resize((1024, 1024), Image.LANCZOS), float)
col = T[np.round(np.clip(uv[:, 1], 0, 1) * 1023).astype(int), np.round(np.clip(uv[:, 0], 0, 1) * 1023).astype(int)]

def auto_level(col, median=0.25, p90=0.55, gmax=1.15):   # as in tools/rook/build.py
    L = np.maximum(col @ np.array([0.2126, 0.7152, 0.0722]), 1e-4)
    m0, p0 = np.percentile(L, 50), np.percentile(L, 90)
    g = float(np.clip(np.log(p90 / median) / np.log(p0 / m0), 0.5, gmax)) if p0 > m0 * 1.01 else 1.0
    a = median / m0 ** g; L2 = a * L ** g
    kk = 0.6; hi = L2 > kk; L2[hi] = kk + (1 - kk) * np.tanh((L2[hi] - kk) / (1 - kk))
    print('auto level: median', round(float(m0), 3), 'p90', round(float(p0), 3), '-> gain', round(a, 3), 'gamma', round(g, 3))
    return np.clip(col * (L2 / L)[:, None], 0, 1)
lv = C.get('level', {})
col = auto_level(col / 255, lv.get('median', 0.25), lv.get('p90', 0.55)) * 255

# the rig
B = C['bones']; names = [b['name'] for b in B]
par = [names.index(b['parent']) if b.get('parent') else -1 for b in B]
at = np.array([b['at'] for b in B], float)
kids = {i: [j for j in range(len(B)) if par[j] == i] for i in range(len(B))}
segs = []
for i, b in enumerate(B):
    if b.get('w', True) is False: segs.append(None); continue
    if 'seg' in b: segs.append(np.array(b['seg'], float))
    elif kids[i]: segs.append(np.array([at[i], at[kids[i][0]]]))
    else: segs.append(np.array([at[i], at[i]]))

def seg_dist(p, a, b):
    ab = b - a; L = ab @ ab
    t = np.clip(((p - a) @ ab) / L, 0, 1) if L > 1e-12 else np.zeros(len(p))
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
D = np.full((len(pos), len(B)), 1e9)
for i, sg in enumerate(segs):
    if sg is None: continue
    D[:, i] = seg_dist(pos, sg[0], sg[1]) / B[i].get('k', 1.0)
    if 'box' in B[i]:   # a bone that may only hold the shell inside its box (an antenna next to a back plate)
        lo, hi = np.array(B[i]['box'][0], float), np.array(B[i]['box'][1], float)
        D[~np.all((pos >= lo) & (pos <= hi), axis=1), i] += 10
# zones: boxes that limit a region of the shell to some bones (a claw next to a leg goes to the arm)
for z in C.get('zones', []):
    lo, hi = np.array(z['min'], float), np.array(z['max'], float)
    inside = np.all((pos >= lo) & (pos <= hi), axis=1)
    allow = [names.index(n) for n in z['bones']]
    mask = np.ones(len(B), bool); mask[allow] = False
    D[np.ix_(inside, mask)] += 10
sig = C.get('sigma', 0.02) * C['height']
prob = np.exp(-(D - D.min(1, keepdims=True)) / sig); prob /= prob.sum(1, keepdims=True)
sk, lab = plates(pos, ind, prob, smooth=C.get('smooth', 1.0), crease=C.get('crease', 0.35), band=C.get('band', 1))
# `cut`: limbs that only touch at rest (a claw hanging against the arm below it) are split apart where they meet, so
# moving them opens a seam instead of stretching a sheet between them: each triangle on such a line keeps its own
# copies of its corners, skinned to its own bone alone. A limb is a bone name's suffix (UpperArm.UR -> UR).
limb = [n.split('.')[-1] for n in names]
cuts = {frozenset(c) for c in C.get('cut', [])}
if cuts:
    tris = ind.reshape(-1, 3); extra, nsplit = {}, 0
    P2, N2, C2, U2, S2 = [pos], [nrm], [col], [uv], [sk]
    nv = len(pos)
    for t in range(len(tris)):
        bs = {limb[sk[v, 0]] for v in tris[t]} | {limb[sk[v, 1]] for v in tris[t] if sk[v, 2] < 255}
        if not any(frozenset((x, y)) in cuts for x in bs for y in bs if x != y): continue
        nsplit += 1
        for j in range(3):
            v = tris[t, j]; kk = (int(v), int(lab[t]))
            if kk not in extra:
                extra[kk] = nv; nv += 1
                P2.append(pos[v:v + 1]); N2.append(nrm[v:v + 1]); C2.append(col[v:v + 1]); U2.append(uv[v:v + 1]); S2.append(np.array([[lab[t], lab[t], 255]], np.uint8))
            tris[t, j] = extra[kk]
    pos, nrm, col, uv, sk = map(np.concatenate, (P2, N2, C2, U2, S2)); ind = tris.reshape(-1)
    print('cut:', nsplit, 'triangles between limbs', sorted(map(sorted, cuts)), 'took their own corners')
used = np.bincount(sk[:, 0], minlength=len(B))
print('vertices per bone:', {n: int(u) for n, u in zip(names, used) if u})

# weld the UV-seam copies (same place, bones and roughly normal)
key = np.concatenate([np.round(pos / 1e-5).astype(np.int64), sk.astype(np.int64), np.round(nrm * 3).astype(np.int64)], 1)
_, first, inv = np.unique(key, axis=0, return_index=True, return_inverse=True); inv = inv.reshape(-1)
n = len(first); cnt = np.bincount(inv, minlength=n)[:, None]
Cw = np.zeros((n, 3)); np.add.at(Cw, inv, col); Cw /= cnt
Nw = np.zeros((n, 3)); np.add.at(Nw, inv, nrm); Nw /= np.maximum(np.linalg.norm(Nw, axis=1, keepdims=True), 1e-9)
P, S, Cc, N = pos[first], sk[first], Cw, Nw
tri = inv[ind].reshape(-1, 3); tri = tri[(tri[:, 0] != tri[:, 1]) & (tri[:, 1] != tri[:, 2]) & (tri[:, 0] != tri[:, 2])]; I = tri.reshape(-1)
assert len(P) < 65535
print('weld:', len(pos), '->', len(P), 'vertices,', len(I) // 3, 'triangles')

# rest pose: translations only; inverse binds undo them, so the mesh is stored in model space
Q = [0, 0, 0, 1]; ONE = [1, 1, 1]
rig = []
for i, nm in enumerate(names):
    w = at[i]; pw = at[par[i]] if par[i] >= 0 else np.zeros(3)
    inv4 = np.eye(4); inv4[:3, 3] = -w
    rig.append({'name': nm, 'parent': par[i], 't': [round(float(v), 5) for v in w - pw], 'r': Q, 's': ONE,
                'inv': [round(float(v), 5) for v in inv4.T.reshape(-1)]})
q = int(32767 // np.abs(P).max())
model = {'vo': 0, 'vc': len(P), 'io': 0, 'ic': len(I), 'q': q, 'scale': 1.0, 'base': 0.0}
buf = b''.join([np.round(P * q).astype('<i2').tobytes(), I.astype('<u2').tobytes(),
                np.clip(np.round(N * 127), -127, 127).astype(np.int8).tobytes(),
                np.concatenate([np.round(Cc), np.full((len(P), 1), 255)], 1).astype(np.uint8).tobytes(), S.astype(np.uint8).tobytes()])
pack = {'id': cfg['id'], 'models': {cfg['model']: model}, 'rig': rig, 'creature': True,
        'clips': {'Idle': {'frames': 1, 'dur': 1, 'tracks': []}}, 'verts': len(P), 'indices': len(I), 'bin': base64.b64encode(buf).decode()}
json.dump(pack, open(out, 'w'), separators=(',', ':'))
print('wrote', out, model, round(os.path.getsize(out) / 1e6, 2), 'MB')

if probe:   # a labelled map of which bone holds which part: front, side (front to the left), top (front down)
    import colorsys; pal = [tuple(int(c * 255) for c in colorsys.hsv_to_rgb((i * 0.618) % 1, 0.75 if i % 2 else 0.5, 1.0 if i % 3 else 0.75)) for i in range(len(B))]
    Sz = 700; img = Image.new('RGB', (Sz * 3, Sz), (28, 28, 28)); dr = ImageDraw.Draw(img)
    lo, hi = P.min(0), P.max(0); sc = Sz * 0.85 / (hi - lo).max()
    for kk, (a, b, sx, sy, srt) in enumerate([(0, 1, 1, 1, 2), (2, 1, -1, 1, 0), (0, 2, 1, -1, 1)]):
        ox = kk * Sz
        pt = lambda p: ((p[a] - (lo[a] + hi[a]) / 2) * sc * sx + Sz / 2 + ox, Sz / 2 - (p[b] - (lo[b] + hi[b]) / 2) * sc * sy)
        order = np.argsort(P[:, srt] * (-1 if kk == 1 else 1))
        for i in order:
            x, y = pt(P[i]); dr.rectangle([x - 1, y - 1, x + 1, y + 1], fill=pal[S[i, 0]])
        for i, nm in enumerate(names):
            x, y = pt(at[i]); dr.ellipse([x - 3, y - 3, x + 3, y + 3], outline=(255, 255, 255))
            if par[i] >= 0: dr.line([pt(at[par[i]]), (x, y)], fill=(255, 255, 255))
            dr.text((x + 4, y - 4), nm, fill=(255, 255, 160))
    img.save(probe)
