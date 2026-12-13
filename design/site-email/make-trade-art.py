#!/usr/bin/env python3
"""Trade Market alert email art (Dec 13 2026), in the approved newsletter style (features-dec12 Klaviyo email):
neon pill, Outfit headline with a cyan accent, ChatGPT badge art, all baked so Gmail on iPhone can't re-color it.

Outputs (public/site/assets/email/):
  cb-hero-trade-want.jpg    one card   ("A Card You Want Is Up For Trade")
  cb-hero-trade-wants.jpg   many cards ("Cards You Want Are Up For Trade")
  cb-trade-steps.jpg        How Trading Works: 3 steps, no Cardbits change hands

Run: python3 design/site-email/make-trade-art.py  (needs google-chrome + Pillow)
"""
import importlib.util, os
spec = importlib.util.spec_from_file_location("rev", os.path.join(os.path.dirname(__file__), "make-review-art.py"))
rev = importlib.util.module_from_spec(spec); spec.loader.exec_module(rev)
S, PANEL, shot = rev.S, rev.PANEL, rev.shot

CSS = """<style>
.cy{color:#00e6e1;text-shadow:0 0 22px rgba(0,230,225,.45)}
.pill{display:inline-block;white-space:nowrap;font-family:Outfit;font-weight:800;letter-spacing:.14em;text-transform:uppercase;
 font-size:15px;border-radius:999px;padding:8px 20px;color:#00e6e1;border:2px solid rgba(0,230,225,.65);background:rgba(0,40,44,.7)}
.bd{width:150px;height:150px;border-radius:50%;filter:drop-shadow(0 12px 26px rgba(0,0,0,.6))}
.lb{margin-top:10px;font:800 15px Outfit;letter-spacing:.12em;text-transform:uppercase;color:#00e6e1}
.ar{font:800 34px Outfit;color:#00e6e1;text-shadow:0 0 18px rgba(0,230,225,.6);margin-top:-30px}
</style>"""
B = f"file://{S}/img/badges"


def stars():
    return "".join(
        f'<span style="position:absolute;left:{x}px;top:{t}px;width:{s}px;height:{s}px;border-radius:50%;'
        f'background:{c};box-shadow:0 0 {s*3}px {c}"></span>'
        for x, t, s, c in ((40, 40, 4, "#00e6e1"), (110, 210, 3, "#fff"), (540, 54, 4, "#ffb65c"),
                           (560, 230, 3, "#00e6e1"), (300, 22, 3, "#fff"), (470, 20, 3, "#00e6e1")))


def badge(file, label):
    return f'<div style="text-align:center;width:160px"><img class="bd" src="{B}/{file}.webp"><div class="lb">{label}</div></div>'


def hero(name, line1, accent, sub):
    shot(name, 600, 560, CSS + f"""
<div style="position:relative;width:600px;height:560px;overflow:hidden;background:{PANEL}">
<div style="position:relative;width:600px;height:300px;overflow:hidden;
  background:radial-gradient(60% 75% at 50% 55%,#0f5a5c 0%,#0b2a2c 52%,{PANEL} 100%)">
 {stars()}
 <div style="position:absolute;left:0;right:0;top:58px;display:flex;justify-content:center;align-items:center;gap:6px">
  {badge("want-1", "Your Want List")}<div class="ar">&rarr;</div>{badge("trade-binder", "Open To Trades")}<div class="ar">&rarr;</div>{badge("trade-1", "Trade")}
 </div>
</div>
<div style="text-align:center;padding:6px 30px 0">
 <span class="pill">Trade Market Alert</span>
 <div class="o" style="margin-top:18px;font-size:46px;line-height:50px;letter-spacing:-1px;color:#f6faf9">{line1}<br><span class="cy">{accent}</span></div>
 <div style="margin-top:14px;font-size:22px;line-height:31px;color:#e3ecec">{sub}</div>
</div></div>""", fmt="jpg")


def steps():
    def step(n, t, d):
        return (f'<div style="flex:1;background:#101619;border:1.5px solid #2c3a3d;border-radius:18px;padding:18px 12px;text-align:center">'
                f'<div class="o" style="width:46px;height:46px;margin:0 auto;border-radius:50%;background:#00e6e1;color:#062022;'
                f'font-size:24px;line-height:46px;box-shadow:0 0 22px rgba(0,230,225,.5)">{n}</div>'
                f'<div class="o" style="margin-top:12px;font-size:20px;line-height:24px;color:#f6faf9">{t}</div>'
                f'<div style="margin-top:8px;font-size:16px;line-height:22px;color:#c3d1d0">{d}</div></div>')
    shot("cb-trade-steps", 536, 300, CSS + f"""<div style="padding:0 1px"><div style="text-align:center;padding:4px 0 18px">
<span class="pill">How Trading Works</span>
<div class="o" style="margin-top:14px;font-size:30px;line-height:36px;color:#f6faf9">Card For Card. <span class="cy">That's It.</span></div></div>
<div style="display:flex;gap:10px">
{step(1, "Offer Cards", "Pick cards from your vault to offer")}
{step(2, "They Decide", "They accept, decline or counter")}
{step(3, "Cards Swap", "Both vaults update right away")}
</div></div>""", fmt="jpg")


if __name__ == "__main__":
    hero("cb-hero-trade-want", "A Card You Want Is", "Up For Trade", "A collector just put it in an Open To Trades binder.")
    hero("cb-hero-trade-wants", "Cards You Want Are", "Up For Trade", "Collectors just put them in Open To Trades binders.")
    steps()
