"""Where to put a waist-cut mascot on a kiosk page so the cut stays hidden.

Both mascot stills are cut at the waist in the source (brief 16 §3.2), along
the start-page sheet's curve at full size. Every other kiosk page raises that
sheet (brand: components/kiosk/SheetBackdrop.tsx, `crest`) and usually shows
the mascot smaller, and a scaled cut no longer follows the page's curve: at
the sides, where the curve drops, the cut edge floats above the sheet. Found
on /auth 2026-09-20 - Buer's skirt edge and the suit's jacket both showed.

For a given scale and left edge this prints the smallest `top` at which every
column that ends at the waist cut reaches below the page's sheet band, and how
close the lowest NATURAL edge (the suit's fingertips, which touch the sheet
line even in the source) comes to that band. A negative clearance means that
edge is hidden behind the sheet.

    python brand/tools/place_mascot.py --mascot default --scale 0.6 --left 434 --crest 830
    python brand/tools/place_mascot.py --mascot easterEgg --scale 0.6 --search --crest 830

The kiosk draws the band 6 px above the curve (SheetBackdrop, /start).
"""
import argparse
import json
import pathlib

import numpy as np
from PIL import Image

ROOT = pathlib.Path(__file__).resolve().parents[2]
PL = json.loads((ROOT / "brand" / "mascot" / "placement.json").read_text(encoding="utf-8"))
FILES = {"default": "mascot-default.png", "easterEgg": "mascot-easter-egg.png"}
POLY = np.array(PL["default"]["sheetEdgePoly"])
START_CREST = float(np.polyval(POLY, 540))


def band_top(x, crest):
    return np.polyval(POLY, x) + (crest - START_CREST) - 6


def columns(key):
    """(x, lowest opaque row) per column, split into waist-cut and natural edges."""
    a = np.asarray(Image.open(ROOT / "brand" / "mascot" / FILES[key]).convert("RGBA"))[..., 3]
    ox, oy, sp = PL[key]["x"], PL[key]["y"], PL[key]["sheetEdgePoly"]
    cut, nat = [], []
    for xc in range(a.shape[1]):
        rows = np.nonzero(a[:, xc] > 8)[0]
        if len(rows):
            b = int(rows.max())
            (cut if b >= np.polyval(sp, ox + xc) - oy - 12 else nat).append((xc, b))
    return a.shape, cut, nat


def place(key, scale, left, crest):
    (h, w), cut, nat = columns(key)
    top = max(band_top(left + scale * xc, crest) + 2 - scale * b for xc, b in cut)
    low = [(xc, b) for xc, b in nat if b > 0.8 * h]  # natural edges near the bottom
    clear = min((band_top(left + scale * xc, crest) - (top + scale * b) for xc, b in low), default=None)
    return top, clear, w * scale, h * scale


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--mascot", choices=FILES, required=True)
    ap.add_argument("--scale", type=float, required=True)
    ap.add_argument("--crest", type=float, required=True, help="the page's sheet crest (y at x=540)")
    ap.add_argument("--left", type=float)
    ap.add_argument("--search", action="store_true", help="try every left edge, best clearance first")
    a = ap.parse_args()
    if a.search:
        (h, w), _, _ = columns(a.mascot)
        rows = []
        for left in range(0, int(1080 - w * a.scale) + 1, 10):
            top, clear, mw, mh = place(a.mascot, a.scale, left, a.crest)
            rows.append((clear if clear is not None else 99, left, top, mw))
        for clear, left, top, mw in sorted(rows, reverse=True)[:8]:
            print(f"left {left:4d}  top {top:6.1f}  right edge {left + mw:6.1f}  "
                  f"visible above crest {a.crest - top:5.0f}  natural-edge clearance {clear:5.1f}")
        return
    top, clear, mw, mh = place(a.mascot, a.scale, a.left, a.crest)
    print(f"{a.mascot}: box {mw:.0f}x{mh:.0f} at left {a.left:.0f}; minimum top {top:.1f} "
          f"(figure visible {a.crest - top:.0f} px above the crest); "
          f"natural-edge clearance {'n/a' if clear is None else f'{clear:.1f} px'}")


if __name__ == "__main__":
    main()
