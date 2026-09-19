"""Build EcoCharge's logo SVGs (brief 16 §3.1).

Shapes from the deck, colours and spacing from the kiosk image:
  - wordmark: the vector glyph outlines in logo-lockup-from-deck.svg (the deck's
    font is unnamed Type 3, but the letter shapes are exact). Measured at 1:1
    with the image: 492.25 x 92 in the deck, 492 x 92 in the image.
  - mark: a vtracer trace of logo-mark.png's alpha (500 px, upscaled 4x first).
    Rendered back at 500 px it overlaps the source at IoU 0.993.
  - placement: the image moves the leaf ~41 px closer to the wordmark than the
    deck does. Fitted by overlap against the image's leaf pixels: scale 0.4325,
    offset (171, 32) in the 1080x1920 frame (IoU 0.946 vs anti-aliased pixels).

No embedded raster, no <mask>: the deck file shows its leaf through a mask,
which MuPDF renders as a black square. Never ship that file.

Outputs (brand/logo/):
  ecocharge-logo.svg          lockup for light grounds; bolt + vein are cut-outs
  ecocharge-logo-on-dark.svg  lifted greens; cuts filled cream so the bolt does
                              not turn into a black gap (brief §3.1 point 1)
  ecocharge-mark.svg          leaf only, light
  ecocharge-mark-on-dark.svg  leaf only, cuts filled
  lockup.json                 where the lockup sits in the kiosk frame

Run from the repo root:  python brand/tools/build_logo.py
Needs: pillow numpy opencv-python vtracer
"""
import json
import pathlib
import re
import tempfile

import cv2
import numpy as np
import vtracer
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
REF = ROOT / "docs" / "design-reference" / "brand"
OUT = ROOT / "brand" / "logo"

# Colours measured from the image (brief §2.1)
LEAF = "#4C712D"
WORDMARK = "#087830"
CREAM = "#FCF9F3"
# Lifted for dark grounds (brief T4). Same hue, lightness raised; ratios are
# printed below against the admin's dark ground #0A0F0D.
LEAF_ON_DARK = "#8DBB63"
WORDMARK_ON_DARK = "#3FCB78"

# Lockup placement in the 1080x1920 kiosk frame (default image)
MARK_SCALE, MARK_X, MARK_Y = 0.4325, 171.0, 32.0
WORDMARK_DX, WORDMARK_DY = 119.25, 26.75  # deck wordmark bbox (222.75,78.25) -> image (342,105)
VIEW_X, VIEW_Y, VIEW_W, VIEW_H = 231, 50, 607, 178  # content 235-834 x 54.5-223.6, 4 px pad
EASTER_EGG_SHIFT = (178.5, -39.5)  # image 2: leaf 413,15 / wordmark 520,65


def trace(mask_2000: np.ndarray) -> list[tuple[str, str]]:
    """vtracer binary trace -> [(d, translate)] in 2000-unit space."""
    with tempfile.TemporaryDirectory() as tmp:
        src = pathlib.Path(tmp) / "in.png"
        dst = pathlib.Path(tmp) / "out.svg"
        Image.fromarray(np.where(mask_2000, 0, 255).astype(np.uint8)).convert("RGB").save(src)
        vtracer.convert_image_to_svg_py(str(src), str(dst), colormode="binary", mode="spline",
                                        filter_speckle=8, corner_threshold=60, length_threshold=20.0,
                                        splice_threshold=45, path_precision=1)
        svg = dst.read_text()
    return re.findall(r'<path d="([^"]*)" fill="#000000" transform="translate\(([^)]*)\)"', svg)


def paths(traced, fill):
    return "".join(f'<path d="{d}" transform="translate({t.replace(",", " ")})" fill="{fill}"/>' for d, t in traced)


