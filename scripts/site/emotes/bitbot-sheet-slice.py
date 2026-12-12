"""Slices a ChatGPT BitBots sheet (transparent PNG, grid of characters) into clean cuts for raster BitBots.
   python3 -I scripts/site/emotes/bitbot-sheet-slice.py SHEET.png COLS ROWS id1,id2,...   (use - to skip a cell)
Writes scripts/site/emotes/art/<id>-cut.webp at 344x360 (the Latch cut size; make-emotes.mjs places it at 42,44 172x180),
feet on the bottom edge, centered, one scale for the whole sheet so the characters keep their relative size.
ChatGPT's soft glow comes out as noisy semi-transparent haze, so only the solid art is kept and a clean glow is rebuilt
from its neon rim (bright, saturated pixels) with a blur."""
import os, sys
import numpy as np
from PIL import Image, ImageFilter

ROOT = os.getcwd()
W, H = 344, 360
src, cols, rows, ids = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4].split(",")
im = Image.open(src).convert("RGBA")
a = np.asarray(im).copy()
cw, ch = im.width / cols, im.height / rows

def reglow(c, radius=7, strength=0.55):
    """Solid art over a soft glow made from its neon rim."""
    rgb = c[..., :3].astype(np.float32) / 255; al = c[..., 3].astype(np.float32) / 255
    mx, mn = rgb.max(-1), rgb.min(-1)
    rim = ((mx - mn) / np.maximum(mx, 1e-6) > 0.35) & (mx > 0.45) & (al > 0.5)
    g = np.zeros_like(c); g[..., :3] = c[..., :3]; g[..., 3] = (rim * 255).astype(np.uint8)
    pad = radius * 3
    g = np.pad(g, ((pad, pad), (pad, pad), (0, 0)))
    gi = Image.fromarray(g, "RGBA")
    # blur premultiplied color so the halo keeps the rim's hue
    pm = Image.fromarray((np.asarray(gi).astype(np.float32)[..., :3] * (np.asarray(gi)[..., 3:4] / 255)).astype(np.uint8), "RGB").filter(ImageFilter.GaussianBlur(radius))
    ga = gi.getchannel("A").filter(ImageFilter.GaussianBlur(radius))
    a = np.asarray(ga).astype(np.float32) / 255
    col = np.asarray(pm).astype(np.float32) / 255 / np.maximum(a[..., None], 1e-4)
    halo = np.dstack([np.clip(col, 0, 1) * 255, np.clip(a * strength * 1.8, 0, strength) * 255]).astype(np.uint8)
    base = Image.fromarray(halo, "RGBA")
    art = Image.fromarray(np.pad(c, ((pad, pad), (pad, pad), (0, 0))), "RGBA")
    out = np.asarray(Image.alpha_composite(base, art))
    ys, xs = np.where(out[..., 3] > 8)
    return out[ys.min():ys.max() + 1, xs.min():xs.max() + 1]
cells = []
for k, cid in enumerate(ids):
    if cid == "-": continue
    r, c = divmod(k, cols)
    x0, y0, x1, y1 = int(c * cw), int(r * ch), int((c + 1) * cw), int((r + 1) * ch)
    cell = a[y0:y1, x0:x1].copy()
    al = cell[..., 3]
    ys, xs = np.where(al > 160)  # solid body, ignores glow haze and stray speckles
    m = 14
    bx0, bx1 = max(xs.min() - m, 0), min(xs.max() + m, cell.shape[1] - 1)
    by0, by1 = max(ys.min() - m, 0), min(ys.max() + 4, cell.shape[0] - 1)
    keep = np.zeros_like(al, dtype=bool); keep[by0:by1 + 1, bx0:bx1 + 1] = True
    solid = np.clip((al.astype(np.float32) - 150) / 70, 0, 1) * keep
    cell[..., 3] = (solid * 255).round().astype(np.uint8)
    cells.append((cid, reglow(cell[by0:by1 + 1, bx0:bx1 + 1])))
# Widest character (hands included) spans 86% of the cut, about 148 of 256 px in the icon like the vector BitBots.
scale = min(min((H - 6) / c.shape[0], W * 0.86 / c.shape[1]) for _, c in cells)
for cid, c in cells:
    img = Image.fromarray(c, "RGBA")
    img = img.resize((max(1, round(img.width * scale)), max(1, round(img.height * scale))), Image.LANCZOS)
    out = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    out.paste(img, ((W - img.width) // 2, H - img.height - 2), img)
    dst = os.path.join(ROOT, f"scripts/site/emotes/art/{cid}-cut.webp")
    out.save(dst, "WEBP", quality=92, method=6)
    print(cid, img.size)
print("scale", round(scale, 3))
