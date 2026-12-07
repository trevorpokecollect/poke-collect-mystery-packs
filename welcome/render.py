# Welcome Series + Founding Collector flow emails, Dec 7 2026 dark rebuild.
# Every colored word, heading, button and body paragraph is baked into an image
# (Gmail iOS dark mode inverts live colored text). No code-drawn icons: art is
# pack wrappers, the Cardbits emblem and Latch only.
# Usage: python3 render.py [name-prefix ...]   (needs google-chrome + the Packs repo clone)
import subprocess, os, sys
from PIL import Image
S='/home/claude/poke-collect-mystery-packs/public/site'
OUT=os.environ.get('OUT','/home/claude/gen/wel/out')
os.makedirs(OUT,exist_ok=True)
ONLY=set(sys.argv[1:])
def want(n): return not ONLY or any(n.startswith(o) for o in ONLY)
HEAD=f'''<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:Outfit;font-weight:800;src:url(file://{S}/assets/cardbit-outfit-800-latin.woff2)}}
@font-face{{font-family:Atk;src:url(file://{S}/fast/atkinson.woff2)}}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{background:#0b1114;width:600px;overflow:hidden;font-family:Atk,sans-serif;color:#e8f1f2}}
.o{{font-family:Outfit;font-weight:800}}
.cy{{color:#00e6e1}} .ap{{color:#ffb65c}}
</style></head><body>'''
def shot(name,h,body):
    if not want(name): return
    p=f'{OUT}/{name}.html'; open(p,'w').write(HEAD+body+'</body></html>')
    png=f'{OUT}/{name}.png'
    subprocess.run(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',
      f'--window-size=600,{h}','--force-device-scale-factor=2','--virtual-time-budget=3000',f'--screenshot={png}',f'file://{p}'],capture_output=True)
    im=Image.open(png).convert('RGB')
    im.save(f'{OUT}/{name}.jpg',quality=84,optimize=True,progressive=True); os.remove(png)
    print(name,im.size,os.path.getsize(f'{OUT}/{name}.jpg')//1024,'KB')

EMB=f'file://{S}/fast/bits-card-emblem.webp'
LATCH=f'file://{S}/fast/latch-full.webp'
GLOW='radial-gradient(ellipse at 50% 58%,rgba(0,230,225,.24),rgba(11,17,20,0) 60%),#0b1114'
W='<b class="o" style="color:#ffffff">'; C='<b class="o" style="color:#00e6e1">'; A='<b class="o" style="color:#ffb65c">'
def pill(t,c='#ffb65c',bg='rgba(255,182,92,.1)'):
    return f'<span style="display:inline-block;padding:7px 16px;border:1.5px solid {c};border-radius:99px;font:800 18px Outfit;letter-spacing:2px;color:{c};background:{bg}">{t}</span>'
def pack(k,w): return f'file://{S}/fast/pack-{k}.webp'
def fan(keys=('wildcard','japanese','mystery','booster','gold'),w=128):
    n=len(keys); mid=(n-1)/2; out=''
    for i,k in enumerate(keys):
        d=i-mid; r=d*12; x=d*86; y=abs(d)*12; z=10-int(abs(d)*2)
        out+=f'<img src="{pack(k,w)}" style="position:absolute;left:50%;top:{y}px;width:{w}px;margin-left:-{w//2}px;transform:translateX({x}px) rotate({r}deg);transform-origin:50% 120%;z-index:{z};filter:drop-shadow(0 10px 16px rgba(0,0,0,.7))">'
    return out
def para(name,h,html,size=21,lh=31,col='#e8f1f2',pad='20px 32px 10px'):
    shot(name,h,f'<div style="padding:{pad};font-size:{size}px;line-height:{lh}px;color:{col}">{html}</div>')
def btn(name,label):
    shot(name,104,f'''<div style="padding:14px 24px;"><div style="height:74px;border-radius:18px;background:linear-gradient(180deg,#3ff2ee,#00d4cf);box-shadow:0 8px 26px rgba(0,230,225,.3),inset 0 -3px 0 rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center">
<span class="o" style="font-size:27px;color:#062022">{label}</span></div></div>''')
def num(n): return f'<div style="flex:none;width:58px;height:58px;border-radius:50%;background:linear-gradient(180deg,#3ff2ee,#00c8c3);display:flex;align-items:center;justify-content:center;font:800 28px Outfit;color:#062022;box-shadow:0 0 18px rgba(0,230,225,.35)">{n}</div>'
def art(src,w=64): return f'<div style="flex:none;width:72px;display:flex;justify-content:center"><img src="{src}" style="width:{w}px;filter:drop-shadow(0 6px 10px rgba(0,0,0,.6))"></div>'
def row(lead,t,d):
    return f'<div style="display:flex;align-items:center;gap:18px;background:#161e21;border:1.5px solid #2c3a3d;border-radius:20px;padding:16px 20px;margin-bottom:12px">{lead}<div><div class="o" style="font-size:25px;line-height:1.15">{t}</div><div style="font-size:19px;color:#b4c4c6;margin-top:3px;line-height:1.3">{d}</div></div></div>'
def held(name,kicker,big,sub):
    shot(name,214,f'''<div style="padding:10px 24px 8px"><div style="display:flex;align-items:center;gap:18px;background:linear-gradient(90deg,rgba(0,230,225,.14),#161e21);border:2px solid #00e6e1;border-radius:22px;padding:20px 22px;box-shadow:0 0 26px rgba(0,230,225,.22)">
 <img src="{EMB}" style="width:70px;flex:none"><div><div style="font:800 15px Outfit;letter-spacing:2px;color:#00e6e1">{kicker}</div><div class="o" style="font-size:30px;line-height:1.1;margin-top:4px">{big}</div><div style="font-size:19px;color:#dfe9ea;margin-top:6px;line-height:1.3">{sub}</div></div></div></div>''')
def bonus_hero(name,kick,title,big,bigsub,line,foot):
    shot(name,480,f'''
<div style="position:relative;width:600px;height:480px;background:{GLOW};overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill(kick)}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">{title}</div></div>
 <div style="position:absolute;top:208px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:16px;padding:16px 30px 16px 20px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2.5px solid #00e6e1;border-radius:24px;box-shadow:0 0 44px rgba(0,230,225,.45)">
   <img src="{EMB}" style="width:74px"><div style="text-align:left"><div class="o" style="font-size:96px;line-height:.95;color:#fff">{big}</div>
   <div style="font:800 20px Outfit;letter-spacing:2px;color:#00e6e1;margin-top:4px">{bigsub}</div></div></div>
  <div style="margin-top:14px;font:800 24px Outfit;color:#ffb65c">{line}</div></div>
 <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;z-index:20;font:800 21px Outfit;color:#dfe9ea">{foot}</div>
</div>''')
def vault_rows(name):
    shot(name,380,f'''<div style="padding:10px 24px 4px">
{row(art(f"file://{S}/fast/card-back-en.webp",50),"Keep It","Held for you in My Vault. No storage fees.")}
{row(art(EMB,60),"Sell It Back","Instantly, for Cardbits, at the offer shown")}
{row(art(LATCH,58),"Ship It Home","$6 or 600 Cardbits a box. Free with 30+ cards or 10,000+ Cardbits in card value. US only.")}
</div>''')

# ---------- W1 (Day 0): Welcome + free pack ----------
shot('w1-hero',520,f'''
<div style="position:relative;width:600px;height:520px;background:{GLOW};overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("WELCOME TO CARDBIT")}
  <div class="o" style="font-size:48px;line-height:1.05;margin-top:12px">Rip Real Pokémon<br>Packs <span class="cy">Online</span></div>
  <div style="margin-top:10px;font:800 22px Outfit;color:#dfe9ea">Every card you pull is a real card</div></div>
 <div style="position:absolute;top:236px;left:0;right:0;height:230px">{fan()}</div>
 <div style="position:absolute;bottom:22px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:12px;padding:12px 24px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid #00e6e1;border-radius:18px;box-shadow:0 0 30px rgba(0,230,225,.3)">
   <span class="o" style="font-size:28px;color:#fff">Your First Pack Is <span class="cy">Free</span></span></div></div>
</div>''')
shot('w1-steps',380,f'''<div style="padding:10px 24px 4px">
{row(num(1),"Spin For Your Free Pack","Join email and text alerts with a US mobile number, then spin")}
{row(num(2),"Rip It Open","The real cards inside land in My Vault")}
{row(num(3),"Keep, Ship Or Sell Back","Ship them home or sell them back for Cardbits")}
</div>''')
btn('w1-btn','Spin For My Free Pack')
held('w1-held','SAVED FOR YOU','500 Welcome Cardbits','Joining email and text alerts saves them. They move to your balance with your first top-up, plus +20% bonus Cardbits.')
para('w1-note',100,f'Already opened your free pack? Pick your next one on the {W}Packs</b> page, or find any unclaimed free pack in your account menu under {W}Free Pack</b>.',size=18,lh=27,col='#b4c4c6',pad='8px 32px 10px')

# ---------- W2 (Day 1): Meet Latch + the packs ----------
shot('w2-hero',400,f'''
<div style="position:relative;width:600px;height:400px;background:{GLOW};overflow:hidden">
 <img src="{LATCH}" style="position:absolute;left:50%;bottom:14px;height:230px;transform:translateX(-50%);filter:drop-shadow(0 0 30px rgba(0,230,225,.35))">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("MEET LATCH")}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">Your Host At The<br><span class="cy">Pack Counter</span></div></div>
</div>''')
para('w2-body',164,f'Latch saved you a spot. Every pack pulls from its own pool of {W}real Pokémon cards</b>, shuffled with Verified Shuffle before you buy. Pick one, rip it online, and the card is yours the moment it&rsquo;s assigned.')
def ptile(k,name,price,cards,tag):
    return f'<div style="flex:1;background:#161e21;border:1.5px solid #2c3a3d;border-radius:18px;padding:12px 6px 12px;text-align:center"><img src="{pack(k,0)}" style="height:122px;filter:drop-shadow(0 8px 12px rgba(0,0,0,.6))"><div class="o" style="font-size:21px;margin-top:6px">{name}</div><div style="font-size:16px;color:#b4c4c6;margin-top:2px;line-height:1.2">{cards}<br>{tag}</div><div class="o cy" style="font-size:19px;margin-top:6px">{price}</div></div>'
shot('w2-packs',560,f'''<div style="padding:8px 24px 6px">
<div style="display:flex;gap:10px">{ptile("booster","Booster","1,200","5 cards","Modern EN + JP")}{ptile("mystery","Mystery","1,000","1 card","Modern English")}{ptile("gold","Gold","3,500","1 card","Premium hits")}</div>
<div style="display:flex;gap:10px;margin-top:10px">{ptile("japanese","Japanese","1,000","1 card","Modern Japanese")}{ptile("wildcard","Wildcard","500","1 card","Any era, any language")}<div style="flex:1;background:linear-gradient(180deg,rgba(255,182,92,.12),#161e21);border:1.5px dashed #ffb65c;border-radius:18px;padding:16px 8px;display:flex;flex-direction:column;justify-content:center;text-align:center"><div style="font:800 15px Outfit;letter-spacing:2px;color:#ffb65c">PLUS</div><div class="o" style="font-size:24px;line-height:1.1;margin-top:6px">Limited-Time Packs</div><div style="font-size:16px;color:#b4c4c6;margin-top:6px;line-height:1.25">New ones drop often. See what&rsquo;s live now.</div></div></div>
<div style="text-align:center;font-size:16px;color:#8fa0a2;margin-top:10px">Prices in Cardbits. 100 Cardbits = $1.</div>
</div>''')
btn('w2-btn','Shop Packs')
para('w2-shop',110,f'Hunting one exact card? The {W}Card Shop</b> sells real singles by printing and condition, and they land in My Vault the same way.',size=19,lh=28,col='#b4c4c6',pad='8px 32px 10px')

# ---------- W3 (Day 3): My Vault ----------
shot('w3-hero',270,f'''
<div style="position:relative;width:600px;height:270px;background:{GLOW};overflow:hidden">
 <div style="position:absolute;top:26px;left:0;right:0;text-align:center">{pill("YOUR VAULT")}
  <div class="o" style="font-size:48px;line-height:1.05;margin-top:12px">The Reveal Is Online.<br>The Card Is <span class="cy">Real.</span></div>
  <div style="margin-top:14px;font:800 22px Outfit;color:#dfe9ea">Here&rsquo;s what you can do with every pull</div></div>
</div>''')
vault_rows('w3-rows')
para('w3-body',134,f'Want them in hand? Pick any cards in My Vault and they ship together in {W}one box for one fee</b>. Shipments usually go out within 48 hours, with tracking emailed.',size=20,lh=30,pad='10px 32px 6px')
btn('w3-btn','Open My Vault')

# ---------- W4 (Day 5): First top-up ----------
bonus_hero('w4-hero','YOUR FIRST TOP-UP','Make Your First<br>Top-Up <span class="cy">Count</span>','+20%','BONUS CARDBITS','On Any Amount. No Cap.','Apple Pay, Google Pay <span class="cy">or Card</span>')
def mt(a,b,c,hl=False):
    bd='#00e6e1' if hl else '#2c3a3d'
    return f'<div style="flex:1;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid {bd};border-radius:18px;padding:16px 8px;text-align:center"><div class="o" style="font-size:30px">{a}</div><div style="font-size:17px;color:#b4c4c6;margin-top:4px">{b}</div><div class="o cy" style="font-size:28px;margin-top:8px">{c}</div><div style="font-size:15px;color:#dfe9ea">Cardbits</div></div>'
shot('w4-math',220,f'''<div style="padding:10px 24px 8px;display:flex;gap:12px">{mt("$10","1,000 + 200 bonus","1,200")}{mt("$50","5,000 + 1,000 bonus","6,000",True)}{mt("$100","10,000 + 2,000 bonus","12,000")}</div>''')
held('w4-held','ALSO UNLOCKS','Your Saved Cardbits','Welcome Cardbits waiting in your account move to your balance the moment your first top-up goes through.')
para('w4-guar',140,f'{A}First Pack Guarantee:</b> if the cards in your first paid pack after your first top-up sell back for less than you paid, we add the difference as bonus Cardbits.',size=20,lh=30,pad='10px 32px 6px')
btn('w4-btn','Top Up With +20% Bonus')

# ---------- F1: Founding Collector ----------
for k,total,line in (('1000','+1,000','400 for your email + 600 for text alerts'),('400','+400','For joining the waitlist with your email')):
    bonus_hero(f'f1-hero-{k}','★ FOUNDING COLLECTOR','Your Founding Bonus<br>Is <span class="cy">Reserved</span>',total,'FOUNDING CARDBITS',line,'Unlocks with your first top-up, plus your <span class="cy">badge</span>')
shot('f1-steps',380,f'''<div style="padding:10px 24px 4px">
{row(num(1),"Sign In With This Email","Use the same email you joined the waitlist with")}
{row(num(2),"Top Up Any Amount","The smallest top-up is $10. First top-ups get +20% too.")}
{row(num(3),"Your Bonus Lands","Founding Cardbits and your Founding Collector badge, right away")}
</div>''')
btn('f1-btn','Unlock My Founding Bonus')
para('f1-note',130,f'Want to look around first? Every account gets one {W}free Welcome Pack</b>: spin for it on the Packs page, and the real cards inside are yours to keep, ship or sell back.',size=19,lh=28,col='#b4c4c6',pad='8px 32px 10px')
