exec(open('/home/claude/gen/co2/base.py').read())
def pill(t,c='#ffb65c'):
    return f'<span style="display:inline-block;padding:7px 16px;border:1.5px solid {c};border-radius:99px;font:800 18px Outfit;letter-spacing:2px;color:{c};background:rgba(255,182,92,.1)">{t}</span>'
def fan():
    P=[('wildcard',-18,-185,-10),('gold',18,185,-10)]
    out=''
    for i,(k,r,x,y) in enumerate(P):
        z=10-abs(i-1)
        out+=f'<img src="file://{S}/fast/pack-{k}.webp" style="position:absolute;left:50%;top:{y}px;width:120px;margin-left:-60px;transform:translateX({x}px) rotate({r}deg);transform-origin:50% 120%;z-index:{z};opacity:.35;filter:drop-shadow(0 10px 16px rgba(0,0,0,.7))">'
    return out
def hero():
    shot('co2-hero',480,f'''
<div style="position:relative;width:600px;height:480px;background:radial-gradient(ellipse at 50% 58%,rgba(0,230,225,.26),rgba(11,17,20,0) 60%),#0b1114;overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("YOUR TOP-UP IS WAITING")}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">Finish Your First Top-Up<br>and Get <span class="cy">Bonus Cardbits</span></div></div>
 <div style="position:absolute;top:196px;left:0;right:0;height:200px">{fan()}</div>
 <div style="position:absolute;top:212px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:16px;padding:16px 30px 16px 20px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2.5px solid #00e6e1;border-radius:24px;box-shadow:0 0 44px rgba(0,230,225,.45)">
   <img src="{EMB}" style="width:74px"><div style="text-align:left"><div class="o" style="font-size:100px;line-height:.95;color:#fff">+20%</div>
   <div style="font:800 20px Outfit;letter-spacing:2px;color:#00e6e1;margin-top:4px">BONUS CARDBITS</div></div></div>
  <div style="margin-top:14px;font:800 24px Outfit;color:#ffb65c">On Any Amount. No Cap.</div>
 </div>
 <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;z-index:20;font:800 21px Outfit;color:#dfe9ea">Apple Pay, Google Pay <span class="cy">or Card</span></div>
</div>''')
def unlocks():
    chat='<svg viewBox="0 0 48 48" width="36" height="36" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M6 10h36v22H20l-9 8v-8H6z"/></svg>'
    star='<svg viewBox="0 0 48 48" width="36" height="36" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linejoin="round"><path d="M24 5l5.6 12 13 1.4-9.8 8.8 2.8 12.8L24 33.5 12.4 40l2.8-12.8L5.4 18.4l13-1.4z"/></svg>'
    def it(ic,t): return f'<div style="display:flex;align-items:center;gap:12px;width:50%;margin-top:14px"><div style="flex:none;width:56px;height:56px;border-radius:14px;background:rgba(0,230,225,.08);border:1.5px solid rgba(0,230,225,.35);display:flex;align-items:center;justify-content:center">{ic}</div><div class="o" style="font-size:23px;line-height:1.1">{t}</div></div>'
    shot('co2-unlocks',252,f'''<div style="padding:12px 24px 8px"><div style="background:#161e21;border:1.5px solid #2c3a3d;border-radius:22px;padding:22px 22px 22px">
<div style="display:flex;align-items:center;gap:10px">{ICON["lock"]}<span class="o" style="font-size:29px;line-height:1.1">Your First Top-Up Also Unlocks</span></div>
<div style="display:flex;flex-wrap:wrap">{it(chat,"Chat")}{it(ICON["swap"],"Trades")}{it(ICON["gift"],"Spark Shop<br>Cards")}{it(star,"Mission &amp;<br>Badge Rewards")}</div>
</div></div>''')
#hero(); unlocks(); button('co2-btn','Finish My Top-Up: +20% Bonus')

def body():
    shot('co2-body',158,'''<div style="padding:22px 32px 10px;font-size:21px;line-height:31px;color:#e8f1f2">You started your first Cardbits top-up on cardbit.com but it didn&rsquo;t go through. Finish it now and your first top-up gets <b class="o" style="color:#00e6e1">+20% bonus Cardbits</b> on any amount, with no cap. Everything lands in your account the moment you pay.</div>''')
def note():
    shot('co2-note',84,'''<div style="padding:4px 32px 10px;font-size:18px;line-height:27px;color:#b4c4c6;text-align:center">Missions, badges and Pok&eacute;dex progress keep counting before you top up. Your first top-up unlocks the rewards you&rsquo;ve already earned.</div>''')
def reply():
    shot('co2-reply',104,'''<div style="padding:8px 32px 10px;font-size:18px;line-height:27px;color:#b4c4c6">Card declined or checkout froze? Just reply to this email and we&rsquo;ll sort it out. If you already finished, thank you, and you can ignore this one.</div>''')
body(); note(); reply()
