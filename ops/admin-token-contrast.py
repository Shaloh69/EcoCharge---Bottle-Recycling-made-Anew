#!/usr/bin/env python3
"""Contrast check for the admin console's token layer (brief 16 §4, T4).

Parses the token objects out of client/web_console/lib/mantineTheme.ts (the
real file, not a copy of its values) and checks every pair a person can read:
body text needs 4.5:1, controls' edges and large text 3.0:1. Exits 1 on any
failure, so it can gate a commit:

    python ops/admin-token-contrast.py
"""
import re
import sys
from pathlib import Path

SRC = Path(__file__).resolve().parent.parent / "client/web_console/lib/mantineTheme.ts"


def lin(c):
    c /= 255
    return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4


def lum(h):
    h = h.lstrip("#")[:6]
    r, g, b = (int(h[i:i + 2], 16) for i in (0, 2, 4))
    return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b)


def cr(a, b):
    la, lb = lum(a), lum(b)
    if la < lb:
        la, lb = lb, la
    return (la + 0.05) / (lb + 0.05)


def block(name):
    m = re.search(r"export const %s: EcTokens = \{(.*?)\n\};" % name, SRC.read_text(encoding="utf-8"), re.S)
    if not m:
        sys.exit("cannot find %s in %s" % (name, SRC))
    return dict(re.findall(r"(\w+):\s*\"(#[0-9A-Fa-f]{6,8})\"", m.group(1)))


BODY, UI = 4.5, 3.0
failures = 0

for scheme in ("darkTokens", "lightTokens"):
    t = block(scheme)
    grounds = ["bg", "panel", "raised"]
    pairs = []
    for fg in ("text", "text2", "muted", "primaryText", "heading"):
        for g in grounds:
            pairs.append((fg, g, BODY))
    for fam in ("primary", "warn", "bad", "info"):
        soft = fam + "Soft"
        text = "primaryText" if fam == "primary" else fam + "Text"
        for g in ("panel", "raised", soft):
            pairs.append((text, g, BODY))
    # copy is set over the decorative blobs (login panel, page headers)
    for fg in ("text", "heading", "primaryText"):
        for g in ("blobA", "blobB"):
            pairs.append((fg, g, BODY))
    pairs.append(("onPrimary", "primary", BODY))
    pairs.append(("onBad", "bad", BODY))
    pairs.append(("onPrimary", "primaryHover", BODY))
    for g in grounds:
        pairs.append(("edge", g, UI))
        pairs.append(("primary", g, UI))
    print("\n== %s ==" % scheme)
    for fg, bg, need in pairs:
        r = cr(t[fg], t[bg])
        ok = r >= need
        failures += 0 if ok else 1
        print("  %-4s %-12s on %-12s %5.2f  (need %.1f)  %s" % ("ok" if ok else "FAIL", fg, bg, r, need, "" if ok else "<<<"))

print("\n%s" % ("FAILED: %d pair(s)" % failures if failures else "all pairs pass"))
sys.exit(1 if failures else 0)
