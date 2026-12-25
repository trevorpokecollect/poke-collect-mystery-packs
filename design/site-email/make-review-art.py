#!/usr/bin/env python3
"""Builds the delivered-email art in the newsletter style (Dec 5 2026 standard: dark Cardbit theme, pack art,
image buttons). Gmail on iPhone re-colors live buttons and panels, so buttons and the Trustpilot block are images.

Outputs (public/site/assets/email/):
  cb-hero-delivered-v2.jpg   face-down card backs fanned out of a Cardbit mailer + check badge (never card faces)
  cb-hero-review.jpg         the same mailer for the review email sent 5 days after delivery (Dec 25 2026)
  cb-tp-review.png           official white Trustpilot logo + five official EMPTY star squares (unaltered brand
                             assets; a filled 5-star image would read as our rating, banned by Trustpilot rules)
  cb-btn-write-review.png    full-width cyan button
  cb-obtn-tracking.png       outlined button "See Tracking"
  cb-obtn-open-pack.png      outlined button "Open A Pack"
  cb-packs-row.jpg           all eight pack wrappers in one row

Run: python3 design/site-email/make-review-art.py  (needs google-chrome + Pillow)
"""
import os, subprocess, tempfile
from PIL import Image

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
S = f"{ROOT}/public/site"
OUT = f"{S}/assets/email"
TMP = tempfile.mkdtemp()
PANEL = "#161e21"

HEAD = f"""<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:Outfit;font-weight:800;src:url(file://{S}/assets/cardbit-outfit-800-latin.woff2)}}
@font-face{{font-family:Atk;src:url(file://{S}/fast/atkinson.woff2)}}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{background:{PANEL};overflow:hidden;font-family:Atk,sans-serif;color:#e8f1f2}}
.o{{font-family:Outfit;font-weight:800}}
</style></head><body>"""


def shot(name, w, h, body, fmt="png", bg=PANEL):
    p = f"{TMP}/{name}.html"
    open(p, "w").write(HEAD.replace(f"background:{PANEL}", f"background:{bg}") + body + "</body></html>")
    png = f"{TMP}/{name}.png"
    subprocess.run(
        ["google-chrome", "--headless=new", "--no-sandbox", "--disable-gpu", "--hide-scrollbars",
         "--allow-file-access-from-files", f"--window-size={w},{h}", "--force-device-scale-factor=2",
         "--virtual-time-budget=3000", f"--screenshot={png}", f"file://{p}"],
        capture_output=True, check=True)
    im = Image.open(png).convert("RGB")
    dst = f"{OUT}/{name}.{fmt}"
    if fmt == "jpg":
        im.save(dst, quality=86, optimize=True, progressive=True)
    else:
        im.quantize(colors=256, method=Image.Quantize.FASTOCTREE).save(dst, optimize=True) if name.startswith("cb-btn") or name.startswith("cb-obtn") else im.save(dst, optimize=True)
    print(dst, im.size, os.path.getsize(dst))


BACK = f"file://{S}/fast/card-back-en.webp"
EMB = f"file://{S}/assets/cardbit-brand-emblem.png"
LOCKUP = f"file://{S}/fast/brand-lockup.webp"  # the live site header logo
TP_LOGO = f"file://{S}/assets/trustpilot-logo-white.svg"
# Official Trustpilot empty star square (#DCDCE6 square, white star), same file the site card uses.
STAR = f'<img src="file://{S}/assets/email/tp-star-empty.png" style="width:58px;height:58px">'


