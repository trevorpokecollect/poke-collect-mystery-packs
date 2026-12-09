from PIL import Image, ImageFilter, ImageDraw
allb=Image.open('/tmp/prod/b-all.png').convert('RGBA')
W,H=allb.size
# centre the box in the frame
bb=allb.split()[3].point(lambda v:255 if v>30 else 0).getbbox()
dx=W//2-(bb[0]+bb[2])//2
box=Image.new('RGBA',(W,H),(0,0,0,0)); box.alpha_composite(allb,(dx,0))
rim=1490
PH=800
order=[('jp30',-PH-230),('mde',-PH-230),('lor',-PH-300),('dre',-PH-300),('dri',-PH-345)]
xs={'jp30':0,'lor':1,'dri':2,'dre':3,'mde':4}
ims={}
for n,_ in order:
    im=Image.open(f'/tmp/hh/img/pk-{n}.png').convert('RGBA'); ims[n]=im.resize((round(im.width*PH/im.height),PH),Image.LANCZOS)
pw=max(i.width for i in ims.values())
step=pw*0.56
cx0=W/2
packs=Image.new('RGBA',(W,H),(0,0,0,0))
for n,top in order:
    i=xs[n]; ang=[12,6,0,-6,-12][i]
    im=ims[n]
    # thin light rim so each pack separates from the one behind
    rimL=Image.new('RGBA',(im.width+8,im.height+8),(0,0,0,0)); m=im.split()[3]
    e=Image.new('L',rimL.size,0); e.paste(m,(4,4)); e=e.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(1))
    rl=Image.new('RGBA',rimL.size,(220,252,255,0)); rl.putalpha(e.point(lambda v:int(v*.85)))
    rl.alpha_composite(im,(4,4)); im=rl
    im=im.rotate(ang,resample=Image.BICUBIC,expand=True)
    cx=cx0+(i-2)*step
    x=round(cx-im.width/2); y=rim+top-(im.height-PH)//2
    a=im.split()[3]
    # dark contact shadow + cyan glow behind each pack
    for col,op,off,rad in [((0,0,0),.65,(14,22),22),((69,227,236),.55,(0,0),40)]:
        l=Image.new('RGBA',(W,H),col+(0,)); mm=Image.new('L',(W,H),0); mm.paste(a.point(lambda v:int(v*op)),(x+off[0],y+off[1])); l.putalpha(mm.filter(ImageFilter.GaussianBlur(rad)))
        packs=Image.alpha_composite(packs,l)
    packs.alpha_composite(im,(x,y))
# light rising from the opening
L,R=W//2-560,W//2+560
shaft=Image.new('L',(W,H),0); ImageDraw.Draw(shaft).polygon([(L+60,rim-10),(R-60,rim-10),(R+150,rim-PH-300),(L-150,rim-PH-300)],fill=110)
shaft=shaft.filter(ImageFilter.GaussianBlur(80))
sl=Image.new('RGBA',(W,H),(150,245,255,0)); sl.putalpha(shaft)
out=Image.alpha_composite(box,sl); out=Image.alpha_composite(out,packs)
a=out.split()[3]
def glow(rad,op,col=(69,227,236)):
    g=box.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda v:int(v*op)); l=Image.new('RGBA',(W,H),col+(0,)); l.putalpha(g); return l
fin=Image.new('RGBA',(W,H),(0,0,0,0))
for l in (glow(70,.5),glow(22,.55)): fin=Image.alpha_composite(fin,l)
fin=Image.alpha_composite(fin,out)
bb=fin.split()[3].point(lambda v:255 if v>40 else 0).getbbox()
shift=H//2-(bb[1]+bb[3])//2
f2=Image.new('RGBA',(W,H),(0,0,0,0)); f2.alpha_composite(fin,(0,shift))
f2=f2.resize((842,1520),Image.LANCZOS); f2.save('/tmp/prod/product-v2.png')
bg=Image.new('RGBA',f2.size,(6,16,19,255)); Image.alpha_composite(bg,f2).convert('RGB').save('/tmp/prod/product-v2-dark.jpg',quality=92)
print(bb)
