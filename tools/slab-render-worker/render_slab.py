"""Cardbit slab turntable renderer.

Builds Cardbit's own graded-slab scene from code (no imported models), maps the slab's
front and back photos onto it, and renders a seamless looping turntable video plus a
poster still.

Run with Blender's Python (the `bpy` wheel or `blender -b -P render_slab.py -- ...`):

    python render_slab.py --front front.jpg --back back.jpg --out out_dir \
        [--size 1080] [--seconds 10] [--fps 30] [--samples 128] [--grader PSA|CGC|BGS|SGC|TAG] [--device auto|optix|cuda|cpu]

The slab floats free on a transparent background (no floor, pedestal or backdrop). Outputs in out_dir:
turntable.webm (VP9 with alpha), turntable.mp4 (H.264 over #050b0d, for Safari / iPhone), both looping seamlessly;
poster.png / poster_back.png (RGBA, front and back views) and poster.jpg / poster_back.jpg (flattened on #050b0d).
Needs ffmpeg with libvpx-vp9 (FFMPEG env var, PATH, or the winget Gyan build).
"""

import argparse
import math
import json
import os
import sys

import bpy
import numpy as np

# ---- Cardbit look (near-black teal, Latch cyan, cobalt depth) -----------------------------
BG_DEEP = (0.004, 0.012, 0.014)  # near-black teal (linear)
CYAN = (0.05, 0.75, 0.95)  # Latch cyan (linear-ish)
COBALT = (0.05, 0.08, 0.85)  # #4057F5 in linear
BACKDROP = (0.010, 0.040, 0.046)  # the deep teal behind the slab (linear)


def parse_args():
    argv = sys.argv
    argv = argv[argv.index("--") + 1 :] if "--" in argv else argv[1:]
    p = argparse.ArgumentParser()
    p.add_argument("--front", required=True)
    p.add_argument("--back", required=True)
    p.add_argument("--out", required=True)
    p.add_argument("--size", type=int, default=1080)
    p.add_argument("--seconds", type=float, default=10.0)
    p.add_argument("--fps", type=int, default=30)
    p.add_argument("--samples", type=int, default=128)
    p.add_argument("--device", default="auto")
    p.add_argument("--grader", default="PSA", help="PSA, CGC, BGS, SGC, TAG or OTHER: picks the holder size")
    p.add_argument("--still-only", action="store_true", help="render poster only (for quick checks)")
    p.add_argument("--frames", type=str, default="", help="comma list of frame numbers to render as PNGs (debug)")
    p.add_argument("--card-back", default="", choices=["", "en", "ja-modern", "ja-old"],
                   help="no back photo: build the slab back from the front seen from behind (label mirrored) with this "
                   "standard Pokemon card back (backs/<kind>.*) in place of the card. --back is ignored.")
    p.add_argument("--light", default="studio", choices=sorted(LOOKS), help="lighting look (studio = live look)")
    p.add_argument("--card-front-scan", default="", help="sharp scan of the card's front alone (TAG's card image): "
                   "replaces the card in the front photo, so a soft slab photo still renders a crisp card")
    p.add_argument("--card-back-scan", default="", help="same for the card's back (used on the back photo)")
    p.add_argument("--synthetic", action="store_true", help="front/back are tag_synth.py scans (known boxes, no trim)")
    p.add_argument("--zoom", type=float, default=1.0, help="camera closer by this factor (1.0 = live framing)")
    p.add_argument("--keep-frames", action="store_true", help="keep the RGBA PNG frames (out/frames)")
    p.add_argument("--no-video", action="store_true", help="render the frames only, no WebM/MP4")
    return p.parse_args(argv)


# ---- image prep ------------------------------------------------------------------------------
# where the card sits in the holder face (fractions), measured on clean photos: used to find a slab that blends into
# a white background (Tangela TAG 9 P8754173: white insert on white, Dec 9 2026)
CARD_IN_HOLDER = {"TAG": (0.097, 0.253, 0.898, 0.915)}
GRADER = {"name": "PSA"}
PALE = set()  # photos whose slab was placed from the card: their boxes are the measured ones


def _slab_from_card(px, bg, holder_ratio, rim=True):
    """On a pale background the clear holder's edge barely shows, so find the card (the one colourful, contrasty
    block) and place the holder round it from the grader's measured card position."""
    frac = CARD_IN_HOLDER.get(GRADER["name"])
    if not frac or float(bg.min()) < 0.8:
        return None
    h, w = px.shape[:2]
    mx, mn = px.max(axis=2), px.min(axis=2)
    # the card (colourful art plus its grey or silver rim) stands out from the white bed; the holder's edge does not
    colourful = ((mx - mn) > 0.12) | (np.abs(px - bg).max(axis=2) > 0.14)
    rows = np.where(colourful.mean(axis=1) > 0.2)[0]
    cols = np.where(colourful.mean(axis=0) > 0.2)[0]
    if len(rows) < 0.2 * h or len(cols) < 0.1 * w:
        return None
    # the longest run of rows is the card (labels and stand feet are short runs)
    def longest(idx):
        best, start = (0, 0), idx[0]
        for a, b in zip(idx, list(idx[1:]) + [None]):
            if b is None or b != a + 1:
                if a - start > best[1] - best[0]:
                    best = (start, a + 1)
                start = b
        return best
    cy0, cy1 = longest(rows)
    band = colourful[cy0:cy1]
    ccols = np.where(band.mean(axis=0) > 0.6)[0]
    if not len(ccols):
        return None
    cx0, cx1 = longest(ccols)
    # step out over the card's pale grey rim, which is close to the bed colour
    prof = np.abs(px[cy0:cy1] - bg).max(axis=2).mean(axis=0)
    while rim and cx0 > 0 and prof[cx0 - 1] > 0.05:
        cx0 -= 1
    while rim and cx1 < w and prof[cx1] > 0.05:
        cx1 += 1
    vprof = np.abs(px[:, cx0:cx1] - bg).max(axis=2).mean(axis=1)
    while rim and cy0 > 0 and vprof[cy0 - 1] > 0.05:
        cy0 -= 1
    while rim and cy1 < h and vprof[cy1] > 0.05:
        cy1 += 1
    sw = (cx1 - cx0) / (frac[2] - frac[0])
    sh = sw * holder_ratio
    x0, y0 = cx0 - frac[0] * sw, cy0 - frac[1] * sh
    x1, y1 = x0 + sw, y0 + sh
    if x0 < -0.02 * w or y0 < -0.02 * h or x1 > 1.02 * w or y1 > 1.02 * h:
        return None
    return max(0, int(round(x0))), max(0, int(round(y0))), min(w, int(round(x1))), min(h, int(round(y1)))


def load_trimmed(path, name, holder_ratio=134.75 / 80.0):
    """Load a photo and trim a flat background border (scans often have a white or grey margin). The crop is
    top-down, as photo_material and _sub_photo expect."""
    img = bpy.data.images.load(os.path.abspath(path))
    img.name = name
    w, h = img.size
    if SYNTHETIC["on"]:
        return img, (0.0, 0.0, 1.0, 1.0), w / h
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]  # top-down
    corners = np.concatenate([px[:4, :4].reshape(-1, 3), px[:4, -4:].reshape(-1, 3), px[-4:, :4].reshape(-1, 3), px[-4:, -4:].reshape(-1, 3)])
    bg = np.median(corners, axis=0)
    diff = np.abs(px - bg).max(axis=2) > 0.06
    rows = np.where(diff.mean(axis=1) > 0.02)[0]
    cols = np.where(diff.mean(axis=0) > 0.02)[0]
    if len(rows) == 0 or len(cols) == 0:
        return img, (0.0, 0.0, 1.0, 1.0), w / h
    y0, y1, x0, x1 = rows[0], rows[-1] + 1, cols[0], cols[-1] + 1
    found = _slab_from_card(px, bg, holder_ratio, rim=name != "back")  # card backs have a strong blue rim
    if found:
        # a pale background: trust the card's position over the faint holder edge
        fx0, fy0, fx1, fy1 = found
        PALE.add(name)
        if name == "front":
            # Trevor Dec 9 2026 (Tangela P8754173): these never come out right; reject instead of guessing
            QUALITY["issues"].append("Slab photo is on a white background, so the slab can't be cut out cleanly")
        print(f"[cardbit-slab] {name}: pale background, slab placed from the card ({fx0}, {fy0}, {fx1}, {fy1})", flush=True)
        return img, (fx0 / w, fy0 / h, fx1 / w, fy1 / h), (fx1 - fx0) / (fy1 - fy0)
    # Product photos (a slab standing on an acrylic stand over a glossy floor) trim to slab + stand + reflection.
    # Read the slab's width from the top quarter, which is only slab, and take its height from the holder's shape;
    # if that ends clearly above the trimmed bottom, the rest is stand and reflection, so cut it off.
    band = diff[y0:y0 + max(1, int(0.25 * (y1 - y0)))]
    bc = np.where(band.mean(axis=0) > 0.3)[0]
    if len(bc):
        sx0, sx1 = bc[0], bc[-1] + 1
        sy1 = y0 + int(round((sx1 - sx0) * holder_ratio))
        if (sx1 - sx0) > 0.3 * (x1 - x0) and sy1 < y1 - 0.06 * (y1 - y0):
            print(f"[cardbit-slab] {name}: product photo on a stand, slab box ({sx0}, {y0}, {sx1}, {sy1}) of trim ({x0}, {y0}, {x1}, {y1})", flush=True)
            x0, x1, y1 = sx0, sx1, sy1
    # only trim if it removes a real margin, never into the slab
    if (y1 - y0) * (x1 - x0) < 0.97 * w * h:
        crop = (x0 / w, y0 / h, x1 / w, y1 / h)  # top-down fractions
        aspect = (x1 - x0) / (y1 - y0)
        return img, crop, aspect
    return img, (0.0, 0.0, 1.0, 1.0), w / h


# ---- scene helpers ---------------------------------------------------------------------------
def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    return m, m.node_tree.nodes, m.node_tree.links


def principled(nodes):
    return nodes.get("Principled BSDF") or nodes.new("ShaderNodeBsdfPrincipled")


