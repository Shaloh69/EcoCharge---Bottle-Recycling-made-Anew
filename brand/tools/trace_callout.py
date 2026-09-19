"""Trace the kiosk start page's handwritten callout from the image (brief 16 §2.4).

"Recycle bottles big impact!" is set in a casual hand rotated about -10 deg.
Eighteen hand fonts were scored against it by ink overlap after de-rotation,
with and without a slant (Caveat, Kalam, Patrick Hand, Gochi Hand, Itim, Mali,
Handlee, Neucha, Shantell Sans, Delius, Sriracha, Chilanka, Gaegu, Coming
Soon, Architects Daughter, Indie Flower, Caveat Brush, Short Stack, Schoolbell,
Sniglet, Grandstander). The best, Delius with a 0.12 slant, reached IoU 0.46 -
the fonts chosen for the other roles reached 0.53-0.60 at a width ratio of
1.00. Not close, so per the brief this text is traced from the image instead
("take it out of the image" - user, 2026-09-19). It is decoration with a fixed
position; the page carries the words as screen-reader text.

The easter-egg image sets the callout larger and differently proportioned
(ink box 369x338 against 231x241 - not a uniform scale), so it is traced
from its own image, a JPEG, which leaves its edges a little softer.

Output: brand/kiosk/callout.svg and callout-easter-egg.svg; each viewBox is
its box in the 1080x1920 frame, so placing it at that box overlays the image.
Run from the repo root:  python brand/tools/trace_callout.py
"""
import pathlib
import re
import tempfile

import numpy as np
import vtracer
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
REF = ROOT / "docs" / "design-reference" / "brand"
OUT = ROOT / "brand" / "kiosk"
VARIANTS = [
    # output, source, box (callout + swoosh + emphasis strokes), strokes limited to box-relative (x<, y<)
    ("callout.svg", "kiosk-start-default-mascot.png", (700, 355, 1045, 705), (120, 140)),
    ("callout-easter-egg.svg", "kiosk-start-easter-egg-mascot.jpg", (600, 240, 1075, 730), (110, 160)),
]
INK = "#056832"      # accent ink (brief §2.1)
STROKES = "#8ED48C"  # the three emphasis strokes (the image's blob green)
UP = 4


def trace(mask):
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = pathlib.Path(tmp) / "m.png", pathlib.Path(tmp) / "m.svg"
        big = Image.fromarray((mask * 255).astype(np.uint8)).resize((mask.shape[1] * UP, mask.shape[0] * UP), Image.LANCZOS)
        Image.fromarray(np.where(np.asarray(big) > 127, 0, 255).astype(np.uint8)).convert("RGB").save(src)
        vtracer.convert_image_to_svg_py(str(src), str(dst), colormode="binary", mode="spline", filter_speckle=16,
                                        corner_threshold=60, length_threshold=8.0, splice_threshold=45, path_precision=1)
        return re.findall(r'<path d="([^"]*)" fill="#000000" transform="translate\(([^)]*)\)"', dst.read_text())


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for name, src, (X0, Y0, X1, Y1), (sx, sy) in VARIANTS:
        a = np.asarray(Image.open(REF / src).convert("RGB")).astype(int)[Y0:Y1, X0:X1]
        dist = lambda hex_: np.abs(a - np.array([int(hex_[i:i + 2], 16) for i in (1, 3, 5)])).sum(-1)
        # green ink only: the suit mascot's dark hair also passes a plain darkness test
        ink = (a[..., 1] > a[..., 0] + 40) & (a[..., 1] > a[..., 2] + 15) & (a.mean(-1) < 150)
        strokes = (dist(STROKES) < 90) & ~ink
        strokes[:, sx:] = False  # the strokes live only in the top-left of the box
        strokes[sy:, :] = False
        body = "".join(f'<path d="{d}" transform="translate({t.replace(",", " ")})" fill="{STROKES}"/>' for d, t in trace(strokes))
        body += "".join(f'<path d="{d}" transform="translate({t.replace(",", " ")})" fill="{INK}"/>' for d, t in trace(ink))
        svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {X1 - X0} {Y1 - Y0}" aria-hidden="true">'
               f'<g transform="scale({1 / UP})">{body}</g></svg>' + "\n")
        (OUT / name).write_text(svg, encoding="utf-8")
        print(f"{name}: {len(svg)} bytes, place at ({X0},{Y0}) size {X1 - X0}x{Y1 - Y0}; "
              f"ink px {int(ink.sum())}, stroke px {int(strokes.sum())}")


if __name__ == "__main__":
    main()
