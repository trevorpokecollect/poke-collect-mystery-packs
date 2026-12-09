from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
import numpy as np
for n in ['jp30','dri','lor','dre','mde']:
    im=Image.open(f'/tmp/packs/{n}.png').convert('RGB'); a=np.asarray(im).astype(int)
    nonwhite=(a.min(axis=2)<228)
    h,w=nonwhite.shape
    rows=np.where(nonwhite.mean(axis=1)>0.55)[0]; cols=np.where(nonwhite.mean(axis=0)>0.55)[0]
    y0,y1,x0,x1=rows[0],rows[-1],cols[0],cols[-1]
    ins=max(3,round((x1-x0)*0.012))
    box=(x0+ins,y0+ins,x1-ins+1,y1-ins+1)
    c=im.crop(box)
    c=ImageEnhance.Color(c).enhance(1.15); c=ImageEnhance.Contrast(c).enhance(1.06)
    c=c.filter(ImageFilter.UnsharpMask(radius=1.6,percent=60,threshold=2))
    m=Image.new('L',c.size,0); r=round(c.width*0.02)
    ImageDraw.Draw(m).rounded_rectangle([0,0,c.width-1,c.height-1],radius=r,fill=255)
    out=c.convert('RGBA'); out.putalpha(m)
    out.save(f'/tmp/hh/img/pk-{n}.png'); print(n,box,out.size)
