# CLAUDE.md — EcoCharge

A reverse-vending kiosk that rewards PET-bottle recycling with phone-charging
credits. Two ESP32 boards drive the physical kiosk (conveyor, relays,
ultrasonics, per-port current/voltage sensing); a Python service classifies
the bottle; a Node/Express API holds the ledger; a Flutter app, an admin
console (Next.js), a kiosk web UI, and a public website sit on top.
Self-hosted on a Windows desktop (`desktop-gklhcri`) behind Cloudflare quick
tunnels, with a second machine (`desktop-5nrh6ug`, "the kiosk PC") reachable
over Tailscale for flashing/serial work on the physical hardware.

## Read these, in order, at the start of every session

1. **`memory.md`** (repo root) — the running engineering log, newest-first.
   More current than any planning doc.
2. **`docs/planning/08-master-checklist.md`** — the single source of truth
   for per-item status. Every claim dated 2026-08-12 or later was verified
   against the live deployed system, not against another doc.
3. **`docs/planning/14-production-readiness.md`** — what must be true before
   a real pilot, ordered P0 first.
4. **`docs/planning/00-start-here.md`** — standing session rules, open
   `[!]` decisions, settled items not to re-litigate.

**Don't re-read the whole `docs/planning/00-14` series every session.** Those
four, then whatever specific phase or doc the current task actually touches.

## Hard rules

- **The repo and the live system win over the docs.** `05-feature-build-checklist.md`
  wrongly claimed primacy over `08-master-checklist.md` for 15 days before
  being caught — 27 items had to be corrected. Where a doc conflicts with
  what's actually running, flag it, fix the doc, then proceed.
- **Never rewrite git history, force-push, or delete/recreate a repo without
  an explicit go-ahead in that session.** This is the standing rule from the
  `/api/health-ai` key-leak incident: the fix, the key rotation, and the
  history rewrite were three separate asks, and the rewrite specifically
  waited for the user's word because it's the class of action that can't be
  walked back.
- **An exit code, a "completed" status, or a green test is not proof of
  anything by itself — read the actual output.** Confirmed twice on this
  project alone: a PlatformIO build failed *inside* a piped command whose
  wrapper still reported exit 0, and a brownout left the AI server's process
  running with zero restart-log entries while port 30012 was never bound for
  six minutes. Before trusting a result, name the specific line of output
  that would distinguish success from failure, then go read for that line —
  not the wrapper's verdict on it.
- **The ports 3/4 full-scale (4095) reading was the faulty ESP32-B, not the
  design — resolved 2026-09-11 on the replacement board**, which streams
  `3:255/408  4:284/51` with nothing connected, far below the 3908 trip, and
  `oc=0x0` throughout. Rev 4's premise that a radio-free board can use ADC2
  holds. **Do not energize any port yet all the same**: the overcurrent trip
  has still never been tested with a real load, and that remains the single
  most safety-relevant open item in this repo.
- **`relay_control.c`'s boot-off fail-safe is load-bearing.** Every relay is
  driven OFF at boot before any task starts, specifically so a reboot
  mid-session can't leave a charging port energized with nothing tracking
  it. Don't refactor relay init order without preserving that property.
- **A wedged ESP32 needs a physical unplug/replug, not another software
  reset.** `--before default-reset`, `usb-reset`, and a manual DTR/RTS pulse
  are all software-side EN toggles; a chip that stops answering after a
  couple of bootloader round-trips on marginal power will not be recovered
  by trying a different reset flag. This has been independently confirmed
  by two separate esptool implementations (the standalone v5.4.0 binary and
  PlatformIO's bundled v4.11.0) hitting the identical failure on the
  identical board.
- **Every Cloudflare quick-tunnel URL rotates on every restart** — a fact
  re-confirmed seven times over this project's life. A baked-in URL in a
  doc, a client build, or a host env file is wrong the moment the tunnel
  restarts. Re-point via the full runbook (`08-master-checklist.md` Phase A
  banner), never a one-off hand edit to a single file.
- **`NEXT_PUBLIC_*` is build-time inlined.** Editing the host's `.env.local`
  and restarting is not enough — the Next.js app must be rebuilt (locally;
  the host can't reach Google Fonts to build itself) and redeployed.
- **End every session or completed piece of work by reporting where the
  phases stand** — user's standing instruction, 2026-09-11. Run
  `bash ops/phase-status.sh` and report the real table. **Derive it, never
  recall it**: a remembered count is stale the moment anything is checked
  off, and the blocked (`[!]`) items are the part worth reading, because
  those need a person rather than more work. Full statement:
  `docs/planning/15-claude-code-playbook.md` §6.
- **Security findings get fixed immediately, keys rotated, and reported** —
  never filed as backlog.
- **Predated docs get moved and bannered, never deleted.**
- **PowerShell 5.1 on this host**: `Set-Content -Encoding utf8` writes a BOM
  that corrupts line 1 of `.env` files — use
  `[System.IO.File]::WriteAllLines(..., UTF8Encoding($false))`. A bash
  heredoc (`<<'EOF'`) crossing into a written file still eats one backslash
  level — use `bytes([92])`/`chr(92)` or the Write tool instead.

## Testing reality

Vitest unit + integration suites on the Node API; the integration suite
refuses to run unless `DATABASE_URL` contains `ecocharge_test` — a guard
that has already done its job once, skipping 6 tests rather than running
them against production when a tunnel died mid-session. ESP firmware has a
boot-time hardware self-test (`self_test.c`). No Flutter widget tests exist.
Treat "it compiles and the endpoint is wired" as necessary and nowhere near
sufficient — this project has shipped silently-broken things behind a clean
build twice (the web update-gate fail-open, five admin pages reading
`Paginated<T>` keys that never existed at runtime).

## Deployment

Host: `desktop-gklhcri`, reached as documented in
`reference_desktop_gklhcri_access.md`. Ten services run as Windows Scheduled
Tasks; **`/RU SYSTEM /RL HIGHEST` is load-bearing** and Logon Mode must read
`Interactive/Background`, not "Interactive only" — the latter cannot fire
`ONSTART` and caused a 7-hour outage before the fix. Docker Desktop
`AutoStart` is enabled for MySQL; `AutoAdminLogon` is still unset, so an
unattended reboot with nobody signing in still leaves the database absent.

Kiosk PC: `ecocharge@100.113.67.13` (Tailscale), used for ESP32 serial
work. It intentionally has no Python by default — the standalone
`esptool.exe` binary was chosen specifically to avoid that dependency; only
install a real Python/PlatformIO stack there on explicit request, and expect
an unpinned `platform = espressif32` to pull whatever ESP-IDF release is
current, which can silently diverge from whatever built the last known-good
binary.

## Claude Code process

Practices, context-management gates, task-handling rules, and prompt
templates for working this repo live in
[`docs/planning/15-claude-code-playbook.md`](docs/planning/15-claude-code-playbook.md).
Read it before a long or multi-session piece of work; the gates in
`.claude/hooks/ecocharge-gates.sh` restate the sharpest points on every turn
so they don't erode as context fills.
