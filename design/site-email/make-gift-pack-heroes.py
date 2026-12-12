#!/usr/bin/env python3
"""Gift Pack email heroes (Dec 12 2026): the live pack wrapper on the site's dark teal stage, one JPG per pack.

Outputs public/site/assets/email/cb-gift-<slug>.jpg (1192x670, shown at 600 px). Wrappers come only from the live
site art (public/site/assets/cardbit-latch-pack-<slug>.webp). Run: python3 design/site-email/make-gift-pack-heroes.py
"""
import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = f"{ROOT}/public/site/assets"
OUT = f"{SRC}/email"
W, H = 1192, 670
SLUGS = ["mystery", "booster", "gold", "japanese", "wildcard", "grail", "chase", "collector", "bit", "holiday-box", "slab", "booster-box"]

def stage():
    bg = Image.new("RGB", (W, H), (11, 17, 20))
    glow = Image.new("L", (W, H), 0)
    d = ImageDraw.Draw(glow)
    d.ellipse((W / 2 - 430, H / 2 - 300, W / 2 + 430, H / 2 + 330), fill=120)
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    teal = Image.new("RGB", (W, H), (0, 120, 118))
    bg = Image.composite(teal, bg, glow)
    floor = Image.new("L", (W, H), 0)
    ImageDraw.Draw(floor).ellipse((W / 2 - 260, H - 70, W / 2 + 260, H - 20), fill=170)
    floor = floor.filter(ImageFilter.GaussianBlur(18))
    return Image.composite(Image.new("RGB", (W, H), (0, 230, 225)), bg, floor.point(lambda v: v // 3))

for slug in SLUGS:
    p = f"{SRC}/cardbit-latch-pack-{slug}.webp"
    if not os.path.exists(p):
        continue
    art = Image.open(p).convert("RGBA")
    h = 600
    w = round(art.width * h / art.height)
    if w > 900:
        w = 900
        h = round(art.height * w / art.width)
    art = art.resize((w, h), Image.LANCZOS)
    shadow = Image.new("RGBA", art.size, (0, 0, 0, 0))
    shadow.putalpha(art.getchannel("A").point(lambda v: v * 0.6))
    shadow = shadow.filter(ImageFilter.GaussianBlur(22))
    im = stage().convert("RGBA")
    x, y = (W - w) // 2, (H - h) // 2 - 6
    im.alpha_composite(shadow, (x + 10, y + 18))
    im.alpha_composite(art, (x, y))
    im.convert("RGB").save(f"{OUT}/cb-gift-{slug}.jpg", quality=86, optimize=True, progressive=True)
    print(slug, os.path.getsize(f"{OUT}/cb-gift-{slug}.jpg"))
