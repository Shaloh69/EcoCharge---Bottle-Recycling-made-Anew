"""Side-by-side composites for the UI-redo gate (brief 16 section 5).

Puts the REFERENCE template's screenshot next to ours at the same viewport, with a
label bar over each, so "copy the layout AND the components" can be checked by eye
rather than remembered. Usage, from the repo root:

    python ops/design-compare.py docs/design-screenshots/revamp/admin/kiosks \
        --ref shadcn-admin-apps --label "shadcn-admin /apps (MIT)"

Reads  <dir>/reference/<ref>-<scheme>-<width>.png  and  <dir>/ours-<scheme>-<width>.png
Writes <dir>/compare-<scheme>-<width>.png for dark and light at 1440, 768 and 390.
"""

import argparse
import os
import sys

from PIL import Image, ImageDraw, ImageFont

BAR = 34
GAP = 16
PAD = 16
BG = (24, 26, 27)
INK = (235, 238, 236)


def font(size):
    for name in ("segoeuib.ttf", "arialbd.ttf", "DejaVuSans-Bold.ttf"):
        try:
            return ImageFont.truetype(name, size)
        except OSError:
            continue
    return ImageFont.load_default()


def fit(draw, text, fnt, max_w):
    """Shorten a caption with an ellipsis until it fits its own panel (a phone-width
    panel is only 390 px, and two long captions used to print over each other)."""
    if draw.textlength(text, font=fnt) <= max_w:
        return text
    while len(text) > 1 and draw.textlength(text + "...", font=fnt) > max_w:
        text = text[:-1]

    return text + "..."


def compose(ref_path, ours_path, out_path, ref_label, ours_label):
    ref = Image.open(ref_path).convert("RGB")
    ours = Image.open(ours_path).convert("RGB")
    h = max(ref.height, ours.height)
    w = PAD * 2 + ref.width + GAP + ours.width
    sheet = Image.new("RGB", (w, PAD * 2 + BAR + h), BG)
    d = ImageDraw.Draw(sheet)
    f = font(18)
    x = PAD
    for img, label in ((ref, ref_label), (ours, ours_label)):
        d.text((x, PAD + 6), fit(d, label, f, img.width), fill=INK, font=f)
        sheet.paste(img, (x, PAD + BAR))
        x += img.width + GAP
    sheet.save(out_path)
    return sheet.size


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("folder")
    ap.add_argument("--ref", required=True, help="reference file prefix, e.g. shadcn-admin-apps")
    ap.add_argument("--label", required=True, help="reference caption, e.g. 'shadcn-admin /apps (MIT)'")
    a = ap.parse_args()

    missing = []
    for scheme in ("dark", "light"):
        for width in (1440, 768, 390):
            ref = os.path.join(a.folder, "reference", f"{a.ref}-{scheme}-{width}.png")
            ours = os.path.join(a.folder, f"ours-{scheme}-{width}.png")
            out = os.path.join(a.folder, f"compare-{scheme}-{width}.png")
            if not (os.path.exists(ref) and os.path.exists(ours)):
                missing.append((ref, ours))
                continue
            size = compose(ref, ours, out, f"REFERENCE: {a.label}  [{scheme} {width}]", f"OURS  [{scheme} {width}]")
            print("wrote", os.path.basename(out), size)
    if missing:
        print("MISSING inputs for", len(missing), "composites", file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()
