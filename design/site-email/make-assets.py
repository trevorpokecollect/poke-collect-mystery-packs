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

save(cover("cardbit-banner-giveaway.webp", 0.35), "cb-hero-cardbits.jpg")
save(cover("cardbit-giveaway-prize.webp", 0.5), "cb-hero-desk.jpg")
save(cover("cardbit-latch-home-poster.webp", 0.45), "cb-hero-pack.jpg")
save(cover("cardbit-latch-home-start.webp", 0.45), "cb-hero-card.jpg")
save(cover("cardbit-banner-how.webp", 0.5), "cb-hero-cards.jpg")
save(cover("cardbit-banner-levels.webp", 0.4), "cb-hero-pass.jpg")
save(cover("cardbit-celebrations.webp", 0.45), "cb-hero-shelf.jpg")

# Latch cheering on a teal glow (deliveries, referrals)
bg = gradient_bg()
latch = Image.open(A + "cardbit-latch-cheer.webp").convert("RGBA")
# drop the near-white backdrop
px = latch.load()
for yy in range(latch.height):
    for xx in range(latch.width):
        r, g, b, a = px[xx, yy]
        if r > 232 and g > 232 and b > 232:
            px[xx, yy] = (r, g, b, 0)
latch = latch.resize((560, int(latch.height * 560 / latch.width)), Image.LANCZOS)
floor_shadow(bg, W // 2, H - 52, 360)
bg.paste(latch, (W // 2 - latch.width // 2, H - latch.height - 40), latch)
save(bg, "cb-hero-cheer.jpg")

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
shelf.save(O + "cb-packs-shelf.jpg", "JPEG", quality=86, optimize=True)
print("ok")
