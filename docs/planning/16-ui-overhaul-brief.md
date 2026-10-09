# 16 — UI Overhaul Brief: MANDATORY RULES

**Authority.** Written 2026-09-19 from the user's direct instructions, gathered
over one session and made mandatory in their words: *"in the next session all i
said also on the past with the Proper Layouting and redo of all designs are
MANDATORY RULES to follow."* Where this brief and `02-design-mandate.md`
disagree, **this brief wins** (the conflicts are listed in §9). Everything the
mandate says that this brief does not contradict still applies.

**This brief and its sessions are for the UI redo ONLY** (user, 2026-09-19:
*"THIS IS ONLY FOR THIS PURPOSE ONLY"*). The session that finishes the redo
writes the next phase's starting prompt, `18-debug-and-physical-test-start-prompt.md`
(Debugging and Physical Testing of the System), as its last act — see the
handoff section of `17-ui-session-start-prompt.md`.

**Scope of the next session: UI ONLY.** No firmware, bridge or infra work —
except restoring a service that is down, because a page cannot be
screenshot-verified against a dead instance (the brownout rule still stands).

**The ready-to-paste starting prompt is `17-ui-session-start-prompt.md`.**
**Start every UI session by reading this file, then `ops/ui-audit.sh`'s output,
then the page you are about to rebuild.** Do not re-derive anything below from
chat history; it was measured, not remembered.

---

## 1. The rules

| # | Rule (user's instruction) | What it means in practice |
|---|---|---|
| **R1** | **"This is a Full REVAMP REDO not just an improvement of the old one."** | Every page is rebuilt from its reference. An existing component survives only if it passes that page's gate (§5) unchanged — never because it "already works". |
| **R2** | **Proper layouting.** | A layout inventory per page (regions, grid, spacing) taken from the reference, reproduced deliberately — §5 step 3. |
| **R3** | **Screen responsiveness.** | Every web page passes at 390×844, 768×1024 and 1440×900; the app at 360×800, 390×844, 412×915; the kiosk at 1080×1920 only. No horizontal scroll, overlap or clipping at any of them. |
| **R4** | **UI animations.** | Rule B8 in §6. Every page has entrance, press feedback and one ambient motion, all off under reduced motion. |
| **R5** | **"Find a Real Usable Template online and do a Playwright Session to compare One page to that page. Copying not just the Layout but also the components the UI Elements that will be useful. Do this one page at a time. Check if that page passes then continue to the next page."** | The loop in §5. A page is not "done" until its gate passes; the next page does not start before that. |
| **R6** | **"Do that in all surfaces":** Kiosk, App, Admin, Website. | 52 pages in all (§7; 48 until the 2026-10-03 guest pages). Same loop everywhere. |
| **R7** | **The two mascots in the images are "the two real Mascots" — use them everywhere** (kiosk, admin, phone app, website): **"If you can fit a mascot put it in."** | They replace every previous mascot, including the deck's. Placement matrix in §3.3. |
| **R8** | **"The Male Mascot is an easter egg where 1 in every 100 triggers it to show."** | §3.4. One cryptographically random roll per mascot appearance. |
| **R9** | **"I want this Exact Layout in the image as the Starting Page in the Kiosk — exact Color Scheming, exact Fonts and Icons. Find these online or just take it out of the image."** | §2 is the measured spec. Acceptance is a pixel overlay against the image, not an impression. |
| **R10** | **"Check every image so that it don't have any cut edges — re-verify always."** | §3.2: `ops/check-image-edges.py` on every asset, then a visual check on light and dark, then a check of the page it sits on. Every time an asset changes. |
| **R11** | **"The Logo is present in this image — use that everywhere."** | The leaf-and-bolt mark plus the wordmark, vectorised once (§3.1), used on all four surfaces and as the app's launcher icon. |
| **R12** | **"The app still does not use the name EcoCharge, it still has flutter-app."** | §8. Every name a person can see says EcoCharge. |
| **R13** | **"Theming is still not properly implemented."** | §4. Tokens only, both themes authored, a theme switcher where the mandate promises one. `ops/ui-audit.sh --strict` is the objective half of the check. |
| **R14** | **"The UI is Bland — I want you to follow specific rules for that."** | §6, rules B1–B11. Each is checkable on a screenshot. |

---

## 2. Kiosk start page — measured from the image (R9)

**Sources:** `docs/design-reference/brand/kiosk-start-default-mascot.png`
(default) and `kiosk-start-easter-egg-mascot.jpg` (the 1-in-100 variant). Both
are **1080×1920 — exactly the kiosk panel**, so the kiosk's own screenshot can
be overlaid on them pixel for pixel. That overlay is the acceptance test.

### 2.1 Colour (median of real pixels, not eyeballed)

| Role in the image | Hex | Contrast |
|---|---|---|
| Page ground (cream) | `#FCF9F3` | — |
| Bottom sheet | `#F9FEF7` | — |
| Organic blobs / hills | `#8ED48C`, darker tone `#83BF77` | decorative only (1.67:1 on cream — never text) |
| Step circle | `#E8F6DD` | — |
| **Primary action (CTA pill)** | **`#096834`**, label `#FFFFFF` | white on it **6.90:1 AA** |
| Heading ink ("Welcome!") | `#055923` | 8.35:1 on sheet, AA |
| Brand ink (wordmark, tagline, body, footer) | `#087830` | 5.34:1 on cream, 5.49:1 on sheet, AA |
| Accent ink (handwritten callout) | `#056832` | AA |
| Step icon ink | `#146939` | — |
| Step label ink | `#186740` | 6.11:1 on circle, AA |
| Logo leaf (olive) | `#4C712D` | 5.39:1 on cream, AA |
| Footer rule lines | `#398C4C` | 4.09:1 (non-text, passes 3:1) |

