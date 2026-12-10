"""Build our own clean front and back "scans" of a TAG slab (Trevor, Dec 9 2026: "create our own scan based on the
card inside and mocking up the TAG slab based on the info").

TAG's listing photos are staged shots of the slab on a stand: some are blurry (Stufful K4026625) and some sit on a
white background the renderer can't separate from a TAG 9's white insert (Tangela P8754173). TAG also publishes a
sharp scan of the card alone on its cert page. This script lays that scan into a TAG holder layout and draws the label
from the cert info, so render_slab.py gets a perfect, flat scan to work from:

    python tag_synth.py --card card.jpg --out outdir --cert P8754173 --grade 9 \
        --lines "TANGELA|2023 POKEMON SCARLET & VIOLET|151 SET #178/165|ILLUSTRATION RARE" [--word MINT] [--back en]

Writes outdir/front.png and outdir/back.png (holder ratio 80 x 134.75 mm) and prints the label and card boxes, which
render_slab.py takes with --synthetic. TAG 10s get the black plate and insert, every other grade the white ones.
"""
import argparse
import os

from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
W, H = 1600, int(round(1600 * 134.75 / 80.0))
# fractions of the holder face, measured on TAG's own photos (Charmander G4181084, Tangela P8754173)
LABEL_BOX = (0.07, 0.035, 0.93, 0.235)
CARD_BOX = (0.097, 0.253, 0.898, 0.915)
WORDS = {"10": "GEM MINT", "9.5": "MINT+", "9": "MINT", "8.5": "NM-MT+", "8": "NM-MT", "7.5": "NEAR MINT+", "7": "NEAR MINT",
         "6.5": "EX-MT+", "6": "EX-MT", "5.5": "EXCELLENT+", "5": "EXCELLENT", "4": "VG-EX", "3": "VERY GOOD", "2": "GOOD", "1": "POOR"}


