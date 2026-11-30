# Builds assets/people-rook.json: Rook's mesh skinned to the human family's skeleton, so it plays people-man's clips
# (the pack says clipsFrom: 'man'). Each bone keeps the human rig's rotations and takes Rook's lengths; its bind
# frame is turned onto Rook's limb (the mesh stands arms-down, the rig binds in a T-pose), so the clips fit.
# Colours are the base-colour texture sampled at each vertex, brightened by <lift> (the scan is near black).
#   python3 -I tools/rook/build.py <rook.glb> <weights.json> assets/people-rook.json tools/rook assets/people-man.json 3.0
# then: tools/blender/bake-ao.py assets/people-rook.json 0.45 16
# Options, all off by default (env): RIGID=1 one bone per vertex; CAP_HOLES=1 closes the openings the web cut leaves;
# BIG_ARMS=1 widens the arms' reach for pads and gauntlets; PIECES=1 gives cut-off pieces below the armpits to the
# side whose reach holds them. Per-model settings live in tools/rig/models/<id>.json.
import sys, os, json, io, base64, numpy as np
sys.path.insert(0, sys.argv[4])
from rigmath import qmat, colmajor, compose
from glbload import load
from joints import J
RIG = json.load(open(sys.argv[1])) if sys.argv[1].endswith('.json') else None
# joints from a rigged export (from_rig.py) can also come on their own, as the 7th argument
JSRC = RIG or (json.load(open(sys.argv[7])) if len(sys.argv) > 7 and sys.argv[7].endswith('.json') else None)
if JSRC:
    J = dict(JSRC['joints'])
    # the clips move Body to the human rig's height: keep Body, Hips and the hip joints as far apart as the human rig has them
    hy = (J['UpperLeg.L'][1] + J['UpperLeg.R'][1]) / 2
    J['Body'] = [J['Hips'][0], hy - 0.099, J['Hips'][2]]
    J['Hips'] = [J['Hips'][0], hy - 0.070, J['Hips'][2]]
    J['Pelvis'] = [J['Hips'][0], hy - 0.16, J['Hips'][2]]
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
if RIG:
    V = RIG['verts']
    pos = np.array([v['p'] for v in V], float); nrm = np.array([v['n'] for v in V], float); uv = np.array([v['uv'] for v in V], float)
    ind = np.array(RIG['ind'], np.int64)
    tex = Image.open(sys.argv[7] if len(sys.argv) > 7 else RIG['texture']).convert('RGB')
else:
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
wj = RIG['verts'] if RIG else json.load(open(weights_path))
assert len(wj) == len(pos)
wp = np.array([w['p'] for w in wj]); assert np.abs(wp - pos).max() < 2e-3, np.abs(wp - pos).max()
# Clean-up that every rig gets, whoever weighted it (auto-riggers make the same two mistakes on clothed bodies):
# 1. an arm only owns what lies close to its bones, so a hand hanging by a thigh pouch or a coat hem cannot carry it off;
# 2. nothing above the hip joints follows a thigh: a jacket hem or a belt pouch moves with the hips.
def seg_dist(p, a, b):
    a = np.array(a, float); b = np.array(b, float); ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return np.linalg.norm(p - (a + t[:, None] * ab), axis=1)
# each bone's reach adapts to the limb's own thickness (a robot's forearm is far thicker than Rook's)
def arm_radius(bone, a, b):
    owned = [k for k, w in enumerate(wj) if w['w'] and w['w'][0][0] == bone]
    if not owned: return 0.08
    return max(0.07, float(np.percentile(seg_dist(pos[owned], J[a], J[b]), 75)) + 0.03)