**Every text pair in the image passes WCAG AA.** The mandate's old
`eco-green-500 #16A34A` with white text on it is 3.30:1 and fails for body
text — so adopting the image's palette also fixes a real accessibility gap.

### 2.2 Layout (approximate px in the 1080×1920 frame — the overlay decides)

| Region | Where | Notes |
|---|---|---|
| Logo: leaf mark + "EcoCharge" wordmark | **measured** x 234–833, y 54–204, **centred** | Easter-egg variant is **right-aligned and higher** — measured logo x 413–1012, y 14–164, tagline y 160–194 ending x ≈ 1050 — so it clears his hair. Both images specify their own layout; do not force one onto the other. |
| Tagline "Recycle.Charge. A Greener Tomorrow" | y 210–245 | brand ink |
| Top-left organic blob | x 0–270, y 0–280 | two greens, soft curves |
| Mascot | x ≈ 50–1060, y ≈ 300 → sheet | **cut at the waist by the sheet, by design** (§3.2) |
| Handwritten callout "Recycle bottles big impact!" | x 795–1030, y 450–640, rotated ≈ −8° | underline swoosh; three short "emphasis" strokes at x 715–765, y 370–470 |
| Leaf sprigs (right) and green hill (left) | right x 880–1080 / y 1040–1260; left x 0–150 / y 1180–1400 | sit behind the sheet's edge |
| Bottom sheet, curved top | **measured 2026-09-19 per column** (was "crest ≈ 1110", 51 px off): a ~20 px pale-green band `#E4F2D9` whose top is y ≈ 1163 flat from x 360–660, 1167 at x 300 / 1166 at 720, 1195 at 180 / 1200 at 900, ≈ 1330 at both edges. Same curve in both images to 1–2 px. Degree-6 fit in `brand/mascot/placement.json` | fill `#F9FEF7` below the band |
| "Welcome!" | y 1220–1310, centred | heading ink, heavy condensed face |
| Body "Turn your empty bottles into charging credits." | y 1340–1405, two lines | brand ink |
| CTA pill "Touch to Proceed" | x 317–765, y 1447–1535, fully rounded | hand-tap icon at the left |
| Steps: Scan › Deposit › Charge | circle centres x ≈ 215 / 552 / 896, y ≈ 1665; ⌀ ≈ 170; number badge top-left of each; chevrons between | labels y 1755–1790 |
| Footer "Thank you for supporting a cleaner and greener campus!" | y 1840–1870 | rules either side, x 107–197 and 900–990 |

### 2.3 Two defects in the image — do NOT copy them

1. **The step strip is a pasted, low-resolution screenshot in its own grey
   rectangle.** Hard edges at x = 66 (sheet `#F9FEF7` → box `#F3FBEE`) and at
   y ≈ 1572 / 1807; the icons are visibly blurry with compression noise.
   **Rebuild it natively** — crisp vector icons, drawn straight on the sheet, no
   box. Cropping it out of the image would ship both the blur and the rectangle.
2. **The maid PNG looks transparent but is not**: it carries an alpha channel
   that is 255 everywhere. The suit image is a 115 KB JPEG. Both are flattened
   composites — every mascot cut-out must be made by background removal (§3.2).

### 2.4 Fonts — SETTLED by measurement 2026-09-19

Every candidate below (plus look-alikes) was rendered at every weight and scored
against the image's own text by ink overlap at matched height; the width ratio
at matched height is the strongest tell (a wrong family sets visibly wider or
narrower). Then checked by eye, rendered under the crop.

| Role | Use | Evidence |
|---|---|---|
| "Welcome!" | **Barlow Condensed 800** | width 1.001, IoU 0.60 (next family: width 1.23 or 1.06) |
| Tagline, body, footer | **IBM Plex Sans 400**, slight positive tracking | 500 measured width 0.997 but reads heavier than the image by eye; 400 is 0.976 narrow, so add tracking |
| CTA label, step labels | **Outfit 500** (labels may want 600) | width 1.000, IoU 0.51–0.54; near-identical by eye |
| Handwritten callout | **Traced from the image** — `brand/kiosk/callout.svg`, `callout-easter-egg.svg` | 21 hand fonts, with and without slant: best Delius + 0.12 slant at IoU 0.46. Not close, so traced per the rule below |

**Headings on the ADMIN console — decided by the user 2026-09-22: Barlow Condensed 600/700**, replacing the mandate's Space Grotesk (`02-design-mandate.md` §3). One face now heads the kiosk and the console; the app and the website take it when their turn comes. Barlow Condensed is narrow: at the sizes Space Grotesk was set to it reads about a fifth smaller, so every admin heading rule multiplies its size by `--ec-heading-scale` (1.18, `client/web_console/styles/globals.css`) and adds 0.01em tracking. Do not set a heading size in plain `rem` on the admin.

The candidate lists that were measured:

Identified by eye as *styles*; the family must be proven, not guessed. For each
text role, render every candidate at the mock's size and compare against the
crop (overlap/IoU). Pick the best; if none is close, trace that text from the image (the user allowed "take it out of the image").
The deck's own text is exported as unnamed Type 3 fonts, so it cannot name these fonts either — only the wordmark's shapes survive.

