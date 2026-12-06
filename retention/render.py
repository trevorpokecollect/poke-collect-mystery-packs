exec(open('/home/claude/gen/ret/base.py').read())
import sys
ONLY=set(sys.argv[1:])
def want(n): return not ONLY or any(n.startswith(o) for o in ONLY)
ICON['clock']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="18"/><path d="M24 13v12l8 5"/></svg>'
ICON['bolt']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M27 4L9 28h14l-3 16 19-25H25z"/></svg>'
ICON['coin']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="18"/><path d="M24 14v20M29 18c-1-2-3-3-5-3-3 0-5 2-5 4 0 6 11 3 11 9 0 2-2 4-6 4-2 0-4-1-5-3"/></svg>'
ICON['cards']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="15" y="8" width="24" height="34" rx="4"/><path d="M11 13l-3 1 7 28 3-1"/></svg>'
ICON['xp']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 34l10-10 7 7 15-15M30 16h10v10"/></svg>'
ICON['spark']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linejoin="round"><path d="M24 4l4 14 14 6-14 6-4 14-4-14-14-6 14-6z"/></svg>'
ICON['ring']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round"><circle cx="24" cy="24" r="17" stroke-dasharray="8 5"/><circle cx="24" cy="20" r="5"/><path d="M15 34c2-5 5-7 9-7s7 2 9 7"/></svg>'
ICON['smile']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="24" r="18"/><path d="M16 28c2 4 5 6 8 6s6-2 8-6M18 19v1M30 19v1"/></svg>'
ICON['up']='<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M24 40V10M12 22l12-12 12 12"/></svg>'
ICON['truck_ap']=ICON['truck'].replace('#00e6e1','#ffb65c')

def pill(t,c='#ffb65c',bg='rgba(255,182,92,.1)'):
    return f'<span style="display:inline-block;padding:7px 16px;border:1.5px solid {c};border-radius:99px;font:800 18px Outfit;letter-spacing:2px;color:{c};background:{bg}">{t}</span>'
def fan(keys=('wildcard','bit','mystery','booster','gold'),w=128,op=1):
    n=len(keys); mid=(n-1)/2; out=''
    for i,k in enumerate(keys):
        d=i-mid; r=d*12; x=d*86; y=abs(d)*12
        z=10-int(abs(d)*2)
        out+=f'<img src="file://{S}/fast/pack-{k}.webp" style="position:absolute;left:50%;top:{y}px;width:{w}px;margin-left:-{w//2}px;transform:translateX({x}px) rotate({r}deg);transform-origin:50% 120%;z-index:{z};opacity:{op};filter:drop-shadow(0 10px 16px rgba(0,0,0,.7))">'
    return out
GLOW='radial-gradient(ellipse at 50% 58%,rgba(0,230,225,.24),rgba(11,17,20,0) 60%),#0b1114'
def para(name,h,html,size=21,lh=31,col='#e8f1f2',pad='20px 32px 10px',align='left'):
    if want(name): shot(name,h,f'<div style="padding:{pad};font-size:{size}px;line-height:{lh}px;color:{col};text-align:{align}">{html}</div>')
def btn(name,label):
    if want(name): button(name,label)
W='<b class="o" style="color:#ffffff">'
C='<b class="o" style="color:#00e6e1">'
A='<b class="o" style="color:#ffb65c">'
def tile(ic,t,d):
    return f'<div style="flex:1;background:#161e21;border:1.5px solid #2c3a3d;border-radius:18px;padding:16px 12px;text-align:center"><div style="width:60px;height:60px;margin:0 auto;border-radius:16px;background:rgba(0,230,225,.08);border:1.5px solid rgba(0,230,225,.35);display:flex;align-items:center;justify-content:center">{ic}</div><div class="o" style="font-size:22px;margin-top:10px;line-height:1.1">{t}</div><div style="font-size:18px;color:#b4c4c6;margin-top:4px;line-height:1.25">{d}</div></div>'
