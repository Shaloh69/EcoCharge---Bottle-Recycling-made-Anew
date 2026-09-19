"""Check image assets for cut edges and background-removal halos.

Written 2026-09-19 on the user's standing rule for the UI overhaul
(docs/planning/16-ui-overhaul-brief.md): "check every image so that it
doesn't have any cut edges - re-verify always".

Why a script and not just a look: the only cut-out source we have for the two
mascots is a FLATTENED composite (the maid PNG carries an alpha channel that is
255 everywhere; the suit image is a JPEG). Every mascot and logo asset will be
cut out by hand or by a tool, and the two ways that goes wrong are both easy to
miss by eye at normal zoom:

  1. CUT EDGE - the subject touches the border of its own canvas, meaning a
     hand, the ponytail or the bottle was trimmed off by the crop. On a
     transparent asset that is visible in the alpha channel: any opaque pixel
     sitting on the outermost row or column.
  2. HALO - a pale fringe left from the cream background, invisible on the
     cream kiosk and glaring on the dark admin console. Semi-transparent pixels
     whose colour is near-white are the signature.

Usage
  python ops/check-image-edges.py FILE_OR_DIR [...]
  python ops/check-image-edges.py assets/mascot.png --allow bottom
      --allow EDGE    edge(s) where touching is intended (repeatable), e.g.
                      the mascot is deliberately cut at the waist by the
                      kiosk's bottom sheet: --allow bottom
      --strict        also fail on OPAQUE images and on halos

Exit status: 0 clean, 1 at least one failure, 2 bad usage.

This does not replace looking. It replaces NOT looking: run it, then view the
asset on both a light and a dark background at 2x, then view the page it sits
on, because CSS (overflow:hidden, object-fit:cover) can cut a perfect asset.
"""

import argparse
import pathlib
import sys

from PIL import Image

EXTS = {".png", ".webp", ".gif", ".avif", ".jpg", ".jpeg"}
EDGES = ("top", "bottom", "left", "right")
# An edge pixel counts as "content" above this alpha. Anti-aliasing leaves a
# few near-zero values at silhouettes that are not a real cut.
ALPHA_CONTENT = 24
# A fringe pixel is "halo" when it is partly transparent but almost white.
HALO_MIN_RGB_SUM = 690
HALO_WARN_FRACTION = 0.02


def edge_hits(alpha):
    w, h = alpha.size
    px = alpha.load()
    lines = {
        "top": [(x, 0) for x in range(w)],
        "bottom": [(x, h - 1) for x in range(w)],
        "left": [(0, y) for y in range(h)],
        "right": [(w - 1, y) for y in range(h)],
    }
    return {e: sum(1 for p in pts if px[p] > ALPHA_CONTENT) for e, pts in lines.items()}


def margins(alpha):
    """Distance in px from the content's bounding box to each canvas edge."""
    box = alpha.point(lambda a: 255 if a > ALPHA_CONTENT else 0).getbbox()
    if box is None:
        return None
    w, h = alpha.size
    return {"top": box[1], "left": box[0], "bottom": h - box[3], "right": w - box[2]}


def halo_fraction(img):
    rgba = img.convert("RGBA")
    fringe = light = 0
    # get_flattened_data replaces getdata from Pillow 12; fall back for older.
    data = rgba.get_flattened_data() if hasattr(rgba, "get_flattened_data") else rgba.getdata()
    for r, g, b, a in data:
        if 0 < a < 255:
            fringe += 1
            if r + g + b >= HALO_MIN_RGB_SUM:
                light += 1
    return (light / fringe) if fringe else 0.0, fringe


def check(path, allow, strict):
    img = Image.open(path)
    has_alpha = "A" in img.getbands() or img.mode == "P" and "transparency" in img.info
    if has_alpha:
        alpha = img.convert("RGBA").getchannel("A")
        lo, _ = alpha.getextrema()
        if lo == 255:
            has_alpha = False  # an alpha channel that is opaque everywhere carries nothing

    if not has_alpha:
        status = "FAIL" if strict else "WARN"
        print(f"  {status}  {path}  OPAQUE {img.size[0]}x{img.size[1]} - a flattened image, "
              "not a cut-out; cannot be checked for cut edges by transparency")
        return strict

    alpha = img.convert("RGBA").getchannel("A")
    hits = edge_hits(alpha)
    cut = [e for e in EDGES if hits[e] and e not in allow]
    allowed = [e for e in EDGES if hits[e] and e in allow]
    m = margins(alpha)
    frac, fringe = halo_fraction(img)
    halo = frac >= HALO_WARN_FRACTION

    bad = bool(cut) or (strict and halo)
    status = "FAIL" if bad else ("WARN" if halo else "OK  ")
    detail = []
    if cut:
        detail.append("CUT on " + ", ".join(f"{e} ({hits[e]} px)" for e in cut))
    if allowed:
        detail.append("touches allowed " + ", ".join(allowed))
    if m:
        detail.append("margin t/r/b/l = {top}/{right}/{bottom}/{left}px".format(**m))
    if halo:
        detail.append(f"light halo: {frac:.1%} of {fringe} fringe px are near-white")
    print(f"  {status}  {path}  " + "; ".join(detail))
    return bad


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("paths", nargs="+")
    ap.add_argument("--allow", action="append", default=[], choices=EDGES)
    ap.add_argument("--strict", action="store_true")
    a = ap.parse_args()

    files = []
    for p in map(pathlib.Path, a.paths):
        if p.is_dir():
            files += sorted(f for f in p.rglob("*") if f.suffix.lower() in EXTS)
        elif p.is_file():
            files.append(p)
        else:
            print(f"no such file or directory: {p}", file=sys.stderr)
            return 2
    if not files:
        print("no images found", file=sys.stderr)
        return 2

    failed = sum(check(f, set(a.allow), a.strict) for f in files)
    print(f"{len(files)} checked, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