| Role | Style seen | Candidates (Google Fonts, free) |
|---|---|---|
| Wordmark "EcoCharge" | heavy geometric, single-storey *a* | **Settled — no font needed.** The deck stores it as vector glyph outlines, identical to the image's letterforms: use `logo-lockup-from-deck.svg` (§3.1) |
| "Welcome!" | heavy, condensed, squared-round | Exo 2 Black, Saira Condensed ExtraBold, Titillium Web Black, Barlow Condensed ExtraBold |
| Tagline, body, footer | humanist sans | Fira Sans, Noto Sans, Source Sans 3, IBM Plex Sans (already in the repo) |
| CTA label, step labels | clean geometric sans | Nunito, Quicksand, Poppins, DM Sans |
| Handwritten callout | casual script | Caveat (most likely), Kalam, Patrick Hand, Gochi Hand |

### 2.5 Icons — find online, one family, match by eye

| Icon | Look for |
|---|---|
| CTA hand-tap | Material Symbols Rounded `touch_app` / `ads_click`, Tabler `hand-click`, Phosphor `hand-tap` |
| Scan (bottle in scan brackets) | bottle glyph inside a `scan` corner frame (Tabler has both) |
| Deposit (recycling bin) | recycle symbol on a lidded bin (Material Symbols `recycling`, Tabler `recycle`) |
| Charge (horizontal battery + bolt) | Lucide `battery-charging` is horizontal — closest match |
| Chevrons | Lucide `chevron-right` |

Prefer the family already in the surface's dependencies. One family per surface, one stroke weight.