def row(ic,t,d):
    return f'<div style="display:flex;align-items:center;gap:18px;background:#161e21;border:1.5px solid #2c3a3d;border-radius:20px;padding:16px 20px;margin-bottom:12px"><div style="flex:none;width:64px;height:64px;border-radius:16px;background:rgba(0,230,225,.08);border:1.5px solid rgba(0,230,225,.35);display:flex;align-items:center;justify-content:center">{ic}</div><div><div class="o" style="font-size:24px;line-height:1.15">{t}</div><div style="font-size:19px;color:#b4c4c6;margin-top:3px;line-height:1.3">{d}</div></div></div>'

# ---------------- Low balance: repeat buyers ----------------
if want('lb-hero'): shot('lb-hero',470,f'''
<div style="position:relative;width:600px;height:470px;background:{GLOW};overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("RUNNING LOW")}
  <div class="o" style="font-size:48px;line-height:1.05;margin-top:12px">Your Cardbits Are<br>Running <span class="cy">Low</span></div></div>
 <div style="position:absolute;top:196px;left:0;right:0;height:200px">{fan()}</div>
 <div style="position:absolute;bottom:22px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:12px;padding:12px 24px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid #00e6e1;border-radius:18px;box-shadow:0 0 30px rgba(0,230,225,.3)">
   <img src="{EMB}" style="width:46px"><span class="o" style="font-size:28px;color:#fff">Top Up. <span class="cy">Keep Ripping.</span></span></div></div>
</div>''')
para('lb-body',164,f'Your balance just dipped below the price of our cheapest pack. Top up {W}any amount</b> and your Cardbits land the moment your payment goes through, so you can get right back to ripping real cards.')
if want('lb-tiles'): shot('lb-tiles',236,f'''<div style="padding:8px 24px 12px;display:flex;gap:12px">{tile(ICON["coin"],"Any Amount","100 Cardbits = $1")}{tile(ICON["bolt"],"Instant","Lands in seconds")}{tile(ICON["card"],"Easy Pay","Apple Pay, Google Pay or card")}</div>''')
btn('lb-btn','Top Up Cardbits')

# ---------------- Low balance: never topped up ----------------
if want('lf-hero'): shot('lf-hero',480,f'''
<div style="position:relative;width:600px;height:480px;background:{GLOW};overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("OUT OF CARDBITS?")}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">Keep Ripping With<br><span class="cy">Bonus Cardbits</span></div></div>
 <div style="position:absolute;top:208px;left:0;right:0;text-align:center;z-index:20">
  <div style="display:inline-flex;align-items:center;gap:16px;padding:16px 30px 16px 20px;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2.5px solid #00e6e1;border-radius:24px;box-shadow:0 0 44px rgba(0,230,225,.45)">
   <img src="{EMB}" style="width:74px"><div style="text-align:left"><div class="o" style="font-size:100px;line-height:.95;color:#fff">+20%</div>
   <div style="font:800 20px Outfit;letter-spacing:2px;color:#00e6e1;margin-top:4px">BONUS CARDBITS</div></div></div>
  <div style="margin-top:14px;font:800 24px Outfit;color:#ffb65c">On Your First Top-Up. No Cap.</div></div>
 <div style="position:absolute;bottom:20px;left:0;right:0;text-align:center;z-index:20;font:800 21px Outfit;color:#dfe9ea">Apple Pay, Google Pay <span class="cy">or Card</span></div>
</div>''')
para('lf-body',164,f'You&rsquo;ve used the Cardbits in your account. Your first top-up gets {C}20% extra as bonus Cardbits</b> on any amount, with no cap, and the bonus lands the moment your payment goes through.')
btn('lf-btn','Top Up With +20% Bonus')