reach = {}
for sd in 'LR':
    ARM_R = {'LowerArm': arm_radius(f'LowerArm.{sd}', f'LowerArm.{sd}', f'Wrist.{sd}'), 'Wrist': arm_radius(f'Wrist.{sd}', f'Wrist.{sd}', f'Tip.{sd}')}
    print('arm reach', sd, {k: round(v, 3) for k, v in ARM_R.items()})   # the upper arm also owns the shoulder, so it is left alone
    chain = [('LowerArm', f'LowerArm.{sd}', f'Wrist.{sd}'), ('Wrist', f'Wrist.{sd}', f'Tip.{sd}')]
    ends = {k: (J[a], J[b]) for k, a, b in chain}
    if os.environ.get('BIG_ARMS'):
        # BIG_ARMS=1, for armoured arms: an elbow pad sits around the elbow joint, not along the forearm, and a gauntlet's
        # fingers reach past the rig's fingertip, so the forearm's reach starts at the elbow's own radius around the
        # upper-arm bone too, and the hand's runs on past the fingertip by half the hand's length
        ARM_R['UpperArm'] = ARM_R['LowerArm']
        chain.append(('UpperArm', f'UpperArm.{sd}', f'LowerArm.{sd}')); ends['UpperArm'] = (J[f'UpperArm.{sd}'], J[f'LowerArm.{sd}'])
        w0, w1 = np.array(J[f'Wrist.{sd}']), np.array(J[f'Tip.{sd}']); ends['Wrist'] = (w0, w1 + (w1 - w0) * 0.5)
        # and a clenched fist's rig may point its fingers anywhere: the hand also reaches on along the forearm
        fa = w0 - np.array(J[f'LowerArm.{sd}']); hl = max(np.linalg.norm(np.array(J[f'Tip.{x}']) - np.array(J[f'Wrist.{x}'])) for x in 'LR')
        ARM_R['Fist'] = ARM_R['Wrist']; chain.append(('Fist', f'Wrist.{sd}', f'Tip.{sd}')); ends['Fist'] = (w0, w0 + fa / np.linalg.norm(fa) * hl)
    reach[sd] = np.min([seg_dist(pos, *ends[k]) - ARM_R[k] for k, a, b in chain], axis=0)
hipY = (J['UpperLeg.L'][1] + J['UpperLeg.R'][1]) / 2
trunk_segs = {'Hips': (J['Pelvis'], J['Abdomen']), 'Abdomen': (J['Abdomen'], J['Torso']), 'Torso': (J['Torso'], J['Chest'])}
nearest_trunk = np.array(list(trunk_segs))[np.argmin([seg_dist(pos, a, b) for a, b in trunk_segs.values()], axis=0)]
moved = [0, 0]; moved_y = []
for k, w in enumerate(wj):
    ws = [list(x) for x in w['w']]
    if not ws: continue
    acc_w = {}
    for n, x in ws:
        if n.startswith(('LowerArm', 'Wrist')) and reach[n[-1]][k] > 0:
            n = nearest_trunk[k] if pos[k][1] > hipY - 0.12 else ('UpperLeg.' + ('L' if pos[k][0] > J['Hips'][0] else 'R')); moved[0] += 1; moved_y.append(pos[k][1])
        elif n.startswith('UpperLeg'):
            f = np.clip((hipY + 0.02 - pos[k][1]) / 0.12, 0, 1)   # 1 well below the hip joint, 0 above it
            if f < 1: acc_w["Hips"] = acc_w.get("Hips", 0) + x * (1 - f); x *= f; moved[1] += 1
        if x > 0: acc_w[n] = acc_w.get(n, 0) + x
    w["w"] = sorted(acc_w.items(), key=lambda t: -t[1])[:4]