def photo_material(name, img, crop, flip_x):
    """Slab photo: mostly true-colour (emission) so the scan reads exactly, with a little diffuse
    so studio light still shapes it."""
    m, n, l = mat(name)
    out = n.get("Material Output")
    bsdf = principled(n)
    bsdf.inputs["Roughness"].default_value = 0.5
    bsdf.inputs["Specular IOR Level"].default_value = 0.2
    tex = n.new("ShaderNodeTexImage")
    tex.image = img
    tex.interpolation = "Linear"  # Blender's Cubic is a smoothing B-spline: it softens label text
    tex.extension = "CLIP"
    uv = n.new("ShaderNodeTexCoord")
    mapping = n.new("ShaderNodeMapping")
    x0, y0, x1, y1 = crop
    # Blender images are bottom-up; crop given top-down
    sx, sy = (x1 - x0), (y1 - y0)
    if flip_x:
        mapping.inputs["Location"].default_value = (x1, 1 - y1, 0)
        mapping.inputs["Scale"].default_value = (-sx, sy, 1)
    else:
        mapping.inputs["Location"].default_value = (x0, 1 - y1, 0)
        mapping.inputs["Scale"].default_value = (sx, sy, 1)
    l.new(uv.outputs["UV"], mapping.inputs["Vector"])
    l.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    dim = n.new("ShaderNodeMix"); dim.data_type = "RGBA"; dim.blend_type = "MULTIPLY"
    look = LOOKS[LIGHT]
    dv = look.get("diffuse", 0.32)
    dim.inputs["Factor"].default_value = 1.0; dim.inputs["B"].default_value = (dv, dv, dv, 1)
    col = tex.outputs["Color"]
    if look.get("sat", 1.0) != 1.0:
        hs = n.new("ShaderNodeHueSaturation"); hs.inputs["Saturation"].default_value = look["sat"]
        l.new(tex.outputs["Color"], hs.inputs["Color"]); col = hs.outputs["Color"]
    l.new(col, dim.inputs["A"])
    l.new(dim.outputs["Result"], bsdf.inputs["Base Color"])
    l.new(col, bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = look.get("emit", 0.78)
    # clear holders: only the label and card are opaque. Each photo is seen only from its own side, so the back
    # label's printing never shows through (doubled) when looking at the front, and vice versa.
    geo = n.new("ShaderNodeNewGeometry")
    front_only = n.new("ShaderNodeMath"); front_only.operation = "SUBTRACT"; front_only.inputs[0].default_value = 1.0
    l.new(geo.outputs["Backfacing"], front_only.inputs[1])
    alpha = n.new("ShaderNodeMath"); alpha.operation = "MULTIPLY"
    l.new(tex.outputs["Alpha"], alpha.inputs[0]); l.new(front_only.outputs[0], alpha.inputs[1])
    l.new(alpha.outputs[0], bsdf.inputs["Alpha"])
    l.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return m


# Lighting looks (--light). "studio" is the live look. The soft ones swap the small hard area lights for big round
# soft ones and light the acrylic mostly with a dim teal/blue world gradient (hidden from the camera by
# film_transparent), so reflections are smooth gradients instead of hard rectangles and streaks.
#   acrylic roughness / specular IOR level, world strength, film_transparent_roughness
LIGHT = "studio"
LOOKS = {
    "studio": dict(rough=0.02, spec=0.5, world=None, ft_rough=0.1),
    "soft": dict(rough=0.02, spec=0.5, world=1.0, ft_rough=0.3),
    "softer": dict(rough=0.06, spec=0.5, world=1.0, ft_rough=0.3),
    "matte": dict(rough=0.14, spec=0.22, world=0.8, ft_rough=0.3),
    # clear: matte's calm lights, but crisp clear acrylic with one broad dim reflection-only panel drifting over the
    # face, so the card reads as sitting inside the plastic instead of printed on top of it (Trevor, Dec 9)
    "clear": dict(rough=0.03, spec=0.5, world=1.0, ft_rough=0.3, well=True),
    # bright (Trevor, Dec 9: "The slabs look pretty dull across the board"): clear, but the card shows at its true
    # colour (emission 0.95 instead of 0.78, less of the dim diffuse), a touch more colour, and the holder's tint is
    # nearly colourless so it stops greying the card
    "bright": dict(rough=0.03, spec=0.5, world=1.0, ft_rough=0.3, well=True, emit=0.95, diffuse=0.22, sat=1.08,
                   tint=(0.95, 0.97, 0.98), well_depth=0.5),
    # vivid (Trevor, Dec 9 round 2: bright was only a small step): the card glows a little past its photo, richer colour,
    # brighter surroundings so the acrylic edges read light instead of grey
    "vivid": dict(rough=0.03, spec=0.5, world=1.25, ft_rough=0.3, well=True, emit=1.12, diffuse=0.14, sat=1.14,
                  tint=(0.97, 0.98, 0.99), well_depth=0.45),
}
CARD_SCANS = {"front-cut": "", "back-cut": ""}
# --synthetic: front/back are tag_synth.py's flat scans (holder ratio, no margin, label + card at known boxes)
SYNTHETIC = {"on": False, "label": (0.07, 0.035, 0.93, 0.235), "card": (0.097, 0.253, 0.898, 0.915)}

# Render check (Trevor, Dec 9 2026: "We need to do a check before slabs go live to make sure the render turns out well";
# he chose an automatic check): measured on the photos while building, written to out/quality.json, sent with the
# finished render. A slab with issues waits for staff (Approve / Redo in Card Broker) instead of entering packs.
QUALITY = {"issues": [], "metrics": {}}
MIN_SHARP = float(os.environ.get("SLAB_CHECK_MIN_SHARP", "0.10"))  # Dec 9 calibration: blurry Stufful 0.069; fine N's Zorua 0.120 / Ivysaur 0.135 (0.15 wrongly rejected them), sharp slabs 0.24-0.36


def card_sharpness(rgb, cbox):
    """How sharp the card in the photo is: the spread of a Laplacian over the card at a fixed 480 px width, relative
    to the card's own contrast (so dark and bright cards compare). Blurry photos score low. rgb is top-down float."""
    sh, sw = rgb.shape[:2]
    y0, y1 = int(cbox[1] * sh), int(cbox[3] * sh)
    x0, x1 = int(cbox[0] * sw), int(cbox[2] * sw)
    # inner 80% of the card: skip its edges (always sharp against the holder)
    dy, dx = (y1 - y0) // 10, (x1 - x0) // 10
    g = rgb[y0 + dy:y1 - dy, x0 + dx:x1 - dx, :3].mean(axis=2)
    if g.shape[0] < 40 or g.shape[1] < 40:
        return None
    k = max(1, g.shape[1] // 480)
    if k > 1:
        h2, w2 = g.shape[0] // k * k, g.shape[1] // k * k
        g = g[:h2, :w2].reshape(h2 // k, k, w2 // k, k).mean(axis=(1, 3))
    lap = (-4 * g[1:-1, 1:-1] + g[:-2, 1:-1] + g[2:, 1:-1] + g[1:-1, :-2] + g[1:-1, 2:])
    contrast = float(g.std()) or 1.0
    return round(float(lap.std()) / contrast, 4)


CARD_BACK_SHARE = float(os.environ.get("SLAB_CHECK_CARD_BACK", "0.22"))
CARD_BACK_ROWS = float(os.environ.get("SLAB_CHECK_CARD_BACK_ROWS", "0.70"))


def card_back_share(rgb, cbox):
    """Pokemon card-back test: (mean share of deep-blue pixels in the card's inner area, share of its rows that are at
    least 15% blue). A card back is blue all over, so nearly every row has blue; blue-heavy card fronts (Cleffa's
    night sky, Dec 9) have blue in patches only. Calibrated on Dec 9 renders: Charizard 187/184 back 0.31 / 0.87,
    Cleffa 0.12 / 0.30, other fronts <= 0.10 / 0.40. rgb is top-down float (sRGB values as Blender stores 8-bit photos)."""
    sh, sw = rgb.shape[:2]
    y0, y1 = int(cbox[1] * sh), int(cbox[3] * sh)
    x0, x1 = int(cbox[0] * sw), int(cbox[2] * sw)
    dy, dx = (y1 - y0) // 10, (x1 - x0) // 10
    c = rgb[y0 + dy:y1 - dy, x0 + dx:x1 - dx, :3]
    if c.shape[0] < 20 or c.shape[1] < 20:
        return None
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    blue = (b > 0.43) & (b > r + 0.18) & (b > g + 0.08) & (g > r + 0.04)  # card-back blue leans cyan; violet night skies lean red
    per_row = blue.mean(axis=1)
    return round(float(blue.mean()), 4), round(float((per_row >= 0.15).mean()), 4)


CARD_BACK_LOGO = float(os.environ.get("SLAB_CHECK_CARD_BACK_LOGO", "0.04"))


def card_back_logo(rgb, cbox):
    """Share of yellow logo pixels in the top and bottom bands of the card's inner area (the smaller of the two).
    Every modern Pokemon card back (English and Japanese) prints the yellow "Pokemon" logo at both ends; a blue card
    front (Dark Gyarados, Blastoise ex SIR, Gyarados GX, Dec 14 2026) has none there, so blue alone wrongly called those
    fronts card backs. Measured Dec 14: backs 0.25-0.27 (TAG product shots 0.05-0.11), fronts 0.00-0.01."""
    sh, sw = rgb.shape[:2]
    y0, y1 = int(cbox[1] * sh), int(cbox[3] * sh)
    x0, x1 = int(cbox[0] * sw), int(cbox[2] * sw)
    dy, dx = (y1 - y0) // 10, (x1 - x0) // 10
    c = rgb[y0 + dy:y1 - dy, x0 + dx:x1 - dx, :3]
    if c.shape[0] < 20 or c.shape[1] < 20:
        return None
    r, g, b = c[..., 0], c[..., 1], c[..., 2]
    yel = (r > 0.55) & (g > 0.42) & (r > b + 0.28) & (g > b + 0.18) & (r - g < 0.3)
    n = c.shape[0]
    top, bot = yel[:int(n * 0.3)], yel[int(n * 0.7):]
    return round(float(min(top.mean(), bot.mean())), 4)


def is_card_back(rgb, cbox):
    """(verdict, blue, logo): a Pokemon card back is blue all over AND has the yellow logo at both ends."""
    blue = card_back_share(rgb, cbox)
    logo = card_back_logo(rgb, cbox)
    back = blue is not None and logo is not None and blue[0] > CARD_BACK_SHARE and blue[1] >= CARD_BACK_ROWS and logo >= CARD_BACK_LOGO
    return back, blue, logo


# Where the card sits inside a trimmed slab photo, roughly (label on top), for the swapped-photos test below.
ROUGH_CARD = (0.10, 0.27, 0.90, 0.95)


def photo_card_rgb(img, crop):
    """Top-down RGB of the trimmed slab photo, about 300 px wide (enough for colour shares)."""
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1, :, :3]
    x0, y0, x1, y1 = crop
    sub = px[int(y0 * h):max(int(y0 * h) + 1, int(round(y1 * h))), int(x0 * w):max(int(x0 * w) + 1, int(round(x1 * w)))]
    k = max(1, sub.shape[1] // 300)
    return sub[::k, ::k]


def photos_swapped(front, back):
    """True when the front photo shows the card's back and the back photo shows a card front: staff uploaded the two
    photos the wrong way round (Charizard 187/184 CGC 10, Dec 9-14 2026). The render then just uses them swapped."""
    f_back, f_blue, f_logo = is_card_back(photo_card_rgb(front[0], front[1]), ROUGH_CARD)
    b_back, b_blue, b_logo = is_card_back(photo_card_rgb(back[0], back[1]), ROUGH_CARD)
    QUALITY["metrics"]["swapTest"] = {"front": [f_blue, f_logo], "back": [b_blue, b_logo]}
    return f_back and not b_back


def check_side(name, how, rgb, cbox, label_ink=None):
    side = "front" if name.startswith("front") else "back"
    m = QUALITY["metrics"]
    m[side + "Boxes"] = how
    # The box finder is tuned on TAG labels; CGC/BGS fall back to their template boxes and render fine (Dec 9: four
    # good CGC slabs were wrongly rejected), so a missed box only counts for TAG.
    if how == "template" and side == "front" and GRADER["name"] == "TAG":
        QUALITY["issues"].append("Couldn't find the card and label in the front photo")
    is_back, back, logo = is_card_back(rgb, cbox)
    m[side + "CardBack"] = back
    m[side + "CardBackLogo"] = logo
    if side == "front" and is_back:
        QUALITY["issues"].append("Front photo shows the back of the card")
    sharp = card_sharpness(rgb, cbox)
    m[side + "Sharpness"] = sharp
    scanned = bool(CARD_SCANS.get(name))
    m[side + "CardScan"] = scanned
    if side == "front" and not scanned and MIN_SHARP and sharp is not None and sharp < MIN_SHARP:
        QUALITY["issues"].append(f"Front photo looks blurry (sharpness {sharp} under {MIN_SHARP})")
    if label_ink is not None:
        m[side + "LabelInk"] = label_ink
        if side == "front" and label_ink < 0.02:
            QUALITY["issues"].append("Label printing barely shows")


def write_quality(out):
    QUALITY["ok"] = not QUALITY["issues"]
    with open(os.path.join(out, "quality.json"), "w") as f:
        json.dump(QUALITY, f)
    print(f"[cardbit-slab] check: {'ok' if QUALITY['ok'] else 'NEEDS CHECK: ' + '; '.join(QUALITY['issues'])} {QUALITY['metrics']}", flush=True)


def acrylic_material():
    m, n, l = mat("Cardbit Acrylic")
    b = principled(n)
    look = LOOKS[LIGHT]
    # clear but not invisible: a faint cool tint and a touch of haze so the holder reads as solid acrylic
    b.inputs["Base Color"].default_value = (*look.get("tint", (0.86, 0.91, 0.94)), 1)
    b.inputs["Roughness"].default_value = look["rough"]
    b.inputs["Specular IOR Level"].default_value = look["spec"]
    b.inputs["IOR"].default_value = 1.49
    b.inputs["Transmission Weight"].default_value = 1.0
    return m


def edge_material():
    """Inner frame seen through the clear side: pale frosted acrylic, like the welded inner wall of a slab."""
    m, n, l = mat("Cardbit Slab Inner Frame")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.8, 0.84, 0.87, 1)
    b.inputs["Roughness"].default_value = 0.45
    b.inputs["IOR"].default_value = 1.49
    b.inputs["Transmission Weight"].default_value = 0.4
    return m


def step_material():
    """Thin bright line where each face plate meets the side wall."""
    m, n, l = mat("Cardbit Slab Step")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.9, 0.93, 0.95, 1)
    b.inputs["Roughness"].default_value = 0.25
    b.inputs["Specular IOR Level"].default_value = 0.6
    return m


def floor_material():
    """Dark glossy digital floor: reflective glass-black with a faint cyan grid that fades out."""
    m, n, l = mat("Cardbit Floor")
    out = n.get("Material Output")
    b = principled(n)
    b.inputs["Base Color"].default_value = (*BG_DEEP, 1)
    b.inputs["Roughness"].default_value = 0.22
    b.inputs["Specular IOR Level"].default_value = 0.35
    coord = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(coord.outputs["Object"], sep.inputs["Vector"])
    # grid lines: |frac(x/cell)-0.5| close to 0.5
    def grid_axis(sock):
        div = n.new("ShaderNodeMath"); div.operation = "DIVIDE"; div.inputs[1].default_value = 0.06
        l.new(sock, div.inputs[0])
        fr = n.new("ShaderNodeMath"); fr.operation = "FRACT"; l.new(div.outputs[0], fr.inputs[0])
        sub = n.new("ShaderNodeMath"); sub.operation = "SUBTRACT"; sub.inputs[1].default_value = 0.5; l.new(fr.outputs[0], sub.inputs[0])
        ab = n.new("ShaderNodeMath"); ab.operation = "ABSOLUTE"; l.new(sub.outputs[0], ab.inputs[0])
        st = n.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.485; l.new(ab.outputs[0], st.inputs[0])
        return st.outputs[0]
    gx, gy = grid_axis(sep.outputs["X"]), grid_axis(sep.outputs["Y"])
    gmax = n.new("ShaderNodeMath"); gmax.operation = "MAXIMUM"; l.new(gx, gmax.inputs[0]); l.new(gy, gmax.inputs[1])
    # radial fade + glow ring under the slab
    vlen = n.new("ShaderNodeVectorMath"); vlen.operation = "LENGTH"; l.new(coord.outputs["Object"], vlen.inputs[0])
    fade = n.new("ShaderNodeMapRange"); fade.inputs["From Min"].default_value = 0.03; fade.inputs["From Max"].default_value = 0.12
    fade.inputs["To Min"].default_value = 1.0; fade.inputs["To Max"].default_value = 0.0
    l.new(vlen.outputs["Value"], fade.inputs["Value"])
    gridv = n.new("ShaderNodeMath"); gridv.operation = "MULTIPLY"; l.new(gmax.outputs[0], gridv.inputs[0]); l.new(fade.outputs["Result"], gridv.inputs[1])
    # ring: 1 - smoothstep(|r - R|)
    ringd = n.new("ShaderNodeMath"); ringd.operation = "SUBTRACT"; ringd.inputs[1].default_value = 0.095; l.new(vlen.outputs["Value"], ringd.inputs[0])
    ringa = n.new("ShaderNodeMath"); ringa.operation = "ABSOLUTE"; l.new(ringd.outputs[0], ringa.inputs[0])
    ringm = n.new("ShaderNodeMapRange"); ringm.interpolation_type = "SMOOTHSTEP"
    ringm.inputs["From Min"].default_value = 0.0; ringm.inputs["From Max"].default_value = 0.004
    ringm.inputs["To Min"].default_value = 1.0; ringm.inputs["To Max"].default_value = 0.0
    l.new(ringa.outputs[0], ringm.inputs["Value"])
    halo = n.new("ShaderNodeMapRange"); halo.interpolation_type = "SMOOTHSTEP"
    halo.inputs["From Min"].default_value = 0.0; halo.inputs["From Max"].default_value = 0.2
    halo.inputs["To Min"].default_value = 0.06; halo.inputs["To Max"].default_value = 0.0
    l.new(vlen.outputs["Value"], halo.inputs["Value"])
    s1 = n.new("ShaderNodeMath"); s1.operation = "MULTIPLY"; s1.inputs[1].default_value = 0.025; l.new(gridv.outputs[0], s1.inputs[0])
    s2 = n.new("ShaderNodeMath"); s2.operation = "MULTIPLY"; s2.inputs[1].default_value = 0.0; l.new(ringm.outputs["Result"], s2.inputs[0])
    a1 = n.new("ShaderNodeMath"); a1.operation = "ADD"; l.new(s1.outputs[0], a1.inputs[0]); l.new(s2.outputs[0], a1.inputs[1])
    a2 = n.new("ShaderNodeMath"); a2.operation = "ADD"; l.new(a1.outputs[0], a2.inputs[0]); l.new(halo.outputs["Result"], a2.inputs[1])
    b.inputs["Emission Color"].default_value = (*CYAN, 1)
    l.new(a2.outputs[0], b.inputs["Emission Strength"])
    # far away the floor dissolves into the backdrop colour, so with a sharp (no depth of field) camera there is
    # no hard horizon line behind the slab
    far = n.new("ShaderNodeMapRange"); far.interpolation_type = "SMOOTHSTEP"
    # (object space: the floor plane is scaled 3x, so 0.06..0.2 here is about 0.18..0.6 m in the scene)
    far.inputs["From Min"].default_value = 0.06; far.inputs["From Max"].default_value = 0.2
    far.inputs["To Min"].default_value = 0.0; far.inputs["To Max"].default_value = 1.0
    l.new(vlen.outputs["Value"], far.inputs["Value"])
    bgem = n.new("ShaderNodeEmission"); bgem.inputs["Color"].default_value = (*BACKDROP, 1); bgem.inputs["Strength"].default_value = 1.0
    mix = n.new("ShaderNodeMixShader")
    l.new(far.outputs["Result"], mix.inputs["Fac"])
    l.new(b.outputs["BSDF"], mix.inputs[1])
    l.new(bgem.outputs["Emission"], mix.inputs[2])
    l.new(mix.outputs["Shader"], out.inputs["Surface"])
    return m


def backdrop_material():
    """Soft nebula wall far behind (out of focus): deep teal with cobalt and cyan clouds."""
    m, n, l = mat("Cardbit Nebula")
    out = n.get("Material Output")
    for nd in list(n):
        if nd.type == "BSDF_PRINCIPLED":
            n.remove(nd)
    em = n.new("ShaderNodeEmission")
    coord = n.new("ShaderNodeTexCoord")
    noise = n.new("ShaderNodeTexNoise"); noise.inputs["Scale"].default_value = 1.6; noise.inputs["Detail"].default_value = 6; noise.inputs["Roughness"].default_value = 0.55
    l.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.35; ramp.color_ramp.elements[0].color = (*BG_DEEP, 1)
    e = ramp.color_ramp.elements.new(0.6); e.color = (COBALT[0] * 0.05, COBALT[1] * 0.05, COBALT[2] * 0.05, 1)
    ramp.color_ramp.elements[1].position = 0.8; ramp.color_ramp.elements[1].color = (CYAN[0] * 0.06, CYAN[1] * 0.06, CYAN[2] * 0.06, 1)
    l.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    l.new(ramp.outputs["Color"], em.inputs["Color"])
    em.inputs["Strength"].default_value = 1.0
    l.new(em.outputs["Emission"], out.inputs["Surface"])
    return m


def platform_materials():
    top, n, l = mat("Cardbit Platform Top")
    b = principled(n)
    b.inputs["Base Color"].default_value = (0.012, 0.03, 0.035, 1)
    b.inputs["Metallic"].default_value = 0.6
    b.inputs["Roughness"].default_value = 0.12
    # concentric engraved rings that glow faintly
    coord = n.new("ShaderNodeTexCoord")
    vlen = n.new("ShaderNodeVectorMath"); vlen.operation = "LENGTH"; l.new(coord.outputs["Object"], vlen.inputs[0])
    wave = n.new("ShaderNodeMath"); wave.operation = "MULTIPLY"; wave.inputs[1].default_value = 60.0; l.new(vlen.outputs["Value"], wave.inputs[0])
    fr = n.new("ShaderNodeMath"); fr.operation = "PINGPONG"; fr.inputs[1].default_value = 0.5; l.new(wave.outputs[0], fr.inputs[0])
    st = n.new("ShaderNodeMath"); st.operation = "GREATER_THAN"; st.inputs[1].default_value = 0.488; l.new(fr.outputs[0], st.inputs[0])
    k = n.new("ShaderNodeMath"); k.operation = "MULTIPLY"; k.inputs[1].default_value = 0.25; l.new(st.outputs[0], k.inputs[0])
    b.inputs["Emission Color"].default_value = (*CYAN, 1)
    l.new(k.outputs[0], b.inputs["Emission Strength"])
    rim, n2, l2 = mat("Cardbit Platform Glow")
    out = n2.get("Material Output")
    for nd in list(n2):
        if nd.type == "BSDF_PRINCIPLED":
            n2.remove(nd)
    em = n2.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (*CYAN, 1); em.inputs["Strength"].default_value = 6.0
    l2.new(em.outputs["Emission"], out.inputs["Surface"])
    side, n3, l3 = mat("Cardbit Platform Side")
    b3 = principled(n3)
    b3.inputs["Base Color"].default_value = (0.03, 0.05, 0.06, 1)
    b3.inputs["Metallic"].default_value = 0.9
    b3.inputs["Roughness"].default_value = 0.25
    return top, rim, side


def build_platform():
    """Cardbit's hover pad: a low dark disc with a cyan light band, the slab floats above it."""
    top, rim, side = platform_materials()
    R, Hh = 0.07, 0.008
    bpy.ops.mesh.primitive_cylinder_add(radius=R, depth=Hh, vertices=128, location=(0, 0, Hh / 2))
    base = bpy.context.active_object; base.name = "Platform"
    base.data.materials.append(side); base.data.materials.append(top)
    for poly in base.data.polygons:
        poly.material_index = 1 if poly.normal.z > 0.9 else 0
    bev = base.modifiers.new("bevel", "BEVEL"); bev.width = 0.0012; bev.segments = 3
    bpy.ops.object.shade_smooth()
    bpy.ops.mesh.primitive_torus_add(major_radius=R + 0.0004, minor_radius=0.0011, major_segments=192, minor_segments=12, location=(0, 0, Hh * 0.55))
    band = bpy.context.active_object; band.name = "PlatformGlow"
    band.data.materials.append(rim)
    band.visible_shadow = False


def add_plane(name, size_x, size_y, location, rotation, material):
    bpy.ops.mesh.primitive_plane_add(size=1, location=location, rotation=rotation)
    o = bpy.context.active_object
    o.name = name
    o.scale = (size_x, size_y, 1)
    o.data.materials.append(material)
    return o


# Outer holder sizes in metres (width, height, thickness, corner radius seen from the front), from the graders'
# published holder sizes, rounded. The label and card come from the photos, so the shape only has to match the
# holder's outline: PSA holders are nearly square-cornered, CGC and TAG clearly rounded.
SLAB_PROFILES = {
    "PSA": (0.0841, 0.1365, 0.0068, 0.0020),
    # CGC/BGS/SGC/TAG: measured bare-holder sizes (pregradecards.com slab dimensions, Nov 2026)
    "CGC": (0.08025, 0.1350, 0.0075, 0.0045),
    "BGS": (0.0830, 0.13075, 0.0085, 0.0020),
    "SGC": (0.08625, 0.1385, 0.0085, 0.0030),
    "TAG": (0.0800, 0.13475, 0.00725, 0.0042),
}
SLAB_PROFILES["OTHER"] = SLAB_PROFILES["PSA"]
# CLEAR holders (CGC, BGS, SGC, TAG) are see-through plastic: only the label and the card come from the photo and
# the rest is modelled acrylic, so whatever the scan was shot on never shows. PSA's inner insert is frosted, so the
# whole PSA photo is used.
# BGS is not here on purpose: a real Beckett holder reads smoky grey, not glassy (Trevor, Dec 2), and its scans
# show that grey, so BGS uses the whole photo like PSA.
CLEAR_HOLDERS = {"CGC", "SGC", "TAG"}
# Fallback label / card boxes (fractions of the trimmed photo: x0, y0, x1, y1) when a scan can't be read.
TEMPLATES = {
    "CGC": ((0.12, 0.06, 0.87, 0.235), (0.115, 0.29, 0.89, 0.936)),
    "BGS": ((0.045, 0.04, 0.95, 0.17), (0.125, 0.258, 0.865, 0.935)),
    "TAG": ((0.07, 0.035, 0.93, 0.235), (0.085, 0.25, 0.915, 0.94)),
    "SGC": ((0.08, 0.04, 0.92, 0.20), (0.11, 0.26, 0.89, 0.94)),
}


def _runs(on, max_gap):
    runs, s, gap = [], -1, 0
    for k in range(len(on) + 1):
        if k < len(on) and on[k]:
            if s < 0:
                s = k
            gap = 0
        elif s >= 0:
            gap += 1
            if gap > max_gap or k == len(on):
                runs.append((s, k - gap + 1))
                s, gap = -1, 0
    return runs


def find_label_and_card(px):
    """px: top-down float RGB array of the trimmed slab photo (small). Returns (label, card) boxes as fractions
    (x0, y0, x1, y1), or None if the scan can't be read. The clear plastic shows the scanner background, so we flood
    the background in from the side borders; what's left in big horizontal bands is the label (top) and card."""
    h, w, _ = px.shape
    side = np.concatenate([px[int(h * 0.35):int(h * 0.85), int(w * f)] for f in (0.055, 0.07, 0.085, 0.915, 0.93, 0.945)])
    bg = np.median(side, axis=0)
    near = np.abs(px - bg).max(axis=2) <= 0.16
    conn = np.zeros_like(near)
    for f in (0.06, 0.94):
        conn[:, int(w * f)] = near[:, int(w * f)]
    while True:
        grown = conn.copy()
        grown[1:] |= conn[:-1]; grown[:-1] |= conn[1:]; grown[:, 1:] |= conn[:, :-1]; grown[:, :-1] |= conn[:, 1:]
        grown &= near
        if (grown == conn).all():
            break
        conn = grown
    solid = ~conn
    rows = solid[:, int(w * 0.15):int(w * 0.85)].mean(axis=1) > 0.6
    runs = _runs(rows, max(1, int(h * 0.012)))
    cards = sorted([r for r in runs if r[0] > h * 0.15], key=lambda r: r[1] - r[0], reverse=True)
    if not cards:
        return None
    card = cards[0]
    labels = sorted([r for r in runs if r[1] <= card[0] and r[0] < h * 0.4], key=lambda r: r[1] - r[0], reverse=True)

    def cols(r):
        on = solid[r[0]:r[1]].mean(axis=0) > 0.6
        best = max(_runs(on, 0), key=lambda c: c[1] - c[0], default=None)
        return best

    cc = cols(card)
    if not cc:
        return None
    cbox = (cc[0] / w, card[0] / h, cc[1] / w, card[1] / h)
    aspect = (cbox[2] - cbox[0]) * w / ((cbox[3] - cbox[1]) * h)
    if not (0.66 < aspect < 0.78 and 0.5 < cbox[3] - cbox[1] < 0.8):
        return None
    lbox = None
    if labels:
        lc = cols(labels[0])
        if lc and lc[1] - lc[0] > w * 0.4:
            lbox = (lc[0] / w, labels[0][0] / h, lc[1] / w, labels[0][1] / h)
    if lbox is None:
        lbox = (cbox[0], max(0.03, cbox[1] - 0.2), cbox[2], cbox[1] - 0.04)
    return lbox, cbox


def _sub_photo(img, crop):
    w, h = img.size
    full = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1]  # top-down
    x0, y0, x1, y1 = crop
    return full[int(y0 * h):int(round(y1 * h)), int(x0 * w):int(round(x1 * w))].copy()


