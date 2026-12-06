exec(open('/home/claude/gen/co/base.py').read())
def pill(t,c='#ffb65c'):
    return f'<span style="display:inline-block;padding:7px 16px;border:1.5px solid {c};border-radius:99px;font:800 18px Outfit;letter-spacing:2px;color:{c};background:rgba(255,182,92,.1)">{t}</span>'
def fan():
    P=[('wildcard',-18,-150,30),('mystery',0,0,0),('gold',18,150,30)]
    out=''
    for i,(k,r,x,y) in enumerate(P):
        z=10-abs(i-1)
        out+=f'<img src="file://{S}/fast/pack-{k}.webp" style="position:absolute;left:50%;top:{y}px;width:140px;margin-left:-70px;transform:translateX({x}px) rotate({r}deg);transform-origin:50% 120%;z-index:{z};filter:drop-shadow(0 10px 16px rgba(0,0,0,.7))">'
    return out
def hero():
    shot('co1-hero',500,f'''
<div style="position:relative;width:600px;height:500px;background:radial-gradient(ellipse at 50% 60%,rgba(0,230,225,.22),rgba(11,17,20,0) 60%),#0b1114;overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("YOUR TOP-UP IS WAITING")}
  <div class="o" style="font-size:48px;line-height:1.05;margin-top:12px">Your Packs Are<br><span class="cy">One Tap Away</span></div></div>
 <div style="position:absolute;top:200px;left:0;right:0;height:230px">{fan()}</div>
 <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:12px;padding:12px 24px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid #00e6e1;border-radius:18px;box-shadow:0 0 30px rgba(0,230,225,.3)">
   <img src="{EMB}" style="width:40px"><span class="o" style="font-size:28px;color:#fff">Apple Pay, Google Pay <span class="cy">or Card</span></span></div>
 </div>
</div>''')
def help_():
    def it(ic,t,d): return f'<div style="display:flex;align-items:center;gap:18px;margin-top:14px"><div style="flex:none;width:64px;height:64px;border-radius:16px;background:rgba(0,230,225,.08);border:1.5px solid rgba(0,230,225,.35);display:flex;align-items:center;justify-content:center">{ic}</div><div><div class="o" style="font-size:26px">{t}</div><div style="font-size:20px;color:#b4c4c6;margin-top:2px">{d}</div></div></div>'
    shield='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M24 4l16 6v12c0 10-7 18-16 22C15 40 8 32 8 22V10z"/><path d="M17 24l5 5 10-11"/></svg>'
    bolt='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M27 4L9 28h14l-2 16 18-24H25z"/></svg>'
    mail='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="10" width="38" height="28" rx="4"/><path d="M6 12l18 14 18-14"/></svg>'
    shot('co1-help',372,f'''<div style="padding:16px 24px 0"><div style="background:#161e21;border:1.5px solid #2c3a3d;border-radius:22px;padding:22px 22px 24px;position:relative;overflow:hidden">
<img src="file://{S}/fast/latch-full.webp" style="position:absolute;right:10px;bottom:10px;width:140px">
<div style="font:800 18px Outfit;letter-spacing:3px;color:#00e6e1">WHY FINISH NOW</div><div class="o" style="font-size:32px;margin-top:6px;line-height:1.1">Rip Real Cards In Seconds</div>
{it(bolt,"Instant Cardbits","Credited the moment you pay")}{it(shield,"Secure Checkout","Payments handled by Stripe")}{it(mail,"Stuck? We Help","Reply and a real person answers")}
</div></div>''')
hero(); help_(); button('co1-btn','Finish My Top-Up')
