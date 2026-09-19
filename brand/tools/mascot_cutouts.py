"""Cut the two mascots out of the flattened kiosk images (brief 16 §3.2).

Both sources are flattened composites (the PNG's alpha is 255 everywhere, the
other is a JPEG), so every cut-out is made by background removal:

  1. isnet-anime (rembg) segments the character.
  2. The kiosk's bottom sheet cuts both mascots at the waist in the source.
     Its top edge is measured per column (one pale-green band, the same curve
     in both images to within 1-2 px) and the figure is clipped 3 px above it
     with sub-pixel coverage, so the cut is anti-aliased rather than stepped.
  3. Pale-green pixels within 12 px of the cut are the sheet's outline stroke
     on steep parts of the curve; they go. The apron is neutral white
     (G-R -3.8, G-B -3.9), so the rule cannot touch it.
  4. Semi-transparent pixels whose colour IS background (a 16-colour palette
     learned from what the model rejected) go - the suit mascot kept a
     grey-green ghost of the hill beside his fingertip otherwise.
  5. Keep the largest body; the model's alpha is 250-254 across the body, so
     it is renormalised and the core made opaque. Holes under 60 px are
     filled; real gaps between hair locks are 100+ px and stay open.
  6. Edge alpha is re-estimated from colour (C = aF + (1-a)B, F = nearest
     opaque pixel, B = nearest background pixel). The model over-states alpha
     on line art: a fingertip outline pixel came back 0.89 opaque and light
     pink, i.e. a halo on dark grounds; the estimate is 0.51.
  7. Edge colour is un-blended against the local background, then cropped
     with 16 px of margin on three sides. The bottom is the intended cut.

Outputs (brand/mascot/): mascot-default.{png,webp}, mascot-easter-egg.{png,webp},
placement.json (where each sits in the 1080x1920 kiosk frame, and the sheet
curve as a polynomial so the kiosk can draw its sheet on the same line).

Run from the repo root:  python brand/tools/mascot_cutouts.py
Then:  python ops/check-image-edges.py brand/mascot --allow bottom
Needs: pillow numpy opencv-python scipy "rembg[cpu]" (downloads isnet-anime, 176 MB, once)
"""
import json
import pathlib

import cv2
import numpy as np
from PIL import Image
from rembg import new_session, remove
from scipy import ndimage as ndi

ROOT = pathlib.Path(__file__).resolve().parents[2]
REF = ROOT / "docs" / "design-reference" / "brand"
OUT = ROOT / "brand" / "mascot"
SOURCES = [
    # key, output name, source, crop box handed to the model
    ("default", "mascot-default", "kiosk-start-default-mascot.png", (0, 280, 1080, 1320)),
    ("easterEgg", "mascot-easter-egg", "kiosk-start-easter-egg-mascot.jpg", (0, 150, 1080, 1320)),
]
BAND = np.array([228, 242, 217])


def sheet_edge(rgb):
    """Per-column top of the sheet's pale-green band, plus a degree-6 fit."""
    H, W = rgb.shape[:2]
    raw = []
    for x in range(W):
        found = None
        for y in range(1100, 1340):
            if np.abs(rgb[y, x] - BAND).sum() < 24 and all(np.abs(rgb[y + k, x] - BAND).sum() < 40 for k in range(1, 7)):
                found = y
                break
        raw.append(found)
    t = np.array([v if v is not None else -1 for v in raw])
    xs = np.arange(W)[t > 0]
    ys = t[t > 0]
    p = np.polyfit(xs, ys, 6)
    keep = np.abs(ys - np.polyval(p, xs)) < 6
    p = np.polyfit(xs[keep], ys[keep], 6)
    return raw, p


