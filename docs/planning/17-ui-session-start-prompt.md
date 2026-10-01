# 17 — Starting prompt for the UI redo session

Written 2026-09-19 at the user's request. **This prompt is for the UI redo
ONLY** (user: "THIS IS ONLY FOR THIS PURPOSE ONLY"). Reuse it after every
`/clear` until the redo is done; the session that finishes it writes
`18-debug-and-physical-test-start-prompt.md` for the next phase, Debugging and
Physical Testing. **Paste everything below the line into a fresh Claude Code
session (after `/clear`) at the repo root.** It tells
the session what to read and in what order, so the context goes on design work
rather than on 470 KB of hardware history. The rules themselves live in
`16-ui-overhaul-brief.md`; this prompt only summarises them, and the brief wins
if the two ever differ.

---

**THIS SESSION IS FOR THE UI REDO ONLY.** It is the EcoCharge full UI redo and nothing else: no firmware, bridge, sensor, infra or physical-testing work. The one exception is restoring a service that is down, because a page can't be verified against a dead instance. If you notice a problem outside the UI, write it in `memory.md` and the checklist for the next phase, and leave it there.

Everything below is a **mandatory rule** I set on 2026-09-19.

**Before you build anything:**
1. Read `docs/planning/16-ui-overhaul-brief.md` in full. It's the rulebook, and it wins over `02-design-mandate.md` where they disagree. Read the mandate only in the sections the current surface needs.
2. Save your context for the design work. From `memory.md`, read only the UI entries: "2026-09-22 (00:50) — The user's three decisions; the kiosk speaks…", "2026-09-20 (02:10) — UI redo session 3", "2026-09-19 (23:50) — UI redo session 2", "2026-09-19 (evening) — UI redo session 1" and "2026-09-19 — Context-degradation check, the UI audit…", plus any newer "UI redo session N" entry above them. **Skip the 21:30 and 22:40 entries of the same date — they are hardware (ESP32-A crash loop, ultrasonic firmware fix), already resolved.** From `docs/planning/08-master-checklist.md`, read only Phase E, **starting at its "RESUME HERE" note** — that is where the last UI session stopped. Skip the hardware history.
3. Confirm the Playwright MCP tools actually load: run ToolSearch for `mcp__playwright__browser_navigate` and check that you get a schema back, not just a name. If they don't load, stop and tell me, because the per-page loop depends on them.
4. Run `bash ops/ui-audit.sh` and show me the baseline.
5. Check that the host is up, and get the current tunnel URLs from it. They change on every restart, so don't use a URL from any doc or from memory.