def font(size, heavy=False):
    names = ["Inter-ExtraBold.otf" if heavy else "Inter-Bold.otf"]
    for n in names:
        p = os.path.join(HERE, "fonts", n)
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    for p in ("C:/Windows/Fonts/arialbd.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"):
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def card_from_scan(path):
    """The card cut out of TAG's scan (it sits on an orange bed): rows/columns that differ from the rim colour."""
    im = Image.open(path).convert("RGB")
    small = im.resize((300, 420))
    px = small.load()
    rim = [px[x, y] for x in range(300) for y in (0, 1, 2, 417, 418, 419)] + [px[x, y] for y in range(420) for x in (0, 1, 2, 297, 298, 299)]
    bed = tuple(sorted(c[i] for c in rim)[len(rim) // 2] for i in range(3))
    off = lambda c: max(abs(c[i] - bed[i]) for i in range(3)) > 40
    cols = [x for x in range(300) if sum(off(px[x, y]) for y in range(420)) > 0.6 * 420]
    rows = [y for y in range(420) if sum(off(px[x, y]) for x in range(300)) > 0.6 * 300]
    if len(cols) > 150 and len(rows) > 210:
        inset = 0.012
        sx, sy = im.width / 300, im.height / 420
        box = ((cols[0] / 300 + inset) * im.width, (rows[0] / 420 + inset * 0.72) * im.height,
               ((cols[-1] + 1) / 300 - inset) * im.width, ((rows[-1] + 1) / 420 - inset * 0.72) * im.height)
        im = im.crop(tuple(int(round(v)) for v in box))
    return im


def rounded(im, r):
    m = Image.new("L", im.size, 0)
    ImageDraw.Draw(m).rounded_rectangle((0, 0, im.width - 1, im.height - 1), r, fill=255)
    out = Image.new("RGBA", im.size, (0, 0, 0, 0))
    out.paste(im.convert("RGBA"), (0, 0), m)
    return out


def qr_image(text, size, fg, bg):
    try:
        import qrcode
        q = qrcode.QRCode(border=0, box_size=10, error_correction=qrcode.constants.ERROR_CORRECT_M)
        q.add_data(text)
        q.make(fit=True)
        img = q.make_image(fill_color=fg, back_color=bg).convert("RGB")
    except Exception:  # no qrcode package: a plain plate keeps the layout
        img = Image.new("RGB", (10, 10), bg)
    return img.resize((size, size), Image.NEAREST)


def label(dark, lines, grade, word, cert):
    """The label plate, drawn at the label box size. Dark = TAG 10 (white print on black), else dark print on white."""
    lw, lh = int((LABEL_BOX[2] - LABEL_BOX[0]) * W), int((LABEL_BOX[3] - LABEL_BOX[1]) * H)
    bg, ink, line = ((10, 10, 11), (244, 244, 242), (236, 236, 234)) if dark else ((246, 247, 247), (38, 41, 44), (120, 124, 128))
    im = Image.new("RGB", (lw, lh), bg)
    d = ImageDraw.Draw(im)
    s = lw / 1180.0  # layout units measured on a 1180 px wide label
    # frame with the TAG tab breaking its top edge
    fx0, fy0, fx1, fy1 = 30 * s, 80 * s, lw - 30 * s, lh - 22 * s
    tab = (lw / 2 - 105 * s, 40 * s, lw / 2 + 105 * s, 118 * s)
    t = max(2, int(round(4 * s)))
    d.line((fx0, fy0, tab[0] - 18 * s, fy0), fill=line, width=t)
    d.line((tab[2] + 18 * s, fy0, fx1, fy0), fill=line, width=t)
    d.line((fx0, fy0, fx0, fy1), fill=line, width=t)
    d.line((fx1, fy0, fx1, fy1), fill=line, width=t)
    d.line((fx0, fy1, fx1, fy1), fill=line, width=t)
    d.rectangle(tab, outline=line, width=t)
    tf = font(int(54 * s), heavy=True)
    d.text(((tab[0] + tab[2]) / 2, (tab[1] + tab[3]) / 2 + 2 * s), "TAG", fill=ink, font=tf, anchor="mm")
    # four lines of card info
    size = 34
    upper = [ln.upper() for ln in lines[:4]]
    while size > 22 and any(d.textlength(t, font=font(int(size * s))) > 590 * s for t in upper):
        size -= 1  # TAG shrinks long lines rather than cutting them
    f = font(int(size * s))
    y = 150 * s
    for txt in upper:
        d.text((80 * s, y), txt, fill=ink, font=f)
        y += 47 * s
    # QR (links to the cert page), cert number up the side, big grade and its word
    qs = int(150 * s)
    qr = qr_image(f"https://my.taggrading.com/card/{cert}", qs, ink, bg)
    im.paste(qr, (int(690 * s), int(150 * s)))
    cf = font(int(24 * s))
    cert_img = Image.new("RGB", (qs, int(30 * s)), bg)
    ImageDraw.Draw(cert_img).text((qs / 2, 15 * s), " ".join(cert.upper()), fill=ink, font=cf, anchor="mm")
    im.paste(cert_img.rotate(90, expand=True), (int(858 * s), int(150 * s)))
    gf = font(int(150 * s if len(grade) <= 2 else 118 * s), heavy=True)
    gx = (lw - 30 * s + 900 * s) / 2 + 10 * s
    d.text((gx, 222 * s), grade, fill=ink, font=gf, anchor="mm")
    wf = font(int(30 * s), heavy=True)
    d.text((gx, 322 * s), word.upper(), fill=ink, font=wf, anchor="mm")
    return im


def face(dark, lab_img, card_img, back=False):
    insert = (8, 8, 9) if dark else (244, 245, 245)
    im = Image.new("RGB", (W, H), insert)
    lx0, ly0 = int(LABEL_BOX[0] * W), int(LABEL_BOX[1] * H)
    im.paste(lab_img.transpose(Image.FLIP_LEFT_RIGHT) if back else lab_img, (lx0, ly0))
    cb = CARD_BOX if not back else (1 - CARD_BOX[2], CARD_BOX[1], 1 - CARD_BOX[0], CARD_BOX[3])
    cw, ch = int((cb[2] - cb[0]) * W), int((cb[3] - cb[1]) * H)
    c = card_img.resize((cw, ch), Image.LANCZOS)
    c = c.filter(ImageFilter.UnsharpMask(radius=1.2, percent=40, threshold=2))
    im.paste(rounded(c, int(0.045 * cw)), (int(cb[0] * W), int(cb[1] * H)), rounded(c, int(0.045 * cw)))
    return im


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--card", required=True, help="TAG's scan of the card front")
    p.add_argument("--card-back", default="", help="scan of the card back (else the stock back for --back)")
    p.add_argument("--back", default="en", choices=["en", "ja-modern", "ja-old"])
    p.add_argument("--out", required=True)
    p.add_argument("--cert", required=True)
    p.add_argument("--grade", required=True, help="10, 9.5, 9 ... (TAG Pristine 10s: --grade 10 --word PRISTINE)")
    p.add_argument("--word", default="")
    p.add_argument("--lines", required=True, help="label lines separated by |")
    p.add_argument("--label", default="auto", choices=["auto", "dark", "light"],
                   help="label colour: TAG prints both black and white labels at any grade, so the worker reads it off the "
                        "listing photo; auto = black for 10s, white otherwise")
    a = p.parse_args()
    grade = a.grade.strip()
    dark = grade == "10" if a.label == "auto" else a.label == "dark"
    word = a.word or WORDS.get(grade, "")
    lab = label(dark, [x.strip() for x in a.lines.split("|") if x.strip()], grade, word, a.cert.strip())
    front_card = card_from_scan(a.card)
    if a.card_back and os.path.exists(a.card_back):
        back_card = card_from_scan(a.card_back)
    else:
        bp = os.path.join(HERE, "backs", a.back + ".jpg")
        if not os.path.exists(bp):
            bp = os.path.join(HERE, "backs", "en.jpg")
        back_card = Image.open(bp).convert("RGB")
    os.makedirs(a.out, exist_ok=True)
    face(dark, lab, front_card).save(os.path.join(a.out, "front.png"))
    face(dark, lab, back_card, back=True).save(os.path.join(a.out, "back.png"))
    print(f"[tag-synth] {a.cert} grade {grade} {'dark' if dark else 'light'} label -> {a.out}", flush=True)


if __name__ == "__main__":
    main()