# ---------------- Ship your hit ----------------
for tier,col,bg in (('legendary','#ffb65c','rgba(255,182,92,.12)'),('epic','#00e6e1','rgba(0,230,225,.1)'),('hit','#00e6e1','rgba(0,230,225,.1)')):
    n=f'sh-hero-{tier}'
    if not want(n): continue
    label={'legendary':'★ LEGENDARY PULL','epic':'★ EPIC PULL','hit':'★ BIG PULL'}[tier]
    shot(n,300,f'''
<div style="position:relative;width:600px;height:300px;background:radial-gradient(ellipse at 50% 100%,{bg.replace('.1)','.3)').replace('.12)','.3)')},rgba(11,17,20,0) 65%),#0b1114;overflow:hidden">
 <div style="position:absolute;top:26px;left:0;right:0;text-align:center">{pill(label,col,bg)}
  <div class="o" style="font-size:50px;line-height:1.05;margin-top:14px">Your Hit Is Ready<br>To <span class="cy">Ship Home</span></div>
  <div style="margin-top:14px;font:800 22px Outfit;color:#dfe9ea">It&rsquo;s a real card, held for you in My Vault</div></div>
</div>''')
if want('sh-steps'): shot('sh-steps',362,f'''<div style="padding:10px 24px 4px">
{row(ICON["vault"],"Pick It in My Vault","Add any other cards too: one box, one fee")}
{row(ICON["truck"],"$6 or 600 Cardbits","Free with 30+ cards or 10,000+ Cardbits in card value")}
{row(ICON["clock"],"Out Within 48 Hours","US only. We email your tracking.")}
</div>''')
btn('sh-btn','Ship My Hit')
para('sh-note',96,f'Not ready yet? It stays safe in {W}My Vault</b> until you are. Pack Pass Pro and Ultimate members get free Ship Together shipments every month.',size=18,lh=27,col='#b4c4c6',pad='6px 32px 10px')

# ---------------- Restock ----------------
NAMES={'mystery':'Mystery Pack','booster':'Booster Pack','gold':'Gold Pack','japanese':'Japanese Pack','wildcard':'Wildcard Pack','chase':'Chase Pack','collector':'Collector Pack','bit':'Bit Pack'}
for k in list(NAMES)+['generic']:
    n=f'rs-hero-{k}'
    if not want(n): continue
    if k=='generic':
        title='A Pack You Opened<br>Just <span class="cy">Restocked</span>'
        art=f'<div style="position:absolute;top:186px;left:0;right:0;height:230px">{fan(("japanese","booster","mystery","gold","wildcard"),132)}</div>'
    else:
        title=f'{NAMES[k]}<br>Is <span class="cy">Back In Stock</span>'
        art=f'<img src="file://{S}/fast/pack-{k}.webp" style="position:absolute;left:50%;top:178px;width:176px;margin-left:-88px;filter:drop-shadow(0 0 38px rgba(0,230,225,.45)) drop-shadow(0 14px 18px rgba(0,0,0,.7))">'
    shot(n,500,f'''
<div style="position:relative;width:600px;height:500px;background:radial-gradient(ellipse at 50% 62%,rgba(0,230,225,.28),rgba(11,17,20,0) 58%),#0b1114;overflow:hidden">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("✦ JUST RESTOCKED")}
  <div class="o" style="font-size:48px;line-height:1.05;margin-top:12px">{title}</div></div>
 {art}
</div>''')
para('rs-body',164,f'You&rsquo;ve opened this pack before, and a {W}fresh batch of real cards</b> was just added to its pool. Every pack is drawn with Verified Shuffle, and every card you pull is yours to keep, ship home or sell back.')
btn('rs-btn','See The Restock')

