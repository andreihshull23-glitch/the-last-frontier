# python3 tools/pixel/sheetview.py <out.png> <key> [key...]: the first frame of every anim and facing, zoomed, on a dark floor
import sys, json
from PIL import Image
out, keys = sys.argv[1], sys.argv[2:]
meta = json.load(open('assets/px/figures.json'))
tiles = []
for k in keys:
    m = meta[k]; im = Image.open(f'assets/px/{k}.png')
    row = []
    for a, spec in m['anims'].items():
        for d in range(5):
            r = spec['row'] + d
            f = 0 if a == 'idle' else min(2, spec['frames'] - 1) if a != 'dead' else spec['frames'] - 1
            row.append(im.crop((f * m['w'], r * m['h'], f * m['w'] + m['w'], r * m['h'] + m['h'])))
    tiles.append(row)
W = max(sum(t.size[0] for t in r) for r in tiles); H = sum(max(t.size[1] for t in r) for r in tiles)
bg = Image.new('RGBA', (W, H), (52, 46, 60, 255)); y = 0
for r in tiles:
    x = 0
    for t in r: bg.alpha_composite(t, (x, y)); x += t.size[0]
    y += max(t.size[1] for t in r)
z = 4 if W * 4 < 2400 else 3
bg.resize((W * z, H * z), Image.NEAREST).save(out)
