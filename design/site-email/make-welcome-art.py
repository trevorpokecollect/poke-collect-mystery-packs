#!/usr/bin/env python3
"""Welcome Pack reminder email art (welcome_expiring), same newsletter standard as make-review-art.py:
headline, pill and buttons are pictures (Gmail on iPhone re-colors live colored text and buttons).

Outputs (public/site/assets/email/):
  cb-head-welcome-cards.png  "Welcome Pack" pill + "Your Free Cards Are Waiting" + one plain line
  cb-head-welcome-card.png   same, one card
  cb-btn-vault.png           solid cyan "Go To My Vault"

Run: python3 design/site-email/make-welcome-art.py  (needs google-chrome + Pillow)
"""
import importlib.util, os

spec = importlib.util.spec_from_file_location("rv", os.path.join(os.path.dirname(__file__), "make-review-art.py"))
rv = importlib.util.module_from_spec(spec)
spec.loader.exec_module(rv)


def head(name, noun, verb):
    rv.shot(name, 536, 214, f"""<div style="padding:4px 0 0">
 <span class="o" style="display:inline-block;padding:9px 18px;border-radius:999px;background:#0f2a2b;border:1.5px solid #1f5354;color:#00e6e1;font-size:19px;letter-spacing:.4px">Welcome Pack</span>
 <div class="o" style="margin-top:18px;font-size:44px;line-height:48px;letter-spacing:-1px;color:#f6faf9">Your Free {noun} <span style="color:#00e6e1">{verb} Waiting</span></div>
 <div style="margin-top:12px;font-size:23px;line-height:32px;color:#e3ecec">Still in your vault from your free Welcome Pack.</div>
</div>""")


def solid(name, label, w, h):
    rv.shot(name, w, h, f"""<div class="o" style="width:{w}px;height:{h}px;border-radius:14px;background:#00e6e1;color:#062022;
  display:flex;align-items:center;justify-content:center;font-size:17px">{label}</div>""")


if __name__ == "__main__":
    head("cb-head-welcome-cards", "Cards", "Are")
    head("cb-head-welcome-card", "Card", "Is")
    solid("cb-btn-vault", "Go To My Vault", 172, 48)