# ---------------- Pack Pass invite ----------------
def plan(name,price,bits,tag=None,hl=False):
    b='#00e6e1' if hl else '#2c3a3d'
    t=f'<div style="position:absolute;top:-14px;left:50%;transform:translateX(-50%);white-space:nowrap;padding:4px 12px;border-radius:99px;background:#ffb65c;color:#1a1206;font:800 14px Outfit;letter-spacing:1px">{tag}</div>' if tag else ''
    return f'<div style="position:relative;flex:1;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid {b};border-radius:20px;padding:22px 8px 16px;text-align:center;{"box-shadow:0 0 30px rgba(0,230,225,.35);" if hl else ""}">{t}<div class="o" style="font-size:26px">{name}</div><div style="font-size:18px;color:#b4c4c6;margin-top:2px">{price}/month</div><div class="o cy" style="font-size:40px;margin-top:10px;line-height:1">{bits}</div><div style="font-size:17px;color:#dfe9ea;margin-top:4px">Cardbits a month</div></div>'
if want('pp-hero'): shot('pp-hero',470,f'''
<div style="position:relative;width:600px;height:470px;background:{GLOW};overflow:hidden">
 <img src="file://{S}/fast/latch-cheer.webp" style="position:absolute;right:18px;top:64px;width:96px;opacity:.95">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("PACK PASS")}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">More Cardbits<br>Every <span class="cy">Month</span></div>
  <div style="margin-top:10px;font:800 21px Outfit;color:#dfe9ea">Bonus Cardbits on top. Cancel any time.</div></div>
 <div style="position:absolute;top:262px;left:24px;right:24px;display:flex;gap:12px">{plan("Plus","$24.99","2,550")}{plan("Pro","$49.99","5,150","MOST POPULAR",True)}{plan("Ultimate","$199.99","21,000")}</div>
</div>''')
para('pp-body',164,f'You&rsquo;re a regular now, so here&rsquo;s the easy way to keep your balance full. Pack Pass adds your Cardbits {W}automatically every month</b>, with {C}bonus Cardbits</b> on top and perks you can&rsquo;t get any other way.')
if want('pp-perks'): shot('pp-perks',446,f'''<div style="padding:8px 24px 12px;display:flex;flex-wrap:wrap;gap:12px">
<div style="display:flex;gap:12px;width:100%">{tile(ICON["xp"],"+15 to 50% XP","On every paid pack")}{tile(ICON["spark"],"+5 to 15% Sparks","On every paid pack")}{tile(ICON["truck"],"Free Shipping","Pro and Ultimate, monthly")}</div>
<div style="display:flex;gap:12px;width:100%">{tile(ICON["ring"],"Animated Rings","Plus a portrait frame")}{tile(ICON["smile"],"Every Emote","Sleeves and reveal effects on Pro+")}{tile(ICON["up"],"+3% Buybacks","On Ultimate")}</div>
</div>''')
btn('pp-btn','See Pack Pass Plans')

# ---------------- Dec 6 promos: repeat-buyer +10% code, Pass first month +20% ----------------
def codebox(name,top,sub):
    if want(name): shot(name,284,f'''<div style="padding:12px 24px 8px"><div style="background:linear-gradient(180deg,#22190c,#141008);border:2px dashed #ffb65c;border-radius:22px;padding:20px 20px 22px;text-align:center">
 <div class="o" style="font-size:30px;color:#ffb65c;line-height:1.1">{top}</div>
 <div style="margin:14px auto 0;display:inline-block;padding:10px 26px;border-radius:14px;background:#0b1114;border:1.5px solid #ffb65c88"><span style="font:600 16px Outfit;letter-spacing:2px;color:#b4c4c6">CODE</span> <span class="o" style="font-size:36px;letter-spacing:3px;color:#ffffff;margin-left:8px">COMEBACK10</span></div>
 <div style="font-size:19px;color:#dfe9ea;margin-top:14px;line-height:1.3">{sub}</div></div></div>''')
