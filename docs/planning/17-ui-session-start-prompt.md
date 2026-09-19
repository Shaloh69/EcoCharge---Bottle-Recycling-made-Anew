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
2. Save your context for the design work. From `memory.md`, read only the entries dated 2026-09-19. From `docs/planning/08-master-checklist.md`, read only Phase E. Skip the hardware history.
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
- **Check every image for cut edges, every time it changes:** run `python ops/check-image-edges.py`, then look at the image on light and dark, then screenshot the page it sits on. Both mascots are cut at the waist in the source, so always hide that edge behind a container.

**Already decided** (brief §12), so don't ask me again:
- App ID `io.github.shaloh69.ecocharge`, with a real release keystore in the same release, kept out of git and backed up.
- The mascots aren't Genshin-related, so no credit.
- The mascots exist only in my two images, one pose each. The logo comes from `EcoCharge.pdf`.
- The admin may switch component library if a better template needs it.
- **Still open:** the grey box behind the Scan › Deposit › Charge row. Show me `docs/design-reference/brand/notes/step-strip-explained.png` once and ask me. If I don't answer, rebuild the row without the box.

**Order of work:** brand assets first (logo SVG and mascot cut-outs, both edge-checked), then the kiosk start page, then the rest of the kiosk, the admin, the app (with the rename) and the website. Fix each surface's theme tokens before its first page.

**When the UI redo is finished, and only then:**
- The redo will probably take several sessions. After each `/clear`, I'll paste this same prompt again until it's done. "Done" means every Phase E redo item is `[x]` and `bash ops/ui-audit.sh --strict` exits 0.
- As the last act of the UI work, write the starting prompt for the next phase, **Debugging and Physical Testing of the System**, as `docs/planning/18-debug-and-physical-test-start-prompt.md`, and give it to me. Don't start that work yourself.
- Build it the same way as this one:
  - Its first line says that session is for debugging and physical testing **only**.
  - It says what to read first and what to skip, so the context goes on the work.
  - It carries the rules and hardware cautions that apply: CLAUDE.md's hard rules, gate G5, and the brownout rule.
  - It lists the open items, taken from the checklist and `14-production-readiness.md` rather than from memory. At least: the ultrasonic fix (my capacitor and PSU results, the module swap, then bin calibration); a real bottle deposit end to end; phone charging on real ports with per-port voltage calibration; the overcurrent trip load test before anything heavier than a phone; one person holding more than one port; pairing on the kiosk with the rebuilt app; and the AutoAdminLogon decision.
  - It lists what's already decided, so I'm not asked again.
  - It uses the same working rhythm, including writing the next phase's starting prompt at its own end if any phases remain.

**Working rhythm:**
- Commit after every page that passes, and record it in Phase E and under `docs/design-screenshots/revamp/`.
- Don't push to GitHub unless I say so.
- If the context gets long, or you notice yourself re-checking things that are already settled, stop at a page boundary, update `memory.md` and the checklist, and tell me it's time to `/clear`. Don't push through.
- End the session with the phase standings from `bash ops/phase-status.sh`, and tell me which parts you verified by reading real output and which you're unsure of.
