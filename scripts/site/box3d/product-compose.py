from PIL import Image, ImageFilter, ImageDraw, ImageEnhance
allb=Image.open('/tmp/prod/b-all.png').convert('RGBA'); fr=Image.open('/tmp/prod/b-front.png').convert('RGBA')
W,H=allb.size
L,R=180,1300          # inside of the box front, px
rim=1500              # front rim height around the middle
PH=760
order=[('jp30',-PH-230),('mde',-PH-230),('lor',-PH-290),('dre',-PH-290),('dri',-PH-330)]  # drawn back to front
xs={'jp30':0,'lor':1,'dri':2,'dre':3,'mde':4}
packs=Image.new('RGBA',(W,H),(0,0,0,0))
shadow=Image.new('RGBA',(W,H),(0,0,0,0))
def load(n):
    im=Image.open(f'/tmp/hh/img/pk-{n}.png').convert('RGBA')
    w=round(im.width*PH/im.height); return im.resize((w,PH),Image.LANCZOS)
ims={n:load(n) for n,_ in order}
pw=max(i.width for i in ims.values())
step=(R-L-pw)/4
for n,top in order:
    im=ims[n]; i=xs[n]
    ang=[13,6.5,0,-6.5,-13][i]
    cx=L+pw/2+step*i + (i-2)*30
    im=im.rotate(ang,resample=Image.BICUBIC,expand=True)
    x=round(cx-im.width/2); y=rim+top-(im.height-PH)//2
    # soft drop shadow on the pack behind
    sh=Image.new('RGBA',im.size,(0,0,0,0)); sh.putalpha(im.split()[3].point(lambda v:int(v*.55)))
    layer=Image.new('RGBA',(W,H),(0,0,0,0)); layer.alpha_composite(sh,(x-18,y+14))
    layer=layer.filter(ImageFilter.GaussianBlur(14))
    packs=Image.alpha_composite(packs,layer)
    packs.alpha_composite(im,(x,y))
shaft=Image.new('L',(W,H),0); d=ImageDraw.Draw(shaft); d.polygon([(L+40,rim-20),(R-40,rim-20),(R+120,rim-PH-260),(L-120,rim-PH-260)],fill=95)
shaft=shaft.filter(ImageFilter.GaussianBlur(70))
sl=Image.new('RGBA',(W,H),(150,245,255,0)); sl.putalpha(shaft)
out=Image.alpha_composite(allb,sl)
out=Image.alpha_composite(out,packs)
# glow
a=out.split()[3]
def glow(rad,op,col=(69,227,236)):
    g=a.filter(ImageFilter.GaussianBlur(rad)).point(lambda v:int(v*op)); l=Image.new('RGBA',(W,H),col+(0,)); l.putalpha(g); return l
bb=a.getbbox(); cx=(bb[0]+bb[2])//2
blob=Image.new('L',(W,H),0); ImageDraw.Draw(blob).ellipse([cx-560,bb[1]-60,cx+560,bb[1]+900],fill=140); blob=blob.filter(ImageFilter.GaussianBlur(160))
bl=Image.new('RGBA',(W,H),(120,240,255,0)); bl.putalpha(blob)
fin=Image.new('RGBA',(W,H),(0,0,0,0))
for l in (bl,glow(70,.5),glow(22,.55)): fin=Image.alpha_composite(fin,l)
fin=Image.alpha_composite(fin,out)
# recentre vertically in the frame
bb=fin.split()[3].point(lambda v:255 if v>8 else 0).getbbox()
cy=(bb[1]+bb[3])//2; shift=H//2-cy
f2=Image.new('RGBA',(W,H),(0,0,0,0)); f2.alpha_composite(fin,(0,shift))
f2=f2.resize((842,1520),Image.LANCZOS); f2.save('/tmp/prod/product-v2.png')
bg=Image.new('RGBA',f2.size,(6,16,19,255)); Image.alpha_composite(bg,f2).convert('RGB').save('/tmp/prod/product-v2-dark.jpg',quality=92)
