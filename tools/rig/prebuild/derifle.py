# derifle.py rig.json out.json [mask.npy]: drop the rifle modelled into the gunhand's right hand, cap the hole, fix the hand joints
import json, sys, numpy as np
R = json.load(open(sys.argv[1]))
V = R['verts']; p = np.array([v['p'] for v in V]); ind = np.array(R['ind']).reshape(-1, 3)
# the rifle's axis, fitted on its lower half (below the fingers)
m = (p[:, 1] < 0.7) & (p[:, 1] > 0.38) & (p[:, 0] < -0.3) & (p[:, 2] > 0.0)
c = p[m].mean(0); u = np.linalg.svd(p[m] - c)[2][0]; u = u if u[1] > 0 else -u
d = p - c; t = d @ u; r_gun = np.linalg.norm(d - np.outer(t, u), axis=1)
# the hand and forearm: a segment from the forearm to the fingertips
a, b = np.array([-0.30, 1.12, -0.01]), np.array([-0.335, 0.75, 0.025])
ab = b - a; s = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1); r_hand = np.linalg.norm(p - (a + np.outer(s, ab)), axis=1)
HR = float(sys.argv[4]) if len(sys.argv) > 4 else 0.062
gun = (r_gun < 0.085) & (t > -0.45) & (t < 0.56) & (r_hand > HR) & (p[:, 0] < -0.19)
gun |= (p[:, 0] < -0.3) & (p[:, 1] < 0.73) & (p[:, 1] > 0.3) & (r_hand > HR)       # all below the fingers on the outside is gun (magazine too)
gun |= (p[:, 1] > 0.88) & (p[:, 1] < 1.03) & (p[:, 2] < -0.09) & (p[:, 0] < -0.26)   # the stock behind the wrist
print('gun vertices', int(gun.sum()))
drop = gun[ind].sum(1) >= 2
keep = ind[~drop]
# remove small loose pieces left by the cut (by welded position)
_, w = np.unique(np.round(p / 2e-4).astype(np.int64), axis=0, return_inverse=True); w = w.reshape(-1)
par = np.arange(w.max() + 1)
def f(x):
    while par[x] != x: par[x] = par[par[x]]; x = par[x]
    return x
for tri in w[keep]:
    ra, rb, rc = f(tri[0]), f(tri[1]), f(tri[2]); par[rb] = ra; par[f(rc)] = ra
lab = np.array([f(i) for i in range(len(par))])[w][keep[:, 0]]
uu, cnt = np.unique(lab, return_counts=True); big = uu[cnt.argmax()]
print('pieces', len(uu), 'dropped small', int((lab != big).sum()), 'tris')
keep = keep[lab == big]
print('triangles', len(ind), '->', len(keep))
# cap the holes the cut opened: boundary loops on the welded mesh, each closed with a fan around its centre
wk = w[keep]
e = np.concatenate([wk[:, [0, 1]], wk[:, [1, 2]], wk[:, [2, 0]]]); es = np.sort(e, 1)
_, inv, cnt = np.unique(es, axis=0, return_inverse=True, return_counts=True); inv = inv.reshape(-1)
bnd = e[cnt[inv] == 1]
print('open edges after cut', len(bnd))
rep = {}
for i, wi in enumerate(w): rep.setdefault(wi, i)
from collections import defaultdict
out = defaultdict(list)
for x, y in bnd: out[y].append(x)       # reversed: the cap faces the other way from the surface
newV = list(V); newT = keep.tolist()
loops = []
while any(out.values()):
    s0 = next(k for k, v in out.items() if v); path = [s0]
    while True:
        x = out[path[-1]].pop()
        if x in path:
            k = path.index(x); loops.append(path[k:]); path = path[:k + 1]
            if len(path) == 1 and not out[path[0]]: break
            if not out[path[-1]]: print('dead end', len(path)); break
        else:
            path.append(x)
            if not out[x]: print('dead end', len(path)); break
for loop in loops:
    if len(loop) < 3: print('short loop', len(loop)); continue
    ids = [rep[q] for q in loop]; P = p[ids]; cen = P.mean(0)
    # skin and colour of the centre from the loop's nearest vertex; normal from the loop's winding
    nrm = np.zeros(3)
    for k in range(len(P)): nrm += np.cross(P[k] - cen, P[(k + 1) % len(P)] - cen)
    nrm /= max(np.linalg.norm(nrm), 1e-9)
    near = ids[int(np.argmin(np.linalg.norm(P - cen, axis=1)))]
    ci = len(newV); newV.append({'p': [round(float(v), 5) for v in cen], 'n': [round(float(v), 4) for v in nrm], 'uv': V[near]['uv'], 'w': V[near]['w']})
    for k in range(len(ids)):
        i0, i1 = ids[k], ids[(k + 1) % len(ids)]
        # a cap vertex shares position with the original but gets the cap's normal
        newT.append([i0, i1, ci])
    print('capped loop of', len(loop), 'at', np.round(cen, 3))
# compact
used = sorted(set(i for tri in newT for i in tri)); remap = {o: n for n, o in enumerate(used)}
R['verts'] = [newV[i] for i in used]; R['ind'] = [remap[i] for tri in newT for i in tri]
# the hand joints: Tripo put the wrist on the rifle; put it in the hand
R['joints']['Wrist.R'] = [-0.322, 0.965, 0.0]
R['joints']['Tip.R'] = [-0.34, 0.8, 0.03]
json.dump(R, open(sys.argv[2], 'w'))
if len(sys.argv) > 3 and sys.argv[3] != '-': np.save(sys.argv[3], gun)
print('wrote', sys.argv[2], len(R['verts']), 'verts')