**The rules** (the brief has the full text):
- A **full redo** of all 48 pages on the kiosk, admin, app and website, not an improvement of the old ones.
- **One page at a time.** For each page, find a real template online: it needs a live demo and an MIT, Apache or BSD licence, and it must not be one of EngiRent's references. Screenshot it with Playwright and copy its layout **and** its useful components. Build ours, screenshot it at the same viewports, show me both side by side, and **don't start the next page until this one passes its gate** (brief §5).
- Every page needs proper layout, responsiveness at every viewport the brief lists, UI animations, light and dark themes where the surface has both, and no hard-coded colours.
- Not bland: follow the anti-bland rules B1–B11.
- **The kiosk start page is my exact image** (`docs/design-reference/brand/kiosk-start-default-mascot.png`): its colours, fonts and icons. It passes when a 1080×1920 screenshot, overlaid on the image, matches.
- **The two mascots from my images go everywhere a mascot fits**: kiosk, admin, app and website. The male one is an easter egg: a 1-in-100 cryptographically random roll each time a mascot appears, with a force switch so you can screenshot it.
- **My logo goes on every surface** and becomes the app icon. Build one clean SVG: the wordmark paths from `logo-lockup-from-deck.svg` plus a vector trace of `logo-mark.png`, recoloured to my image's greens. Never ship the lockup SVG itself (brief §3.1).
- **The app is called EcoCharge** everywhere a person can see it. The rename is a release, so G9 applies: bump the version, rebuild after the bump, add a changelog entry, and raise `MIN_APP_VERSION`.
- **Check every image for cut edges, every time it changes:** run `python ops/check-image-edges.py`, then look at the image on light and dark, then screenshot the page it sits on. Both mascot stills are cut at the waist in the source, so always hide that edge behind a container (the maid appears full-body only in the videos).
- **The kiosk must handle every event and never strand anyone** (brief §11b, rules K1–K4, added 2026-09-19 late):
  - **K1:** every failure screen (rejected bottle, failed/full bin, bin not detected, bin timeout, scanner unavailable, a sensor fault, an API error) shows the mascot, one warm sentence, one action and a visible countdown, then **goes back to the main screen by itself**. During testing a "sensors not reading normally" screen stayed put and never reverted. Reproduce that first, then fix it.
  - **K2:** **one person's session must end completely** so the next person can scan the QR and link their own account. Done, both receipts, the idle timeout and every failure auto-return must call `endSession`, clear the token, and land on `/start` with a freshly minted QR. Prove it with two accounts.
  - **K3:** write an **event matrix** (`docs/design-reference/KIOSK-EVENTS.md`): every server event, reject reason, FSM state and sensor fault (including the new `out_of_range`) against every kiosk page, each with a designed state that is exercised and screenshotted, never just read in code.
  - **K4:** a hardware fault mid-session reverts to main.
- **Video and voice** (brief §3.5, rules V1–V4, added 2026-09-19 late). Sources are in `docs/design-reference/brand/video/`, transcribed there:
  - **V1: fix the idle video before using it** (`idle-welcome-source.mp4`, the maid mascot full-body, speaking). Trim before her bottle vanishes and make the loop seamless, key out the black background, upscale to 1080×1920, and remove the bottom-right sparkle mark. Edge-check sampled frames.
  - **V2:** the fixed video is the **new idle page**, with its audio. Between plays, show **4–6 silent pages** (the count is rolled each cycle), or let the video come up at a random moment.
  - **V3:** **use only the audio** of `event-voice-lines-source.mp4`. Cut its first three lines ("Welcome to EcoCharge!", "Please select an option.", "See you next time!") into clips for kiosk events (login, session hub, session end), normalised and never overlapping. **The fourth line, "Hi!", is not used. "Hi, hello, how are you?" (first touch) exists ONLY in the Arabic-accented voice (V4); Buer has no first-touch line and stays silent** (user, 2026-09-22). The source doesn't have it, so it is generated, and the tool and its licence are recorded. Add Edge's autoplay flag to `ops/kiosk_autorun.ps1`, add a mute/volume setting to `/diag`, and verify the audio plays after a reboot.
  - **V4:** the Arabic-accented voice happens **only when the 1-in-100 easter egg happens**, i.e. when that roll has put the suit mascot on screen. Then every voice line, idle and event, is the same English line in a **male voice with an Arabic accent**. The other 99 times, the voice is Buer's. The voice follows the screen's mascot roll and never rolls on its own. Record the tool and its licence.

**App-surface correction — DONE 2026-09-24; do not redo it.** Result: none of the four external app references has a working live demo (checked, one clicked in Playwright); Buer added to Home and the three empty/error states; released as app 1.3.0+4. Details in `REFERENCES.md` ("App-surface correction") and the checklist. What stays open is listed in the checklist's RESUME HERE note. The original instruction, kept for the record:

