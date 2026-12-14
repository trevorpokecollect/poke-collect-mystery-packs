#!/usr/bin/env python3
"""Weekly Leaderboard winner email art (leaderboard_prize), newsletter standard (Dec 5 2026): headline, pill, prize,
ladder and buttons are pictures, because Gmail on iPhone re-colors live colored text and buttons.

Trevor, Dec 14 2026: "The weekly leaderboard email needs a massive overhaul it looks terrible."

Outputs (public/site/assets/email/):
  cb-hero-lb-champion.jpg / cb-hero-lb-podium.jpg / cb-hero-lb-top10.jpg
        the ring the winner wears this week (site ring art, public/site/img/pass/rings) on the Cardbit stage
  cb-head-lb-1.png ... cb-head-lb-10.png
        "Weekly Leaderboard" pill + "You Finished #N" + the prize in cyan + one plain line
  cb-lb-ladder.png  "New Week, New Race" + this week's prize ladder with the ring for each place
  cb-b-see-the-leaderboard.png / cb-o-see-the-leaderboard.png  (+ button-art.json entry)

Prizes must match WEEKLY_PRIZES in app/lib/cardbit-leaderboard.server.ts (the template test checks every rank has art).
Run: python3 design/site-email/make-leaderboard-art.py  (needs google-chrome + Pillow)
"""
import importlib.util, json, os


def load(name, file):
    spec = importlib.util.spec_from_file_location(name, os.path.join(os.path.dirname(__file__), file))
    m = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(m)
    return m


rv = load("rv", "make-review-art.py")
mb = load("mb", "make-buttons.py")
S = rv.S
PANEL = rv.PANEL
PRIZES = [5000, 3000, 2000, 1000, 1000, 500, 500, 500, 500, 500]
RING = lambda rank: "lb-champion" if rank == 1 else "lb-podium" if rank <= 3 else "lb-top10"
RING_NAME = {"lb-champion": "Champion Ring", "lb-podium": "Podium Ring", "lb-top10": "Top 10 Ring"}
CYAN = "#00e6e1"
EMB = f"file://{S}/assets/cardbit-brand-emblem.png"


def ring_svg(ring):
    # Still frame of the animated ring (emails can't animate SVG): drop the animation styles.
    return f"file://{S}/img/pass/rings/{ring}.svg"


def stars():
    return "".join(
        f'<span style="position:absolute;left:{x}px;top:{t}px;width:{s}px;height:{s}px;border-radius:50%;'
        f'background:{c};box-shadow:0 0 {s*3}px {c}"></span>'
        for x, t, s, c in ((52, 54, 4, CYAN), (128, 210, 3, "#fff"), (520, 64, 4, "#ffd84d"), (548, 230, 3, CYAN),
                           (84, 290, 3, "#ffd84d"), (486, 296, 4, "#fff"), (196, 36, 3, "#fff"), (410, 28, 3, CYAN),
                           (300, 18, 3, "#fff"), (30, 160, 3, "#fff"), (574, 150, 3, "#fff")))


def hero(ring):
    rv.shot(f"cb-hero-{ring}", 600, 340, f"""
<div style="position:relative;width:600px;height:340px;overflow:hidden;
  background:radial-gradient(55% 75% at 50% 58%,#0f5a5c 0%,#0b2a2c 52%,{PANEL} 100%)">
 {stars()}
 <div style="position:absolute;left:50%;bottom:30px;width:360px;margin-left:-180px;height:46px;border-radius:50%;
   background:radial-gradient(50% 50% at 50% 50%,rgba(0,230,225,.45),rgba(0,230,225,0) 70%)"></div>
 <div style="position:absolute;left:50%;bottom:44px;width:300px;margin-left:-150px;height:16px;border-radius:50%;
   border:2px solid rgba(0,230,225,.65);box-shadow:0 0 22px rgba(0,230,225,.5)"></div>
 <img src="{ring_svg(ring)}" style="position:absolute;left:50%;top:22px;width:270px;height:270px;margin-left:-135px">
 <img src="{EMB}" style="position:absolute;left:50%;top:113px;height:88px;margin-left:-44px;filter:drop-shadow(0 6px 18px rgba(0,0,0,.6))">
</div>""", fmt="jpg")


def head(rank):
    bits = f"{PRIZES[rank - 1]:,}"
    rv.shot(f"cb-head-lb-{rank}", 536, 230, f"""<div style="padding:4px 0 0">
 <span class="o" style="display:inline-block;padding:9px 18px;border-radius:999px;background:#0f2a2b;border:1.5px solid #1f5354;color:{CYAN};font-size:19px;letter-spacing:.4px">Weekly Leaderboard</span>
 <div class="o" style="margin-top:18px;font-size:46px;line-height:50px;letter-spacing:-1px;color:#f6faf9">You Finished #{rank}</div>
 <div class="o" style="margin-top:4px;font-size:46px;line-height:50px;letter-spacing:-1px;color:{CYAN}">+{bits} Cardbits</div>
 <div style="margin-top:12px;font-size:23px;line-height:32px;color:#e3ecec">Added to your balance when the week closed.</div>
</div>""")


def ladder():
    rows = [("#1", 5000, "lb-champion"), ("#2", 3000, "lb-podium"), ("#3", 2000, "lb-podium"), ("#4 &amp; #5", 1000, "lb-top10"),
            ("#6 to #10", 500, "lb-top10")]
    trs = "".join(f"""<div style="display:flex;align-items:center;height:62px;border-bottom:1.5px solid #2c3a3d">
  <img src="{ring_svg(r + '-sm')}" style="width:48px;height:48px;margin-right:16px">
  <div class="o" style="flex:1;font-size:24px;color:#f6faf9">{p}</div>
  <div class="o" style="font-size:24px;color:{CYAN}">{b:,}</div>
  <div style="width:150px;text-align:right;font-size:19px;color:#b6c4c5;white-space:nowrap">Cardbits{' each' if '&amp;' in p or 'to' in p else ''}</div>
</div>""" for p, b, r in rows)
    rv.shot("cb-lb-ladder", 536, 470, f"""<div style="padding:4px 0 0">
 <div class="o" style="font-size:34px;line-height:40px;letter-spacing:-.5px;color:#f6faf9">New Week, <span style="color:{CYAN}">New Race</span></div>
 <div style="margin-top:8px;font-size:21px;line-height:30px;color:#e3ecec">This week's board is open. The top 10 win again on Monday.</div>
 <div style="margin-top:14px">{trs}</div>
</div>""")


def button():
    label = "See The Leaderboard"
    tw = mb.measure([(label, mb.FONT)])[0]
    w = max(150, int(tw + 0.999) + mb.PAD * 2)
    w += w % 2
    s = mb.slug(label)
    mb.button(f"cb-b-{s}", label, w, True)
    mb.button(f"cb-o-{s}", label, w, False)
    art = json.load(open(mb.MANIFEST))
    pill = art.pop("Visit Cardbit")
    art[label] = {"slug": s, "w": w, "h": mb.H}
    art["Visit Cardbit"] = pill
    open(mb.MANIFEST, "w").write(json.dumps(art, indent=2) + "\n")
    if label not in mb.LABELS:
        print(f'NOTE: add "{label}" to LABELS in make-buttons.py so a full rebuild keeps it')


if __name__ == "__main__" and os.environ.get("ONLY") == "ladder":
    ladder()
elif __name__ == "__main__":
    for r in ("lb-champion", "lb-podium", "lb-top10"):
        hero(r)
    for rank in range(1, 11):
        head(rank)
    ladder()
    button()
