# Builds the site email images in public/site/assets/email/ from the site's own art.
# Run from repo root: python3 design/site-email/make-assets.py
from PIL import Image, ImageDraw, ImageFilter
A = "public/site/assets/"
O = A + "email/"
W, H = 1192, 670  # 2x of the 596x335 hero slot

def cover(src, focus_y=0.5):
    im = Image.open(A + src).convert("RGB")
    r = max(W / im.width, H / im.height)
    im = im.resize((round(im.width * r), round(im.height * r)), Image.LANCZOS)
    x = (im.width - W) // 2
    y = int((im.height - H) * focus_y)
    return im.crop((x, y, x + W, y + H))

def gradient_bg():
    bg = Image.new("RGB", (W, H), (11, 17, 20))
    glow = Image.new("L", (W, H), 0)
    ImageDraw.Draw(glow).ellipse((W * 0.2, H * 0.05, W * 0.8, H * 1.2), fill=255)
    glow = glow.filter(ImageFilter.GaussianBlur(120))
    teal = Image.new("RGB", (W, H), (0, 120, 125))
    return Image.composite(teal, bg, glow.point(lambda v: int(v * 0.55)))

def floor_shadow(img, cx, y, w):
    sh = Image.new("L", img.size, 0)
    ImageDraw.Draw(sh).ellipse((cx - w // 2, y - 18, cx + w // 2, y + 18), fill=170)
    sh = sh.filter(ImageFilter.GaussianBlur(14))
    img.paste((0, 0, 0), (0, 0), sh)

def save(im, name):
    im.save(O + name, "JPEG", quality=84, optimize=True, progressive=True)

# cb-hero-cardbits.jpg retired Dec 14 2026; emails use cb-hero-cardbits-v2.jpg from design/site-email/hero-cardbits/hero.html
save(cover("cardbit-giveaway-prize.webp", 0.5), "cb-hero-desk.jpg")
save(cover("cardbit-latch-home-poster.webp", 0.45), "cb-hero-pack.jpg")

def latch_from(edition, x0, x1, height):
    # Latch's own figure from the edition art layers (already cut out, real alpha)
    im = Image.open(A + f"cardbit-latch-{edition}-layers.webp").convert("RGBA").crop((x0, 0, x1, 1300))
    im = im.crop(im.getbbox())
    return im.resize((int(im.width * height / im.height), height), Image.LANCZOS)

def card(src, w, angle=0):
    im = Image.open(A + src).convert("RGBA")
    im = im.resize((w, int(im.height * w / im.width)), Image.LANCZOS)
    return im.rotate(angle, resample=Image.BICUBIC, expand=True) if angle else im

def drop_shadow(bg, im, x, y, blur=16, alpha=150, off=10):
    sh = Image.new("RGBA", bg.size, (0, 0, 0, 0))
    a = im.getchannel("A").point(lambda v: v * alpha // 255)
    sh.paste((0, 0, 0, 255), (x, y + off), a)
    sh = sh.filter(ImageFilter.GaussianBlur(blur))
    bg.alpha_composite(sh)
    bg.alpha_composite(im, (x, y))

def latch_full(height):
    # The complete standing Latch (waitlist art): whole arms, hands and feet
    im = Image.open("public/site/waitlist/latch-full.webp").convert("RGBA")
    im = im.crop(im.getbbox())
    return im.resize((int(im.width * height / im.height), height), Image.LANCZOS)

# Delivered: the complete Latch on the teal glow
bg = gradient_bg().convert("RGBA")
latch = latch_full(470)
floor_shadow(bg, W // 2, H - 92, 330)
bg.alpha_composite(latch, (W // 2 - latch.width // 2, H - 92 - latch.height + 8))
save(bg.convert("RGB"), "cb-hero-cheer.jpg")

# Shipping: Latch beside a face-down stack of sleeved cards (no card faces, so nobody
# reads it as the exact cards in their package)
bg = gradient_bg().convert("RGBA")
floor_shadow(bg, W // 2, H - 88, 640)
for i, (dx, ang) in enumerate([(-30, 9), (-8, 3), (14, -4), (34, -10)]):
    c = card("cardbit-card-back-en.webp", 250, ang)
    drop_shadow(bg, c, 300 + dx - c.width // 2 + 120, H - 92 - c.height + 10 - i * 6)
latch = latch_full(430)
bg.alpha_composite(latch, (620, H - 92 - latch.height + 8))
save(bg.convert("RGB"), "cb-hero-ship.jpg")

# Pulls fallback: a fan of cards from Cardbit's own catalog art
bg = gradient_bg().convert("RGBA")
fan = ["cardbit-card-mystery-nidoking-151-174.webp", "cardbit-card-booster-venusaur-ex-151-182.webp",
       "cardbit-card-gold-charizard-ex-151-199.webp", "cardbit-card-wildcard-pikachu-151-025.webp",
       "cardbit-card-mystery-charizard-ex-151-006.webp"]
floor_shadow(bg, W // 2, H - 70, 820)
for i, f in enumerate(fan):
    k = i - 2
    c = card(f, 230 if k else 262, -k * 7)
    drop_shadow(bg, c, W // 2 + k * 170 - c.width // 2, H - 70 - c.height + abs(k) * 22 - (14 if k == 0 else 0))
save(bg.convert("RGB"), "cb-hero-pulls.jpg")

# Five editions on a light shelf (same look as the Klaviyo emails)
packs = ["mystery", "booster", "gold", "japanese", "wildcard"]
shelf = Image.new("RGB", (1064, 300), (222, 228, 228))
d = ImageDraw.Draw(shelf)
d.line((0, 246, 1064, 246), fill=(196, 204, 204), width=3)
for i, p in enumerate(packs):
    im = Image.open(A + f"cardbit-{p}-edition.webp").convert("RGBA")
    im = im.resize((124, int(im.height * 124 / im.width)), Image.LANCZOS)
    cx = 106 + i * 213
    floor_shadow(shelf, cx, 262, 120)
    shelf.paste(im, (cx - im.width // 2, 262 - im.height), im)
# Retired Dec 14 2026 (old lineup): emails use cb-packs-shelf-v2.jpg from design/site-email/packs-shelf/shelf.html
shelf.save(O + "cb-packs-shelf.jpg", "JPEG", quality=86, optimize=True)
print("ok")
