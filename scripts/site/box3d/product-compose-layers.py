# Layered Booster Mystery Box product art (Dec 9 2026): straight packs at rest; box + each pack as its own layer for hover.
from PIL import Image, ImageFilter, ImageDraw, ImageChops
allb0=Image.open('/tmp/prod/b-straight.png').convert('RGBA')
allb=Image.new('RGBA',(allb0.width+800,allb0.height+800),(0,0,0,0)); allb.alpha_composite(allb0,(400,400))
W,H=allb.size
bb=allb.split()[3].point(lambda v:255 if v>30 else 0).getbbox()
dx=W//2-(bb[0]+bb[2])//2
box=Image.new('RGBA',(W,H),(0,0,0,0)); box.alpha_composite(allb,(dx,0))
rim=1650; PH=1000
order=[('jp30',-PH-230),('mde',-PH-230),('lor',-PH-300),('dre',-PH-300),('dri',-PH-345)]
xs={'jp30':0,'lor':1,'dri':2,'dre':3,'mde':4}
ims={}
for n,_ in order:
    im=Image.open(f'/tmp/hh/img/pk-{n}.png').convert('RGBA'); ims[n]=im.resize((round(im.width*PH/im.height),PH),Image.LANCZOS)
pw=max(i.width for i in ims.values()); step=pw*0.5; cx0=W/2
layers={}
for n,top in order:
    i=xs[n]; im=ims[n]
    rimL=Image.new('RGBA',(im.width+8,im.height+8),(0,0,0,0)); m=im.split()[3]
    e=Image.new('L',rimL.size,0); e.paste(m,(4,4)); e=e.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1))
    rl=Image.new('RGBA',rimL.size,(220,252,255,0)); rl.putalpha(e.point(lambda v:int(v*.85))); rl.alpha_composite(im,(4,4)); im=rl
    cx=cx0+(i-2)*step; x=round(cx-im.width/2); y=rim+top+[60,20,0,20,60][i]
    a=im.split()[3]; L=Image.new('RGBA',(W,H),(0,0,0,0))
    for col,op,off,rad in [((0,0,0),.65,(14,22),22),((69,227,236),.55,(0,0),40)]:
        l=Image.new('RGBA',(W,H),col+(0,)); mm=Image.new('L',(W,H),0); mm.paste(a.point(lambda v:int(v*op)),(x+off[0],y+off[1])); l.putalpha(mm.filter(ImageFilter.GaussianBlur(rad))); L=Image.alpha_composite(L,l)
    L.alpha_composite(im,(x,y)); layers[n]=(L,i,(x+im.width/2, y+im.height))
Lx,Rx=W//2-560,W//2+560
shaft=Image.new('L',(W,H),0); ImageDraw.Draw(shaft).polygon([(Lx+60,rim-10),(Rx-60,rim-10),(Rx+150,rim-PH-300),(Lx-150,rim-PH-300)],fill=110)
shaft=shaft.filter(ImageFilter.GaussianBlur(80)); top=rim-PH-200; grad=Image.new('L',(1,H),0)
for yy in range(H): grad.putpixel((0,yy), max(0,min(255,int(255*(yy-top)/(rim-top)))) if yy<rim else 255)
shaft=ImageChops.multiply(shaft,grad.resize((W,H))); sl=Image.new('RGBA',(W,H),(150,245,255,0)); sl.putalpha(shaft)
def glow(rad,op,col=(69,227,236)):
    g=box.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda v:int(v*op)); l=Image.new('RGBA',(W,H),col+(0,)); l.putalpha(g); return l
base=Image.new('RGBA',(W,H),(0,0,0,0))
for l in (glow(70,.5),glow(22,.55)): base=Image.alpha_composite(base,l)
base=Image.alpha_composite(base,box); base=Image.alpha_composite(base,sl)
# draw order: back to front as in the original (order list), packs drawn behind? packs sit above the box opening -> packs over base
full=base.copy()
for n,_ in order: full=Image.alpha_composite(full,layers[n][0])
bb=full.split()[3].point(lambda v:255 if v>200 else 0).getbbox(); pad=80
bb=(max(0,bb[0]-pad),max(0,bb[1]-pad),min(W,bb[2]+pad),min(H,bb[3]+pad))
FW,FH=842,1520
cw,ch=bb[2]-bb[0],bb[3]-bb[1]; k=min(FW*.96/cw, FH*.94/ch); ox=(FW-round(cw*k))//2; oy=(FH-round(ch*k))//2
def frame(img):
    c=img.crop(bb).resize((round(cw*k),round(ch*k)),Image.LANCZOS); f=Image.new('RGBA',(FW,FH),(0,0,0,0)); f.alpha_composite(c,(ox,oy)); return f
import json, os
os.makedirs('/tmp/bx/out',exist_ok=True)
frame(full).save('/tmp/bx/out/product.png')
frame(base).save('/tmp/bx/out/box.png')
meta=[]
for n,_ in order:
    L,i,(px,py)=layers[n]; frame(L).save(f'/tmp/bx/out/pack-{i}.png')
    meta.append({'i':i,'order':[o[0] for o in order].index(n),'pivot':[round(((px-bb[0])*k+ox)/FW*100,2), round(((py-bb[1])*k+oy)/FH*100,2)]})
json.dump(meta,open('/tmp/bx/out/meta.json','w'))
bg=Image.new('RGBA',(FW,FH),(10,20,24,255)); Image.alpha_composite(bg,frame(full)).convert('RGB').resize((421,760)).save('/tmp/bx/out/product-dark.jpg',quality=90)
print(meta)