def hero():
    cards = "".join(
        f'<img src="{BACK}" style="position:absolute;left:50%;bottom:118px;width:150px;margin-left:-75px;'
        f'transform-origin:50% 120%;transform:rotate({r}deg) translateY({y}px);border-radius:9px;'
        f'box-shadow:0 14px 30px rgba(0,0,0,.6)">'
        for r, y in ((-24, 6), (-8, -10), (8, -10), (24, 6)))
    stars = "".join(
        f'<span style="position:absolute;left:{x}px;top:{t}px;width:{s}px;height:{s}px;border-radius:50%;'
        f'background:{c};box-shadow:0 0 {s*3}px {c}"></span>'
        for x, t, s, c in ((60, 60, 4, "#00e6e1"), (120, 180, 3, "#fff"), (510, 70, 4, "#ffb65c"),
                           (540, 200, 3, "#00e6e1"), (90, 300, 3, "#ffb65c"), (470, 300, 4, "#fff"),
                           (200, 40, 3, "#fff"), (420, 30, 3, "#00e6e1")))
    shot("cb-hero-delivered-v2", 600, 560, f"""
<div style="position:relative;width:600px;height:560px;overflow:hidden;background:{PANEL}"><div style="position:relative;width:600px;height:380px;overflow:hidden;
  background:radial-gradient(60% 70% at 50% 62%,#0f5a5c 0%,#0b2a2c 50%,{PANEL} 100%)">
 {stars}
 {cards}
 <div style="position:absolute;left:50%;bottom:34px;width:300px;margin-left:-150px;height:110px;border-radius:14px;
   background:linear-gradient(180deg,#1d2b2f,#121b1e);border:2px solid #2c3a3d;box-shadow:0 18px 40px rgba(0,0,0,.6),inset 0 2px 0 rgba(255,255,255,.06)">
   <div style="position:absolute;left:-2px;right:-2px;top:-14px;height:24px;border-radius:12px 12px 4px 4px;background:linear-gradient(180deg,#26363a,#1b272a);border:2px solid #2c3a3d"></div>
   <img src="{EMB}" style="position:absolute;left:24px;top:30px;height:54px">
   <div class="o" style="position:absolute;left:92px;top:34px;font-size:30px;font-style:italic;color:#f6faf9;letter-spacing:-.5px">cardbit</div>
   <div style="position:absolute;left:94px;top:72px;font:800 13px Outfit;letter-spacing:2px;color:#00e6e1">DELIVERED</div>
 </div>
 <div style="position:absolute;left:50%;margin-left:92px;bottom:118px;width:86px;height:86px;border-radius:50%;
   background:#00e6e1;box-shadow:0 0 0 7px rgba(0,230,225,.18),0 0 44px rgba(0,230,225,.65);display:flex;align-items:center;justify-content:center">
   <svg viewBox="0 0 48 48" width="50" height="50" fill="none" stroke="#062022" stroke-width="6.5" stroke-linecap="round" stroke-linejoin="round"><path d="M11 25l9 9 17-19"/></svg>
 </div>
</div>
<div style="padding:8px 32px 0">
 <div class="o" style="font-size:44px;line-height:48px;letter-spacing:-1px;color:#f6faf9">Your Cards <span style="color:#00e6e1">Made It Home!</span></div>
 <div style="margin-top:12px;font-size:24px;line-height:33px;color:#e3ecec">Tracking shows your package arrived. We hope your cards look even better in person.</div>
</div></div>""", fmt="jpg")


