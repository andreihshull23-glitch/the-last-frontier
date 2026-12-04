# Reads a reference image (a concept painting, a film still) and prints a colour grade and haze colour in
# the form js/gfx/places.js uses, to paste into a place and then tune by eye:
#   python3 -I tools/grade-from-image.py <image> [strength=0.35]
# shadows / mids / highs: the mean colour of the darkest, middle and brightest thirds of the picture (only
# their hue counts in the game); sat: how saturated it is against a neutral photo; contrast: from the spread
# of its brightness; haze: the colour of its brightest, most diffuse areas (the air round its lights).
import sys
import numpy as np
from PIL import Image, ImageFilter

path = sys.argv[1]
strength = float(sys.argv[2]) if len(sys.argv) > 2 else 0.35
im = Image.open(path).convert('RGB')
im.thumbnail((512, 512))
a = np.asarray(im, dtype=np.float64) / 255
lin = np.where(a <= 0.04045, a / 12.92, ((a + 0.055) / 1.055) ** 2.4)
lum = lin @ np.array([0.2126, 0.7152, 0.0722])
q1, q2 = np.quantile(lum, [1 / 3, 2 / 3])


def mean_hex(mask):
    c = lin[mask].mean(0) if mask.any() else np.array([0.5, 0.5, 0.5])
    c = c / max(1e-6, c.max())                       # hue and saturation only ...
    c = np.clip(1 - (1 - c) * 2.5, 0.05, 1)          # ... exaggerated: a third of the picture is rarely far from grey
    s = np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    return '#' + ''.join(f'{int(round(v * 255)):02x}' for v in np.clip(s, 0, 1))


mx, mn = a.max(-1), a.min(-1)
sat = float(((mx - mn) / np.maximum(mx, 1e-6)).mean())
spread = float(np.quantile(lum, 0.9) - np.quantile(lum, 0.1))
blur = np.asarray(im.filter(ImageFilter.GaussianBlur(12)), dtype=np.float64) / 255
bl = blur @ np.array([0.2126, 0.7152, 0.0722])
haze = blur[bl >= np.quantile(bl, 0.9)].mean(0)
haze = haze / max(1e-6, haze.max())
print("    grade: { shadows: '%s', mids: '%s', highs: '%s', strength: %.2f, sat: %.2f, contrast: %.2f, lift: [0.008, 0.007, 0.012], exposure: 1.0 }," % (
    mean_hex(lum <= q1), mean_hex((lum > q1) & (lum <= q2)), mean_hex(lum > q2), strength,
    min(1.25, max(0.75, 0.7 + sat)), min(1.2, max(0.95, 0.9 + spread * 0.6))))
print("    haze: { color: '#%s', density: 0.45, fog: 1.0 }," % ''.join(f'{int(round(v * 255)):02x}' for v in haze))
