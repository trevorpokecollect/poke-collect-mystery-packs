# Booster Mystery Box product art v4 (Dec 9 2026, Trevor): six packs fanned out of the box, one per rarity (Common..Mythic), each
# with its rarity glow. Cutouts pk-abyss/pk-gen come from TCGplayer shots (Abyss Eye 695111, Generations 187238).
# Inputs: /tmp/prod/b-straight.png (box), /tmp/hh/img/pk-*.png (pack cutouts). Out: /tmp/bx/out/{product,box,pack-0..4}.png + meta.json
from PIL import Image, ImageFilter
import json, os, math
allb0=Image.open('/tmp/prod/b-straight.png').convert('RGBA')
allb=Image.new('RGBA',(allb0.width+1400,allb0.height+1000),(0,0,0,0)); allb.alpha_composite(allb0,(700,700))
W,H=allb.size
bb=allb.split()[3].point(lambda v:255 if v>30 else 0).getbbox()
dx=W//2-(bb[0]+bb[2])//2
box=Image.new('RGBA',(W,H),(0,0,0,0)); box.alpha_composite(allb,(dx,0))
bbb=box.split()[3].point(lambda v:255 if v>30 else 0).getbbox()
rim=bbb[1]+60; PH=980
# slot 0..4 left->right; tier colors = decode reveal palette
fan=[('abyss','#f4f7ff',-34),('dre','#62e987',-21),('mde','#538fff',-7.5),('gen','#ff2bd6',6.5),('lor','#ff9b3c',20),('dri','#b47aff',33)]
draw_order=[0,5,1,4,2,3]
piv=(W/2, rim+640)   # fan pivot, inside the box
R=piv[1]-rim+PH*0.62  # distance pivot -> pack center
def hexrgb(h): return tuple(int(h[i:i+2],16) for i in (1,3,5))
layers={}
for slot,(n,col,ang) in enumerate(fan):
    im=Image.open(f'/tmp/hh/img/pk-{n}.png').convert('RGBA'); im=im.resize((round(im.width*PH/im.height),PH),Image.LANCZOS)
    c=hexrgb(col); pad=120
    tile=Image.new('RGBA',(im.width+pad*2,im.height+pad*2),(0,0,0,0)); m=Image.new('L',tile.size,0); m.paste(im.split()[3],(pad,pad))
    for rad,op in [(55,.75),(18,.9)]:
        g=Image.new('RGBA',tile.size,c+(0,)); g.putalpha(m.filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(rad)).point(lambda v:int(min(255,v*op*1.4)))); tile=Image.alpha_composite(tile,g)
    rimc=Image.new('RGBA',tile.size,tuple(min(255,x+60) for x in c)+(0,)); rimc.putalpha(m.filter(ImageFilter.MaxFilter(7))); tile=Image.alpha_composite(tile,rimc)
    tile.alpha_composite(im,(pad,pad))
    rot=tile.rotate(-ang,resample=Image.BICUBIC,expand=True)
    a=math.radians(ang); cx=piv[0]+R*math.sin(a); cy=piv[1]-R*math.cos(a)+abs(ang)*1.2
    L=Image.new('RGBA',(W,H),(0,0,0,0))
    sh=Image.new('RGBA',(W,H),(0,0,0,0)); s=Image.new('RGBA',rot.size,(0,0,0,0)); s.putalpha(rot.split()[3].point(lambda v:int(v*.45)))
    sh.alpha_composite(s,(round(cx-rot.width/2)+16,round(cy-rot.height/2)+26)); L=Image.alpha_composite(L,sh.filter(ImageFilter.GaussianBlur(20)))
    L.alpha_composite(rot,(round(cx-rot.width/2),round(cy-rot.height/2)))
    layers[slot]=L
def glow(rad,op,col=(69,227,236)):
    g=box.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda v:int(v*op)); l=Image.new('RGBA',(W,H),col+(0,)); l.putalpha(g); return l
base=Image.new('RGBA',(W,H),(0,0,0,0))
for l in (glow(70,.5),glow(22,.55)): base=Image.alpha_composite(base,l)
base=Image.alpha_composite(base,box)
full=base.copy()
for s in draw_order: full=Image.alpha_composite(full,layers[s])
# packs sit behind the box front: re-draw box front face over pack bottoms
full=Image.alpha_composite(full,box.crop((0,rim+40,W,H)).resize((W,H-rim-40)) if False else Image.new('RGBA',(W,H),(0,0,0,0)))
bb=full.split()[3].point(lambda v:255 if v>140 else 0).getbbox(); pad=60
bb=(max(0,bb[0]-pad),max(0,bb[1]-pad),min(W,bb[2]+pad),min(H,bb[3]+pad))
FW,FH=842,1520
cw,ch=bb[2]-bb[0],bb[3]-bb[1]; k=min(FW*.97/cw, FH*.94/ch); ox=(FW-round(cw*k))//2; oy=(FH-round(ch*k))//2
def frame(img):
    c=img.crop(bb).resize((round(cw*k),round(ch*k)),Image.LANCZOS); f=Image.new('RGBA',(FW,FH),(0,0,0,0)); f.alpha_composite(c,(ox,oy)); return f
os.makedirs('/tmp/bx/out',exist_ok=True)
frame(full).save('/tmp/bx/out/product.png'); frame(base).save('/tmp/bx/out/box.png')
for s in range(6): frame(layers[s]).save(f'/tmp/bx/out/pack-{s}.png')
pv=[round(((piv[0]-bb[0])*k+ox)/FW*100,2), round(((piv[1]-bb[1])*k+oy)/FH*100,2)]
json.dump({'pivot':pv,'order':draw_order,'angles':[f[2] for f in fan]},open('/tmp/bx/out/meta.json','w'))
bg=Image.new('RGBA',(FW,FH),(10,20,24,255)); Image.alpha_composite(bg,frame(full)).convert('RGB').resize((421,760)).save('/tmp/bx/out/product-dark.jpg',quality=90)
print(pv)
