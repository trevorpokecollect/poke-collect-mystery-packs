"""Split a Latch cut (scripts/site/emotes/art/<id>-cut.webp) into rig parts for the reaction animations
(Dec 12 2026): body (card + rim + tab), left/right arm and left/right leg, each a full-size transparent webp so
the parts line up when stacked.  python3 scripts/site/emotes/latch-parts.py latch [latch-gold ...]"""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ART = "scripts/site/emotes/art"
for cid in sys.argv[1:] or ["latch"]:
    im = Image.open(f"{ART}/{cid}-cut.webp").convert("RGBA")
    px = np.array(im).astype(int)
    r, g, b, a = (px[..., i] for i in range(4))
    rim = (a > 100) & (np.maximum(np.maximum(r, g), b) - np.minimum(np.minimum(r, g), b) > 70) & ((g + b) > 300)
    lab, n = nd.label(rim)
    sizes = nd.sum(rim, lab, range(1, n + 1))
    body = nd.binary_fill_holes(lab == (np.argmax(sizes) + 1))
    H, W = body.shape
    ys, xs = np.where(body)
    x0, x1, y1 = xs.min(), xs.max(), ys.max()
    # the folded corner's pixel tab (top right) belongs to the body
    for k in range(1, n + 1):
        yy, xx = np.where(lab == k)
        if yy.max() < 45 and xx.min() > (x0 + x1) / 2: body |= nd.binary_fill_holes(lab == k)
    body = nd.binary_dilation(body, iterations=3) & (a > 0)
    rest = (a > 0) & ~body
    X = np.arange(W)[None, :].repeat(H, 0)
    Y = np.arange(H)[:, None].repeat(W, 1)
    armL = rest & (X < x0 + 14)
    armR = rest & (X > x1 - 14)
    legs = rest & ~armL & ~armR
    mid = (x0 + x1) / 2
    parts = {"body": body, "armL": armL, "armR": armR, "legL": legs & (X < mid), "legR": legs & (X >= mid)}
    for name, m in parts.items():
        out = px.copy()
        out[..., 3] = np.where(m, a, 0)
        Image.fromarray(out.astype("uint8"), "RGBA").save(f"{ART}/parts/{cid}-{name}.webp", lossless=False, quality=92, method=6)
    print(cid, "body x", x0, x1, "bottom", y1, {k: int(v.sum()) for k, v in parts.items()})
