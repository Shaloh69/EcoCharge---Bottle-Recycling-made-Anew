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

## Video — `video/` (brief §3.5 V1)

| File | Use |
|---|---|
| `idle-welcome.webm` | The idle video: Buer, full-body, keyed out, 1080×1920, 24 fps, 10.46 s, VP9 **with alpha** + Opus. The kiosk's Edge plays this, on the cream design. |
| `idle-welcome.mp4` | Fallback: the same frames composited on the kiosk cream `#FCF9F3`, H.264 + AAC. |
| `idle-welcome-poster.webp` | Frame 0 with alpha, for the `<video poster>`. |
| `idle-welcome.json` | Size, frame count, the loop's construction, speech timings, and **`rightEdgeFlush`**. |

Built 2026-09-20 from `docs/design-reference/brand/video/idle-welcome-source.mp4`
with all four fixes the user chose: trimmed before her bottle vanishes and
looped seamlessly (forward 0–207, a 5-frame RIFE bridge, 38–1 reversed, so it
wraps to frame 0), keyed off black, upscaled with an anime model, and the
corner AI mark un-blended out. "Shall we begin?" is kept, moved onto the
reversed frames where her mouth moves. Every step and why: the docstring of
`tools/idle_video.py`. Rebuild: `python brand/tools/idle_video.py`.

**Place it with its right edge on the screen's right edge.** Her fingertips
leave the source frame on the right in output frames 0–31 and 220–250;
nothing can recover them, so — like the mascots' waist cut — the page hides
that edge behind the screen edge. Everything else has clearance (soles ≥ 7 px,
hair ≥ 6 px).

**Credit:** the animation and voice are AI-generated, and the AI mark was
removed at the user's request, so the about page says so.

Checks run 2026-09-20: `check-image-edges.py` on every 6th frame plus the last
— 31 strict frames and 12 fingertip frames (right edge allowed) — 0 failed;
loop seam 0.36 against a median frame step of 1.53; alpha verified by decoding
the WebM back (`alpha_mode 1`, alpha 0–255); audio −16.2 LUFS / −1.8 dBTP;
frames viewed on cream and dark, with 2× crops of hair, heel and frills.
Known and accepted: in the 5-frame bridge (≈ 0.2 s) her lower hand is briefly
translucent as it swings — an interpolation ghost that reads as motion blur.

## Checks — every time any file here changes (brief §3.2)

1. `python ops/check-image-edges.py brand/mascot --allow bottom` (and the
   logo, rasterised) — no cut edge except the intended waist, no halo.
2. Look at it on light **and** dark at 2×: hair strands, fingertips, the
   bottle cap, the bolt.
3. Screenshot the page it sits on — CSS can cut a perfect asset.

Last run 2026-09-19: all eight files pass step 1; step 2 done on 2× crops of
hair, fingers, bottle, neck gaps, the waist cut and the bolt.
