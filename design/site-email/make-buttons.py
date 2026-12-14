#!/usr/bin/env python3
"""Bakes every site email button (and the header "Visit Cardbit" pill) into a picture.

Why: Gmail on iPhone in dark mode re-colors live colored text. Cyan turns pink and the dark label on a cyan
button disappears (Trevor's sign-in code screenshot, Dec 8 2026). Pictures keep their colors, so every button
is a PNG and live text stays plain white or gray (newsletter standard, Dec 5 2026).

Outputs (public/site/assets/email/):
  cb-b-<slug>.png   solid cyan button, dark label     (primary)
  cb-o-<slug>.png   outlined cyan button, cyan label  (secondary)
  cb-pill-visit-cardbit.png
and app/site/email/button-art.json (label -> slug, CSS width/height) that templates.ts reads.

Add a label to LABELS, then run: python3 design/site-email/make-buttons.py  (needs google-chrome + Pillow)
"""
import json, os, re, subprocess, tempfile
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
S = f"{ROOT}/public/site"
OUT = f"{S}/assets/email"
MANIFEST = f"{ROOT}/app/site/email/button-art.json"
TMP = tempfile.mkdtemp()
PANEL = "#161e21"  # card panel behind the buttons
SCALE = 3
H = 48  # CSS height
FONT = 17
PAD = 26

LABELS = [
    "Sign In To Cardbit",
    "Open A Pack", "Open My Pack", "Open My Packs", "Open Another Pack",
    "Browse The Card Shop", "Browse Pack Editions",
    "Go To My Vault", "Spend Cardbits",
    "View Shipment", "Track Package", "See Tracking",
    "Manage My Plan", "See Plans",
    "See The Card", "See My Want List",
    "Ship My Prize", "Today's Giveaway",
    "Invite More Friends",
    "Redeem Gift Card", "See How It Works", "My Gift Cards",
    "Open My Gift Pack",
    "Open Trade Market",
    "See The Leaderboard",
]

HEAD = f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:Outfit;font-weight:800;src:url(file://{S}/assets/cardbit-outfit-800-latin.woff2)}}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{background:{PANEL};overflow:hidden}}
.o{{font-family:Outfit;font-weight:800;white-space:nowrap}}
</style></head><body>"""


def slug(label):
    return re.sub(r"[^a-z0-9]+", "-", label.lower().replace("'", "")).strip("-")


def chrome(args, url):
    return subprocess.run(
        ["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
         "--allow-file-access-from-files", "--virtual-time-budget=3000", *args, url],
        capture_output=True, check=True, text=True).stdout


def measure(items):
    """Label text widths in CSS px at the given font size (real Outfit metrics, measured in Chrome)."""
    spans = "".join(f'<span class="o" style="font-size:{fs}px;display:inline-block">{t}</span><br>' for t, fs in items)
    p = f"{TMP}/measure.html"
    open(p, "w").write(HEAD + spans + """<script>document.fonts.ready.then(()=>{const w=[...document.querySelectorAll('span')].map(s=>s.getBoundingClientRect().width);document.body.setAttribute('data-w',JSON.stringify(w))})</script></body></html>""")
    dom = chrome(["--dump-dom"], f"file://{p}")
    return json.loads(re.search(r"data-w=\"([^\"]+)\"", dom).group(1).replace("&quot;", '"'))


def shot(name, w, h, body, bg=PANEL):
    p = f"{TMP}/{name}.html"
    open(p, "w").write(HEAD.replace(f"background:{PANEL}", f"background:{bg}") + body + "</body></html>")
    png = f"{TMP}/{name}.png"
    chrome([f"--window-size={w},{h}", f"--force-device-scale-factor={SCALE}", f"--screenshot={png}"], f"file://{p}")
    im = Image.open(png).convert("RGB").crop((0, 0, w * SCALE, h * SCALE))
    dst = f"{OUT}/{name}.png"
    im.quantize(colors=128, method=Image.Quantize.FASTOCTREE).save(dst, optimize=True)
    print(dst, im.size, os.path.getsize(dst))


def button(name, label, w, solid):
    style = ("background:#00e6e1;color:#062022" if solid
             else "background:#0e1619;color:#00e6e1;border:2px solid #00e6e1")
    shot(name, w, H, f'<div class="o" style="width:{w}px;height:{H}px;border-radius:14px;{style};'
                     f'display:flex;align-items:center;justify-content:center;font-size:{FONT}px">{label}</div>')


if __name__ == "__main__":
    widths = measure([(t, FONT) for t in LABELS] + [("Visit Cardbit", 13)])
    art = {}
    for label, tw in zip(LABELS, widths):
        w = max(150, int(tw + 0.999) + PAD * 2)
        w += w % 2
        s = slug(label)
        button(f"cb-b-{s}", label.replace("'", "&rsquo;"), w, True)
        button(f"cb-o-{s}", label.replace("'", "&rsquo;"), w, False)
        art[label] = {"slug": s, "w": w, "h": H}
    pw = int(widths[-1] + 0.999) + 30
    pw += pw % 2
    # Header pill sits on the page background, not the panel.
    shot("cb-pill-visit-cardbit", pw, 32, f'<div class="o" style="width:{pw}px;height:32px;border-radius:999px;'
         f'background:#101619;border:1px solid #2c3a3d;color:#00e6e1;display:flex;align-items:center;'
         f'justify-content:center;font-size:13px">Visit Cardbit</div>', bg="#0b1114")
    art["Visit Cardbit"] = {"slug": "visit-cardbit", "w": pw, "h": 32, "pill": True}
    open(MANIFEST, "w").write(json.dumps(art, indent=2) + "\n")
    print(MANIFEST)