def detect_boxes(img, crop):
    if SYNTHETIC["on"]:
        lb, cb = SYNTHETIC["label"], SYNTHETIC["card"]
        if img.name.startswith("back"):
            lb, cb = mirror_boxes((lb, cb))
        return lb, cb
    if img.name in PALE and GRADER["name"] in CARD_IN_HOLDER:
        lb, cb = TEMPLATES[GRADER["name"]][0], CARD_IN_HOLDER[GRADER["name"]]
        return (lb, cb) if img.name == "front" else mirror_boxes((lb, cb))
    sub = _sub_photo(img, crop)
    step = max(1, sub.shape[1] // 400)
    return find_label_and_card(sub[::step, ::step, :3])


def mirror_boxes(boxes):
    (l0, l1, l2, l3), (c0, c1, c2, c3) = boxes
    return (1 - l2, l1, 1 - l0, l3), (1 - c2, c1, 1 - c0, c3)


def choose_boxes(found, other_side, grader):
    """Label and card boxes for one side. The label insert often has a dark header band (CGC's black
    'Certified Guaranty Company' strip, the Beckett logo panel) that the background flood swallows, so the found
    label is widened to cover the grader's template label. If this side can't be read but the other side was,
    use the other side's boxes mirrored; the template is the last resort."""
    tmpl = TEMPLATES.get(grader, TEMPLATES["CGC"])
    if found:
        how, (lbox, cbox) = "found", found
    elif other_side:
        how, (lbox, cbox) = "mirrored from other side", mirror_boxes(other_side)
    else:
        return "template", tmpl
    tl = tmpl[0]
    lbox = (min(lbox[0], tl[0]), min(lbox[1], tl[1]), max(lbox[2], tl[2]), max(lbox[3], tl[3]))
    lbox = (lbox[0], lbox[1], lbox[2], min(lbox[3], cbox[1] - 0.01))  # never into the card
    return how, (lbox, cbox)


BACK_CARD = ""
BACKS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "backs")


