# Madness Box product art (Dec 27 2026, Trevor: one Mondays-only box that shares singles, slabs and booster packs): five
# items fanned out of the open box, one per item in a box, each with its rarity glow, in the Booster Mystery Box's layout.
# Usage: product-compose-mix.py <dir>  (dir/spec.json: {box, glow, fan:[{file, kind, tier color, angle, h}], order})
# Out: <dir>/out/{product,box,pack-0..n}.png + meta.json, all in the storefront's 842x1520 frame.
from PIL import Image, ImageFilter, ImageDraw
import json, math, os, sys
D = sys.argv[1]; spec = json.load(open(f'{D}/spec.json')); out = f'{D}/out'; os.makedirs(out, exist_ok=True)
hexrgb = lambda h: tuple(int(h[i:i + 2], 16) for i in (1, 3, 5))

def cut(f, kind):
    im = Image.open(f'{D}/{f}').convert('RGBA')
    if kind == 'slab': return im.crop(im.getbbox())                      # already cut out by the slab pipeline
    if kind == 'pack':                                                    # trim to the wrapper's own straight edges
        g = im.convert('RGB').convert('L').point(lambda v: 255 if v < 236 else 0)
        w, h = im.size; col = g.resize((w, 1), Image.BOX).load(); row = g.resize((1, h), Image.BOX).load()
        x0 = next(x for x in range(w) if col[x, 0] > 140); x1 = next(x for x in range(w - 1, 0, -1) if col[x, 0] > 140)
        y0 = next(y for y in range(h) if row[0, y] > 127); y1 = next(y for y in range(h - 1, 0, -1) if row[0, y] > 127)
        ix, iy = round((x1 - x0) * .014), round((y1 - y0) * .007); im = im.crop((x0 + ix, y0 + iy, x1 - ix, y1 - iy)); r = .02
    else: r = .048                                                        # a card's rounded corners
    if kind == 'pack':                                                    # the hang hole near the top center is see-through
        a = im.convert('RGB').convert('L').point(lambda v: 255 if v > 232 else 0); w, h = im.size
        for y in range(int(h * .02), int(h * .12), 4):
            for x in range(int(w * .42), int(w * .58), 4):
                if a.getpixel((x, y)) == 255:
                    b = a.copy(); ImageDraw.floodfill(b, (x, y), 128); m = b.point(lambda v: 255 if v == 128 else 0); bb = m.getbbox()
                    bw, bh = bb[2] - bb[0], bb[3] - bb[1]
                    if .03 * w < bw < .2 * w and .6 < bw / bh < 1.6:
                        al = im.split()[3]; cx, cy, rr = (bb[0] + bb[2]) / 2, (bb[1] + bb[3]) / 2, max(bw, bh) / 2 + 2
                        ImageDraw.Draw(al).ellipse([cx - rr, cy - rr, cx + rr, cy + rr], fill=0); im.putalpha(al)
                    a = b.point(lambda v: 0 if v == 128 else v)
    m = Image.new('L', (im.width * 4, im.height * 4), 0)
    ImageDraw.Draw(m).rounded_rectangle([0, 0, m.width - 1, m.height - 1], radius=round(m.width * r), fill=255)
    m = m.resize(im.size, Image.LANCZOS); a = im.split()[3]; im.putalpha(Image.composite(a, Image.new('L', im.size, 0), m))
    return im

