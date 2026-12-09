from PIL import Image, ImageDraw, ImageFilter, ImageEnhance
import numpy as np
from collections import deque
INSET={'jp30':0.03,'mde':0.035}
for n in ['jp30','dri','lor','dre','mde']:
    im=Image.open(f'/tmp/packs/{n}.png').convert('RGB'); a=np.asarray(im).astype(int)
    nonwhite=(a.min(axis=2)<228)
    rows=np.where(nonwhite.mean(axis=1)>0.55)[0]; cols=np.where(nonwhite.mean(axis=0)>0.55)[0]
    y0,y1,x0,x1=rows[0],rows[-1],cols[0],cols[-1]
    ins=max(3,round((x1-x0)*INSET.get(n,0.012)))
    box=(x0+ins,y0+ins,x1-ins+1,y1-ins+1)
    c=im.crop(box); ca=np.asarray(c).astype(int); h,w=ca.shape[:2]
    alpha=np.full((h,w),255,np.uint8)
    # hang hole: near-white blobs in the top 15% (not touching the side edges) become clear
    wh=(ca.min(axis=2)>205)
    seen=np.zeros((h,w),bool); top=int(h*.15)
    for y in range(top):
        for x in range(w):
            if wh[y,x] and not seen[y,x]:
                q=deque([(y,x)]); seen[y,x]=True; pts=[]
                while q:
                    yy,xx=q.popleft(); pts.append((yy,xx))
                    for dy,dx in ((1,0),(-1,0),(0,1),(0,-1)):
                        ny,nx=yy+dy,xx+dx
                        if 0<=ny<h and 0<=nx<w and not seen[ny,nx] and wh[ny,nx]: seen[ny,nx]=True; q.append((ny,nx))
                ys=[p[0] for p in pts]; xs=[p[1] for p in pts]
                bw,bh=max(xs)-min(xs)+1,max(ys)-min(ys)+1
                if 0.03*w<bw<0.2*w and 0.6<bw/bh<1.6 and len(pts)>0.5*bw*bh and min(xs)>2 and max(xs)<w-3 and abs((max(xs)+min(xs))/2-w/2)<0.1*w:
                    cx,cy=(max(xs)+min(xs))/2,(max(ys)+min(ys))/2-(5 if n=='mde' else 0); r=max(bw,bh)/2+(11 if n=='mde' else 2)
                    yy,xx=np.ogrid[:h,:w]; alpha[(yy-cy)**2+(xx-cx)**2<=r*r]=0
                    print(n,'hole',round(cx),round(cy),round(r))
    c=ImageEnhance.Color(c).enhance(1.15); c=ImageEnhance.Contrast(c).enhance(1.06)
    c=c.filter(ImageFilter.UnsharpMask(radius=1.6,percent=60,threshold=2))
    m=Image.new('L',c.size,0); r=round(c.width*0.02)
    ImageDraw.Draw(m).rounded_rectangle([0,0,c.width-1,c.height-1],radius=r,fill=255)
    m=Image.fromarray(np.minimum(np.asarray(m),alpha)).filter(ImageFilter.GaussianBlur(.7))
    out=c.convert('RGBA'); out.putalpha(m)
    out.save(f'/tmp/hh/img/pk-{n}.png')