def card_back_file(kind):
    """backs/<kind>.(png|jpg|jpeg|webp). No vintage Japanese back on file yet: ja-old falls back to ja-modern."""
    for k in ([kind, "ja-modern"] if kind == "ja-old" else [kind]):
        for ext in (".png", ".jpg", ".jpeg", ".webp"):
            f = os.path.join(BACKS, k + ext)
            if os.path.exists(f):
                if k != kind:
                    print(f"[cardbit-slab] back: no {kind} card back on file, using {k}", flush=True)
                return f
    raise SystemExit(f"card back image missing: {BACKS}\\{kind}.*")


def synth_back(front_path, front_crop, aspect):
    """No back photo: the front photo mirrored left-right is what the slab looks like from behind (the label is
    printed on clear plastic, so it reads reversed); the card is then swapped for BACK_CARD."""
    img = bpy.data.images.load(os.path.abspath(front_path))
    img.name = "back"
    w, h = img.size
    px = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[:, ::-1].copy()
    img.pixels.foreach_set(px.ravel())
    x0, y0, x1, y1 = front_crop
    print(f"[cardbit-slab] back: made from the mirrored front with stock card back {os.path.basename(BACK_CARD)}", flush=True)
    return img, (1 - x1, y0, 1 - x0, y1), aspect


def _stock_back(cw, ch):
    """BACK_CARD resized (nearest) to cw x ch pixels, top-down RGBA."""
    s = bpy.data.images.load(os.path.abspath(BACK_CARD))
    sw, sh = s.size
    sp = np.array(s.pixels[:], dtype=np.float32).reshape(sh, sw, 4)[::-1]
    ys = (np.arange(ch) * sh / ch).astype(int).clip(0, sh - 1)
    xs = (np.arange(cw) * sw / cw).astype(int).clip(0, sw - 1)
    return sp[ys][:, xs]


def _card_mask(sh, sw, cbox, pad=0.003):
    yy, xx = np.mgrid[0:sh, 0:sw]
    px_, py_ = (xx + 0.5), (yy + 0.5)
    cx0, cy0, cx1, cy1 = cbox[0] - pad, cbox[1] - pad, cbox[2] + pad, cbox[3] + pad
    r = 0.05 * (cx1 - cx0) * sw
    qx = np.clip(px_, cx0 * sw + r, cx1 * sw - r)
    qy = np.clip(py_, cy0 * sh + r, cy1 * sh - r)
    inside = (px_ > cx0 * sw) & (px_ < cx1 * sw) & (py_ > cy0 * sh) & (py_ < cy1 * sh)
    return inside & (((px_ - qx) ** 2 + (py_ - qy) ** 2) <= r * r)


def _paste_stock(sub, cbox, card):
    sh, sw = sub.shape[:2]
    ys0, ys1 = int(cbox[1] * sh), int(round(cbox[3] * sh))
    xs0, xs1 = int(cbox[0] * sw), int(round(cbox[2] * sw))
    stock = _stock_back(xs1 - xs0, ys1 - ys0)
    region = card[ys0:ys1, xs0:xs1]
    sub[ys0:ys1, xs0:xs1, :3][region] = stock[:, :, :3][region]