box0 = Image.open(f"{D}/{spec['box']}").convert('RGBA')
al = Image.new('RGBA', (box0.width + 1600, box0.height + 2100), (0, 0, 0, 0)); al.alpha_composite(box0, (800, 1900))
W, H = al.size; bb = al.split()[3].point(lambda v: 255 if v > 30 else 0).getbbox()
box = Image.new('RGBA', (W, H), (0, 0, 0, 0)); box.alpha_composite(al, (W // 2 - (bb[0] + bb[2]) // 2, 0))
bbb = box.split()[3].point(lambda v: 255 if v > 30 else 0).getbbox()
bw = bbb[2] - bbb[0]; rim = bbb[1] + round(bw * .055); PH = round(bw * spec.get('packH', .89))
piv = (W / 2, rim + round(bw * .58)); R = piv[1] - rim + PH * .62      # the fan turns around a point inside the box
layers = []
for it in spec['fan']:
    h = round(PH * it.get('h', 1)); im = cut(it['file'], it['kind']); im = im.resize((round(im.width * h / im.height), h), Image.LANCZOS)
    c = hexrgb(it['color']); pad = 120
    tile = Image.new('RGBA', (im.width + pad * 2, im.height + pad * 2), (0, 0, 0, 0)); m = Image.new('L', tile.size, 0); m.paste(im.split()[3], (pad, pad))
    solid = m.filter(ImageFilter.MaxFilter(9))
    for rad, op in [(55, .75), (18, .9)]:
        g = Image.new('RGBA', tile.size, c + (0,)); g.putalpha(solid.filter(ImageFilter.GaussianBlur(rad)).point(lambda v: int(min(255, v * op * 1.4)))); tile = Image.alpha_composite(tile, g)
    e = Image.new('RGBA', tile.size, tuple(min(255, x + 60) for x in c) + (0,)); e.putalpha(m.filter(ImageFilter.MaxFilter(7))); tile = Image.alpha_composite(tile, e)
    tile.alpha_composite(im, (pad, pad))
    rot = tile.rotate(-it['angle'], resample=Image.BICUBIC, expand=True)
    a = math.radians(it['angle']); cx = piv[0] + R * math.sin(a); cy = piv[1] - R * math.cos(a) + abs(it['angle']) * 1.2 - it.get('lift', 0) * PH
    L = Image.new('RGBA', (W, H), (0, 0, 0, 0)); s = Image.new('RGBA', rot.size, (0, 0, 0, 0)); s.putalpha(rot.split()[3].point(lambda v: int(v * .45)))
    L.alpha_composite(s, (round(cx - rot.width / 2) + 16, round(cy - rot.height / 2) + 26)); L = L.filter(ImageFilter.GaussianBlur(20))
    L.alpha_composite(rot, (round(cx - rot.width / 2), round(cy - rot.height / 2))); layers.append(L)

def glow(rad, op):
    g = box.split()[3].filter(ImageFilter.GaussianBlur(rad)).point(lambda v: int(v * op)); l = Image.new('RGBA', (W, H), hexrgb(spec['glow']) + (0,)); l.putalpha(g); return l
base = Image.new('RGBA', (W, H), (0, 0, 0, 0))
for l in (glow(70, .5), glow(22, .55)): base = Image.alpha_composite(base, l)
base = Image.alpha_composite(base, box); full = base.copy()
for i in spec['order']: full = Image.alpha_composite(full, layers[i])
bb = full.split()[3].point(lambda v: 255 if v > 140 else 0).getbbox(); pad = 60
bb = (max(0, bb[0] - pad), max(0, bb[1] - pad), min(W, bb[2] + pad), min(H, bb[3] + pad))
FW, FH = 842, 1520; cw, ch = bb[2] - bb[0], bb[3] - bb[1]; k = min(FW * .97 / cw, FH * .94 / ch); ox = (FW - round(cw * k)) // 2; oy = (FH - round(ch * k)) // 2
def frame(img):
    c = img.crop(bb).resize((round(cw * k), round(ch * k)), Image.LANCZOS); f = Image.new('RGBA', (FW, FH), (0, 0, 0, 0)); f.alpha_composite(c, (ox, oy)); return f
frame(full).save(f'{out}/product.png'); frame(base).save(f'{out}/box.png')
for i, l in enumerate(layers): frame(l).save(f'{out}/pack-{i}.png')
pv = [round(((piv[0] - bb[0]) * k + ox) / FW * 100, 2), round(((piv[1] - bb[1]) * k + oy) / FH * 100, 2)]
json.dump({'pivot': pv, 'order': spec['order'], 'angles': [f['angle'] for f in spec['fan']]}, open(f'{out}/meta.json', 'w')); print(pv)