print('clean-up: arm weights moved', moved[0], 'at heights', np.percentile(moved_y, [5, 50, 95]).round(2) if moved_y else '-', 'hem weights moved to the hips', moved[1])
sk = np.zeros((len(pos), 3), np.uint8); missing = [k for k, w in enumerate(wj) if not w['w']]
from numpy.linalg import norm
for k, w in enumerate(wj):
    ws = w['w']
    if not ws:
        d = norm(pos - pos[k], axis=1); d[missing] = 1e9; ws = wj[int(d.argmin())]['w']
    a = ws[0]; bb = ws[1] if len(ws) > 1 and ws[1][1] > 0.01 else ws[0]
    w0 = a[1] / (a[1] + (bb[1] if bb is not a else 0)) if bb is not a else 1
    sk[k] = (idx_of[a[0]], idx_of[bb[0]], round(w0 * 255))
    if os.environ.get('RIGID'):
        # a machine: each vertex rides one bone, so armour plates stay solid; the neck goes with the head
        top = 'Head' if a[0] == 'Neck' else a[0]
        sk[k] = (idx_of[top], idx_of[top], 255)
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
# Generated meshes are one fused surface: wherever the source image had a hand touching a thigh, a web of triangles
# joins them, and no weighting can stop it stretching when the arm moves. Cut those webs: below the armpits a
# triangle may not join an arm to anything else, and nowhere may one join the two legs.
lim = np.array([limb(names[sk[k, 0]]) for k in range(len(pos))])
orig_tris = ind.reshape(-1, 3).copy()
# a machine's shoulder pads hang below its armpits and meet the back plate there: with RIGID=plates only a forearm
# or hand makes a web, and a shoulder or upper arm joins the trunk freely
fore = np.array([names[sk[k, 0]].startswith(('LowerArm', 'Wrist')) or os.environ.get('RIGID') != 'plates' for k in range(len(pos))])
armpit = min(J['UpperArm.L'][1], J['UpperArm.R'][1]) - 0.15
tris = ind.reshape(-1, 3); keep = np.ones(len(tris), bool)
for i, t in enumerate(tris):
    ls = set(lim[t])
    if len(ls) < 2: continue
    arms = {l for l in ls if l.startswith('arm')}
    if not fore[t].any() and not ({'legL', 'legR'} <= ls): continue
    if (arms and pos[t][:, 1].max() < armpit) or len(arms) > 1 or {'legL', 'legR'} <= ls: keep[i] = False
ind = tris[keep].reshape(-1); fixed += int((~keep).sum())
# the cut leaves crumbs: small pieces that now hang off one limb. Drop pieces of under 40 triangles, and give every
# piece of under 600 one limb (its majority), so nothing small trails behind a moving part.
tris = ind.reshape(-1, 3); par2 = np.arange(len(pos))
def find2(a):
    while par2[a] != a: par2[a] = par2[par2[a]]; a = par2[a]
    return a
for t in weld[tris] if False else tris:
    pass
wt = weld[tris]; par2 = np.arange(weld.max() + 1)
for a_, b_, c_ in wt:
    ra = find2(a_); par2[find2(b_)] = ra; par2[find2(c_)] = ra
tc = np.array([find2(w[0]) for w in wt]); cu, cc = np.unique(tc, return_counts=True); size = dict(zip(cu, cc))
small_drop = np.array([size[c] < 40 for c in tc]); crumbs = int(small_drop.sum())
for cid in cu:
    if 40 <= size[cid] < 600:
        vs = np.unique(tris[tc == cid]); top = [names[sk[v, 0]] for v in vs]
        best = max(set(top), key=top.count)
        c0 = pos[vs].mean(0)
        if os.environ.get('PIECES') and c0[1] < armpit:
            # PIECES=1: below the armpits a piece goes with an arm only if most of it lies within that arm's reach
            # (the measure the weight clean-up uses), else with the body: a holster that Tripo gave the elbow, or the
            # end of a gauntlet the web cut left on the thigh, must not follow the wrong part
            sd = 'L' if c0[0] > J['Hips'][0] else 'R'
            inside = float((reach[sd][vs] <= 0).mean())
            arm = [n for n in top if limb(n) == 'arm' + sd]; body = [n for n in top if limb(n) not in ('armL', 'armR')]
            if inside >= 0.5: best = max(set(arm), key=arm.count) if arm else f'Wrist.{sd}'
            elif limb(best).startswith('arm'):
                best = max(set(body), key=body.count) if body else (str(nearest_trunk[vs[0]]) if c0[1] > hipY - 0.12 else f'UpperLeg.{sd}')
            print('piece', size[cid], 'tris at', np.round(c0, 2), 'in reach', round(inside, 2), '->', best)
        bi = idx_of[best]
        for v in vs:
            if limb(names[sk[v, 0]]) != limb(best): sk[v] = (bi, bi, 255)