def _scan_card_box(path):
    """Fractions (x0, y0, x1, y1) of the card inside a card scan: TAG shoots the card on an orange bed, which left an
    orange frame round the card when the whole scan was pasted (Dec 9 2026). Found on a small copy: rows/columns
    where most pixels differ from the bed colour seen on the outer rim."""
    t = bpy.data.images.load(os.path.abspath(path))
    t.scale(300, 420)
    a = np.array(t.pixels[:], dtype=np.float32).reshape(420, 300, 4)[::-1, :, :3]
    bpy.data.images.remove(t)
    rim = np.concatenate([a[:4].reshape(-1, 3), a[-4:].reshape(-1, 3), a[:, :4].reshape(-1, 3), a[:, -4:].reshape(-1, 3)])
    bed = np.median(rim, axis=0)
    off = np.abs(a - bed).max(axis=2) > 0.16
    cols, rows = np.where(off.mean(axis=0) > 0.6)[0], np.where(off.mean(axis=1) > 0.6)[0]
    if len(cols) < 150 or len(rows) < 210:
        return (0.0, 0.0, 1.0, 1.0)  # no clear bed: the scan is the card
    inset = 0.012  # the bed bleeds into the card's rim on the scan; a hair inside keeps the frame silver, not orange
    box = (cols[0] / 300 + inset, rows[0] / 420 + inset * 0.72, (cols[-1] + 1) / 300 - inset, (rows[-1] + 1) / 420 - inset * 0.72)
    print(f"[cardbit-slab] card scan trimmed to {tuple(round(float(v), 3) for v in box)}", flush=True)
    return box


def _paste_scan(sub, cbox, card, path):
    """Paste a sharp scan of the card alone (TAG's card image) over the card in the slab photo, resampled by Blender
    to the card window's size. The scan is the whole card, so it fills the card box; the rounded mask keeps corners."""
    sh, sw = sub.shape[:2]
    ys0, ys1 = int(cbox[1] * sh), int(round(cbox[3] * sh))
    xs0, xs1 = int(cbox[0] * sw), int(round(cbox[2] * sw))
    cw, ch = xs1 - xs0, ys1 - ys0
    if cw < 8 or ch < 8:
        return False
    bx0, by0, bx1, by1 = _scan_card_box(path)
    s = bpy.data.images.load(os.path.abspath(path))
    s.colorspace_settings.name = "sRGB"
    # scale so the card part of the scan comes out exactly cw x ch, then cut it out (TAG scans sit on an orange bed)
    fw, fh = max(cw, int(round(cw / (bx1 - bx0)))), max(ch, int(round(ch / (by1 - by0))))
    s.scale(fw, fh)
    full = np.array(s.pixels[:], dtype=np.float32).reshape(fh, fw, 4)[::-1]
    ox, oy = min(fw - cw, int(round(bx0 * fw))), min(fh - ch, int(round(by0 * fh)))
    sp = full[oy:oy + ch, ox:ox + cw]
    region = card[ys0:ys1, xs0:xs1]
    sub[ys0:ys1, xs0:xs1, :3][region] = sp[:, :, :3][region]
    bpy.data.images.remove(s)
    print(f"[cardbit-slab] card scan pasted: {os.path.basename(path)} -> {cw}x{ch}px", flush=True)
    return True


# frosted holders (PSA / BGS / other) when the card can't be found: card window as fractions of the trimmed photo
FROSTED_CARD = (0.10, 0.235, 0.90, 0.905)


def stock_back_frosted(img, crop, grader, other_found):
    """Frosted holder, synthesized back: paste BACK_CARD over the card in the mirrored front photo (full image,
    so the insert/label keep the mirrored front as on clear holders)."""
    # the synthesized back is the mirrored front, so the front's card box mirrored is exactly where the card is
    found = (mirror_boxes(other_found) if other_found else None) or detect_boxes(img, crop)
    cbox = found[1] if found else FROSTED_CARD
    print(f"[cardbit-slab] back-cut: {'found' if found else 'template'} card {tuple(round(v, 3) for v in cbox)}", flush=True)
    w, h = img.size
    full = np.array(img.pixels[:], dtype=np.float32).reshape(h, w, 4)[::-1].copy()
    x0, y0, x1, y1 = crop
    ya, yb, xa, xb = int(y0 * h), int(round(y1 * h)), int(x0 * w), int(round(x1 * w))
    sub = full[ya:yb, xa:xb]
    _paste_stock(sub, cbox, _card_mask(sub.shape[0], sub.shape[1], cbox))
    full[ya:yb, xa:xb] = sub
    img.pixels.foreach_set(full[::-1].ravel())
    return img


def _warp_box(sub, src, dst):
    """Scale and shift the whole RGBA picture so the box `src` lands exactly on `dst` (fractions x0, y0, x1, y1,
    top-down). Bilinear; whatever comes from outside the picture is transparent."""
    sh, sw = sub.shape[:2]
    yy, xx = np.mgrid[0:sh, 0:sw]
    fx, fy = (xx + 0.5) / sw, (yy + 0.5) / sh
    ux = src[0] + (fx - dst[0]) * (src[2] - src[0]) / (dst[2] - dst[0])
    uy = src[1] + (fy - dst[1]) * (src[3] - src[1]) / (dst[3] - dst[1])
    x, y = ux * sw - 0.5, uy * sh - 0.5
    valid = (x >= -0.5) & (x <= sw - 0.5) & (y >= -0.5) & (y <= sh - 0.5)
    x0 = np.clip(np.floor(x).astype(int), 0, sw - 1); y0 = np.clip(np.floor(y).astype(int), 0, sh - 1)
    x1 = np.clip(x0 + 1, 0, sw - 1); y1 = np.clip(y0 + 1, 0, sh - 1)
    ax = np.clip(x - x0, 0, 1)[..., None]; ay = np.clip(y - y0, 0, 1)[..., None]
    out = (sub[y0, x0] * (1 - ax) * (1 - ay) + sub[y0, x1] * ax * (1 - ay)
           + sub[y1, x0] * (1 - ax) * ay + sub[y1, x1] * ax * ay)
    out[~valid, 3] = 0
    return out.astype(np.float32)


def _rounded_card(fx, fy, sw, sh, cbox, pad=0.003):
    """Card mask: a rounded rectangle (card corners are about 3 mm on a 63 mm card), padded slightly."""
    cx0, cy0, cx1, cy1 = cbox[0] - pad, cbox[1] - pad, cbox[2] + pad, cbox[3] + pad
    r = 0.05 * (cx1 - cx0) * sw  # pixels
    px_, py_ = fx * sw, fy * sh
    qx = np.clip(px_, cx0 * sw + r, cx1 * sw - r)
    qy = np.clip(py_, cy0 * sh + r, cy1 * sh - r)
    inside = (px_ > cx0 * sw) & (px_ < cx1 * sw) & (py_ > cy0 * sh) & (py_ < cy1 * sh)
    return inside & (((px_ - qx) ** 2 + (py_ - qy) ** 2) <= r * r), inside


def _well(rgb, alpha, fx, fy, sw, sh, cbox, lab, width=0.03, depth=0.65):
    """Soft dark shadow just outside the card (about 2 mm, strongest at the card edge, fading to nothing): the card
    reads as sitting down in the holder's recess instead of floating on the face. width is a fraction of the card
    width; depth is the peak opacity of the shadow. Leaves the card and the label alone."""
    cx0, cy0, cx1, cy1 = cbox
    r = 0.05 * (cx1 - cx0) * sw
    px_, py_ = fx * sw, fy * sh
    qx = np.clip(px_, cx0 * sw + r, cx1 * sw - r)
    qy = np.clip(py_, cy0 * sh + r, cy1 * sh - r)
    d = np.sqrt((px_ - qx) ** 2 + (py_ - qy) ** 2) - r  # pixels outside the rounded card (negative inside)
    w = width * (cx1 - cx0) * sw
    sh_a = np.clip(1 - d / w, 0, 1) ** 2 * depth
    sh_a[(d <= 0) | lab] = 0
    rgb = np.where(sh_a[..., None] > alpha[..., None], rgb * 0.15, rgb)  # shadow colour: near black, a hint of the scan
    return rgb, np.maximum(alpha, sh_a)


def cut_out(img, crop, grader, name, boxes, target_cbox=None):
    """Make an RGBA copy of the trimmed photo: the card (and label, except TAG's see-through label) opaque, the
    holder's own moulded detail from the scan (inner rails, label window, embossed logo) kept faintly, and the plain
    scanner background transparent.

    target_cbox (back side): the front card's box mirrored. The back photo is shifted and scaled so its card lands
    exactly there, and the card is cut with the front card's exact rounded rectangle, so from behind the card back
    sits in the same window as the front card (and over the modelled card edge) instead of wherever the back photo
    happened to be cropped."""
    sub = _sub_photo(img, crop)
    sh, sw = sub.shape[:2]
    how, (lbox, cbox) = boxes
    print(f"[cardbit-slab] {name}: {how} label {tuple(round(v, 3) for v in lbox)} card {tuple(round(v, 3) for v in cbox)}", flush=True)
    yy, xx = np.mgrid[0:sh, 0:sw]
    fx, fy = (xx + 0.5) / sw, (yy + 0.5) / sh
    pad = 0.003
    lab = (fx > lbox[0] - pad) & (fx < lbox[2] + pad) & (fy > lbox[1] - pad) & (fy < lbox[3] + pad)
    card, _ = _rounded_card(fx, fy, sw, sh, cbox, pad)
    photo_rgb = sub[:, :, :3].copy() if name == "front-cut" else None
    if name == "back-cut" and BACK_CARD and target_cbox is None:
        _paste_stock(sub, cbox, card)
    elif CARD_SCANS.get(name) and target_cbox is None:
        _paste_scan(sub, cbox, card, CARD_SCANS[name])
    # how far each pixel is from the scanner background seen through the plastic
    side = np.concatenate([sub[int(sh * 0.35):int(sh * 0.85), int(sw * f), :3] for f in (0.055, 0.07, 0.085, 0.915, 0.93, 0.945)])
    bg = np.median(side, axis=0)
    dist = np.abs(sub[:, :, :3] - bg).max(axis=2)
    detail = np.clip((dist - 0.08) / 0.30, 0, 1) * 0.45
    edge = 0.03  # the outermost rim of the scan is the holder edge, which the model already has
    detail[(fx < edge) | (fx > 1 - edge) | (fy < edge * 0.6) | (fy > 1 - edge * 0.6)] = 0
    lum = sub[:, :, :3].mean(axis=2)
    light_label = bool(lab.any()) and float(np.median(lum[lab])) > 0.55
    if grader == "TAG" and not light_label:
        # TAG 10's label is a dark plate printed in white: keep the printing, let the background show through
        label_a = np.where(lab, np.clip((dist - 0.10) / 0.25, 0, 1), 0)
    else:
        # every other label, and TAG's light labels (TAG 9 and under: dark printing on clear plastic, which vanished
        # on the dark page when keyed out, Trevor Dec 9 2026), stays solid as scanned
        label_a = lab.astype(np.float32)
        if grader == "TAG":
            print(f"[cardbit-slab] {name}: light TAG label kept solid", flush=True)
        if light_label:
            # light labels photograph as pale grey print on white: stretch it so the name, grade and QR read
            # (Tangela TAG 9's label was barely legible, Dec 9 2026)
            lv = lum[lab]
            lo, hi = float(np.percentile(lv, 2)), float(np.percentile(lv, 90))
            if hi - lo > 0.05:
                v = np.clip((sub[:, :, :3][lab] - lo) / (hi - lo), 0, 1) ** 1.6
                sub[:, :, :3][lab] = v * 0.97
                print(f"[cardbit-slab] {name}: light label print darkened ({lo:.2f}-{hi:.2f})", flush=True)
    if photo_rgb is not None:
        check_side(name, how, photo_rgb, cbox, float(label_a[lab].mean()) if lab.any() and grader == "TAG" else None)
    if LOOKS[LIGHT].get("well") and target_cbox is None:
        sub[:, :, :3], detail = _well(sub[:, :, :3], detail, fx, fy, sw, sh, cbox, lab, depth=LOOKS[LIGHT].get("well_depth", 0.65))
    a = np.maximum.reduce([card.astype(np.float32), label_a, detail])
    a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5  # soften the cut
    sub[:, :, 3] = a
    if target_cbox is not None:
        sub = _warp_box(sub, cbox, target_cbox)
        print(f"[cardbit-slab] {name}: card moved {tuple(round(v, 3) for v in cbox)} -> {tuple(round(v, 3) for v in target_cbox)} "
              "(front card mirrored)", flush=True)
        cbox = target_cbox
        card, box = _rounded_card(fx, fy, sw, sh, cbox, pad)
        if name == "back-cut" and BACK_CARD:
            _paste_stock(sub, cbox, card)
        elif CARD_SCANS.get(name):
            _paste_scan(sub, cbox, card, CARD_SCANS[name])
        a = sub[:, :, 3]
        a = np.where(card, 1.0, np.where(box, 0.0, a))  # exactly the front card's rounded outline
        if LOOKS[LIGHT].get("well"):
            lab_t = np.zeros_like(card)
            sub[:, :, :3], a = _well(sub[:, :, :3], a, fx, fy, sw, sh, cbox, lab_t, depth=LOOKS[LIGHT].get("well_depth", 0.65))
        a = (a + np.roll(a, 1, 0) + np.roll(a, -1, 0) + np.roll(a, 1, 1) + np.roll(a, -1, 1)) / 5
        sub[:, :, 3] = a
    out = bpy.data.images.new(name, sw, sh, alpha=True)
    out.colorspace_settings.name = img.colorspace_settings.name
    out.pixels.foreach_set(sub[::-1].ravel())
    out.pack()
    return out, cbox


