# Design references, tools and licences

Every outside thing the UI redo copies from or is built with: templates (per
page, brief 16 §5 step 2), fonts, icons, and the tools that made the brand
assets. **Record the URL, licence and commit before using it**, not after.

Created 2026-09-20 (the brief has pointed here since 2026-09-19; the file had
not been made yet).

## Page templates (brief §5)

One row per page as it passes its gate. Must have a live demo, an MIT /
Apache-2.0 / BSD licence, commits within the last year, and must not be an
EngiRent reference (`design-sparx/mantine-analytics-dashboard`,
`qqharry21/nextjs-mantine-dashboard`, TailAdmin).

| Surface | Page | Template | Live demo | Licence | Commit | Taken |
|---|---|---|---|---|---|---|
| Kiosk | `/start` | the user's image, `brand/kiosk-start-default-mascot.png` (brief §2) — no template | — | own | — | layout, colours, fonts, icons (measured) |
| Kiosk | `/auth` | deck p.26 (QR, Back top-right) + p.25 (mascot greeting) | — | own (deck) | — | layout; the QR sits in the Scan step's bracket frame |
| Kiosk | `/auth/linked` | deck p.17/29/37 (the personal card) + p.18 (success halo) | — | own (deck) | — | layout, the card, the badge |
| Kiosk | `/session` | deck p.15/27/35 (category tiles), p.31/41 (credit readout), p.16/28/36 (station grid) | — | own (deck) | — | layout; the grid became the four-slot rail (the hardware has four) |
| Kiosk | `/session/deposit` | deck p.27 (bin-monitoring card) **plus** `yudielcurbelo/react-qr-scanner` — **the deck has no scan screen** (brief §5: the deck, plus a template where it has nothing) | yudielcurbelo.github.io/react-qr-scanner | MIT | `8c7ef45`, 2026-06-03 | **Taken:** the dashed scan region inside the finder brackets (says where to hold the bottle) and a state badge inside the view — theirs reads camera-off, ours "Camera live" only once frames really play, so a dead kiosk camera shows on the screen itself. **Not taken:** torch, zoom and device pickers (one fixed camera, no one to tap them); their red-on-dark finder (our tokens). Shots: `session-deposit/template-react-qr-scanner-*.png` |
| Kiosk | `/session/charging` | deck p.16/28/36 (station grid, "time credit" card, persistent Back / "You selected" / Confirm bar) | — | own (deck) | — | the bar and the card; six stations became four (the hardware wins) |
| Kiosk | `/diag` | none — a technician screen with no counterpart in the deck, and no template worth copying for a readings table | — | own | — | — |
| Kiosk | `/session/result`, `/session/bin-full` | deck p.18 (the success halo badge, re-toned for warn and fault) | — | own (deck) | — | the badge on the sheet crest; the rest is K1's shape (mascot, one sentence, one action, countdown) |
| Kiosk | `/receipt/credit`, `/receipt/charge` | deck p.18/30/32/38 (check badge, illustrated paper receipt, "Thank You") | — | own (deck) | — | the paper receipt with a torn edge, the check badge, the thank-you |
| Admin | **shell + every page** (recorded 2026-09-22, before any admin page) | `satnaing/shadcn-admin` | shadcn-admin.netlify.app (no login) | MIT | `e16c87f`, main, 2026-06-11 (repo `pushed_at` 2026-09-10 is a branch) | **Taken:** the inset content panel floating on a tinted ground (two surface levels), the grouped-label sidebar with an account footer, a header carrying search + theme + avatar, the page header (title + one-line description left, actions right), the table toolbar (filter box + faceted "+ Status / + Role" chips + a View menu), tinted bordered status pills, and the footer with rows-per-page + "Page x of y" + numbered pagination; error pages and the settings sub-navigation. **Not taken:** its Inter face and neutral-grey palette (tokens are the brand's), and its 4-identical-stat-card row (B6 — one stat leads). Shots: `docs/design-screenshots/revamp/admin/_reference/shadcn-admin/` (14, light and dark, 1440) |
| Admin | `/login` (2026-09-22) | `satnaing/shadcn-admin` **/sign-in-2** (the split variant; its plain /sign-in is the centred card mandate §2 bans) | shadcn-admin.netlify.app/sign-in-2 | MIT | `e16c87f` | **Taken:** the form-column-beside-a-panel structure, the label-over-input field order with a password visibility toggle, the single primary action. **Not taken:** its "Forgot password" (no backend flow - not faked), the social buttons and terms line (an internal tool), and the product-screenshot panel (replaced by Buer on a curved sheet over the image's blob, plus a REAL `/health` door status). **Mandate §2 said "no blob motifs on the admin login"; brief §3.3/B3 (which wins) puts the mascot and one big blob on it.** Shots + side-by-sides: `docs/design-screenshots/revamp/admin/login/` |
| Admin | shell + `/dashboard` (2026-09-22) | `satnaing/shadcn-admin` dashboard shell | shadcn-admin.netlify.app | MIT | `e16c87f` | **Taken:** the grouped-label sidebar with an account footer, the header, the page floating on an inset panel over a tinted ground, the left sheet the sidebar becomes at phone width, the page header (title and one line left, actions right), and the "Recent Sales" list pattern (used for recent bottles). **Not taken:** its row of four IDENTICAL stat cards (B6: one hero leads instead, with the four figures as a readout on its sheet); its Overview bar chart (that is the analytics page's job, and the dashboard's job is live fleet state); the top-nav tabs; a search box (there is nothing to search yet, so it is not faked). Shots + side-by-sides: `docs/design-screenshots/revamp/admin/dashboard/` |
| Admin | `/dashboard/kiosks/[id]` (2026-09-22) | **Uptime Kuma** monitor detail page | demo.kuma.pet/start-demo (the project's own disposable demo: a fresh install wizard, wiped after 10 minutes; a throwaway admin and one HTTP monitor were created to populate it) | MIT | demo instance as served 2026-09-22 (version not recorded) | **Taken:** the header (name, `#id`, link) over a pill action bar of icon-and-label buttons that becomes four equal tiles on a phone; **the heartbeat strip beside a big status pill in one card**; the stat row that becomes a label / sub-label / value list on a phone; the recent-events table. **Not taken:** its long-history response chart (this console has no history endpoint), its left monitor list (the shell already has navigation), its certificate and domain tiles (not our domain), its bare grey pills for stale beats. Shots: `docs/design-screenshots/revamp/admin/kiosk-detail/reference/` |
| Admin | `/dashboard/kiosks` (2026-09-22) | `satnaing/shadcn-admin` **Apps** page | shadcn-admin.netlify.app/apps | MIT | `e16c87f` | **Taken:** the toolbar over a responsive card grid (filter box, a status control, a sort control), 3 / 2 / 1 columns at 1440 / 768 / 390, the card as a whole link. **Not taken:** its identical cards (B6: the ones that need a look are tinted and sorted first, the rest are plain), its icon chip (an icon in a rounded square is a mandate §1 ban), its Connect / Connected button (a kiosk is not connected by hand), its 3-dot sort menu (a visible Select says what the order is). Shots + side-by-sides: `docs/design-screenshots/revamp/admin/kiosks/` |
| Admin | `/dashboard/sessions` (2026-09-22) | `satnaing/shadcn-admin` **Tasks** page | shadcn-admin.netlify.app/tasks | MIT | `e16c87f` | **Taken:** the page header + toolbar (filter box, a faceted control) + sortable-header table + Previous/Next pagination footer shape, reused as a shared `RecordTable`/`Pagination` pair for this and the three list pages after it. **Not taken:** its "+ Status/+ Priority" multi-select facet chips (this data has one status axis, so a plain 3-way segmented control says the same thing without a popover); its row "..." action menu (none of the four records this table serves has a per-row admin action — no edit/duplicate/delete on a historical ledger row, no detail route to open); its rows-per-page selector (the endpoint takes no page-size param, so offering one would lie); its Import/Create header buttons (nothing to import or create here). New: at <=820px the table drops its two least-essential columns instead of scrolling, and at <=620px it restacks into `data-label` cards — shadcn's own table just gets a horizontal scrollbar on narrow widths, which this project's R3 (no horizontal scroll at any gate viewport) rules out. Shots + side-by-sides: `docs/design-screenshots/revamp/admin/sessions/` |
| Admin | `/dashboard/deposits` (2026-09-22) | `satnaing/shadcn-admin` **Tasks** page, via the shared `RecordTable`/`Pagination` Sessions already took it through | shadcn-admin.netlify.app/tasks | MIT | `e16c87f` | **Taken:** the same page header + sortable-header table + Previous/Next footer shape as Sessions. **Not taken (this page specifically):** any search/filter control — `admin.deposits(page)` is server-paginated with no filter param, so a client-side filter could only ever see the current 15 rows and would misreport how many actually match (same rule the alerts page follows); a rows-per-page control (no page-size param). New here: real SERVER pagination (Sessions paginates a bare array client-side; this page's Pagination genuinely requests `?page=N`), and the `condition` pill maps the server's real `perfect`/`imperfect`/`null` enum (`server/server_main/src/routes/kiosk.ts`) rather than the old page's guessed perfect/else-is-warning binary. Shots + side-by-sides: `docs/design-screenshots/revamp/admin/deposits/` |
| Admin | `/dashboard/charging` (2026-09-22) | `satnaing/shadcn-admin` **Tasks** page, via the shared `RecordTable`/`Pagination` its two siblings already took it through | shadcn-admin.netlify.app/tasks | MIT | `e16c87f` | **Taken:** the same page header + table + Previous/Next footer shape. **New here vs. its siblings:** ONE real toolbar control — a `Select` bound to the server's genuine `?status=` filter (`routes/admin.ts` GET /charging, unlike Deposits/Sessions which have no server-side filter at all), so a status change fires a real filtered request, not a client-side illusion; a distinct filtered-empty state ("No session has that status" + "Show every status") alongside the true-empty and failed states. **Not taken:** a multi-select facet popover (one status axis, so a plain `Select` says it plainer); a row action menu (same reasoning as its siblings — no per-row admin action exists). **A real client-type bug fixed in passing:** `lib/api.ts`'s `ChargingSession` interface only ever declared 8 fields, but `routes/admin.ts` has always also sent `ended_at`, `watt_snapshot`, `user` and `kiosk` (a real Prisma include) — every page using this type silently showed "User #4"/"Kiosk #4" instead of names the server was already sending, the same "client type doesn't match what the server sends" bug class this project has hit before. Corrected; the page now shows real names and links to `/dashboard/kiosks/[id]`. Shots + side-by-sides: `docs/design-screenshots/revamp/admin/charging/` |
| Admin | `/dashboard/credits` (2026-09-22) | `satnaing/shadcn-admin` **Tasks** page, via the shared `RecordTable`/`Pagination` its three siblings already took it through | shadcn-admin.netlify.app/tasks | MIT | `e16c87f` | **Taken:** the same page header + table + Previous/Next footer shape. **Not taken:** any search/filter control (`admin.transactions(page)` has no server-side filter param, same rule as Deposits); a rows-per-page control (no page-size param). **New work, not from the reference:** the "Adjust credits" button/Modal (user, 2026-09-22 — "Move the Adjustment of the Credits to here"). No server route exists to persist an adjustment (confirmed: no route, no `ref_type` like `"admin_adjustment"` anywhere `creditService.ts` is called from), and writing one is out of scope for a UI-only session. Asked the user directly (2026-09-22) how to handle the gap: build the form now, fully working and validated, with Save honestly saying nothing was persisted rather than skip the feature or fake success. **A real client-type bug fixed in passing, the same class as `ChargingSession`'s:** `Transaction`'s interface only declared 5 fields; the server has always also sent `ref_type`, `ref_id` and `user`. Corrected — the real `ref_type` vocabulary (`"bottle_deposit"`, `"charging_session"`, `"charging_refund"`) now renders as a human label instead of being silently dropped. Shots + side-by-sides: `docs/design-screenshots/revamp/admin/credits/` |
| Admin | `/dashboard/alerts` (2026-09-22) | **Uptime Kuma** dashboard (quick stats over an "important events" table) | demo.kuma.pet/start-demo (10-minute throwaway instance; populated by hand: SQLite, a throwaway admin, four HTTP monitors, two of them pointed at dead local ports so the demo records "Down" events; its theme is switched through its own `localStorage.theme`, not the browser's colour scheme) | MIT | `e62702d` (repo, master, 2026-09-19); demo instance version not recorded | **Taken:** the events table's columns (a status pill, the subject as a link, a time, a message) as our feed, and its phone form (one stacked block per event, hairline-separated); the quick-stats idea, as ONE leading count with severity chips instead of five identical tiles (B6); its Status / Tags / search filter, as a search box plus a kind control that appears only from 4 alerts. **Not taken:** "Clear All Events" (our alerts are worked out from the current state on every request, so there is nothing to clear or acknowledge, and a Dismiss button would be a lie); the monitor list with heartbeat bars (the kiosks pages own that, and the console has no history endpoint). Shots: `docs/design-screenshots/revamp/admin/alerts/reference/` |
| Admin | fleet pages | `louislam/uptime-kuma` — its public demo starts an EMPTY instance behind a setup wizard, so anything worth capturing has to be added by hand (recipe in the row above). Used for `[id]` and `/alerts` | demo.kuma.pet/start-demo | MIT | `e62702d` | — |
| — | rejected as the admin reference | `henrygd/beszel` (MIT, best genre match — a monitored fleet) has **no public live demo** (demo.beszel.dev does not answer; a web search found none); `thingsboard/thingsboard` (Apache-2.0) demo needs an account sign-up; `home-assistant/frontend` reports no SPDX licence | — | — | — | — |

**Admin component library: kept (Mantine 7).** Brief §12 Q5 allows a switch when the
best template needs one. shadcn-admin's patterns are layout and behaviour, which port
to Mantine's `Table`, `Menu`, `SegmentedControl`, `Pagination` and `Modal` without
importing Radix or Tailwind components; a switch would add a rewrite and no visible
gain, so none is made.

## Fonts

| Font | Use | Licence |
|---|---|---|
| Barlow Condensed 800 | kiosk "Welcome!" (brief §2.4) | SIL OFL 1.1 (Google Fonts) |
| IBM Plex Sans 400 / Plex Mono | kiosk body; telemetry numbers | SIL OFL 1.1 |
| Outfit 500/600 | kiosk CTA and step labels | SIL OFL 1.1 |
| Barlow Condensed 600/700 | admin headings (the user chose it 2026-09-22 over the mandate's Space Grotesk, which the avoid-ai-design catalog lists as an over-used "tasteful" face; it is the face the kiosk's "Welcome!" was measured to, so console and kiosk now share it) | SIL OFL 1.1 |
| IBM Plex Sans 400/500/600, Plex Mono 400/600 | admin body (was Manrope; mandate §3 says Plex) and every telemetry number | SIL OFL 1.1 |

## Icons

| Set | Surface | Licence |
|---|---|---|
| Tabler Icons (`@tabler/icons-react` 3.47) | kiosk | MIT |
| Lucide (`lucide-react`), 1.75 stroke | admin (the family shadcn-admin also uses; one family, one weight) | ISC |

## Tools that made the brand assets

| Tool | Used for | Source | Licence |
|---|---|---|---|
| rembg + isnet-anime model | mascot cut-outs; idle-video segmentation | github.com/danielgatis/rembg; model from github.com/SkyTNT/anime-segmentation | rembg MIT; model Apache-2.0 |
| vtracer | tracing the logo mark, start-page art, callout | github.com/visioncortex/vtracer | MIT |
| **Real-ESRGAN, `realesr-animevideov3` x2** (ncnn-vulkan build) | upscaling the idle video 720×1280 → 1080×1920 (V1) | github.com/xinntao/Real-ESRGAN, release v0.2.5.0, `realesrgan-ncnn-vulkan-20220424-windows.zip` | Real-ESRGAN and its models BSD-3-Clause; the ncnn-vulkan port MIT |
| **RIFE v4.6** (`rife-ncnn-vulkan`) | the 5-frame bridge that closes the idle video's loop (V1) | github.com/nihui/rife-ncnn-vulkan, release 20221029 | MIT (LICENSE in the zip, © 2020 nihui); RIFE model MIT (hzwer) |
| ffmpeg 7.1 (imageio-ffmpeg build) | frame extraction, loudness normalisation, VP9-alpha / H.264 encode | pypi.org/project/imageio-ffmpeg | LGPL/GPL build, used as a tool only — nothing of it ships |
| **faster-whisper 1.2.1** (model `small`, int8, CPU) | reading the four event lines out of `event-voice-lines-source.mp4` so each clip could be cut at the right word (V3) | github.com/SYSTRAN/faster-whisper | MIT (model weights from OpenAI Whisper, MIT) |
| **Chatterbox 0.1.7** (Resemble AI), multilingual model, torch 2.6.0 | **used for** the Arabic-accented easter-egg voice (V4): every kiosk line in a male voice — English words generated with `language_id="ar"`, the model's own voice; this is also the ONLY voice that says "Hi, hello, how are you?" (Buer has none — user, 2026-09-22). **Ran to completion 2026-09-22** after three attempts died with Windows error 1455 (needs ~5 GB free commit memory); output is picked by `brand/tools/pick_voice.py` on words and pitch, and the accent is judged by ear | github.com/resemble-ai/chatterbox | **MIT — code (pip `chatterbox-tts` 0.1.7) and weights (huggingface.co/ResembleAI/chatterbox, `license: mit`, checked 2026-09-22, including the `mtl` files)** |

Both GPU tools run offline on the dev machine's RTX 3050 via Vulkan. Download
URLs are in `brand/tools/idle_video.py`'s docstring so the video can be rebuilt.

**Why Chatterbox and not XTTS-v2.** XTTS is the better-known cloner and its
quality is comparable, but its licence is **CPML — non-commercial**, which a
public pilot could not rely on; F5-TTS's code is MIT but its published weights
are trained on a non-commercial corpus. Chatterbox is MIT for both, clones
from a few seconds of reference audio, and runs offline on CPU (this machine's
torch is CPU-only), so it is the best QUALITY available without a licence that
forbids the use. It pins `torch==2.6.0`, so it is installed in a throwaway
venv rather than the repo's Python — `brand/tools/generate_voice.py` says how.
Buer's reference is her own three cut lines, so the generated line sits beside
them in the same voice and the same recording.


## AI-generated content (credit on the about page)

- **Buer's animation and voice** (`idle-welcome-source.mp4`,
  `event-voice-lines-source.mp4`) are AI-generated. The idle video carried
  Google's visible AI-content sparkle, which the user chose to remove (brief
  §3.5 V1), so the about page must say the animation and voice are AI-made.

## Voice tools (V3, V4)

Not chosen yet. When chosen: tool, voice, licence, and whether it runs offline.