**App-surface correction (found 2026-09-23, by the user, after the app's 12 screens were already marked done):** the app surface (all 12 screens + the in-app theme picker) is functionally complete and committed, but two of this prompt's own mandatory rules were not actually followed while doing it. Both were caught by the user reading the work, not found independently — check this prompt's own rules against what was actually done before calling a surface finished, not just against the checklist.
1. **Rule violated — line 29 above: "find a real template online... screenshot it with Playwright... screenshot ours at the same viewports, show me both side by side."** Every app-screen reference this session (`danilo62x/flutter-fintech`, `NearHuscarl/flutter_login`, `Pyozer/introduction_screen`, plus the app's own deck/kiosk-sibling reuses) was read from source code, a README, or a static screenshot file — never visited live and Playwright-screenshotted, and never shown side by side with our own screenshot at a matching viewport. `docs/design-reference/REFERENCES.md`'s app rows are honest that no live demo was used ("none live... source read directly" / "screenshot read from the repo's own `screenshots/...`"), but an honest skip is still a skipped gate step, not a substitute for it. **Before Website starts:** for each of the 12 app screens, check whether its reference genuinely has a live demo (`danilo62x/flutter-fintech`'s README mentions the `template.dev.br` catalog — check whether that hosts one before assuming not) and, where one exists, Playwright-screenshot it and produce a real side-by-side against our own emulator screenshot, the same as the kiosk and admin surfaces already did. Where no live demo genuinely exists, say so explicitly per screen (most of this session's app references are downloadable packages with nothing hosted) rather than silently treating the source-read as equivalent.
2. **Rule under-applied — line 33 above: "the two mascots... go everywhere a mascot fits."** Only 3 of the app's 12 screens use a mascot (`splash`, `onboarding` slide 1, `update-required`); the other 9 — including three empty states (`credit balance`, `deposit history`, `kiosk list`) that use a plain Material icon instead — were never audited for a natural fit. **Before Website starts:** go back through all 12 app screens and add the mascot wherever it genuinely fits, empty/idle states especially, matching how the kiosk surface's own failure screens already pair mascot + one sentence. Also: the 1-in-100 male-mascot easter egg's force flag (`?mascot=male`) only reads via `Uri.base.queryParameters`, which is live on Flutter web and always empty on Android/iOS — and `flutter build web` is broken in this environment (see the App token/asset-layer checklist entry) — so the easter egg has never been visually verified on the app surface. Flag this as a real, unresolved verification gap rather than leaving it silently unmentioned again.

**Already decided** (brief §12), so don't ask me again:
- App ID `io.github.shaloh69.ecocharge`, with a real release keystore in the same release, kept out of git and backed up.
- The mascots aren't Genshin-related, so no credit.
- The mascot stills exist only in my two images, one pose each; the maid also appears, full-body, in my two videos. The logo comes from `EcoCharge.pdf`.
- The admin may switch component library if a better template needs it.
- **The grey box behind the Scan › Deposit › Charge row: NO box** (answered 2026-09-19). Rebuild the three steps natively, sharp, straight on the sheet.
- **The maid mascot's name is Buer.** The idle video gets all four fixes, including removing the corner AI mark (so credit the AI-made animation and voice on the about page). The easter-egg voice is English lines with an Arabic accent, not Arabic language.
- **Voice tool (2026-09-20, "the best quality one"): Chatterbox**, MIT for code and weights, recorded in REFERENCES.md. XTTS-v2 is out (non-commercial licence).
- **`/diag` sensors (2026-09-20, "decide which is best"): a device-key read proxied server-side by kiosk_web** — not a public endpoint, not a technician login. It is a server change, so it waits for the debugging phase.
- **The language switcher (2026-09-20): passed.** English-only stands; if Cebuano/Tagalog are ever enabled, the control goes on `/auth`.
- **Fonts are settled by measurement** (brief §2.4): Barlow Condensed 800 for "Welcome!", IBM Plex Sans 400 for body, Outfit 500 for the button and step labels; the handwritten callout is traced from the image. **Kiosk icons: Tabler** (installed). **Routing:** the image is built at `/start`, and `/` redirects there.

**Order of work:** brand assets, K2 (session end, `201d48c`), the idle video (V1), and **the whole kiosk surface are DONE** — all 14 kiosk pages redone, gated and live, the event matrix (K3), K1/K4 on every failure screen, the idle cycle (V2), and the kiosk's `ui-audit` rows at 0. **The admin console is DONE** — all 14 pages, light and dark. **The app is DONE** — the rename, the shared token/asset layer, all 12 screens, the in-app theme picker, and the correction pass (2026-09-24, released as 1.3.0+4). Don't redo any of the kiosk or admin work. V3/V4 audio is wired; the two generated pieces are `[!]` blocked on free memory, not on work. **The website is the only surface left.** Its token layer is DONE (2026-09-24: dark scheme, System/Light/Dark switcher, brand fonts and assets — see the checklist). Next: one recorded template for the shell (header with the logo, footer), then its 8 pages one at a time. Fix each surface's theme tokens before its first page.

**Release 1.4.1 when the website's 8 pages are done — not before** (decided 2026-10-01). The installed app (1.4.0) bakes a dead API host from rotation 15. `api_service.dart` is already re-pointed in the repo; the release was held so the website's half-finished token layer doesn't ship early. So the website's first deploy IS the app release, and it follows `CLAUDE.md` G9 in full:
- bump the pubspec to `1.4.1+7`;
- rebuild the APK **after** the bump, against the **current** tunnel host (it rotates; check it, don't trust this note);
- add a changelog entry;
- set `APK_VERSION` to `1.4.1`;
- deploy the website;
- check it **live**: the card reads `Android · v1.4.1`, the served hash equals the build, and `/changelog` shows the entry;
- set `LATEST_APP_VERSION` to `1.4.1` on the host.
- **Before building it, make the app read credits as decimals** (2026-10-01, thesis Table 2.3): a 190 mL bottle earns 0.5. Today `api_service.dart` converts `credit_balance`, `credits_awarded`, `balance_after`, `credits_used` and the tariff's `credits` with `toInt()`, so 0.5 shows as 0 and 2.5 as 2. Show halves as "½" or "0.5 min".

If the website redo stalls for days, ask me again rather than leaving phones on a dead host indefinitely.

**When the UI redo is finished, and only then:**
- The redo will probably take several sessions. After each `/clear`, I'll paste this same prompt again until it's done. "Done" means every Phase E redo item is `[x]` and `bash ops/ui-audit.sh --strict` exits 0.
- As the last act of the UI work, write the starting prompt for the next phase, **Debugging and Physical Testing of the System**, as `docs/planning/18-debug-and-physical-test-start-prompt.md`, and give it to me. Don't start that work yourself.
- Build it the same way as this one:
  - Its first line says that session is for debugging and physical testing **only**.
  - It says what to read first and what to skip, so the context goes on the work.
  - It carries the rules and hardware cautions that apply: CLAUDE.md's hard rules, gate G5, and the brownout rule.
  - It lists the open items, taken from the checklist and `14-production-readiness.md` rather than from memory. At least: the ultrasonic follow-ups (the fault itself was firmware, fixed in A 5.8.0 on 2026-09-19 — what remains is the entrance reading ~3.5 cm and holding the FSM in `scanning`, bin-top scatter, then bin calibration; and ESP32-A stays wired WITHOUT its own GND wire); a real bottle deposit end to end; phone charging on real ports with per-port voltage calibration; the overcurrent trip load test before anything heavier than a phone; one person holding more than one port; pairing on the kiosk with the rebuilt app; and the AutoAdminLogon decision.
  - It lists what's already decided, so I'm not asked again.
  - It uses the same working rhythm, including writing the next phase's starting prompt at its own end if any phases remain.

**Working rhythm:**
- Commit after every page that passes, and record it in Phase E and under `docs/design-screenshots/revamp/`.
- Don't push to GitHub unless I say so.
- If the context gets long, or you notice yourself re-checking things that are already settled, stop at a page boundary, update `memory.md` and the checklist, and tell me it's time to `/clear`. Don't push through.
- End the session with the phase standings from `bash ops/phase-status.sh`, and tell me which parts you verified by reading real output and which you're unsure of.
