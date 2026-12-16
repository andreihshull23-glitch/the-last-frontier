# python3 -I tools/pixel/compare.py <out.png> <key>...: each figure's reference art beside its baked idle (south,
# south-east) and a walk frame, at the same height, zoomed
import sys, json
from PIL import Image
out, keys = sys.argv[1], sys.argv[2:]
meta = json.load(open('assets/px/figures.json'))
cols = []
for k in keys:
    m = meta[k]; sheet = Image.open(f'assets/px/{k}.png').convert('RGBA')
    frames = []
    for a, d, f in [('idle', 0, 0), ('idle', 1, 0), ('walk', 2, 2)]:
        A = m['anims'][a]; r = A['row'] + d
        fr = sheet.crop((f * m['w'], r * m['h'], (f + 1) * m['w'], (r + 1) * m['h']))
        bb = fr.getbbox(); frames.append(fr.crop(bb) if bb else fr)
    h = max(fr.size[1] for fr in frames)
    try:
        ref = Image.open(f'tools/pixel/ref/{k}.png').convert('RGBA')
        ref = ref.resize((round(ref.size[0] * h * 1.15 / ref.size[1]), round(h * 1.15)), Image.BOX)
        frames.insert(0, ref)
    except FileNotFoundError: pass
    cols.append(frames)
z = 4
W = sum(sum(f.size[0] + 6 for f in c) + 20 for c in cols); H = max(max(f.size[1] for f in c) for c in cols)
bg = Image.new('RGBA', (W, H + 4), (30, 28, 34, 255)); x = 0
for c in cols:
    for f in c: bg.alpha_composite(f, (x, H - f.size[1])); x += f.size[0] + 6
    x += 20
bg.resize((bg.size[0] * z, bg.size[1] * z), Image.NEAREST).save(out)
