# python3 tools/pixel/closeup.py <out.png> <zoom> <key> [key...]: idle facing south and south-east, walk, big
import sys, json
from PIL import Image
out, z, keys = sys.argv[1], int(sys.argv[2]), sys.argv[3:]
meta = json.load(open('assets/px/figures.json'))
cells = []
for k in keys:
    m = meta[k]; im = Image.open(f'assets/px/{k}.png')
    for a, d, f in [('idle', 0, 0), ('idle', 1, 0), ('idle', 2, 0), ('walk', 0, 2), ('idle', 4, 0)]:
        A = m['anims'].get(a)
        if not A: continue
        r = A['row'] + d
        cells.append(im.crop((f * m['w'], r * m['h'], (f + 1) * m['w'], (r + 1) * m['h'])))
W = sum(c.size[0] for c in cells); H = max(c.size[1] for c in cells)
bg = Image.new('RGBA', (W, H), (30, 28, 34, 255)); x = 0
for c in cells: bg.alpha_composite(c, (x, H - c.size[1])); x += c.size[0]
bg.resize((W * z, H * z), Image.NEAREST).save(out)
