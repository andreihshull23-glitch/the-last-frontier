# python3 -I tools/pixel/turn.py <out.png> <zoom> <key...>: each figure's idle at the five facings, then walk east
import sys, json
from PIL import Image
out, z, keys = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
M = json.load(open('assets/px/figures.json'))
rows = []
for k in keys:
    m = M[k]; im = Image.open(f'assets/px/{k}.png'); w, h = m['w'], m['h']
    cs = [im.crop((0, d * h, w, (d + 1) * h)) for d in range(5)]
    wr = m['anims']['walk']['row'] + 2
    cs.append(im.crop((2 * w, wr * h, 3 * w, (wr + 1) * h)))
    rows.append(cs)
W = max(sum(c.size[0] for c in r) for r in rows); H = sum(r[0].size[1] for r in rows)
bg = Image.new('RGBA', (W, H), (30, 28, 34, 255)); y = 0
for r in rows:
    x = 0
    for c in r: bg.alpha_composite(c, (x, y)); x += c.size[0]
    y += r[0].size[1]
bg.resize((W * z, H * z), Image.NEAREST).save(out)
