# Dec 4 2026: slices one ChatGPT 2x2 badge sheet into four transparent 256px PNGs (background keyed out).
# usage: slice.py <sheet image> <batch index>
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
shot, bi = sys.argv[1], int(sys.argv[2])
OUT = "/mnt/project-files/missions-expand/chatgpt-icons/"
batch = json.load(open(OUT + "batches.json"))[bi]
im = Image.open(shot).convert("RGB")
W, H = im.size
x0 = (W - H) // 2 if W > H * 1.1 else 0
sheet = im.crop((x0, 0, x0 + min(W, H), H))
sheet.save(OUT + f"sheets/batch-{bi:02d}.png")
t = np.asarray(sheet).astype(float)
edge = np.concatenate([t[:4].reshape(-1, 3), t[-4:].reshape(-1, 3), t[:, :4].reshape(-1, 3), t[:, -4:].reshape(-1, 3)])
bg = np.median(edge, axis=0)
d = np.sqrt(((t - bg) ** 2).sum(-1))
fg = ndimage.binary_opening(d > 30, iterations=2)
fg = ndimage.binary_closing(fg, iterations=6)
fg = ndimage.binary_fill_holes(fg)
lab, n = ndimage.label(fg)
sizes = ndimage.sum(fg, lab, range(1, n + 1))
keep = [i + 1 for i in np.argsort(sizes)[::-1][: len(batch)]]
objs = ndimage.find_objects(lab)
boxes = [(objs[k - 1], k) for k in keep]
S = sheet.size[0]
boxes.sort(key=lambda b: (round(((b[0][0].start + b[0][0].stop) / 2) / (S / 2) - 0.5), (b[0][1].start + b[0][1].stop) / 2))
near = d < 40
blab, _ = ndimage.label(near)
border = set(np.unique(np.concatenate([blab[0], blab[-1], blab[:, 0], blab[:, -1]]))) - {0}
bgmask = np.isin(blab, list(border))
alpha = np.where(bgmask, np.clip((d - 8) / 32, 0, 1), 1.0)
a = alpha[..., None]
rgb = np.where(a > 0.02, (t - bg * (1 - a)) / np.maximum(a, 0.02), 0)
rgba = Image.fromarray(np.dstack([np.clip(rgb, 0, 255), alpha * 255]).astype(np.uint8), "RGBA")
for item, ((ys, xs), k) in zip(batch, boxes):
    cy, cx = (ys.start + ys.stop) / 2, (xs.start + xs.stop) / 2
    side = max(ys.stop - ys.start, xs.stop - xs.start) * 1.06
    # only this badge: zero alpha outside its own (dilated) component
    own = ndimage.binary_dilation(lab == k, iterations=int(side * 0.03) + 2)
    crop_box = (int(cx - side / 2), int(cy - side / 2), int(cx + side / 2), int(cy + side / 2))
    img = rgba.copy()
    A = np.asarray(img.getchannel("A")).copy()
    A[~own] = 0
    img.putalpha(Image.fromarray(A))
    img = img.crop(crop_box).resize((256, 256), Image.LANCZOS)
    img.save(OUT + f"raw/{item['id']}.png")
    print(item["id"], (xs.start, ys.start, xs.stop, ys.stop))
