# Rigid plates for machines (build.py with RIGID=plates).
# A generated robot is one fused surface, so rigid weighting per vertex leaves a ragged line of shards wherever two
# bones meet: every triangle across the line stretches, and the line zigzags through flat panels. Here each TRIANGLE
# picks one bone: the bone its corners lean to (the soft weights), smoothed over the surface so that neighbouring
# triangles agree, with the line between two bones drawn where the surface already creases (a groove between plates
# costs little to cut, a flat panel a lot). Every plate then rides its bone whole. The surface stays closed: a vertex
# on the line between two bones (and all its copies at UV seams) takes both, by how many of its triangles each owns,
# so only that one ring of triangles bends. Splitting the vertices there instead opens see-through cracks, because
# the shell has nothing behind it.
#   band: rings of triangles that share the bend on each side of the line (1: just the line; 2-3 soften a joint)
import numpy as np

def plates(pos, ind, prob, smooth=1.0, crease=0.35, band=1, iters=12, log=print):
    """pos (V,3), ind (T*3,), prob (V,B): soft weight of each bone at each vertex (rows sum to 1).
    Returns sk (V,3: bone, bone, weight of the first out of 255) and the bone of each triangle."""
    tris = ind.reshape(-1, 3); T = len(tris); B = prob.shape[1]
    # welded topology: two triangles touch when they share an edge in space (the mesh is split at UV seams)
    key = np.round(pos / 2e-4).astype(np.int64); _, weld = np.unique(key, axis=0, return_inverse=True); weld = weld.reshape(-1)
    nw = weld.max() + 1
    wt = weld[tris]
    a, b, c = pos[tris[:, 0]], pos[tris[:, 1]], pos[tris[:, 2]]
    fn = np.cross(b - a, c - a); area = np.linalg.norm(fn, axis=1) / 2; fn = fn / np.maximum(1e-12, np.linalg.norm(fn, axis=1))[:, None]
    wpos = np.zeros((nw, 3)); wpos[weld] = pos
    edges = {}
    for t in range(T):
        for i in range(3):
            u, v = wt[t, i], wt[t, (i + 1) % 3]
            edges.setdefault((min(u, v), max(u, v)), []).append(t)
    nbr = [[] for _ in range(T)]
    for (u, v), ts in edges.items():
        L = np.linalg.norm(wpos[u] - wpos[v])
        for i in range(len(ts)):
            for j in range(i + 1, len(ts)):
                g = np.clip((float(fn[ts[i]] @ fn[ts[j]]) - crease) / (1 - crease), 0.02, 1) ** 2   # flat: 1, a crease or fold: ~0
                nbr[ts[i]].append((ts[j], L * g)); nbr[ts[j]].append((ts[i], L * g))
    # data: how little the triangle's corners want each bone, per unit area, against the cut length of its edges
    fp = prob[tris].mean(1)
    elen = np.array([sum(w for _, w in n) for n in nbr]); scale = np.median(area) / max(1e-12, np.median(elen[elen > 0]))
    data = (1 - fp) * area[:, None] / scale / max(1e-6, smooth)
    lab = fp.argmax(1)
    for it in range(iters):
        changed = 0
        for t in np.random.RandomState(it).permutation(T):
            cand = {lab[t]} | {lab[n] for n, _ in nbr[t]}
            if len(cand) < 2: continue
            best, bc = lab[t], 1e18
            for l in cand:
                cost = data[t, l] + sum(w for n, w in nbr[t] if lab[n] != l)
                if cost < bc - 1e-12: best, bc = l, cost
            if best != lab[t]: lab[t] = best; changed += 1
        if not changed: break
    before = int((fp.argmax(1) != lab).sum())
    # each welded vertex: the share of its triangles on each bone; with band > 1 the shares spread a ring further
    share = np.zeros((nw, B))
    np.add.at(share, (wt.reshape(-1), np.repeat(lab, 3)), 1)
    share /= np.maximum(1, share.sum(1, keepdims=True))
    for _ in range(band - 1):
        fs = share[wt].mean(1)                                  # triangle average
        acc = np.zeros((nw, B)); cnt = np.zeros(nw)
        np.add.at(acc, wt.reshape(-1), np.repeat(fs, 3, axis=0)); np.add.at(cnt, wt.reshape(-1), 1)
        share = acc / np.maximum(1, cnt)[:, None]
    top = np.argsort(-share, axis=1)[:, :2]
    s0 = share[np.arange(nw), top[:, 0]]; s1 = share[np.arange(nw), top[:, 1]]
    w0 = np.where(s1 > 0.01, s0 / np.maximum(1e-9, s0 + s1), 1)
    second = np.where(s1 > 0.01, top[:, 1], top[:, 0])
    skw = np.stack([top[:, 0], second, np.round(w0 * 255)], 1).astype(np.uint8)
    # vertices no triangle uses keep their strongest bone
    used = np.zeros(nw, bool); used[wt.reshape(-1)] = True
    sk = skw[weld]
    lone = ~used[weld]; sk[lone] = np.stack([prob[lone].argmax(1)] * 2 + [np.full(lone.sum(), 255)], 1)
    log(f'plates: {len(set(lab))} bones, {before} triangles moved to a neighbour\'s bone in {it + 1} passes, '
        f'{int((sk[:, 2] < 255).sum())} vertices on a bend')
    return sk, lab