ind = tris[~small_drop].reshape(-1)
print('crumbs dropped', crumbs, 'triangles')
print('webs cut', int((~keep).sum()), 'triangles')
print('limb fixes', fixed)
if os.environ.get('RIGID') == 'plates':
    # whole plates ride one bone each (plates.py); knobs: PLATE_SMOOTH, PLATE_CREASE, PLATE_BAND
    from plates import plates
    prob = np.zeros((len(pos), nb))
    for k, w in enumerate(wj):
        ws = w['w'] or [(names[sk[k, 0]], 1)]
        for n, x in ws: prob[k, idx_of['Head' if n == 'Neck' else n]] += x
        if limb(names[prob[k].argmax()]) != limb(names[sk[k, 0]]): prob[k] = 0; prob[k, sk[k, 0]] = 1   # the limb fixes above win
    prob /= np.maximum(1e-9, prob.sum(1, keepdims=True))
    sk, _ = plates(pos, ind, prob, smooth=float(os.environ.get('PLATE_SMOOTH', 1)), crease=float(os.environ.get('PLATE_CREASE', 0.35)),
                   band=int(os.environ.get('PLATE_BAND', 1)))
# CAP_HOLES=1: the cuts above leave open edges where a hand or the other leg was fused on, and the clips open them
# into holes you can see through. Close each new opening with a fan from its middle: the cap follows the bones
# of its rim, so it moves with the part it closes. (Off by default: older packs were built without it.)
if os.environ.get('CAP_HOLES'):
    def und(T):
        W = weld[T]; e = np.concatenate([W[:, [0, 1]], W[:, [1, 2]], W[:, [2, 0]]]); return np.sort(e, 1)
    def boundary(T):
        e, c = np.unique(und(T), axis=0, return_counts=True); return set(map(tuple, e[c == 1]))
    fin = ind.reshape(-1, 3)
    new_b = boundary(fin) - boundary(orig_tris)
    rim = [(t[i], t[(i + 1) % 3]) for t in fin for i in range(3) if tuple(sorted((weld[t[i]], weld[t[(i + 1) % 3]]))) in new_b]
    par3 = {}
    def find3(a):
        par3.setdefault(a, a)
        while par3[a] != a: par3[a] = par3[par3[a]]; a = par3[a]
        return a
    for a_, b_ in rim: par3[find3(weld[a_])] = find3(weld[b_])
    groups = {}
    for a_, b_ in rim: groups.setdefault(find3(weld[a_]), []).append((a_, b_))
    P2, N2, C2, S2, T2 = [], [], [], [], []
    nv = len(pos); capped = 0
    for g, edges in groups.items():
        if len(edges) < 3: continue
        vs = sorted({v for e in edges for v in e}); vp = pos[vs]; ctr = vp.mean(0)
        fn = sum(np.cross(pos[a_] - ctr, pos[b_] - ctr) for a_, b_ in edges) * -1   # the cap's winding is (b, a, centre)
        if np.linalg.norm(fn) < 1e-9: continue
        fn = fn / np.linalg.norm(fn)
        dup = {}
        for v in vs: dup[v] = nv + len(P2); P2.append(pos[v]); N2.append(fn); C2.append(col[v]); S2.append(sk[v])
        c = nv + len(P2); P2.append(ctr); N2.append(fn); C2.append(col[vs].mean(0))
        if os.environ.get('RIGID'):
            bs = [int(sk[v, 0]) for v in vs]; bi = max(set(bs), key=bs.count); S2.append(np.array([bi, bi, 255], np.uint8))
        else: S2.append(sk[vs[int(np.linalg.norm(vp - ctr, axis=1).argmin())]])
        for a_, b_ in edges: T2.append((dup[b_], dup[a_], c))
        capped += 1
    if P2:
        pos = np.concatenate([pos, np.array(P2)]); nrm = np.concatenate([nrm, np.array(N2)]); col = np.concatenate([col, np.array(C2)])
        sk = np.concatenate([sk, np.array(S2, np.uint8)]); ind = np.concatenate([ind, np.array(T2, np.int64).reshape(-1)])
    print('holes capped', capped, 'with', len(T2), 'triangles')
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
import os
pid = os.path.basename(out).replace('people-', '').replace('.json', '')
outj = {'id': pid, 'models': {pid.capitalize(): model}, 'rig': newrig, 'clips': None, 'clipsFrom': 'man', 'verts': len(pos), 'indices': len(ind), 'bin': base64.b64encode(buf).decode()}
json.dump(outj, open(out, 'w'), separators=(',', ':'))
print('wrote', out, len(pos), 'verts', len(ind) // 3, 'tris', model)