def review_hero():
    """Hero of the review email sent 5 days after delivery (Dec 25 2026): the open mailer with the live header logo."""
    cards = "".join(
        f'<img src="{BACK}" style="position:absolute;left:50%;bottom:112px;width:158px;margin-left:-79px;'
        f'transform-origin:50% 120%;transform:rotate({r}deg) translateY({y}px);border-radius:9px;'
        f'box-shadow:0 14px 30px rgba(0,0,0,.6)">'
        for r, y in ((-16, 0), (0, -12), (16, 0)))
    stars = "".join(
        f'<span style="position:absolute;left:{x}px;top:{t}px;width:{s}px;height:{s}px;border-radius:50%;'
        f'background:{c};box-shadow:0 0 {s*3}px {c}"></span>'
        for x, t, s, c in ((70, 80, 4, "#00e6e1"), (120, 210, 3, "#fff"), (500, 60, 4, "#00e6e1"),
                           (530, 210, 3, "#fff"), (90, 310, 3, "#00e6e1"), (480, 310, 4, "#fff"),
                           (190, 40, 3, "#fff"), (420, 34, 3, "#00e6e1")))
    shot("cb-hero-review", 600, 560, f"""
<div style="position:relative;width:600px;height:560px;overflow:hidden;background:{PANEL}"><div style="position:relative;width:600px;height:380px;overflow:hidden;
  background:radial-gradient(60% 70% at 50% 62%,#0f5a5c 0%,#0b2a2c 50%,{PANEL} 100%)">
 {stars}
 {cards}
 <div style="position:absolute;left:50%;bottom:34px;width:310px;margin-left:-155px;height:110px;border-radius:14px;
   background:linear-gradient(180deg,#1d2b2f,#121b1e);border:2px solid #2c3a3d;box-shadow:0 18px 40px rgba(0,0,0,.6),inset 0 2px 0 rgba(255,255,255,.06)">
   <div style="position:absolute;left:-2px;right:-2px;top:-14px;height:24px;border-radius:12px 12px 4px 4px;background:linear-gradient(180deg,#26363a,#1b272a);border:2px solid #2c3a3d"></div>
   <img src="{LOCKUP}" style="position:absolute;left:50%;top:38px;width:230px;margin-left:-115px">
 </div>
</div>
<div style="padding:8px 32px 0">
 <div class="o" style="font-size:44px;line-height:48px;letter-spacing:-1px;color:#f6faf9">How Did <span style="color:#00e6e1">We Do?</span></div>
 <div style="margin-top:12px;font-size:24px;line-height:33px;color:#e3ecec">You've had a few days with your cards. How was everything, from order to mailbox?</div>
</div></div>""", fmt="jpg")


def tp_block():
    shot("cb-tp-review", 536, 390, f"""
<div style="text-align:center;padding:0 6px 22px">
 <div class="o" style="font-size:32px;line-height:38px;color:#f6faf9">Share Your Experience</div>
 <div style="margin-top:10px;font-size:22px;line-height:31px;color:#e3ecec">Your review helps other collectors discover Cardbit, and our team reads every single one. It only takes a minute!</div>
</div>
<div style="width:536px;height:196px;border-radius:20px;background:linear-gradient(180deg,#0f2f30,#0c2324);
  border:1.5px solid #1f5354;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;
  box-shadow:inset 0 0 60px rgba(0,230,225,.08)">
 <img src="{TP_LOGO}" style="height:38px">
 <div style="display:flex;gap:8px">{STAR*5}</div>
 <div style="font-size:19px;color:#c3d1d0">Tap a star to review us on Trustpilot</div>
</div>""")


def btn(name, label, w, h, solid):
    style = ("background:#00e6e1;color:#062022" if solid
             else "background:#0e1619;color:#00e6e1;border:2px solid #00e6e1")
    shot(name, w, h, f"""<div class="o" style="width:{w}px;height:{h}px;border-radius:{16 if solid else 14}px;{style};
  display:flex;align-items:center;justify-content:center;font-size:{27 if solid else 17}px">{label}</div>""")


def packs_row():
    names = ["mystery", "booster", "gold", "japanese", "wildcard", "chase", "collector", "bit"]
    imgs = "".join(f'<img src="file://{S}/assets/cardbit-{n}-edition.webp" style="width:62px;border-radius:5px;'
                   f'box-shadow:0 8px 18px rgba(0,0,0,.55)">' for n in names)
    shot("cb-packs-row", 536, 290, f"""<div style="padding:0 0 18px"><div class="o" style="font-size:30px;line-height:36px;color:#f6faf9">Ready For Your <span style="color:#00e6e1">Next Rip?</span></div>
<div style="margin-top:8px;font-size:22px;line-height:31px;color:#e3ecec">Fresh packs are waiting. Every card you pull is real, and you can keep it, ship it or sell it back.</div></div><div style="width:536px;height:150px;border-radius:16px;
  background:radial-gradient(70% 90% at 50% 60%,#0f4a4c 0%,#0b2224 60%,#0e1619 100%);display:flex;align-items:center;
  justify-content:center;gap:4px">{imgs}</div>""", fmt="jpg")


if __name__ == "__main__":
    hero()
    review_hero()
    tp_block()
    btn("cb-btn-write-review", "Write A Review &rarr;", 536, 64, True)
    btn("cb-obtn-tracking", "See Tracking", 172, 48, False)
    btn("cb-obtn-open-pack", "Open A Pack", 172, 48, False)
    packs_row()