def slab_size(grader, photo_aspect):
    W, H, T, R = SLAB_PROFILES.get((grader or "").upper(), SLAB_PROFILES["OTHER"])
    if (grader or "").upper() in CLEAR_HOLDERS | {"BGS"}:
        return W, H, T, R  # measured holder sizes; a slightly skewed photo is stretched to fit, never the holder
    # Trust the holder size, unless the photo is clearly a different shape (an unusual holder): then follow the photo
    # so the picture isn't stretched.
    if abs(photo_aspect / (W / H) - 1) > 0.06:
        W = H * photo_aspect
    return W, H, T, R


def build_slab(front, back, grader="PSA"):
    f_img, f_crop, f_aspect = front
    b_img, b_crop, _ = back
    grader = (grader or "PSA").upper()
    W, H, T, R = slab_size(grader, f_aspect)
    clear = grader in CLEAR_HOLDERS
    print(f"[cardbit-slab] holder {grader}: {W * 1000:.1f} x {H * 1000:.1f} x {T * 1000:.1f} mm, {'clear' if clear else 'frosted'}", flush=True)
    root = bpy.data.objects.new("Slab", None)
    bpy.context.scene.collection.objects.link(root)
    acr = acrylic_material()

    # The holder's side, as real slabs (and Courtyard's renders) show it: a full-size centre frame with the front
    # and back face plates stepped in slightly, and a fine weld groove round the middle. Seen edge-on that gives the
    # several bright parallel lines of a real holder instead of one flat rounded block.
    profile, photo_in, photo_depth = side_profile(grader, T)
    shell = loft("SlabShell", [(rrect(W - 2 * i, H - 2 * i, max(R - i, 0.0003)), yy) for i, yy in profile], acr)
    shell.visible_shadow = False  # let light reach the photos inside the acrylic
    bev = shell.modifiers.new("bevel", "BEVEL")
    bev.width = 0.00018; bev.segments = 2; bev.limit_method = "ANGLE"; bev.angle_limit = math.radians(40)
    bev.harden_normals = True
    shell.parent = root

    # Inside: a frosted inner frame round the card and label well, set in from the outer edge. Seen edge-on
    # through the clear side it gives the layered rim real slabs show; from the front the photos cover it.
    inner = prism("SlabInnerFrame", rrect(W - 0.0042, H - 0.0042, max(R - 0.0021, 0.0006)), -T * 0.30, T * 0.30,
                  edge_material(), caps=False)
    inner.parent = root
    # a thin bright step line on each half, where the face plate meets the side wall
    for nm, y in (("SlabStepFront", -T * 0.30), ("SlabStepBack", T * 0.30)):
        s = prism(nm, rrect(W - 0.0042, H - 0.0042, max(R - 0.0021, 0.0006)), y - 0.00012, y + 0.00012,
                  step_material(), caps=False)
        s.parent = root

    if clear:
        # Clear holder: only the label and the card come from the scan (the rest of the photo is transparent), and
        # they sit in the middle of the holder, so the modelled acrylic shows the scene through it.
        f_found, b_found = detect_boxes(f_img, f_crop), detect_boxes(b_img, b_crop)
        f_cut, f_card = cut_out(f_img, f_crop, grader, "front-cut", choose_boxes(f_found, b_found, grader))
        # the back card goes exactly where the front card is, seen from behind (mirrored box), so the two sides line
        # up in the holder window and with the modelled card edge
        b_cut, _ = cut_out(b_img, b_crop, grader, "back-cut", choose_boxes(b_found, f_found, grader),
                           target_cbox=mirror_boxes(((0, 0, 0, 0), f_card))[1])
        fm = photo_material("Slab Front Photo", f_cut, (0.0, 0.0, 1.0, 1.0), flip_x=False)
        bm = photo_material("Slab Back Photo", b_cut, (0.0, 0.0, 1.0, 1.0), flip_x=False)
        gap = 0.00035
        outline = rrect(W, H, R)  # UVs span the whole trimmed photo; the cut-out alpha does the shaping
        fp = photo_plane("SlabFront", outline, W, H, -gap, fm, back=False)
        bp = photo_plane("SlabBack", outline, W, H, gap, bm, back=True)
        # the card's own edge, so it has a little thickness edge-on
        cx0, cy0, cx1, cy1 = f_card
        cw, chh = (cx1 - cx0) * W * 0.995, (cy1 - cy0) * H * 0.995
        cxm, czm = ((cx0 + cx1) / 2 - 0.5) * W, (0.5 - (cy0 + cy1) / 2) * H
        cm, n, l = mat("Card Edge")
        b = principled(n); b.inputs["Base Color"].default_value = (0.75, 0.75, 0.72, 1); b.inputs["Roughness"].default_value = 0.6
        core = prism("CardEdge", rrect(cw, chh, 0.05 * cw), -gap * 0.8, gap * 0.8, cm, caps=True)
        core.location = (cxm, 0, czm)
        core.parent = root
    else:
        # PSA (frosted insert): the whole photo, just inside the faces, cut to the holder's rounded outline so no
        # square photo corners stick out
        inset = T * 0.5 - photo_depth
        if BACK_CARD:
            b_img = stock_back_frosted(b_img, b_crop, grader, detect_boxes(f_img, f_crop))
        f_box = detect_boxes(f_img, f_crop)
        fw, fh = f_img.size
        fpx = np.array(f_img.pixels[:], dtype=np.float32).reshape(fh, fw, 4)[::-1]
        x0, y0, x1, y1 = f_crop
        check_side("front-cut", "found" if f_box else "template", fpx[int(y0 * fh):int(round(y1 * fh)), int(x0 * fw):int(round(x1 * fw))],
                   f_box[1] if f_box else FROSTED_CARD)
        if "Couldn't find the card and label in the front photo" in QUALITY["issues"]:
            QUALITY["issues"].remove("Couldn't find the card and label in the front photo")  # frosted holders don't need it
        fm = photo_material("Slab Front Photo", f_img, f_crop, flip_x=False)
        bm = photo_material("Slab Back Photo", b_img, b_crop, flip_x=False)
        pw, ph = W - 2 * photo_in, H - 2 * photo_in
        outline = rrect(pw, ph, max(R - photo_in, 0.0003))
        fp = photo_plane("SlabFront", outline, pw, ph, -inset, fm, back=False)
        bp = photo_plane("SlabBack", outline, pw, ph, inset, bm, back=True)
    for p in (fp, bp):
        p.parent = root
    return root, W, H


def side_profile(grader, T):
    """Cross-section of the holder's side, front to back, as (inset from the outer outline, y) pairs, plus where
    the photos sit (inset, depth below the face).

    PSA / CGC / SGC / BGS (from Courtyard's PSA and CGC renders): a full-size centre frame, front and back face
    plates stepped in slightly, a fine weld groove round the middle.
    TAG (TAG's own description and slab-stand makers' measurements): radiused ergonomic edges and a raised lip
    round the perimeter, so the outer band is thicker than the flat centre.
    """
    g = (grader or "").upper()
    if g == "TAG":
        lip_w, recess, edge_r = 0.0030, 0.00035, 0.0011
        front = [(lip_w, -T / 2 + recess), (lip_w - 0.0003, -T / 2)]
        # rounded outer edge: quarter circle from the lip top down onto the side wall
        for k in range(7):
            a = math.radians(90 * k / 6)
            front.append((edge_r - edge_r * math.sin(a), -T / 2 + edge_r - edge_r * math.cos(a)))
        front.append((0.0, -0.00015)); front.append((0.00018, -0.00015))  # weld line
        back = [(i, -y) for i, y in reversed(front)]
        return front + back, edge_r + 0.0001, recess + 0.0007
    step_in, plate = 0.00055, T * 0.22
    groove_in, groove_w = 0.00022, 0.00030
    profile = [
        (step_in, -T / 2), (step_in, -T / 2 + plate), (0.0, -T / 2 + plate),
        (0.0, -groove_w / 2), (groove_in, -groove_w / 2), (groove_in, groove_w / 2), (0.0, groove_w / 2),
        (0.0, T / 2 - plate), (step_in, T / 2 - plate), (step_in, T / 2),
    ]
    return profile, step_in + 0.0001, 0.0009


def rrect(W, H, r, seg=14):
    """Rounded-rectangle outline in the XZ plane (counter-clockwise seen from -Y)."""
    pts = []
    for cx, cz, a0 in ((W / 2 - r, H / 2 - r, 0), (-W / 2 + r, H / 2 - r, 90), (-W / 2 + r, -H / 2 + r, 180), (W / 2 - r, -H / 2 + r, 270)):
        for i in range(seg + 1):
            a = math.radians(a0 + 90 * i / seg)
            pts.append((cx + r * math.cos(a), cz + r * math.sin(a)))
    return pts


def _new_obj(name, me):
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def prism(name, outline, y0, y1, material, caps=True):
    """Extrude an XZ outline between y0 and y1. Sides smooth-shaded, caps flat."""
    import bmesh
    bm_ = bmesh.new()
    a = [bm_.verts.new((x, y0, z)) for x, z in outline]
    b = [bm_.verts.new((x, y1, z)) for x, z in outline]
    n = len(outline)
    for i in range(n):
        j = (i + 1) % n
        f = bm_.faces.new((a[i], a[j], b[j], b[i]))
        f.smooth = True
    if caps:
        bm_.faces.new(list(reversed(a))).smooth = False
        bm_.faces.new(b).smooth = False
    bmesh.ops.recalc_face_normals(bm_, faces=bm_.faces)
    me = bpy.data.meshes.new(name)
    bm_.to_mesh(me); bm_.free()
    me.materials.append(material)
    return _new_obj(name, me)