def luminance(hex_):
    c = [int(hex_[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    c = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]


def ratio(a, b):
    la, lb = sorted((luminance(a), luminance(b)), reverse=True)
    return (la + 0.05) / (lb + 0.05)


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    alpha = np.asarray(Image.open(REF / "logo-mark.png").convert("RGBA"))[..., 3]
    big = np.asarray(Image.fromarray(alpha).resize((2000, 2000), Image.LANCZOS)) > 127
    leaf = trace(big)
    # backing for dark grounds: the leaf with its cuts closed (bolt + vein).
    # Outer contour only - a vtracer trace of this mask came back with two
    # interior holes, which showed as black blobs inside the bolt on dark.
    closed = cv2.morphologyEx(big.astype(np.uint8), cv2.MORPH_CLOSE,
                              cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (71, 71))).astype(bool)
    contours, _ = cv2.findContours(closed.astype(np.uint8), cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_NONE)
    backing = []
    for c in contours:
        pts = cv2.approxPolyDP(c, 1.5, True)[:, 0, :]
        backing.append(("M" + "L".join(f"{x} {y}" for x, y in pts) + "Z", "0,0"))

    deck = (REF / "logo-lockup-from-deck.svg").read_text(encoding="utf-8")
    wd = re.search(r'<path transform="matrix\(1,0,0,-1,217,144.46875\)" d="([^"]*)" fill="#7fb591"', deck).group(1)

    s = MARK_SCALE * 0.25  # trace is in 2000 units, the mark in 500
    mark_g = f'translate({MARK_X - VIEW_X} {MARK_Y - VIEW_Y}) scale({s:.6f})'
    wm_t = f'matrix(1,0,0,-1,{217 + WORDMARK_DX - VIEW_X},{144.46875 + WORDMARK_DY - VIEW_Y})'
    head = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {w} {h}" role="img" aria-label="EcoCharge">'

    def lockup(leaf_fill, word_fill, fill_cuts):
        back = f'<g transform="{mark_g}">{paths(backing, CREAM)}</g>' if fill_cuts else ""
        return (head.format(w=VIEW_W, h=VIEW_H) + "<title>EcoCharge</title>" + back +
                f'<g transform="{mark_g}">{paths(leaf, leaf_fill)}</g>'
                f'<path transform="{wm_t}" d="{wd}" fill="{word_fill}"/></svg>\n')

    # mark alone: square viewBox around the leaf in trace units
    ys, xs = np.nonzero(big | closed)
    pad = 24
    x0, y0, x1, y1 = xs.min() - pad, ys.min() - pad, xs.max() + pad, ys.max() + pad
    side = max(x1 - x0, y1 - y0)
    cx, cy = (x0 + x1) / 2, (y0 + y1) / 2
    mv = f"{cx - side / 2:.0f} {cy - side / 2:.0f} {side:.0f} {side:.0f}"

    def mark(leaf_fill, fill_cuts):
        back = paths(backing, CREAM) if fill_cuts else ""
        return (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{mv}" role="img" aria-label="EcoCharge">'
                f"<title>EcoCharge</title>{back}{paths(leaf, leaf_fill)}</svg>\n")

    files = {
        "ecocharge-logo.svg": lockup(LEAF, WORDMARK, False),
        "ecocharge-logo-on-dark.svg": lockup(LEAF_ON_DARK, WORDMARK_ON_DARK, True),
        "ecocharge-mark.svg": mark(LEAF, False),
        "ecocharge-mark-on-dark.svg": mark(LEAF_ON_DARK, True),
    }
    for name, svg in files.items():
        (OUT / name).write_text(svg, encoding="utf-8")
        print(f"{name}: {len(svg)} bytes")
    (OUT / "lockup.json").write_text(json.dumps({
        "viewBox": [0, 0, VIEW_W, VIEW_H],
        "kioskFrame": {"default": {"x": VIEW_X, "y": VIEW_Y, "w": VIEW_W, "h": VIEW_H},
                       "easterEgg": {"x": VIEW_X + EASTER_EGG_SHIFT[0], "y": VIEW_Y + EASTER_EGG_SHIFT[1],
                                     "w": VIEW_W, "h": VIEW_H}},
    }, indent=2) + "\n", encoding="utf-8")
    for fg in (LEAF_ON_DARK, WORDMARK_ON_DARK, CREAM):
        print(f"{fg} on #0A0F0D: {ratio(fg, '#0A0F0D'):.2f}:1")
    for fg in (LEAF, WORDMARK):
        print(f"{fg} on {CREAM}: {ratio(fg, CREAM):.2f}:1")


if __name__ == "__main__":
    main()
