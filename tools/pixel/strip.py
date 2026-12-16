# python3 -I tools/pixel/strip.py <out.png> <zoom> <key> <anim> [anim...]: every facing and frame of the anims
import sys, json
from PIL import Image
out, z, key, anims = sys.argv[1], int(sys.argv[2]), sys.argv[3], sys.argv[4:]
m = json.load(open('assets/px/figures.json'))[key]; im = Image.open(f'assets/px/{key}.png')
rows = []
for a in anims:
    A = m['anims'][a]
    for d in range(5): rows.append([(A['row'] + d, f) for f in range(A['frames'])])
cols = max(len(r) for r in rows)
bg = Image.new('RGBA', (cols * m['w'], len(rows) * m['h']), (30, 28, 34, 255))
for y, r in enumerate(rows):
    for x, (row, f) in enumerate(r):
        bg.alpha_composite(im.crop((f * m['w'], row * m['h'], (f + 1) * m['w'], (row + 1) * m['h'])), (x * m['w'], y * m['h']))
bg.resize((bg.size[0] * z, bg.size[1] * z), Image.NEAREST).save(out)
