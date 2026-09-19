"""Region-by-region overlay of a kiosk /start screenshot against the reference image.

usage: python overlay_measure.py REF.png OURS.png [--easter]
Prints each region's ink box in both, and the worst edge offset. Gate: +-16 px.
"""
import sys
import numpy as np
from PIL import Image

ref_p, ours_p = sys.argv[1], sys.argv[2]
easter = "--easter" in sys.argv


def load(p):
    return np.asarray(Image.open(p).convert("RGB")).astype(int)


def near(a, hexc, tol):
    c = np.array([int(hexc[i:i + 2], 16) for i in (1, 3, 5)])
    return np.abs(a - c).sum(-1) < tol


def green_ink(a):
    return (a[..., 1] > a[..., 0] + 30) & (a.mean(-1) < 150)


def box(mask, x0, y0, x1, y1):
    m = mask[y0:y1, x0:x1]
    ys, xs = np.nonzero(m)
    if len(ys) == 0:
        return None
    return (int(xs.min() + x0), int(ys.min() + y0), int(xs.max() + x0), int(ys.max() + y0))


def regions(a):
    g = green_ink(a)
    out = {}
    if easter:
        out["logo"] = box(g | near(a, "#4C712D", 40), 380, 0, 1080, 158)
        out["tagline"] = box(g, 495, 158, 1075, 205)  # clear of the leaf tip and the wordmark's descender
    else:
        out["logo"] = box(g | near(a, "#4C712D", 40), 200, 30, 880, 206)
        out["tagline"] = box(g, 300, 208, 900, 256)
    out["welcome"] = box(g, 200, 1200, 870, 1320)
    out["body line 1"] = box(g, 250, 1334, 830, 1375)
    out["body line 2"] = box(g, 250, 1376, 830, 1416)
    pill = near(a, "#096834", 36)
    out["cta pill"] = box(pill, 250, 1420, 830, 1560)
    pb = out["cta pill"]
    if pb:
        white = a.min(-1) > 200
        inner = np.zeros_like(white)
        inner[pb[1] + 6:pb[3] - 6, pb[0] + 20:pb[2] - 20] = True
        out["cta icon"] = box(white & inner, pb[0], pb[1], pb[0] + 120, pb[3])
        out["cta label"] = box(white & inner, pb[0] + 120, pb[1], pb[2], pb[3])
    badge = near(a, "#4A922D", 45)
    for i, cx in enumerate((132, 469, 813)):
        out[f"badge {i + 1}"] = box(badge, cx - 45, 1570, cx + 45, 1660)
    step = near(a, "#E6F6DD", 14) | near(a, "#D7EBD0", 14)
    for i, cx in enumerate((215, 552, 896)):
        # chord at y=1700: the reference circle is a blurry paste with a badge on it; this row is clean
        out[f"circle {i + 1}"] = box(step, cx - 110, 1700, cx + 110, 1701)
        out[f"icon {i + 1}"] = box(g | near(a, "#398C4C", 40), cx - 70, 1600, cx + 70, 1735)
        out[f"label {i + 1}"] = box(g, cx - 110, 1745, cx + 110, 1800)
    for i, cx in enumerate((390, 715)):
        out[f"chevron {i + 1}"] = box(g, cx - 40, 1630, cx + 40, 1715)
    out["footer text"] = box(g, 205, 1838, 880, 1885)
    # rules: anything clearly darker than the sheet around them (the JPEG
    # renders them grey-green, so a colour match misses them)
    sheet = np.median(a[1830:1840, 300:800].reshape(-1, 3), axis=0)
    rule = np.abs(a - sheet).sum(-1) > 100
    out["rule left"] = box(rule, 90, 1845, 205, 1870)
    out["rule right"] = box(rule, 890, 1845, 1010, 1870)
    return out


def sheet_edge(a):
    band = near(a, "#E4F2D9", 24)
    res = {}
    for x in (120, 240, 360, 540, 720, 840, 960):
        ys = np.nonzero(band[1140:1400, x])[0]
        res[x] = int(ys[0] + 1140) if len(ys) else None
    return res


R, O = load(ref_p), load(ours_p)
rr, oo = regions(R), regions(O)
worst = 0
print(f"{'region':14s} {'reference (x0,y0,x1,y1)':28s} {'ours':28s}  max|d|")
for k in rr:
    a, b = rr[k], oo.get(k)
    if a is None or b is None:
        print(f"{k:14s} {str(a):28s} {str(b):28s}  MISSING")
        worst = 999
        continue
    d = max(abs(p - q) for p, q in zip(a, b))
    worst = max(worst, d)
    flag = "" if d <= 16 else "  <-- over 16"
    print(f"{k:14s} {str(a):28s} {str(b):28s}  {d:4d}{flag}")
se_r, se_o = sheet_edge(R), sheet_edge(O)
print("sheet band top by column (ref -> ours):", {x: (se_r[x], se_o[x]) for x in se_r})
dm = [abs(se_r[x] - se_o[x]) for x in se_r if se_r[x] and se_o[x]]
print(f"sheet edge max |d| {max(dm) if dm else 'n/a'}")
print(f"WORST REGION OFFSET: {worst} px  ->  {'PASS (<=16)' if worst <= 16 else 'FAIL'}")