codebox('lb-code','+10% Bonus Cardbits On Your Next Top-Up','Already added when you tap the button below. Up to 1,000 bonus Cardbits, one use.')
btn('lb-btn10','Top Up With +10% Bonus')
para('ab-body',164,f'You started a top-up on cardbit.com but it didn&rsquo;t go through. Your Cardbits are still {W}one tap away</b>, and this time we&rsquo;re adding {A}+10% bonus Cardbits</b> when you finish.')
btn('ab-btn10','Finish With +10% Bonus')
def plan2(name,price,bits,first,tag=None,hl=False):
    b='#00e6e1' if hl else '#2c3a3d'
    t=f'<div style="position:absolute;top:-14px;left:50%;transform:translateX(-50%);white-space:nowrap;padding:4px 12px;border-radius:99px;background:#00e6e1;color:#062022;font:800 14px Outfit;letter-spacing:1px">{tag}</div>' if tag else ''
    return f'<div style="position:relative;flex:1;background:linear-gradient(180deg,#1b2a2d,#121b1e);border:2px solid {b};border-radius:20px;padding:22px 8px 14px;text-align:center;{"box-shadow:0 0 30px rgba(0,230,225,.35);" if hl else ""}">{t}<div class="o" style="font-size:26px">{name}</div><div style="font-size:18px;color:#b4c4c6;margin-top:2px">{price}/month</div><div class="o cy" style="font-size:38px;margin-top:8px;line-height:1">{bits}</div><div style="font-size:16px;color:#dfe9ea;margin-top:3px">Cardbits a month</div><div style="margin-top:10px;padding:6px 4px;border-radius:10px;background:rgba(255,182,92,.12);border:1px solid #ffb65c77;font:800 17px Outfit;color:#ffb65c">+{first} Month 1</div></div>'
if want('pp2-hero'): shot('pp2-hero',520,f'''
<div style="position:relative;width:600px;height:520px;background:{GLOW};overflow:hidden">
 <img src="file://{S}/fast/latch-cheer.webp" style="position:absolute;right:18px;top:64px;width:96px;opacity:.95">
 <div style="position:absolute;top:24px;left:0;right:0;text-align:center">{pill("PACK PASS")}
  <div class="o" style="font-size:46px;line-height:1.05;margin-top:12px">More Cardbits<br>Every <span class="cy">Month</span></div>
  <div style="margin-top:12px">{pill("+20% BONUS CARDBITS ON YOUR FIRST MONTH")}</div></div>
 <div style="position:absolute;top:278px;left:24px;right:24px;display:flex;gap:12px">{plan2("Plus","$24.99","2,550","500")}{plan2("Pro","$49.99","5,150","1,000","MOST POPULAR",True)}{plan2("Ultimate","$199.99","21,000","4,000")}</div>
</div>''')
btn('pp2-btn','Claim +20% On Month 1')
def held(name,big,sub):
    if want(name): shot(name,214,f'''<div style="padding:10px 24px 8px"><div style="display:flex;align-items:center;gap:18px;background:linear-gradient(90deg,rgba(0,230,225,.14),#161e21);border:2px solid #00e6e1;border-radius:22px;padding:20px 22px;box-shadow:0 0 26px rgba(0,230,225,.22)">
 <img src="{EMB}" style="width:70px;flex:none"><div><div style="font:800 15px Outfit;letter-spacing:2px;color:#00e6e1">WAITING IN YOUR ACCOUNT</div><div class="o" style="font-size:30px;line-height:1.1;margin-top:4px">{big}</div><div style="font-size:19px;color:#dfe9ea;margin-top:6px;line-height:1.3">{sub}</div></div></div></div>''')
held('hb-500','Your 500 Cardbits Unlock Too','They move to your balance the moment this top-up goes through, on top of your +20% bonus.')
held('hb-any','Your Held Cardbits Unlock Too','The Cardbits waiting in your account move to your balance the moment this top-up goes through, on top of your +20% bonus.')
para('ab-body0',164,f'You started a top-up on cardbit.com but it didn&rsquo;t go through. Your Cardbits are still {W}one tap away</b>, and they land in your account the moment you pay.')
