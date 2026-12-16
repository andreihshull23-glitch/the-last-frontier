# python3 -I tools/pixel/native.py <ref.png> <out.png>: recover the pixel art under an upscaled image. Finds the
# block size and phase from where colour changes line up, then takes each block's median colour. Background
# (flood from the corners) becomes transparent.
import sys
from PIL import Image
import statistics as st
src, out = sys.argv[1], sys.argv[2]
im = Image.open(src).convert('RGB'); W, H = im.size; px = im.load()
def edges(axis):
    n = W if axis == 0 else H
    e = [0.0] * n
    for a in range(1, n):
        tot = 0
        for b in range(0, (H if axis == 0 else W), 3):
            p = px[a, b] if axis == 0 else px[b, a]; q = px[a - 1, b] if axis == 0 else px[b, a - 1]
            tot += sum(abs(p[i] - q[i]) for i in range(3))
        e[a] = tot
    return e
def score(e, s):
    best = (0, 0)
    for ph10 in range(0, int(s * 10), 5):
        ph = ph10 / 10; hits = set(); k = ph
        while k < len(e): hits.add(int(round(k))); k += s
        on = sum(e[i] for i in hits if i < len(e)) / max(1, len(hits))
        off = (sum(e) - on * len(hits)) / max(1, len(e) - len(hits))
        r = on / (off + 1)
        if r > best[0]: best = (r, ph)
    return best
ex, ey = edges(0), edges(1)
res = []
for s10 in range(60, 300, 2):
    s = s10 / 10; a, b = score(ex, s), score(ey, s)
    res.append((a[0] * b[0], s, a[1], b[1]))
top = max(r[0] for r in res)
# the smallest block that scores near the best (a multiple of the true block scores well too)
pick = min((r for r in res if r[0] >= 0.85 * top), key=lambda r: r[1])
s = pick[1]; gx = (0, s, pick[2]); gy = (0, s, pick[3])
print('block', s, 'phase', pick[2], pick[3], 'score', round(pick[0], 2), 'best', round(top, 2))
cols = int((W - gx[2]) / s); rows = int((H - gy[2]) / s)
o = Image.new('RGBA', (cols, rows))
bg = px[2, 2]
for j in range(rows):
    for i in range(cols):
        x0 = gx[2] + i * s; y0 = gy[2] + j * s
        samp = [px[min(W - 1, int(x0 + s * fx)), min(H - 1, int(y0 + s * fy))] for fx in (0.3, 0.5, 0.7) for fy in (0.3, 0.5, 0.7)]
        c = tuple(int(st.median(p[k] for p in samp)) for k in range(3))
        o.putpixel((i, j), c + (255,))
# background away: flood from the border within tolerance of the corner colour
from collections import deque
q = deque([(0, 0), (cols - 1, 0), (0, rows - 1), (cols - 1, rows - 1)]); seen = set()
b0 = o.getpixel((0, 0))[:3]
while q:
    x, y = q.popleft()
    if (x, y) in seen or not (0 <= x < cols and 0 <= y < rows): continue
    c = o.getpixel((x, y))
    if max(abs(c[k] - b0[k]) for k in range(3)) > 9: continue
    seen.add((x, y)); o.putpixel((x, y), (0, 0, 0, 0))
    q.extend([(x + 1, y), (x - 1, y), (x, y + 1), (x, y - 1)])
bb = o.getbbox(); o = o.crop(bb); o.save(out); print('sprite', o.size)
