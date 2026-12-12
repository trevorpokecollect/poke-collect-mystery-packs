"""Round 256px icons for the ChatGPT-made BitBots (Dec 12 2026 round): radial backdrop + rim grid + the cut.
   python3 -I scripts/site/emotes/raster-bitbots.py [id ...]
Reads scripts/site/emotes/art/<id>-cut.webp (from bitbot-sheet-slice.py), writes public/site/assets/cardbit-icon-<id>.webp.
Same build as the Latch icons in recolor-latch.py (cut placed at 42,44 172x180, floor shadow, round mask)."""
import os, sys
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.getcwd()
# id: (rim, (backdrop center, backdrop edge)): the same radial + 10% rim grid make-emotes.mjs draws behind raster idles
# (center = characters.mjs colors.deep), so the still icon and its idles match.
BOTS = {
    "ripcord": ("#3DE6B0", ("#123F38", "#121426")),
    "stackbot": ("#3D7BFF", ("#15265C", "#121426")),
    "overclock": ("#FF8A2B", ("#4A2410", "#121426")),
    "glimmo": ("#B45CFF", ("#33175A", "#121426")),
    "crownbit": ("#FFD23D", ("#3F3510", "#121426")),
    "retrobit": ("#F2B66B", ("#3D2A14", "#121426")),
    "parcelbot": ("#D9A66B", ("#3A2A18", "#121426")),
    "flipbit": ("#FFE03D", ("#3D3412", "#121426")),
    "tickbit": ("#4CD8FF", ("#123A4C", "#121426")),
    "scoutlens": ("#6BE03D", ("#1C3D12", "#121426")),
    "swapbot": ("#FF6BC8", ("#123A3C", "#121426")),
    "beaconbit": ("#FF5A5A", ("#4A1616", "#121426")),
    "pulsebit": ("#3DE6D0", ("#123F44", "#121426")),
    "circuitron": ("#9A5CFF", ("#2A1660", "#121426")),
    "novabyte": ("#FFB84D", ("#4A2A12", "#121426")),
}

def hex_rgb(h):
    h = h.lstrip("#"); return np.array([int(h[i:i + 2], 16) for i in (0, 2, 4)], dtype=np.float32) / 255

def icon(cut_path, dst, rim, bg, grid_mix=0.10):
    S = 4; N = 256 * S
    yy, xx = np.mgrid[0:N, 0:N].astype(np.float32) / S
    d = np.clip(np.sqrt((xx - 128) ** 2 + (yy - 0.38 * 256) ** 2) / (0.70 * 256), 0, 1)[..., None]
    img = hex_rgb(bg[0]) * (1 - d) + hex_rgb(bg[1]) * d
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

only = set(sys.argv[1:])
for bid, (rim, bg) in BOTS.items():
    if only and bid not in only: continue
    icon(os.path.join(ROOT, f"scripts/site/emotes/art/{bid}-cut.webp"), os.path.join(ROOT, f"public/site/assets/cardbit-icon-{bid}.webp"), rim, bg)
    print("wrote", bid)
