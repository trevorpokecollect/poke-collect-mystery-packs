import subprocess, os, sys
from PIL import Image
S='/home/claude/poke-collect-mystery-packs/public/site'
OUT='/home/claude/gen/ret/out'
os.makedirs(OUT,exist_ok=True)
HEAD=f'''<!doctype html><html><head><meta charset="utf-8"><style>
@font-face{{font-family:Outfit;font-weight:800;src:url(file://{S}/assets/cardbit-outfit-800-latin.woff2)}}
@font-face{{font-family:Atk;src:url(file://{S}/fast/atkinson.woff2)}}
*{{box-sizing:border-box;margin:0;padding:0}}
html,body{{background:#0b1114;width:600px;overflow:hidden;font-family:Atk,sans-serif;color:#e8f1f2}}
.o{{font-family:Outfit;font-weight:800}}
.cy{{color:#00e6e1}} .ap{{color:#ffb65c}}
</style></head><body>'''
def shot(name,h,body,jpg=True):
    p=f'{OUT}/{name}.html'; open(p,'w').write(HEAD+body+'</body></html>')
    png=f'{OUT}/{name}.png'
    subprocess.run(['google-chrome','--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--allow-file-access-from-files',
      f'--window-size=600,{h}','--force-device-scale-factor=2','--virtual-time-budget=3000',f'--screenshot={png}',f'file://{p}'],capture_output=True)
    im=Image.open(png).convert('RGB')
    if jpg:
        im.save(f'{OUT}/{name}.jpg',quality=86,optimize=True,progressive=True); os.remove(png)
    print(name,im.size)

ICON={
'user':'<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="24" cy="17" r="8"/><path d="M9 41c2-9 8-13 15-13s13 4 15 13"/></svg>',
'card':'<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="38" height="26" rx="5"/><path d="M5 19h38M12 30h8"/></svg>',
'gift':'<svg viewBox="0 0 48 48" width="44" height="44" fill="none" stroke="#ffb65c" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="19" width="34" height="22" rx="3"/><path d="M4 13h40v6H4zM24 13v28M24 13c-3-7-12-8-12-2 0 3 5 2 12 2zM24 13c3-7 12-8 12-2 0 3-5 2-12 2z"/></svg>',
'vault':'<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><rect x="6" y="8" width="36" height="32" rx="4"/><circle cx="24" cy="24" r="7"/><path d="M24 17v-3M24 34v-3M31 24h3M14 24h3"/></svg>',
'swap':'<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17h28l-7-7M38 31H10l7 7"/></svg>',
'truck':'<svg viewBox="0 0 48 48" width="40" height="40" fill="none" stroke="#00e6e1" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"><path d="M4 12h24v20H4zM28 19h9l7 7v6H28z"/><circle cx="13" cy="35" r="4"/><circle cx="36" cy="35" r="4"/></svg>',
'lock':'<svg viewBox="0 0 48 48" width="30" height="30" fill="none" stroke="#ffb65c" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="21" width="30" height="21" rx="4"/><path d="M15 21v-6a9 9 0 0 1 18 0v6"/></svg>',
}
EMB=f'file://{S}/fast/bits-card-emblem.webp'

def button(name,label):
    shot(name,104,f'''<div style="padding:14px 24px;"><div style="height:74px;border-radius:18px;background:linear-gradient(180deg,#3ff2ee,#00d4cf);box-shadow:0 8px 26px rgba(0,230,225,.3),inset 0 -3px 0 rgba(0,0,0,.18);display:flex;align-items:center;justify-content:center">
<span class="o" style="font-size:27px;color:#062022">{label}</span></div></div>''')

def vault():
    def it(ic,t,d): return f'<div style="display:flex;align-items:center;gap:18px;margin-top:14px"><div style="flex:none;width:64px;height:64px;border-radius:16px;background:rgba(0,230,225,.08);border:1.5px solid rgba(0,230,225,.35);display:flex;align-items:center;justify-content:center">{ic}</div><div><div class="o" style="font-size:26px">{t}</div><div style="font-size:20px;color:#b4c4c6;margin-top:2px">{d}</div></div></div>'
    shot('vault',412,f'''<div style="padding:16px 24px 0"><div style="background:#161e21;border:1.5px solid #2c3a3d;border-radius:22px;padding:22px 22px 24px;position:relative;overflow:hidden">
<img src="file://{S}/fast/latch-full.webp" style="position:absolute;right:10px;bottom:10px;width:150px">
<div style="font:800 18px Outfit;letter-spacing:3px;color:#00e6e1">YOUR VAULT</div><div class="o" style="font-size:32px;margin-top:6px;line-height:1.1">Every pull is a real card</div>
{it(ICON["vault"],"Keep It","Held for you in My Vault")}{it(ICON["swap"],"Sell It Back","Instantly, for Cardbits")}{it(ICON["truck"],"Ship It","To your door, US only")}
</div></div>''')