def loft(name, rings, material):
    """Closed solid through a list of (outline, y) rings with the same vertex count; flat end caps."""
    import bmesh
    bm_ = bmesh.new()
    vr = [[bm_.verts.new((x, y, z)) for x, z in outline] for outline, y in rings]
    n = len(vr[0])
    for a, b in zip(vr, vr[1:]):
        for i in range(n):
            j = (i + 1) % n
            bm_.faces.new((a[i], a[j], b[j], b[i])).smooth = True
    bm_.faces.new(list(reversed(vr[0]))).smooth = False
    bm_.faces.new(vr[-1]).smooth = False
    bmesh.ops.recalc_face_normals(bm_, faces=bm_.faces)
    me = bpy.data.meshes.new(name)
    bm_.to_mesh(me); bm_.free()
    me.materials.append(material)
    return _new_obj(name, me)


def photo_plane(name, outline, W, H, y, material, back):
    """Flat photo cut to the holder outline; UVs span the outline's bounding box (the trimmed photo)."""
    import bmesh
    bm_ = bmesh.new()
    vs = [bm_.verts.new((x, y, z)) for x, z in outline]
    f = bm_.faces.new(vs if not back else list(reversed(vs)))
    f.normal_update()
    want = 1.0 if back else -1.0
    if f.normal.y * want < 0:
        f.normal_flip()
    uv = bm_.loops.layers.uv.new("UVMap")
    for loop in f.loops:
        x, _, z = loop.vert.co
        u = 0.5 - x / W if back else 0.5 + x / W
        loop[uv].uv = (u, 0.5 + z / H)
    me = bpy.data.meshes.new(name)
    bm_.to_mesh(me); bm_.free()
    me.materials.append(material)
    return _new_obj(name, me)


def build_world_and_stage(H):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("Cardbit World")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*BACKDROP, 1)
    bg.inputs["Strength"].default_value = 1.0

    # Free floating (Trevor, Dec 9): no floor, pedestal, glow ring or backdrop, like Poke-Collect's site renders.
    # The world colour above still lights the acrylic and gives its reflections, but film_transparent hides it from
    # the camera, so the slab sits on whatever page background cardbit.com shows.
    floor = None

    # studio lights: soft key, cool fill, two cyan rims, top softbox
    def area(name, loc, size, energy, color, target=(0, 0, H * 0.62)):
        bpy.ops.object.light_add(type="AREA", location=loc)
        L = bpy.context.active_object
        L.name = name
        L.data.size = size
        L.data.energy = energy
        L.data.color = color
        d = (target[0] - loc[0], target[1] - loc[1], target[2] - loc[2])
        L.rotation_euler = vec_to_euler(d)
        return L

    if LIGHT == "studio":
        area("Key", (-0.32, -0.42, 0.42), 0.35, 4, (1.0, 0.98, 0.96))
        area("Fill", (0.42, -0.32, 0.18), 0.4, 1.5, (0.85, 0.92, 1.0))
        area("RimL", (-0.30, 0.25, 0.20), 0.08, 5, CYAN)
        area("RimR", (0.30, 0.25, 0.20), 0.08, 4, (0.25, 0.35, 1.0))
        area("Top", (0, -0.05, 0.55), 0.5, 1.5, (1, 1, 1))
        # a tall thin strip whose reflection sweeps across the acrylic as the slab turns
        strip = area("Strip", (0.22, -0.36, 0.12), 0.5, 5, (1, 1, 1))
        strip.data.shape = "RECTANGLE"; strip.data.size = 0.03; strip.data.size_y = 0.6
        strip.visible_camera = False
        return floor

    soft_world(world, LOOKS[LIGHT]["world"])

    def disk(name, loc, size, energy, color, glossy=True, size_y=None):
        L = area(name, loc, size, energy, color)
        L.data.shape = "ELLIPSE" if size_y else "DISK"
        if size_y:
            L.data.size_y = size_y
        L.visible_camera = False
        L.visible_glossy = glossy
        return L

    if LIGHT == "soft":
        # same rig as studio, every light 3.5x larger and round (soft falloff, no hard-edged reflections); the thin
        # streak light becomes a broad soft panel
        disk("Key", (-0.32, -0.42, 0.42), 1.2, 4.4, (1.0, 0.98, 0.96))
        disk("Fill", (0.42, -0.32, 0.18), 1.4, 1.6, (0.85, 0.92, 1.0))
        # rims 3x larger, dimmer, and kept out of the glossy reflections: a big rim mirrored in the face washes the
        # whole card cyan as it turns. They still light the edges through the acrylic (the cyan edge look).
        disk("RimL", (-0.30, 0.25, 0.20), 0.25, 3.0, CYAN, glossy=False)
        disk("RimR", (0.30, 0.25, 0.20), 0.25, 2.4, (0.25, 0.35, 1.0), glossy=False)
        disk("Top", (0, -0.05, 0.55), 1.5, 1.4, (1, 1, 1))
        disk("Sheen", (0.22, -0.36, 0.12), 0.35, 0.5, (1, 1, 1), size_y=0.9)  # dim: brighter washed out the card
    else:
        # softer / matte: four very large lights (no top light, no sheen panel); the world gradient does the rest.
        # matte keeps key and fill out of the reflections entirely, so the acrylic shows almost no light shapes.
        g = LIGHT == "softer"
        if LIGHT == "clear":
            sheen_panel(H)
        disk("Key", (-0.34, -0.44, 0.44), 1.8, 5.2, (1.0, 0.98, 0.96), glossy=g)
        disk("Fill", (0.46, -0.34, 0.22), 2.0, 2.2, (0.85, 0.92, 1.0), glossy=g)
        rim = 1.5 if LIGHT == "clear" else 1.0  # clear acrylic scatters less rim light into the edges than matte
        disk("RimL", (-0.30, 0.25, 0.20), 0.35, 3.2 * rim, CYAN, glossy=False)
        disk("RimR", (0.30, 0.25, 0.20), 0.35, 2.6 * rim, (0.25, 0.35, 1.0), glossy=False)
    return floor


def sheen_panel(H):
    """A big panel behind the camera that only shows up as a reflection on the acrylic (camera, diffuse, shadow and
    transmission rays ignore it). Its glow fades smoothly from the middle to nothing at the rim, so the reflection is
    a soft blob of light that slides across the face as the slab turns: the plastic in front of the card becomes
    visible, and the card reads as sealed inside it. A light or a hard-edged panel would make a line or a rectangle."""
    m, n, l = mat("Cardbit Sheen Panel")
    out = n.get("Material Output")
    for nd in list(n):
        if nd.type == "BSDF_PRINCIPLED":
            n.remove(nd)
    coord = n.new("ShaderNodeTexCoord")
    mp = n.new("ShaderNodeMapping")
    mp.inputs["Location"].default_value = (-1, -1, 0); mp.inputs["Scale"].default_value = (2, 2, 1)
    l.new(coord.outputs["Generated"], mp.inputs["Vector"])
    grad = n.new("ShaderNodeTexGradient"); grad.gradient_type = "QUADRATIC_SPHERE"
    l.new(mp.outputs["Vector"], grad.inputs["Vector"])
    soft = n.new("ShaderNodeMath"); soft.operation = "POWER"; soft.inputs[1].default_value = 1.6
    l.new(grad.outputs["Fac"], soft.inputs[0])
    k = n.new("ShaderNodeMath"); k.operation = "MULTIPLY"
    k.inputs[1].default_value = float(os.environ.get("CARDBIT_SHEEN", "18.0"))
    l.new(soft.outputs[0], k.inputs[0])
    em = n.new("ShaderNodeEmission"); em.inputs["Color"].default_value = (0.80, 0.93, 1.0, 1)
    l.new(k.outputs[0], em.inputs["Strength"])
    l.new(em.outputs["Emission"], out.inputs["Surface"])
    # two tall soft panels 40 degrees either side of the camera: nothing in the head-on view (the poster stays
    # clean), and as the slab turns 10-35 degrees either way the glow slides across the face plate
    for side in (-1, 1):
        a = math.radians(40)
        loc = (side * 0.8 * math.sin(a), -0.8 * math.cos(a), H * 0.5 + 0.12)
        p = add_plane("SheenPanel", 0.75, 1.3, loc, (0, 0, 0), m)
        p.rotation_euler = vec_to_euler((-loc[0], -loc[1], H * 0.62 - loc[2]))
        for attr in ("visible_camera", "visible_diffuse", "visible_shadow", "visible_transmission", "visible_volume_scatter"):
            setattr(p, attr, False)
    return p


# world gradient colours (linear): navy below like the opening stage (#0a1530), teal above like the vault (#0b1215
# lifted so it reads in a reflection), with a soft cyan-teal glow high on one side
WORLD_LOW = (0.006, 0.014, 0.055)
WORLD_MID = (0.012, 0.040, 0.055)
WORLD_HIGH = (0.040, 0.120, 0.140)


def soft_world(world, strength):
    """Dim smooth teal/blue gradient. film_transparent hides it from the camera; it only shows in reflections."""
    n, l = world.node_tree.nodes, world.node_tree.links
    bg = n["Background"]
    coord = n.new("ShaderNodeTexCoord")
    sep = n.new("ShaderNodeSeparateXYZ")
    l.new(coord.outputs["Generated"], sep.inputs["Vector"])
    # vertical: Z of the view direction
    vz = n.new("ShaderNodeMapRange"); vz.interpolation_type = "SMOOTHERSTEP"
    vz.inputs["From Min"].default_value = -0.5; vz.inputs["From Max"].default_value = 0.9
    l.new(sep.outputs["Z"], vz.inputs["Value"])
    ramp = n.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "EASE"
    ramp.color_ramp.elements[0].position = 0.0; ramp.color_ramp.elements[0].color = (*WORLD_LOW, 1)
    e = ramp.color_ramp.elements.new(0.5); e.color = (*WORLD_MID, 1)
    ramp.color_ramp.elements[-1].position = 1.0; ramp.color_ramp.elements[-1].color = (*WORLD_HIGH, 1)
    l.new(vz.outputs["Result"], ramp.inputs["Fac"])
    # horizontal: a little brighter towards camera-left, so reflections drift gently as the slab turns
    hx = n.new("ShaderNodeMapRange"); hx.interpolation_type = "SMOOTHERSTEP"
    hx.inputs["From Min"].default_value = 1.0; hx.inputs["From Max"].default_value = -1.0
    hx.inputs["To Min"].default_value = 0.55; hx.inputs["To Max"].default_value = 1.25
    l.new(sep.outputs["X"], hx.inputs["Value"])
    mul = n.new("ShaderNodeMix"); mul.data_type = "RGBA"; mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    l.new(ramp.outputs["Color"], mul.inputs["A"])
    comb = n.new("ShaderNodeCombineColor")
    for k in range(3):
        l.new(hx.outputs["Result"], comb.inputs[k])
    l.new(comb.outputs["Color"], mul.inputs["B"])
    l.new(mul.outputs["Result"], bg.inputs["Color"])
    bg.inputs["Strength"].default_value = strength


def vec_to_euler(d):
    from mathutils import Vector
    return Vector(d).to_track_quat("-Z", "Y").to_euler()