**Kiosk decision 2026-09-19: Tabler (`@tabler/icons-react` 3.47, MIT), installed.**
Lucide (the kiosk's old family) has no bottle and no recycling bin; Tabler has
`IconBottle`, `IconRecycle`, `IconBatteryCharging` (horizontal), `IconHandClick`,
`IconHandFinger`, `IconArchiveFilled`, `IconChevronRight`. Compose: Scan = four
corner brackets (drawn, lighter green) + `IconBottle`; Deposit = `IconArchiveFilled`
+ white `IconRecycle`; Charge = `IconBatteryCharging`. Lucide is removed from each
kiosk page as it is redone.

### 2.6 Step strip and sheet — measured 2026-09-19

- Step circles ⌀ ≈ 170 at x 215 / 552 / 896, y ≈ 1667, fill `#E6F6DD` with a
  faint darker ring `#D7EBD0`; labels below at y ≈ 1760–1782.
- Number badges ⌀ ≈ 52, centres ≈ (132, 1614) / (469, 1614) / (813, 1614),
  fill **`#4A922D`**, white numeral.
- Chevrons `#107D4A`; icon inks: scan `#196F3E`, deposit bin `#086B34`,
  charge `#0F6E38` (all within the `#146939` family of §2.1).
- The sheet's top edge is in `brand/mascot/placement.json` (`sheetEdgePoly`).

### 2.7 Built so far (2026-09-19) — the art is ready, the page is not

`brand/` holds everything the page composes, each file in the 1080×1920 frame's
own coordinates so the stack overlays the image: `logo/` (+ `lockup.json`, both
layouts), `mascot/` (+ `placement.json`), `kiosk/start-background.svg`,
`kiosk/callout.svg`, `kiosk/callout-easter-egg.svg`. **Routing decided**: the
image is built at `/start` and `/` redirects there server-side, so the
touchscreen (which autoruns `/`) boots into it; "Touch to Proceed" goes to
`/auth`; `KioskRoot`'s idle timer must count `/start` as home. The old `/start`
tariff explainer moves to `/auth` when that page is redone.

---

## 3. Brand assets: logo and mascots (R7, R8, R10, R11)

### 3.1 Logo

**Source: `EcoCharge.pdf` at the repo root** (user, 2026-09-19; gitignored, 41 MB).
Extracted and checked 2026-09-19 into `docs/design-reference/brand/`:
- **`logo-mark.png`** — the leaf-and-bolt mark, **500×500 with real
  transparency** (the deck's image xref 12 plus its soft mask, xref 10; the same
  image is reused on all 80 pages).
- **`logo-lockup-from-deck.svg`** — mark plus wordmark as the deck places them
  (page 51), **wordmark as vector paths**. The deck exports its text as unnamed
  Type 3 fonts, so the font's name is lost, but the letter shapes are exact.
  **Use this file ONLY as the source of the wordmark's paths — never ship it.**
  Rechecked 2026-09-19: the leaf inside it is the raster image shown through an
  SVG `<mask>`, and a renderer that ignores masks (MuPDF did) draws it as a
  **black square**. The shippable logo is one clean SVG: these wordmark paths +
  the traced mark from `logo-mark.png`, no embedded image, no mask.

**It is the same logo as in the start-page image**, verified side by side:
identical wordmark letterforms, same leaf-and-bolt design. **Only the colours
differ** — the deck has a yellow-green leaf and a sage wordmark, the image an
olive leaf `#4C712D` and a deep-green wordmark `#087830`. **Shapes come from
the deck, colours from the image** (R9: exact colour scheming).

Three things to know before using it:
1. **The bolt is a transparent cut-out, not white.** On cream it reads as a
   white bolt; on the dark admin it becomes a black gap. Dark surfaces need a
   variant with a filled (cream or white) bolt.
2. `check-image-edges.py` warns of a pale halo (12% of edge pixels are
   near-white). Located: anti-aliasing inside the thin bolt cut, not the outer
   edge, and **not visible at 5× on a dark ground**. Tracing to vector removes it.
3. **Next step: trace the 500-px mark to SVG** (vtracer or potrace), recolour
   mark and wordmark to the image's greens, and derive everything from that one
   SVG — kiosk, admin header and login, website header and favicon, app splash
   and the **launcher icon** (adaptive icon: the leaf on a cream or green ground).
   Never a raster cut from a screenshot; at icon sizes it is blurry.

### 3.2 Cut-outs and the "no cut edges" rule (R10)

**Every image asset, every time it changes, three checks:**
1. `python ops/check-image-edges.py <file or folder>` — fails if the subject
   touches its canvas edge (something was trimmed) and warns on a pale halo left
   by the cream background (invisible on the kiosk, glaring on the dark admin).
   Opaque images are reported as "not a cut-out". Tested 2026-09-19 against
   known-good, known-cut, halo and opaque images; all nine cases behave.
2. View the asset on **both** a light and a dark ground at 2× — hair strands,
   fingers, the bottle cap.
3. Screenshot **the page it sits on**. CSS cuts perfect assets:
   `overflow: hidden`, `object-fit: cover`, a too-short container.

**Measured facts about the sources:**
- Both mascots are **cut at the waist by the bottom sheet in the source** —
  there is no lower body to extract. Every placement must hide that edge behind
  a container edge, sheet or card (as the image does), or use a head-and-shoulders
  crop inside a circle. The one intended cut is the bottom:
  `check-image-edges.py --allow bottom`.
- Nothing else is cut. The maid's hand stops short of the right edge. The suit
  mascot's jacket stops ≈ 10 px short of the left edge (a heuristic flagged it;
  a 4× crop showed it is not cut — look, don't trust a heuristic).
- There is **one pose per mascot**, and these two images are the only source (user, 2026-09-19: "the mascots only show in the images I showed"). No other pose, layered file or higher-resolution original exists.

### 3.3 Where the mascots go ("if you can fit a mascot put it in")

| Surface | Places |
|---|---|
| Kiosk | start page (exact image), idle/attract, deposit result, bin-full, receipts, session hub greeting |
| Admin | login (large), empty states, error/404, a small head-and-shoulders mark in the sidebar or header |
| App | splash, onboarding, home greeting, empty states (no deposits, no kiosks), update-required |
| Website | hero, download, pair, about, 404 |

### 3.4 The easter egg (R8)

- **One roll per mascot appearance** (per page view or mount), not per
  re-render. It must not flip while someone is looking at it.
- **Cryptographic randomness**: `crypto.getRandomValues` on the web,
  `Random.secure()` in Flutter. P = 1/100.
- **A force switch so it can be verified**: `?mascot=male` on web surfaces, a
  debug setting in the app. A 1% event cannot be screenshot-verified otherwise.
- On the kiosk start page the easter egg swaps in **its own layout** (right-aligned logo, §2.2).

---

### 3.5 Video, voice and the idle cycle — MANDATORY (user, 2026-09-19, late)

**Sources**, moved from the repo root into `docs/design-reference/brand/video/`:
- `idle-welcome-source.mp4` (was `Idle Welcome.mp4`) — 10.0 s, 720×1280, 24 fps,
  AAC 48 kHz. The **maid mascot, full body**, on solid black, speaking:
  | 0.00–3.44 | "Welcome to EcoCharge! I am Buer, your guide." |
  | 3.44–5.32 | "Recycle empty bottles here." |
  | 5.32–7.12 | "Scan and deposit your bottle." |
  | 7.12–9.80 | "Help reduce plastic waste. Shall we begin?" |
- `event-voice-lines-source.mp4` (was `Needs Cutting.mp4`) — 8.47 s, 576×1024,
  30 fps, AAC 44.1 kHz. **Only its audio is used.** Four lines, 2 s apart:
  | 0–2 s | "Welcome to EcoCharge!" | account linked / session start |
  | 2–4 s | "Please select an option." | session hub |
  | 4–6 s | "See you next time!" | session end |
  | 6–8 s | "Hi!" → **not used.** The first-touch line is "Hi, hello, how are you?" (user, 2026-09-19) and it **exists ONLY in the Arabic-accented easter-egg voice** (user, 2026-09-22: Buer's version "is not present — delete that; that only happens with the Arabic accent") | first touch on the start screen, only when the suit mascot is on it |
  The source has only "Hi!", so the line is **generated** (V4's voice only —
  record tool, voice and licence). **Buer has no first-touch line and stays
  silent on the first touch** (user, 2026-09-22; the earlier instruction to
  generate it in Buer's voice is withdrawn). The old "Hi!" clip is not used or
  kept, which also retires the worry about the corrupt tail.
  ffmpeg reports **corrupt AAC data near the end** ("Invalid data found when
  processing input") — check that "Hi!" is not clipped; the video frames also
  flash app icons top-right (a screen recording), irrelevant since only the
  audio is kept. Transcripts by faster-whisper `small` (English, p=1.00); the
  event mapping is the obvious one and is confirmed by the event matrix (K3).

**The mascot's name is Buer** (user, 2026-09-19; the transcript heard "Bewer").
Use "Buer" wherever the maid mascot is named on screen.

**Correction to §3.2:** the maid is no longer waist-only — both videos show her
**full body**. The stills stay waist-cut; a full-body still can now be taken
from the keyed video wherever a whole figure is wanted. The suit (easter-egg)
mascot still exists only in his one waist-cut image.

**Rules:**
- **V1 — Fix the idle video FIRST, before it is used** (user chose all four):
  (a) **trim before her bottle vanishes** — in the last ~2 s the bottle
  disappears and the pose changes, so first frame ≠ last frame — and make the
  loop **seamless**; (b) **key out the black background** so she stands on the
  kiosk's cream design (Edge supports alpha in VP9 WebM; keep an MP4 fallback
  and check the key for black fringing on her hair and the white apron);
  (c) **upscale to 1080×1920** properly (an anime-trained upscaler, not a plain
  resize); (d) **remove the bottom-right four-point sparkle** — Google's visible
  Gemini/Veo AI-content mark; the user chose to remove it, so the thesis
  credits/about page should say the mascot animation and voice are
  AI-generated. The fixed files go in `brand/video/` with the script that made
  them in `brand/tools/`, like the stills. Every frame's edges are checked
  (`check-image-edges.py` on sampled frames — she is full-body now, so her feet
  and hair must not touch the frame edge).
- **V2 — The idle cycle.** The fixed idle video is the new idle page, with its
  audio. Between plays, show **4–6 silent pages** (no audio, designed attract
  pages: how it works, what a bottle earns, the four sockets, the campus line —
  B1–B11 apply), then return to the video; or let the video interrupt the
  silent pages **at a random moment** (crypto random, like the easter egg). The
  count (4–6) is rolled each cycle. A touch anywhere leaves the idle cycle.
- **V3 — Event audio.** Cut the THREE lines Buer says from `event-voice-lines-source.mp4`
  into separate clips, loudness-normalised (≈ −16 LUFS, no clipping), and play
  each on its event from the K3 matrix (the fourth, "Hi, hello, how are you?",
  is V4's alone — user, 2026-09-22). Never overlap two clips; the idle
  video's audio stops the moment a person touches the screen. Provide a mute /
  volume setting on `/diag`. **Autoplay:** Edge blocks audio until a user gesture
  unless launched with `--autoplay-policy=no-user-gesture-required`; add that to
  `ops/kiosk_autorun.ps1`'s Edge flags (a UI deployment change, in scope) and
  verify the idle audio plays unattended after a reboot.
- **V4 — Easter-egg voice, and ONLY then.** The Arabic-accented voice plays
  **only when the 1-in-100 easter-egg roll (§3.4) has put the male (suit)
  mascot on screen** (user, 2026-09-19: "the Arabic only happens when the 1 in
  100 easter egg happens"). Every other time — 99 in 100 — the voice is Buer's.
  The voice follows the mascot roll of the screen it plays on; it never rolls
  on its own. When the easter egg is on screen, every voice line — idle and
  event — is **the same English line spoken by a male voice with an Arabic
  accent** (user: "English, Arabic accent"). Generate
  the lines with a TTS / voice tool whose licence allows this use (record the
  tool, voice and licence in `docs/design-reference/REFERENCES.md`); prefer one
  that runs offline. Same clips, same events, same loudness as V3. The suit
  mascot has no video, so on the idle page his easter-egg variant is his still
  cut-out with gentle motion (bottom edge hidden, §3.2), voiced by these lines.
  **He is named Bryle Pactoress, and his idle line is "I am Bryle Pactoress, yessir!"**
  (user, 2026-09-22). On the idle screen that line REPLACES Buer's video for the cycle
  he is rolled into: on screen in large type (the machine ships muted) and spoken if
  sound is on. Buer's video never plays under him.

## 4. Theming (R13)

- **T1 — Tokens only.** No colour literal in a component: no hex/rgb in
  `.tsx` under `app/` or `components/`, no Tailwind default palette
  (`bg-gray-100`…), no `Colors.*` or `Color(0x…)` outside `lib/theme/`.
  `ops/ui-audit.sh` counts all of these.
- **T2 — One token source per surface:** kiosk `styles/globals.css`, website
  `app/globals.css`, admin `lib/mantineTheme.ts`, app `lib/theme/app_theme.dart`
  (a `ColorScheme` plus a `ThemeExtension` for brand extras).
- **T3 — The brand greens come from §2.1** on every surface. Neutral ramps
  (the admin's dark ops ramp, the app/website ramps) stay as authored in
  mandate §2 — they were never wired, that is the problem.
- **T4 — Light and dark authored separately** for admin, app and website; the
  kiosk stays light-only. The image's greens are tuned for cream: on dark grounds
  use lifted variants (mandate §2's hard rule), each text/ground pair checked
  ≥ 4.5:1 (body) / ≥ 3:1 (large, UI).
- **T5 — A theme choice where promised:** admin (exists — keep), **website (add:
  follow the system by default, toggle, persist)**, **app (add System / Light /
  Dark in Profile, persist)**.

---

## 5. The per-page loop (R5) — one page at a time

1. **Pick the page** (§7 order).
2. **Pick its reference.** Kiosk start page: the image. Other kiosk pages: the
   deck (`EcoCharge.pdf`, mandate §4.6) plus a template if the deck has nothing.
   Admin, app, website: **a real template found online**, meeting all of:
   - live demo URL, so Playwright can screenshot it;
   - **permissive licence (MIT / Apache-2.0 / BSD)** — we copy components, not
     just look. Record URL, licence and commit in `docs/design-reference/REFERENCES.md`;
   - maintained (commits within the last year);
   - genre-matched — the admin is a device-fleet / IoT operations console
     (mandate §3: Signal-style monitoring dashboards, ThingsBoard's IA);
   - **not one of EngiRent's references**: `design-sparx/mantine-analytics-dashboard`,
     `qqharry21/nextjs-mantine-dashboard`, TailAdmin (mandate §3, 2026-08-12 overlap finding).
3. **Screenshot the reference with Playwright** at the target viewports and
   **inventory it**: regions, grid, spacing, and every component worth taking
   (tables, filters, stat blocks, charts, empty states, navigation, toasts).
4. **Build** — layout AND the listed components, in EcoCharge's tokens and voice.
5. **Screenshot ours** at the same viewports and themes; put them side by side.
6. **Gate — every box, or the page is not done:**
   - [ ] reference and ours saved side by side under `docs/design-screenshots/revamp/<surface>/<page>/`
   - [ ] every inventoried region and component is present, or its omission is justified in one line
   - [ ] R3 viewports: no horizontal scroll, overlap, or clipped text/images
   - [ ] light AND dark screenshotted (admin, app, website)
   - [ ] no colour literals in the files touched (`ops/ui-audit.sh`)
   - [ ] B1–B11 (§6) hold on the screenshot
   - [ ] every image passes §3.2's three checks
   - [ ] zero console errors on load and on the main interaction
   - [ ] kiosk start page only: overlay against the image, region boxes within ±16 px
   - [ ] `/design-review` and the `avoid-ai-design` audit run on the page (mandate §0)
7. **Commit the page, record it in Phase E, then — and only then — the next page.**

**The app under Playwright:** `flutter build web` and drive that. Screens that
need the camera or native plugins (the kiosk-QR scanner) are screenshotted on an
emulator or device instead — say which in the record.

---

## 6. Anti-bland rules (R14) — checkable on a screenshot

- **B1 Focal point.** One element per screen carries at least twice the visual
  weight of the next: the mascot, a hero number, a headline, or the primary action.
- **B2 Type scale.** Display face for headings, text face for body, IBM Plex
  Mono for every telemetry number (mandate). At least four steps, ratio ≥ 1.25.
- **B3 The image's shape language on every screen:** an organic blob, the curved
  sheet edge, or a leaf sprig. Once per screen, and big — not sprinkled.
- **B4 Colour in roles.** Brand green in at least three roles per screen:
  primary action, heading or accent, and one decorative or status shape. Never a
  grey screen with one green button.
- **B5 Depth.** At least two surface levels (the image's cream ground + sheet pair is the default).
- **B6 No wall of identical cards.** Vary size (one feature larger), or use a
  table when the data is tabular.
- **B7 Empty and error states:** mascot + one warm sentence + one clear action.
  Never a bare "No data".
- **B8 Motion (R4).** Staggered entrance ≤ 400 ms total; press feedback
  ≤ 120 ms; one ambient element (leaf/blob drift, count-up, pulse on live data);
  everything off under `prefers-reduced-motion`.
- **B9 Icons.** One family per surface, one stroke weight, sized to their text.
- **B10 Spacing.** 8 px grid; section spacing at least twice element spacing.
- **B11 Voice.** The image's: short, warm, second person ("Turn your empty
  bottles into charging credits.").

---

## 7. The pages (52) and the order

| Surface | Pages |
|---|---|
| **Kiosk (17)** | **`/start` first (the image)**, `/`, `/auth`, `/auth/linking`, `/auth/linked`, `/session`, `/session/deposit`, `/session/result`, `/session/bin-full`, `/session/credits`, `/session/charging`, `/receipt/credit`, `/receipt/charge`, `/diag`; **added 2026-10-03 (prompt 19, temporary guest accounts):** `/guest`, `/guest/new`, `/receipt/guest` |
| **Admin (14)** | `/login`, `/dashboard`, `/dashboard/kiosks`, `/dashboard/kiosks/[id]`, `/dashboard/alerts`, `/dashboard/sessions`, `/dashboard/deposits`, `/dashboard/charging`, `/dashboard/credits`, `/dashboard/users`, `/dashboard/analytics` (load the `dataviz` skill first), `/dashboard/ml-review`, `/dashboard/settings`, `/` |
| **App (13)** | splash, onboarding, login, register, home, scan kiosk, charging, credit balance, deposit history, kiosk list, profile, update-required; **added 2026-10-03:** save a guest account (`/save-guest`, also the after-sign-up prompt) |
| **Website (8)** | `/`, `/how-it-works`, `/download`, `/pair`, `/about`, `/docs`, `/changelog`, `/update-required` |

Suggested order: **brand assets (§3.1–3.2) → kiosk `/start` → the rest of the
kiosk → admin → app (with the rename, §8) → website.** Each surface's token layer
(§4) is fixed before its first page, because every page depends on it.

---

## 8. The app is called EcoCharge (R12)

Verified 2026-09-19: the launcher label is `flutter_app`; the iOS names are
`Flutter App` / `flutter_app`; the web manifest and `<title>` say `flutter_app`;
the Dart package is `flutter_app` (imported by 18 files); the `applicationId` is
`com.example.flutter_app`; **the launcher icon is byte-identical to Flutter's
stock icon** (MD5 match); and **release builds are signed with the debug key**.

- Visible names → "EcoCharge": `android:label`, iOS `CFBundleDisplayName` /
  `CFBundleName`, web `manifest.json` `name` / `short_name`, `web/index.html` `<title>`.
- Launcher icon from the logo (§3.1).
- Dart package `flutter_app` → `ecocharge`, all `package:flutter_app/` imports
  updated; prove it with `flutter analyze` and `flutter test`.
- **`applicationId` → `io.github.shaloh69.ecocharge`** (decided 2026-09-19 — the
  user said "you decide"). Reverse-DNS of a namespace the project actually
  controls: the GitHub account `Shaloh69` (the repo's remote) owns
  `shaloh69.github.io`. `com.example.*` is Android's placeholder, which the Play
  Store refuses; `com.ecocharge.*` would claim a domain nobody on the team owns.
- **A real release keystore, in the same release.** Generate it during the
  rename, keep it OUT of git (e.g. `%USERPROFILE%\.android-keys\ecocharge-release.jks`,
  passwords in a gitignored `android/key.properties`), and back it up to a second
  place. Lose it and no future update can install over the app.
- **Why both at once:** changing either one makes Android treat the APK as a
  *different app* — existing installs will not update in place, and people must
  uninstall the old one. One release means users take that hit once.
- G9 applies: bump the version, rebuild after the bump, add a changelog entry,
  keep `APK_VERSION` equal. The rename breaks older installs, so raise
  `MIN_APP_VERSION` as well.

---

## 9. Where this brief overrides `02-design-mandate.md`

- **§1's "centred hero + three cards" ban does not apply to the kiosk start
  page.** The user specified that exact layout, and the three steps are a process
  indicator, not feature cards.
- **§2's brand hexes** — the brand greens are the image's (§2.1 here).
  `#16A34A` with white text fails AA for body text; the image's `#096834` passes (6.90:1).
- **Kiosk fonts** — whatever matches the image (§2.4), replacing Baloo 2 + IBM
  Plex on the kiosk where they differ.
- **The mascot** — the deck's mascot is replaced by these two, on every surface.
  **No attribution credit** (user, 2026-09-19: "these are not Genshin related"). The
  mandate's Genshin Impact / HoYoverse credit applied only to the retired deck mascot.
- **"Full scrap & remake"** was always the mandate's framing. The 2026-08 pass
  was incremental in practice (the audit in §10 shows it), and this brief reinstates the original framing.

---

## 10. Baseline — `bash ops/ui-audit.sh`, 2026-09-19

The objective half of R13. Every number below was cross-checked against an
independent Python count before being recorded (all six agree).

| Measure | Now | Target |
|---|---|---|
| kiosk_web: hex/rgb literals in components | 351 | 0 |
| kiosk_web: Tailwind default-palette classes | 53 | 0 |
| web_console: hex/rgb literals in components | 55 | 0 |
| website: hex/rgb literals / default-palette classes | 12 / 11 | 0 / 0 |
| app: `Colors.*` / `Color(0x…)` outside `lib/theme` | 146 | 0 |
| Mandate §2 authored palettes present in code | admin dark only; admin light, app and website none | all |
| Theme switcher: admin / website / app | yes / **no** / **no** | yes / yes / yes |
| Website dark scheme | **none** (the mandate says it ships both) | yes |
| App's visible name / applicationId / signing / icon | `flutter_app` / `com.example.*` / debug key / stock | EcoCharge / decided / release key / logo |
| App animation assets (Lottie, Rive, mascot) | 0 files — the packages are installed with nothing to play | ≥ 1 |

`bash ops/ui-audit.sh --strict` exits 1 until every row meets its target — use
it as the surface's done-check. It cannot judge taste; screenshots decide "bland".

---

## 11. A display bug to fix during the revamp

Every UI decides "no echo" from the **distance** (≥ 399.5 cm):
`web_console/components/admin/SensorCard.tsx:27,47`,
`web_console/components/admin/BinCalibrationCard.tsx:40,124`,
`kiosk_web/components/kiosk/SensorReadout.tsx:43,85`. But the firmware only
returns 400.0 on failure — a *successful* echo is not capped, and the 30 ms
timeout (`config.h:147`) allows real readings up to ≈ 514 cm. Seen live
2026-09-19 18:19: a genuine `entrance_cm=483.2` with `fault=ok` would display as
"no echo". **Read the per-sensor `fault` field that telemetry already carries**;
fall back to the distance only when the field is missing.

---

## 11b. Kiosk flow rules — MANDATORY (user, 2026-09-19, late evening)

The user's words: *"add that in the kiosk to have checks for all, like Failed Bin
is to go back to the main screen also; also check how one session leaves so that
another user can scan the QR again to link their account to the kiosk; handle and
check all events and design accordingly. Right now a test error said sensors not
reading normally but the screen did not revert back to main."*

**Verified in the code the same evening (read, not assumed):**
- **Nothing ends a session.** `kioskApi.endSession` exists (`lib/api.ts:136`) and
  has **no caller**. The only `token.clear()` in the app is in the 401 handler
  (`lib/api.ts:44–51`). The idle timer only navigates (`KioskRoot.tsx:76`), and the
  receipts clear `lastDeposit`/`chargingSession` but not the token. **So a person
  who walks away leaves their session — and their credits — to whoever touches
  the screen next, until the token expires on the server.** A security finding:
  it is fixed FIRST, before any other page work (CLAUDE.md: security findings are
  fixed immediately, never filed as backlog).
- **Failure screens are dead ends.** `/session/result` (rejected bottle) and
  `/session/bin-full` move on only when someone taps (`result/page.tsx:85,98`,
  `bin-full/page.tsx:113,130`); neither returns to the main screen by itself.
- The "sensors not reading normally" screen the user saw is not a literal string
  in the code; the nearest copy is `BinBatteryGauge.tsx:25` ("Bin sensor not
  responding") and the reject reasons in `lib/rejection.ts`. Reproduce it before
  fixing it — find which screen it was, not which string is closest.

**The rules:**
- **K1 — No dead ends.** Every outcome screen — bottle rejected (each reject
  reason), bin full / bin not detected / bin timeout, scanner unavailable, a
  sensor or hardware fault, a network or API error — shows the mascot, one warm
  sentence (B7), one clear action, and a **visible countdown**, then returns to
  the main screen (`/start`) **by itself**. A tap may leave sooner; nothing may
  wait forever.
- **K2 — A session ends completely, every time.** Every path that finishes one
  person's use — "Done", both receipts, the idle timeout, the auto-return from a
  failure — calls `endSession`, clears the token (`token.clear()`) and any
  per-session storage, and lands on `/start`. The next person then scans a
  **freshly minted** QR at `/auth`; the previous pairing code is never shown
  again. Verify it end to end: link account A, walk away (let idle fire), and
  confirm the screen shows `/start`, `sessionStorage` has no token, the API
  refuses A's old token for kiosk calls or the session reads ended, and a new QR
  links account B cleanly.
- **K3 — Handle and check every event, and design each outcome.** Before the
  kiosk pages after `/start` are redone, write an **event matrix** in
  `docs/design-reference/KIOSK-EVENTS.md`: every server event the kiosk can
  receive (`ports`, `bottleInBin`, `telemetry`, `nudgeDone`, `bin_full`,
  `offline`, `refresh`, `EARN`, `SPEND`, `unsupportedLoad`), every reject reason
  (`bin_not_detected`, `bin_timeout`, `low_confidence`, `nothing_detected`,
  `scanner_unavailable`), every FSM state, and every per-sensor fault (`ok`,
  `no_echo_start`, `stuck_high`, `high_before_trig`, and the new `out_of_range`
  from A 5.8.0) — against every kiosk page: what the person sees, and where the
  screen goes next. Each row gets a designed screen state (not a generic error)
  and is **exercised** — by a force switch in the URL or a seeded event, never by
  reading the code alone — with a screenshot in `docs/design-screenshots/revamp/kiosk/`.
- **K4 — A hardware fault mid-flow reverts to main.** The case the user saw: a
  sensor fault during a session must not leave the screen where it was. Show the
  fault state (K1), end the session (K2) unless it holds unspent credits the
  person is still using, and return to `/start`.

## 12. Open questions — answered 2026-09-19

- **Q1 — `applicationId` and signing: decided** (user: "you decide").
  `io.github.shaloh69.ecocharge` plus a real release keystore, in the same
  release. Reasoning in §8.
- **Q2 — Mascot attribution: none.** User: "these are not Genshin related."
- **Q3 — The pasted step-strip box: ANSWERED 2026-09-19 — no box.** Shown
  `docs/design-reference/brand/notes/step-strip-explained.png` (the strip at
  normal contrast above the same strip with contrast raised and the box
  outlined; measured edges x 66–1019, y 1572–1807), the user chose "No box":
  the three steps are rebuilt natively — same icons, colours and positions,
  sharp, drawn straight on the sheet.
- **Q4 — Other sources: none for the mascots** (only these two images, one pose
  each). **The logo's source is `EcoCharge.pdf`** at the root (§3.1).
- **Q6 — Video and voice (answered 2026-09-19, late):** the idle video gets all
  four fixes, including removing the corner AI mark (§3.5 V1); the easter-egg
  voice is **English lines, Arabic-accented male voice** (V4); the maid mascot's
  name is **Buer**.
- **Q5 — Admin may switch component library: yes**, if the best template for a
  page is not Mantine-based. Record the switch and its reason in
  `docs/design-reference/REFERENCES.md`.
- **Q7 — Admin scope for the remaining 9 pages: split, answered 2026-09-22.**
  §7's table lists 14 admin pages all going through the same §5 gate; the user
  narrowed that after `/login`, the shell, `/dashboard`, `/dashboard/kiosks`
  and `/dashboard/kiosks/[id]` were done (4 of 14, all fully gated — keep
  them as they are). Of the 9 that remain:
  - **Full revamp, through the §5 gate, one at a time, in this order:**
    `/dashboard/sessions`, `/dashboard/deposits`, `/dashboard/charging`,
    `/dashboard/credits`. Reference: `satnaing/shadcn-admin`'s **Tasks**
    page — already captured 2026-09-22, `docs/design-screenshots/revamp/admin/_reference/shadcn-admin/tasks-{dark,light}-1440.png`
    — a filterable, sortable, paginated data table, genre-matched to these
    four "list of records" pages; no new template hunt needed for them.
  - **`/dashboard/credits` also gains a feature, not just a redo:** the
    user asked to move "credit adjustment" onto this page. **No such
    feature exists anywhere yet** — checked 2026-09-22: no server route, no
    client function, nothing on `/dashboard/users` to move FROM. It is new
    work. The front end (a form: user, amount, reason) can be built in a
    UI-only session; a real server endpoint to adjust `credit_balance` and
    write the resulting `Transaction` cannot, under this project's
    UI-only-session rule — **flag it to the user rather than inventing an
    endpoint**, and wire the form once one exists.
  - **The other 5** (`/dashboard/users`, `/dashboard/analytics`,
    `/dashboard/ml-review`, `/dashboard/settings`, `/`) are **NOT a full
    revamp: an improvement.** Update them to match the shell's already-
    established tokens and components (`PageHeader`, `StatusPill`,
    `EmptyScene`, the mascot, tokens instead of the old `DataTable`/
    `StatusBadge` colour props) — no new reference-template search, no
    Playwright side-by-side requirement, no full §5 gate. `ops/ui-audit.sh`
    (0 literals) still applies to any file touched.
