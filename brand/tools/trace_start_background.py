"""Trace the kiosk start page's decoration layer from the image (brief 16 §2.2, B3).

The organic blob top-left, the green hills either side of the sheet, the leaf
sprigs on the right and the thin green edge on the right are the image's
shape language. They are traced to vector rather than cropped: the page must
stay crisp at 1080x1920, and a crop would carry JPEG-style noise.

Method: the default image with everything that is NOT decoration painted out
in the ground cream - the mascot (its own cut-out's alpha, dilated), the
logo, tagline, callout, and everything from the bottom sheet's top edge down
(the page draws the sheet natively on the same curve). The remainder is
colour-traced with vtracer; cream-coloured paths are dropped, since the page
paints the ground itself.

Both start-page images share this background (only the logo and mascot move),
so one trace serves both.

Output: brand/kiosk/start-background.svg, viewBox 0 0 1080 1400 (nothing
of the decoration lies below the sheet edge) - place it at the frame's top-left.
Run from the repo root:  python brand/tools/trace_start_background.py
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
SRC = ROOT / "docs" / "design-reference" / "brand" / "kiosk-start-default-mascot.png"
OUT = ROOT / "brand" / "kiosk"
CREAM = np.array([252, 249, 243])


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    rgb = np.asarray(Image.open(SRC).convert("RGB")).copy()
    H, W = rgb.shape[:2]
    keep_out = np.zeros((H, W), bool)

    place = json.loads((ROOT / "brand" / "mascot" / "placement.json").read_text())
    m = place["default"]
    a = np.asarray(Image.open(ROOT / "brand" / "mascot" / "mascot-default.png"))[..., 3] > 0
    keep_out[m["y"]:m["y"] + m["h"], m["x"]:m["x"] + m["w"]] |= a
    keep_out = cv2.dilate(keep_out.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (17, 17))).astype(bool)

    for x0, y0, x1, y1 in [(231, 50, 838, 228),     # logo (brand/logo/lockup.json)
                           (305, 200, 885, 252),    # tagline
                           (700, 355, 1045, 705)]:  # callout (brand/kiosk/callout.svg)
        keep_out[y0:y1, x0:x1] = True
    p = np.array(place["default"]["sheetEdgePoly"])
    edge = np.polyval(p, np.arange(W))
    keep_out |= np.arange(H)[:, None] >= (edge[None, :] - 1)

    rgb[keep_out] = CREAM
    region = rgb[:1400]  # nothing of the decoration lies lower than the sheet edge
    with tempfile.TemporaryDirectory() as tmp:
        src, dst = pathlib.Path(tmp) / "plate.png", pathlib.Path(tmp) / "plate.svg"
        Image.fromarray(region).save(src)
        vtracer.convert_image_to_svg_py(str(src), str(dst), colormode="color", hierarchical="stacked", mode="spline",
                                        filter_speckle=24, color_precision=6, layer_difference=12,
                                        corner_threshold=60, length_threshold=6.0, splice_threshold=45, path_precision=1)
        svg = dst.read_text()
    paths = re.findall(r'<path d="([^"]*)" fill="(#[0-9A-Fa-f]{6})" transform="translate\(([^)]*)\)"', svg)
    kept = []
    for d, fill, t in paths:
        c = np.array([int(fill[i:i + 2], 16) for i in (1, 3, 5)])
        if np.abs(c - CREAM).sum() < 18:
            continue  # the ground: the page paints it
        kept.append(f'<path d="{d}" fill="{fill}" transform="translate({t.replace(",", " ")})"/>')
    out = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {W} 1400" aria-hidden="true">'
           + "".join(kept) + "</svg>\n")
    (OUT / "start-background.svg").write_text(out, encoding="utf-8")
    print(f"start-background.svg: {len(out)} bytes, {len(kept)} of {len(paths)} paths kept")


if __name__ == "__main__":
    main()