def cut_out(rgb, model, raw, p, box):
    H, W = rgb.shape[:2]
    alpha = model.copy()
    c = np.array([min(raw[x], np.polyval(p, x)) if (raw[x] is not None and abs(raw[x] - np.polyval(p, x)) < 6)
                  else np.polyval(p, x) for x in range(W)], float)
    c = ndi.gaussian_filter1d(c, 2.0) - 3.0
    yy = np.arange(H)[:, None]
    cover = np.clip(c[None, :] - yy, 0, 1)
    alpha *= cover
    below = cover <= 0

    R, G, B = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    zone = (~below) & (yy >= (c[None, :] - 12))
    alpha[zone & ((R + G + B) / 3 > 185) & (G - R > 4) & (G - B > 6)] = 0

    region = np.zeros((H, W), bool)
    region[box[1]:box[3], box[0]:box[2]] = True
    bgpx = rgb[region & (model < 0.02) & ~below]
    sel = bgpx[np.random.default_rng(0).choice(len(bgpx), min(60000, len(bgpx)), replace=False)].astype(np.float32)
    _, _, centres = cv2.kmeans(sel, 16, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 50, 0.5), 3,
                               cv2.KMEANS_PP_CENTERS)
    semi = (alpha > 0) & (alpha < 0.95)
    d = np.min(np.linalg.norm(rgb[semi][:, None, :] - centres[None, :, :], axis=2), axis=1)
    idx = np.argwhere(semi)[d < 20]
    alpha[idx[:, 0], idx[:, 1]] = 0

    solid = (alpha > 0.5).astype(np.uint8)
    _, lab, st, _ = cv2.connectedComponentsWithStats(solid, 8)
    big = 1 + np.argmax(st[1:, cv2.CC_STAT_AREA])
    alpha *= cv2.dilate((lab == big).astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (15, 15))).astype(bool)

    alpha = np.clip(alpha / 0.96, 0, 1)
    solid = alpha > 0.5
    holes = ndi.binary_fill_holes(solid) & ~solid
    hl, hn = ndi.label(holes)
    sizes = ndi.sum(holes, hl, range(1, hn + 1))
    solid |= np.isin(hl, 1 + np.nonzero(sizes < 60)[0])
    core = cv2.erode(solid.astype(np.uint8), cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5))).astype(bool)
    alpha[core] = 1.0

    bgmask = (model < 0.02) & ~below
    _, (by, bx) = ndi.distance_transform_edt(~bgmask, return_indices=True)
    _, (fy, fx) = ndi.distance_transform_edt(~(alpha >= 1.0), return_indices=True)
    Bc = rgb[by, bx]
    fb = rgb[fy, fx] - Bc
    n2 = (fb ** 2).sum(-1)
    est = np.clip(((rgb - Bc) * fb).sum(-1) / np.maximum(n2, 1), 0, 1)
    reliable = (alpha > 0) & (alpha < 1) & ~core & (n2 > 80 ** 2)
    alpha[reliable] = np.minimum(alpha[reliable], est[reliable]) * cover[reliable]
    alpha[alpha < 0.03] = 0

    fr = (alpha > 0) & (alpha < 1)
    a3 = alpha[..., None]
    fg = rgb.copy()
    un = (rgb - (1 - a3) * Bc) / np.clip(a3, 0.08, 1)
    fg[fr] = np.clip(un[fr], 0, 255)

    ys, xs = np.nonzero(alpha > 0)
    x0, x1 = max(0, xs.min() - 16), min(W, xs.max() + 17)
    y0, y1 = max(0, ys.min() - 16), ys.max() + 1
    rgba = np.dstack([fg, alpha * 255]).round().clip(0, 255).astype(np.uint8)[y0:y1, x0:x1]
    return Image.fromarray(rgba, "RGBA"), (int(x0), int(y0), int(x1 - x0), int(y1 - y0))


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    session = new_session("isnet-anime")
    placement = {"frame": [1080, 1920]}
    for key, name, fn, box in SOURCES:
        rgb8 = Image.open(REF / fn).convert("RGB")
        rgb = np.asarray(rgb8).astype(float)
        model = np.zeros(rgb.shape[:2], float)
        mask = remove(rgb8.crop(box), session=session, only_mask=True)
        model[box[1]:box[3], box[0]:box[2]] = np.asarray(mask.convert("L")).astype(float) / 255
        raw, p = sheet_edge(np.asarray(rgb8).astype(int))
        img, (x, y, w, h) = cut_out(rgb, model, raw, p, box)
        img.save(OUT / f"{name}.png", optimize=True)
        img.save(OUT / f"{name}.webp", quality=90, method=6)
        placement[key] = {"file": name, "x": x, "y": y, "w": w, "h": h,
                          "sheetEdgePoly": [float(v) for v in p]}
        print(f"{name}: {w}x{h} at ({x},{y}); sheet edge y at x=540: {np.polyval(p, 540):.1f}")
    (OUT / "placement.json").write_text(json.dumps(placement, indent=2) + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
