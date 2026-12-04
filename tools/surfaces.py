# Builds the world's surface library, assets/tex/surf-a.jpg and assets/tex/surf-n.jpg, from CC0 scans
# (Poly Haven, polyhaven.com). Each file is a vertical strip of square layers, one per surface, in the
# order of SURFACES below (js/gfx/surfaces.js has the same list; keep them in step):
#   surf-a: albedo detail in colour, the scan's AO multiplied in, large-scale shading removed and the mean
#           brought to 0.5, so the shader can multiply the vertex colour by 2 x the texel (the kit's flat
#           colours keep their hue; the scan adds grain, chips, stains)
#   surf-n: red, green = the tangent-space normal's x and y (OpenGL convention), blue = roughness
# Download the 1k JPG Diffuse, nor_gl, Rough and AO maps of each scan into one folder
# (<id>_Diffuse.jpg, <id>_nor_gl.jpg, <id>_Rough.jpg, <id>_AO.jpg), then:
#   python3 -I tools/surfaces.py <folder> [outDir=assets/tex] [size=1024] [quality=84]
# A layer whose files are missing is generated procedurally instead, so the strip always has every layer.
import sys
import os
import numpy as np
from PIL import Image, ImageFilter

SURFACES = [
    # id, scan, albedo contrast, colour kept (0 grey .. 1 full), roughness range
    ('concrete', 'concrete_floor_worn_001', 0.13, 0.25, (0.55, 0.95)),
    ('plate', 'metal_plate_02', 0.12, 0.35, (0.3, 0.75)),
    ('grate', 'metal_grate_rusty', 0.2, 0.45, (0.35, 0.85)),
    ('tiles', 'large_grey_tiles', 0.1, 0.2, (0.25, 0.7)),
    ('painted', 'rusty_painted_metal', 0.12, 0.5, (0.35, 0.85)),
    ('asphalt', 'asphalt_02', 0.14, 0.15, (0.5, 0.95)),
    ('corrugated', 'worn_corrugated_iron', 0.13, 0.4, (0.35, 0.85)),
    ('rock', 'rock_face', 0.16, 0.3, (0.6, 1.0)),
]

src = sys.argv[1]
out = sys.argv[2] if len(sys.argv) > 2 else 'assets/tex'
N = int(sys.argv[3]) if len(sys.argv) > 3 else 1024
Q = int(sys.argv[4]) if len(sys.argv) > 4 else 84


def load(name, mode):
    p = os.path.join(src, name)
    if not os.path.exists(p):
        return None
    return np.asarray(Image.open(p).convert(mode).resize((N, N), Image.LANCZOS), dtype=np.float64) / 255


def lowpass(g, k):
    """Wrapped gaussian blur (the result still tiles)."""
    pad = N // 4
    out = np.empty_like(g)
    chans = g[..., None] if g.ndim == 2 else g
    res = []
    for c in range(chans.shape[-1]):
        p = np.pad(chans[..., c], pad, mode='wrap')
        img = Image.fromarray(np.clip(p * 255, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(k))
        res.append((np.asarray(img, dtype=np.float64) / 255)[pad:pad + N, pad:pad + N])
    out = np.stack(res, -1)
    return out[..., 0] if g.ndim == 2 else out


def procedural(seed):
    rng = np.random.default_rng(seed)
    noise = rng.random((N, N))
    g = 0.5 + (noise - lowpass(noise, 3)) * 0.4 + (lowpass(rng.random((N, N)), N / 64) - 0.5) * 0.6
    return np.clip(g, 0, 1)


A, B = [], []
for i, (sid, scan, contrast, keep, (r0, r1)) in enumerate(SURFACES):
    diff = load(f'{scan}_Diffuse.jpg', 'RGB')
    ao = load(f'{scan}_AO.jpg', 'L')
    nrm = load(f'{scan}_nor_gl.jpg', 'RGB')
    rough = load(f'{scan}_Rough.jpg', 'L')
    if diff is None:
        g = procedural(i + 1)
        diff = np.stack([g, g, g], -1)
        print('  (procedural)', sid)
    if ao is not None:
        diff = diff * (0.3 + 0.7 * ao[..., None])
    # flatten shading broader than a sixteenth of the tile, then normalise the luminance to mean 0.5
    hp = diff - lowpass(diff, N / 16)
    lum = hp @ np.array([0.2126, 0.7152, 0.0722])
    s = max(1e-6, lum.std())
    hp = hp / s * contrast
    lum = lum / s * contrast
    grey = np.repeat(lum[..., None], 3, -1)
    # the scan's own hue (rust, stains) relative to its average colour, kept in part
    tint = diff / np.maximum(1e-3, diff.mean(axis=(0, 1)))
    tint = tint / np.maximum(1e-3, (tint @ np.array([0.2126, 0.7152, 0.0722]))[..., None])
    alb = (0.5 + grey) * (1 - keep + keep * np.clip(tint, 0.4, 2.0))
    A.append(np.clip(alb, 0, 1))
    if nrm is None:
        nrm = np.zeros((N, N, 3)) + [0.5, 0.5, 1]
    if rough is None:
        rough = 0.5 + (alb.mean(-1) - 0.5)
    r = r0 + (r1 - r0) * (rough - rough.min()) / max(1e-6, rough.max() - rough.min())
    B.append(np.stack([nrm[..., 0], nrm[..., 1], np.clip(r, 0, 1)], -1))
    print(f'{i} {sid:<11} albedo mean {alb.mean():.3f}  roughness {r.mean():.2f}')

os.makedirs(out, exist_ok=True)
for name, layers in (('surf-a.jpg', A), ('surf-n.jpg', B)):
    strip = np.concatenate(layers, 0)
    p = os.path.join(out, name)
    Image.fromarray((strip * 255 + 0.5).astype(np.uint8), 'RGB').save(p, quality=Q, optimize=True, progressive=True)
    print('wrote', p, f'{N}x{N * len(layers)}', os.path.getsize(p) // 1024, 'KB')