def setup_camera(H, size, zoom=1.0):
    scene = bpy.context.scene
    cam_data = bpy.data.cameras.new("Cam")
    cam_data.lens = 85
    # no depth of field: a shallow focus plane blurred the slab's sides every time it turned
    cam_data.dof.use_dof = False
    cam = bpy.data.objects.new("Cam", cam_data)
    scene.collection.objects.link(cam)
    # frame the slab large (about three quarters of the frame height) so label text and edges stay crisp
    centre_z = H * 0.5 + 0.022
    # zoomed in, aim a little higher so the top of the slab never leaves the frame as it turns and bobs
    target = (0, 0, centre_z - H * 0.06 + (H * 0.04 if zoom > 1 else 0.0))
    # zoom > 1 moves the camera in along the same line (same angle, slab stays slightly above centre), so the slab
    # fills more of the square frame. 1.0 = live framing (slab about 68% of the frame height).
    off = (0, -0.46 / zoom, (centre_z + H * 0.42 - target[2]) / zoom)
    cam.location = (0, off[1], target[2] + off[2])
    cam.rotation_euler = vec_to_euler((target[0] - cam.location[0], target[1] - cam.location[1], target[2] - cam.location[2]))
    scene.camera = cam
    scene.render.resolution_x = size
    scene.render.resolution_y = size


def animate(root, H, frames):
    """One full turn per loop. Eased so the front and back linger a little (speed 0.5x..1.5x).
    Frame `frames + 1` equals frame 1, so frames 1..frames loop seamlessly."""
    hover = H * 0.5 + 0.022
    for f in range(1, frames + 2):
        t = (f - 1) / frames
        ang = 2 * math.pi * t - 0.25 * math.sin(4 * math.pi * t)
        root.rotation_euler = (0, 0, ang)
        root.location = (0, 0, hover + 0.0025 * math.sin(2 * math.pi * t))
        root.keyframe_insert("rotation_euler", frame=f)
        root.keyframe_insert("location", frame=f)
    act = root.animation_data.action
    try:
        fcurves = act.fcurves
    except AttributeError:  # Blender 5 layered actions
        fcurves = [fc for layer in act.layers for strip in layer.strips for cb in strip.channelbags for fc in cb.fcurves]
    for fc in fcurves:
        for k in fc.keyframe_points:
            k.interpolation = "LINEAR"


def setup_render(args):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    cy = scene.cycles
    cy.samples = args.samples
    cy.use_adaptive_sampling = True
    cy.adaptive_threshold = 0.006
    cy.use_denoising = True
    # tame fireflies on the acrylic edges (the main source of frame-to-frame shimmer)
    cy.sample_clamp_direct = 12.0
    cy.sample_clamp_indirect = 2.5
    scene.render.filter_size = 1.5
    cy.max_bounces = 10
    cy.transmission_bounces = 10
    cy.glossy_bounces = 6
    cy.caustics_reflective = False
    cy.caustics_refractive = False
    cy.blur_glossy = 1.0
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.film_transparent = True
    # clear acrylic shows the page through it instead of the (hidden) world colour
    cy.film_transparent_glass = True
    cy.film_transparent_roughness = LOOKS[LIGHT]["ft_rough"]
    device = pick_device(args.device)
    cy.device = "GPU" if device != "CPU" else "CPU"
    if device != "CPU":
        # OpenImageDenoise (on the GPU) is steadier from frame to frame than OptiX's denoiser
        cy.denoiser = "OPENIMAGEDENOISE"
        if hasattr(cy, "denoising_use_gpu"):
            cy.denoising_use_gpu = True
    cy.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    cy.denoising_prefilter = "ACCURATE"
    if hasattr(cy, "denoising_quality"):
        cy.denoising_quality = "HIGH"
    print(f"[cardbit-slab] device={device}", flush=True)


def pick_device(want):
    want = want.upper()
    if want == "CPU":
        return "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
    except KeyError:
        return "CPU"
    for kind in (["OPTIX", "CUDA", "HIP", "METAL", "ONEAPI"] if want == "AUTO" else [want]):
        try:
            prefs.compute_device_type = kind
            prefs.get_devices()
        except TypeError:
            continue
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            return kind
    return "CPU"


def main():
    args = parse_args()
    global LIGHT
    LIGHT = args.light
    print(f"[cardbit-slab] light={LIGHT}", flush=True)
    CARD_SCANS["front-cut"] = args.card_front_scan if args.card_front_scan and os.path.exists(args.card_front_scan) else ""
    SYNTHETIC["on"] = bool(args.synthetic)
    GRADER["name"] = (args.grader or "PSA").upper()
    CARD_SCANS["back-cut"] = args.card_back_scan if args.card_back_scan and os.path.exists(args.card_back_scan) else ""
    os.makedirs(args.out, exist_ok=True)
    reset()
    W0, H0, _, _ = SLAB_PROFILES.get((args.grader or "").upper(), SLAB_PROFILES["OTHER"])
    front = load_trimmed(args.front, "front", H0 / W0)
    if args.card_back:
        global BACK_CARD
        BACK_CARD = card_back_file(args.card_back)
        back = synth_back(args.front, front[1], front[2])
    else:
        back = load_trimmed(args.back, "back", H0 / W0)
        if photos_swapped(front, back):
            # front and back photos uploaded the wrong way round: load them again swapped (names drive the trim rules)
            print("[cardbit-slab] front photo shows the card back and the back photo a card front: using them swapped", flush=True)
            for im in (front[0], back[0]):
                bpy.data.images.remove(im)
            PALE.clear()
            QUALITY["issues"].clear()
            test = QUALITY["metrics"].get("swapTest")
            front = load_trimmed(args.back, "front", H0 / W0)
            back = load_trimmed(args.front, "back", H0 / W0)
            QUALITY["metrics"]["swapTest"] = test
            QUALITY["metrics"]["photosSwapped"] = True
    root, W, H = build_slab(front, back, args.grader)
    write_quality(args.out)
    build_world_and_stage(H)
    setup_camera(H, args.size, args.zoom)
    frames = int(round(args.seconds * args.fps))
    animate(root, H, frames)
    setup_render(args)
    scene = bpy.context.scene
    scene.render.fps = args.fps

    # Everything renders as RGBA PNG on a transparent background (free-floating slab). ffmpeg then makes the
    # VP9-with-alpha WebM for browsers that play it, an H.264 MP4 over the site's dark colour for Safari / iPhone,
    # and JPEG posters over the same colour for sites that only take a JPEG.
    ffmpeg = find_ffmpeg()
    im = scene.render.image_settings
    try:
        im.media_type = "IMAGE"  # Blender 5+
    except (AttributeError, TypeError):
        pass
    im.file_format = "PNG"
    im.color_mode = "RGBA"
    im.color_depth = "8"
    im.compression = 15
    out = args.out

    # poster (front view, frame 1)
    scene.frame_set(1)
    scene.render.filepath = os.path.join(out, "poster.png")
    bpy.ops.render.render(write_still=True)
    print("[cardbit-slab] poster done", flush=True)
    # back view: the half-turn frame (animate() angle is exactly pi at t = 0.5)
    scene.frame_set(frames // 2 + 1)
    scene.render.filepath = os.path.join(out, "poster_back.png")
    bpy.ops.render.render(write_still=True)
    print("[cardbit-slab] back poster done", flush=True)
    for nm in ("poster", "poster_back"):
        flatten_jpeg(ffmpeg, os.path.join(out, nm + ".png"), os.path.join(out, nm + ".jpg"), args.size)
    if args.still_only:
        return
    if args.frames:
        for f in [int(x) for x in args.frames.split(",")]:
            scene.frame_set(f)
            scene.render.filepath = os.path.join(out, f"frame_{f:04d}.png")
            bpy.ops.render.render(write_still=True)
        return

    fdir = os.path.join(out, "frames")
    os.makedirs(fdir, exist_ok=True)
    scene.frame_start = 1
    scene.frame_end = frames
    scene.render.filepath = os.path.join(fdir, "frame_####")
    scene.render.use_file_extension = True
    bpy.ops.render.render(animation=True)
    print("[cardbit-slab] frames done", flush=True)
    if args.no_video:
        return
    seq = os.path.join(fdir, "frame_%04d.png")
    fps = str(args.fps)
    run_ffmpeg(ffmpeg, ["-framerate", fps, "-start_number", "1", "-i", seq, "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p",
                        "-b:v", "0", "-crf", "38", "-row-mt", "1", "-auto-alt-ref", "0", "-g", fps,
                        os.path.join(out, "turntable.webm")])
    print("[cardbit-slab] webm done", flush=True)
    run_ffmpeg(ffmpeg, ["-framerate", fps, "-start_number", "1", "-i", seq,
                        "-f", "lavfi", "-i", f"color=c=0x{SITE_BG_HEX}:s={args.size}x{args.size}:r={fps}",
                        "-filter_complex", "[1:v][0:v]overlay=shortest=1:format=auto,format=yuv420p",
                        "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-g", fps, "-movflags", "+faststart",
                        "-an", os.path.join(out, "turntable.mp4")])
    print("[cardbit-slab] video done", flush=True)
    # stacked alpha MP4 (plays everywhere, iPhone included): top half the straight colour, bottom half the alpha as
    # grey; the site recombines them in a canvas/WebGL shader
    run_ffmpeg(ffmpeg, ["-framerate", fps, "-start_number", "1", "-i", seq, "-filter_complex",
                        "[0:v]format=rgba,split[c][a];[c]format=rgb24[top];[a]format=rgba,alphaextract,format=rgb24[bot];"
                        "[top][bot]vstack,format=yuv420p[o]", "-map", "[o]",
                        "-c:v", "libx264", "-preset", "slow", "-crf", "20", "-g", fps, "-pix_fmt", "yuv420p",
                        "-movflags", "+faststart", "-an", os.path.join(out, "turntable-alpha.mp4")])
    print("[cardbit-slab] alpha mp4 done", flush=True)
    if not args.keep_frames:
        import shutil
        shutil.rmtree(fdir, ignore_errors=True)


# cardbit.com's page colour: the MP4 and JPEG fallbacks (no alpha) are flattened onto it
SITE_BG_HEX = "050b0d"


def find_ffmpeg():
    """ffmpeg with libvpx-vp9: FFMPEG env var, then PATH, then the winget Gyan full build."""
    import glob
    import shutil
    cands = [os.environ.get("FFMPEG", ""), shutil.which("ffmpeg") or ""]
    la = os.environ.get("LOCALAPPDATA", "")
    cands += sorted(glob.glob(os.path.join(la, "Microsoft", "WinGet", "Packages", "Gyan.FFmpeg*", "*", "bin", "ffmpeg.exe")), reverse=True)
    cands.append(os.path.join(la, "Microsoft", "WinGet", "Links", "ffmpeg.exe"))
    for c in cands:
        if c and os.path.exists(c):
            return c
    raise SystemExit("ffmpeg not found (set FFMPEG in the environment)")


def run_ffmpeg(ffmpeg, args):
    import subprocess
    r = subprocess.run([ffmpeg, "-hide_banner", "-loglevel", "error", "-y"] + args, capture_output=True, text=True,
                       errors="replace", creationflags=0x08000000 if os.name == "nt" else 0)
    if r.returncode != 0:
        raise SystemExit(f"ffmpeg failed ({r.returncode}): {r.stderr.strip()[-600:]}")


def flatten_jpeg(ffmpeg, png, jpg, size):
    run_ffmpeg(ffmpeg, ["-i", png, "-f", "lavfi", "-i", f"color=c=0x{SITE_BG_HEX}:s={size}x{size}",
                        "-filter_complex", "[1:v][0:v]overlay=shortest=1:format=auto", "-frames:v", "1", "-q:v", "2", jpg])


if __name__ == "__main__":
    main()
