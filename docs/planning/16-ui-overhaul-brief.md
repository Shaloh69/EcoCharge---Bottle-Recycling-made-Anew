# 16 — UI Overhaul Brief: MANDATORY RULES

**Authority.** Written 2026-09-19 from the user's direct instructions, gathered
over one session and made mandatory in their words: *"in the next session all i
said also on the past with the Proper Layouting and redo of all designs are
MANDATORY RULES to follow."* Where this brief and `02-design-mandate.md`
disagree, **this brief wins** (the conflicts are listed in §9). Everything the
mandate says that this brief does not contradict still applies.

**Scope of the next session: UI ONLY.** No firmware, bridge or infra work —
except restoring a service that is down, because a page cannot be
screenshot-verified against a dead instance (the brownout rule still stands).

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
| **R6** | **"Do that in all surfaces":** Kiosk, App, Admin, Website. | 48 pages in all (§7). Same loop everywhere. |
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
| Logo: leaf mark + "EcoCharge" wordmark | x 235–835, y 55–195, **centred** | Easter-egg variant is **right-aligned** (x ≈ 415–1050) so the logo clears his hair — both images specify their own layout; do not force one onto the other. |
| Tagline "Recycle.Charge. A Greener Tomorrow" | y 210–245 | brand ink |
| Top-left organic blob | x 0–270, y 0–280 | two greens, soft curves |
| Mascot | x ≈ 50–1060, y ≈ 300 → sheet | **cut at the waist by the sheet, by design** (§3.2) |
| Handwritten callout "Recycle bottles big impact!" | x 795–1030, y 450–640, rotated ≈ −8° | underline swoosh; three short "emphasis" strokes at x 715–765, y 370–470 |
| Leaf sprigs (right) and green hill (left) | right x 880–1080 / y 1040–1260; left x 0–150 / y 1180–1400 | sit behind the sheet's edge |
| Bottom sheet, curved top | crest y ≈ 1110 at the centre, ≈ 1168 at x = 300 / 700 | fill `#F9FEF7` |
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

### 2.4 Fonts — candidates, to be settled by measurement

Identified by eye as *styles*; the family must be proven, not guessed. For each
text role, render every candidate at the mock's size and compare against the
crop (overlap/IoU). Pick the best; **if none is close, the wordmark is traced
from the image as part of the logo** (the user allowed "take it out of the image").

| Role | Style seen | Candidates (Google Fonts, free) |
|---|---|---|
| Wordmark "EcoCharge" | heavy, rounded geometric | Baloo 2 ExtraBold (already in the repo), Fredoka, Nunito Black, Poppins ExtraBold — or trace it |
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

---

## 3. Brand assets: logo and mascots (R7, R8, R10, R11)

### 3.1 Logo

The leaf-with-lightning-bolt mark plus the "EcoCharge" wordmark, from the
image. **Vectorise it once to SVG** (trace the mark; wordmark from the matched
font or traced) and derive everything from that one SVG: kiosk, admin header
and login, website header and favicon, app splash and **launcher icon**
(adaptive icon: leaf on a cream or green ground). Never a raster cut from the
screenshot — at icon sizes it is blurry.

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
- There is **one pose per mascot.** No reject/sad or celebrating pose exists (Q4).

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

## 7. The pages (48) and the order

| Surface | Pages |
|---|---|
| **Kiosk (14)** | **`/start` first (the image)**, `/`, `/auth`, `/auth/linking`, `/auth/linked`, `/session`, `/session/deposit`, `/session/result`, `/session/bin-full`, `/session/credits`, `/session/charging`, `/receipt/credit`, `/receipt/charge`, `/diag` |
| **Admin (14)** | `/login`, `/dashboard`, `/dashboard/kiosks`, `/dashboard/kiosks/[id]`, `/dashboard/alerts`, `/dashboard/sessions`, `/dashboard/deposits`, `/dashboard/charging`, `/dashboard/credits`, `/dashboard/users`, `/dashboard/analytics` (load the `dataviz` skill first), `/dashboard/ml-review`, `/dashboard/settings`, `/` |
| **App (12)** | splash, onboarding, login, register, home, scan kiosk, charging, credit balance, deposit history, kiosk list, profile, update-required |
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
- **`applicationId` and signing — decision needed (Q1).** Changing either makes
  Android treat the APK as a *different app*: existing installs will not update
  in place, and people must uninstall the old one. Do both in the same release so
  users take that hit once. The new keystore stays out of git and is backed up —
  lose it and no future update can install over the app.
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

## 12. Open questions — ask at the start of the session, don't guess

- **Q1** New `applicationId` (and accept that it installs as a new app), plus a
  real release keystore — same release. (§8)
- **Q2** Mascot attribution: the mandate credits the old deck mascot as inspired
  by Genshin Impact / HoYoverse. Does a credit apply to these two?
- **Q3** The pasted step-strip rectangle (§2.3) — the recommendation is to
  rebuild without it. Confirm.
- **Q4** Are there original, layered or higher-resolution sources for the
  mascots and the logo, or more poses (celebrating, apologetic)? Background removal
  from a flattened 1080-px composite needs hand cleanup around the hair.
- **Q5** Admin: if the best template is not Mantine-based, may the console switch library?
