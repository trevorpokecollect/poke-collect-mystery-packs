"""Recolors Latch's cyan rim/cuffs/soles for new Latch variants (same method as Latch Gold / Latch Holo: rim recolor only).
   python3 -I scripts/site/emotes/recolor-latch.py
Reads public/site/assets/cardbit-icon-latch.webp + scripts/site/emotes/art/latch-cut.webp,
writes cardbit-icon-<id>.webp + art/<id>-cut.webp. A variant color is either one hex or (top, bottom) for a vertical blend."""
import colorsys, os, sys
import numpy as np
from PIL import Image

ROOT = os.getcwd()
VARIANTS = {
    "latch-shadow": ("#FF3D5A", "#FF3D5A"),
    "latch-mythic": ("#FFB65C", "#4057F5"),
}
# Icon backdrop (radial center -> edge). The icon is rebuilt from the clean cut on this backdrop, the same way the
# emotes draw Latch (no floor slab under the feet; Trevor Dec 4 2026: "white background around their feet").
BACKDROP = {"latch-shadow": ("#5A0E1E", "#160A12"), "latch-mythic": ("#17213B", "#0E1222")}

def hex_rgb(h):
    h = h.lstrip("#"); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255

def recolor(src, dst, top, bot):
    im = Image.open(src).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255
    rgb = a[..., :3]
    mx, mn = rgb.max(-1), rgb.min(-1)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    # cyan: green and blue high, red low
    hue_ok = (rgb[..., 1] > rgb[..., 0] + 0.12) & (rgb[..., 2] > rgb[..., 0] + 0.12) & (np.abs(rgb[..., 1] - rgb[..., 2]) < 0.25)
    mask = hue_ok & (sat > 0.25)
    h = rgb.shape[0]
    t = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    # blend runs over the body (rows 15%..90%)
    t = np.clip((t - 0.15) / 0.75, 0, 1)
    target = hex_rgb(top) * (1 - t) + hex_rgb(bot) * t
    # keep the cyan's brightness: scale target by value relative to the source's max channel
    val = mx[..., None]
    tmax = target.max(-1, keepdims=True)
    new = np.clip(target / np.maximum(tmax, 1e-6) * val, 0, 1)
    # soft edge: weight by saturation
    w = np.clip((sat - 0.25) / 0.25, 0, 1)[..., None] * mask[..., None]
    out = rgb * (1 - w) + new * w
    a[..., :3] = out
    Image.fromarray((a * 255).round().astype(np.uint8), "RGBA").save(dst, "WEBP", quality=92, method=6)

def icon(cut_path, dst, rim, bg, grid_mix=0.06):
    """256px round icon: radial backdrop + 16px rim grid + soft floor shadow + the cut at the emotes' placement."""
    from PIL import ImageDraw, ImageFilter
    S = 4; N = 256 * S
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / S
    d = np.sqrt((xx - 128) ** 2 + (yy - 0.38 * 256) ** 2) / (0.70 * 256 * 1.0)
    d = np.clip(d, 0, 1)[..., None]
    c0, c1 = hex_rgb(bg[0]), hex_rgb(bg[1])
    img = c0 * (1 - d) + c1 * d
    grid = ((xx % 16) < 1) | ((yy % 16) < 1)
    img = np.where(grid[..., None], img * (1 - grid_mix) + hex_rgb(rim) * grid_mix, img)
    base = Image.fromarray((img * 255).astype(np.uint8), "RGB").convert("RGBA")
    sh = Image.new("RGBA", (N, N), (0, 0, 0, 0))
    ImageDraw.Draw(sh).ellipse([(128 - 62) * S, (222 - 8) * S, (128 + 62) * S, (222 + 8) * S], fill=(0, 0, 0, 77))
    base = Image.alpha_composite(base, sh.filter(ImageFilter.GaussianBlur(2 * S)))
    cut = Image.open(cut_path).convert("RGBA").resize((172 * S, 180 * S), Image.LANCZOS)
    layer = Image.new("RGBA", (N, N), (0, 0, 0, 0)); layer.paste(cut, (42 * S, 44 * S), cut)
    base = Image.alpha_composite(base, layer)
    mask = Image.new("L", (N, N), 0); ImageDraw.Draw(mask).ellipse([0, 0, N - 1, N - 1], fill=255)
    base.putalpha(mask)
    base.resize((256, 256), Image.LANCZOS).save(dst, "WEBP", quality=92, method=6)

# Original Latch, Latch Gold and Latch Holo: their icons had the same white floor slab (Trevor Dec 4 2026 2:57 PM CT).
# Rebuilt from their existing clean cuts on a backdrop close to their old one (no grid, as before); cuts unchanged.
REBUILD = {
    "latch": ("#00E5FF", ("#2C3D70", "#16203A")),
    "latch-gold": ("#FFB000", ("#4C412C", "#1A2034")),
    "latch-holo": ("#B040FF", ("#3C2F7C", "#191F46")),
}
only = set(sys.argv[1:])
for vid, (rim, bg) in REBUILD.items():
    if only and vid not in only: continue
    icon(os.path.join(ROOT, f"scripts/site/emotes/art/{vid}-cut.webp"), os.path.join(ROOT, f"public/site/assets/cardbit-icon-{vid}.webp"), rim, bg, 0)
    print("rebuilt", vid)
for vid, (top, bot) in VARIANTS.items():
    if only and vid not in only: continue
    cut = os.path.join(ROOT, f"scripts/site/emotes/art/{vid}-cut.webp")
    recolor(os.path.join(ROOT, "scripts/site/emotes/art/latch-cut.webp"), cut, top, bot)
    icon(cut, os.path.join(ROOT, f"public/site/assets/cardbit-icon-{vid}.webp"), top, BACKDROP[vid])
    print("wrote", vid)
