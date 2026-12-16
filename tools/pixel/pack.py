"""Shrink the baked figure sheets: each PNG in assets/px becomes a 255-colour palette image.

python3 -I tools/pixel/pack.py [dir]   (default assets/px; run after tools/pixel/bake.mjs)
The sheets' alpha is on or off, so the palette keeps one transparent entry and loses nothing visible.
"""
import os
import sys
from PIL import Image

d = sys.argv[1] if len(sys.argv) > 1 else 'assets/px'
before = after = 0
for f in sorted(os.listdir(d)):
    if not f.endswith('.png'):
        continue
    p = os.path.join(d, f)
    before += os.path.getsize(p)
    im = Image.open(p)
    if im.mode != 'P':
        im.convert('RGBA').quantize(255, method=Image.FASTOCTREE, dither=Image.NONE).save(p, optimize=True)
    after += os.path.getsize(p)
print(f'{before / 1e6:.1f} MB -> {after / 1e6:.1f} MB')
