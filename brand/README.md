# EcoCharge brand assets

The single source for the logo and the two mascots on all four surfaces
(kiosk, admin, app, website). Each surface copies what it needs into its own
`public/` or `assets/` folder. Rules: `docs/planning/16-ui-overhaul-brief.md` §3.

Built 2026-09-19 from `docs/design-reference/brand/`: shapes from the deck
(`EcoCharge.pdf`), colours and spacing from the kiosk image.

## Logo — `logo/`

| File | Use |
|---|---|
| `ecocharge-logo.svg` | Lockup (leaf + wordmark) on light grounds. Leaf `#4C712D`, wordmark `#087830` (both measured from the image, 5.4:1 and 5.3:1 on cream). |
| `ecocharge-logo-on-dark.svg` | Lockup on dark grounds. Greens lifted (`#8DBB63` 8.7:1, `#3FCB78` 9.2:1 on `#0A0F0D`) and the bolt and vein **filled cream** — in the light file they are cut-outs, which read as a black gap on a dark ground. |
| `ecocharge-mark.svg`, `ecocharge-mark-on-dark.svg` | Leaf alone, square viewBox: favicon, app launcher icon, small headers. |
| `lockup.json` | Where the lockup sits in the 1080×1920 kiosk frame, for both start-page layouts. |

The tagline ("Recycle.Charge. A Greener Tomorrow") is **not** part of the SVG —
it is live text, so it scales and themes with the page.

- Wordmark: the deck's vector glyph outlines, at 1:1 with the image (492 × 92).
- Mark: vtracer trace of `logo-mark.png` (IoU 0.993 against the source at 500 px).
- Placement: the image puts the leaf ~41 px nearer the wordmark than the deck;
  fitted by overlap. Rendered over the image's own logo: ink IoU 0.968.
- No raster, no `<mask>`. **Never ship `logo-lockup-from-deck.svg`** — its leaf
  is a raster behind a mask and MuPDF draws it as a black square.

Rebuild: `python brand/tools/build_logo.py`

## Mascots — `mascot/`

| File | Use |
|---|---|
| `mascot-default.png` / `.webp` | The default mascot (1046 × 889). |
| `mascot-easter-egg.png` / `.webp` | The 1-in-100 easter egg (884 × 1028). Roll rules: brief §3.4. |
| `placement.json` | Where each sits in the 1080×1920 kiosk frame, and the bottom sheet's top edge as a polynomial so the kiosk draws its sheet on the same curve. |

**Both are cut at the waist in the source — there is no lower body.** Every
placement hides the bottom edge behind a container, card or sheet, or crops
head-and-shoulders into a circle. Never let the bottom edge float.

How they were cut, and why each step exists: the docstring of
`tools/mascot_cutouts.py`. Rebuild: `python brand/tools/mascot_cutouts.py`.

## Checks — every time any file here changes (brief §3.2)

1. `python ops/check-image-edges.py brand/mascot --allow bottom` (and the
   logo, rasterised) — no cut edge except the intended waist, no halo.
2. Look at it on light **and** dark at 2×: hair strands, fingertips, the
   bottle cap, the bolt.
3. Screenshot the page it sits on — CSS can cut a perfect asset.

Last run 2026-09-19: all eight files pass step 1; step 2 done on 2× crops of
hair, fingers, bottle, neck gaps, the waist cut and the bolt.
