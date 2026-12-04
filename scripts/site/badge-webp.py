# Dec 4 2026 (Trevor): ChatGPT badge art. Adds struck number plaques to the sliced 256px badges and writes
# public/site/img/badges/<id>.webp + public/site/img/rewards/cat-*.webp. Inputs: badge-sheet-slice.py output
# (raw PNGs) and badge-prompts.json (the prompt, metal and plaque per badge). Then run make-badges.mjs.
import json, os
from PIL import Image, ImageDraw, ImageFont
RAW = "/mnt/project-files/missions-expand/chatgpt-icons/raw/"
REPO = "/home/claude/repo/"
items = [x for b in json.load(open(REPO + "scripts/site/badge-prompts.json")) for x in b]
font = ImageFont.truetype(REPO + "public/site/assets/cardbit-outfit-800-latin.woff2", 30)
METAL = {"bronze": ((236, 168, 120), (150, 84, 44)), "silver": ((245, 247, 252), (150, 160, 178)), "gold": ((255, 224, 130), (190, 130, 30))}
def plaque(img, text, metal):
    S = 4  # supersample
    W = img.width
    tw = font.getlength(text)
    w, h = max(64, tw + 30), 40
    layer = Image.new("RGBA", (W * S, W * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(layer)
    hi, lo = METAL["silver" if metal == "holo" else metal]
    x0, y0 = (W - w) / 2, W - h - 10
    # drop shadow
    d.rounded_rectangle([(x0 + 1) * S, (y0 + 3) * S, (x0 + w + 1) * S, (y0 + h + 3) * S], 10 * S, fill=(0, 0, 0, 120))
    # metal body: vertical gradient
    body = Image.new("RGBA", (int(w * S), int(h * S)))
    bd = ImageDraw.Draw(body)
    for yy in range(body.height):
        t = yy / body.height
        c = tuple(int(hi[i] * (1 - t) + lo[i] * t) for i in range(3))
        bd.line([(0, yy), (body.width, yy)], fill=c + (255,))
    mask = Image.new("L", body.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, body.width - 1, body.height - 1], 10 * S, fill=255)
    layer.paste(body, (int(x0 * S), int(y0 * S)), mask)
    d.rounded_rectangle([x0 * S, y0 * S, (x0 + w) * S, (y0 + h) * S], 10 * S, outline=(23, 33, 59, 255), width=int(2.5 * S))
    d.rounded_rectangle([(x0 + 4) * S, (y0 + 4) * S, (x0 + w - 4) * S, (y0 + h - 4) * S], 7 * S, outline=hi + (200,), width=S)
    big = ImageFont.truetype(REPO + "public/site/assets/cardbit-outfit-800-latin.woff2", 30 * S)
    d.text((W * S / 2, (y0 + h / 2 + 1) * S), text, font=big, fill=(23, 33, 59, 255), anchor="mm")
    layer = layer.resize((W, W), Image.LANCZOS)
    out = img.copy(); out.alpha_composite(layer); return out
os.makedirs(REPO + "public/site/img/badges", exist_ok=True)
n = 0
for it in items:
    p = RAW + it["id"] + ".png"
    if not os.path.exists(p): print("MISSING", it["id"]); continue
    im = Image.open(p).convert("RGBA")
    if it["id"].startswith("cat-"):
        im.resize((128, 128), Image.LANCZOS).save(REPO + f"public/site/img/rewards/{it['id']}.webp", "WEBP", quality=90, method=6)
        continue
    if it["plaque"]: im = plaque(im, it["plaque"], it["metal"])
    im.save(REPO + f"public/site/img/badges/{it['id']}.webp", "WEBP", quality=86, method=6)
    n += 1
print("wrote", n)
