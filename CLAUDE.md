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

> **A UI session — and the session after 2026-09-19 is one — skips this list.**
> Start from `docs/planning/17-ui-session-start-prompt.md`: the UI brief first,
> then only the 2026-09-19 entries of `memory.md` and only Phase E of the
> checklist. Items 1-4 total ~470 KB, nearly all hardware history, and read in
> full they would fill the context before the design work begins.
> **Those sessions are for the UI redo ONLY** (user, 2026-09-19). Reuse prompt 17
> after every `/clear` until the redo is done; the session that finishes it writes
> `docs/planning/18-debug-and-physical-test-start-prompt.md` for the next phase,
> Debugging and Physical Testing, and each later phase ends the same way.

1. **`memory.md`** (repo root) — the running engineering log, newest-first.
   More current than any planning doc.
2. **`docs/planning/08-master-checklist.md`** — the single source of truth
   for per-item status. Every claim dated 2026-08-12 or later was verified
   against the live deployed system, not against another doc.
3. **`docs/planning/14-production-readiness.md`** — what must be true before
   a real pilot, ordered P0 first.
4. **`docs/planning/00-start-here.md`** — standing session rules, open
   `[!]` decisions, settled items not to re-litigate.
5. **Any session that touches UI: `docs/planning/16-ui-overhaul-brief.md`,
   read BEFORE items 1-4** (see the note above). It is mandatory (user,
   2026-09-19) and wins over `02-design-mandate.md` where they disagree.
   **The session after 2026-09-19 is UI-only.**

**Don't re-read the whole `docs/planning/00-16` series every session.** Those
files, then whatever specific phase or doc the current task actually touches.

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
  holds. **Energising ports for PHONE-CLASS loads is approved (user,
  2026-09-18); the overcurrent trip's load test is deferred to the full
  physical test.** Stated plainly so nobody mistakes this for a passed test:
  the trip has still never been exercised with a real overload. The decision
  rests on what the machine is for - phones draw roughly 5-15 W, three orders
  of magnitude below the 15 A RMS trip, so the trip is not the thing standing
  between a phone and safety. It still must be load-tested before anything
  heavier than a phone is plugged in, and before a public pilot.
- **The ports are 220 V AC, so every measurement must be RMS — rev 4 was not.**
  Found 2026-09-13: ESP32-B rev 4 averaged eight back-to-back ADC reads, which
  on AC is one arbitrary point on the sine wave. The "~164 V" was the sensor's
  DC bias × 75.76, current was random, and **the rev 4 overcurrent trip could
  not have fired on a real AC overload** (it needed 2 s of consecutive
  above-threshold samples; a 60 Hz wave crosses zero 120×/s). Rev 5 (B 5.0.0,
  A 5.1.0) measures true RMS and real power over two mains cycles — **flashed to
  both boards and verified end to end 2026-09-13**: idle ports went from
  "164 V / 7.2 A / 1,200 W" to 1.5–38 V of pickup, ~0.1 A, and **±0.2 W real
  power** (uncorrelated noise cancels in mean(v×i), as it should). Always flash
  BOTH boards together: a mismatched pair reads the link as down and B cuts
  every relay. Never read AC sensors with single samples or short averages
  again. `ops/esp_capture.py` reads a board's boot log; stop the bridge first
  if you are reading A.
- **COM port numbers are NOT stable — never pin anything to one.** The kiosk
  PC rebooted 2026-09-13 22:12 and Windows re-enumerated the two identical
  CP210x adapters: ESP32-A moved COM5 -> COM9, COM8 stopped existing, and B
  took COM5. The bridge was pinned to `--port COM5`, so it connected happily
  to **B** and reported `serial=up` with `telemetry=0` — no error anywhere,
  and the dashboard just said "Waiting for telemetry". `ops/kiosk_bridge.py`
  now runs with `--port auto`: it probes each port for the `EC>` prefix that
  only A emits, and re-detects after 60 s of silence. Identify a board by what
  it SAYS (`EC>` = A, `ECOCHARGE-B:` = B), never by its port number.
- **BOTH USB serial ports must be read, not just ESP32-A's.** An unread second
  adapter stalls the first. Found 2026-09-14 after the console was reported as
  slow to update: telemetry reached the API in ~20 s bursts separated by
  **~70 s of total silence, sixteen times in half an hour**, on a ~90 s cycle.
  It was not the long-poll (proved by an A/B test), not the POST path (no slow
  POSTs logged), and not a wedged board — during a stall the bridge read
  **zero bytes** while ESP32-B still reported `link=up`, so A's CPU was running.
  The decisive capture: holding only A's port open, A went quiet at 30 s and
  resumed at **95.2 s, the exact instant a script opened COM5** (B's console).
  Two identical CP210x adapters share one USB path on this PC, and nothing was
  ever draining B, which logs continuously. `kiosk_bridge.py` now runs a
  `drain_loop()` that holds every non-A port open and reads it into the bin —
  after which the ~70 s gaps went to **zero**. It releases those ports before
  any re-detection (the adapters swap across reboots, so a drained port could
  be A) and hands one back immediately if it ever sees `EC>` on it. Do not
  "simplify" the bridge by dropping it: the burst-and-gap pattern has already
  been misdiagnosed twice, once as two competing bridges and once as SSE.
- **Only ever ONE bridge process.** Two of them fight over the same COM port:
  each re-detects after 60 s of silence and steals the port back, so telemetry
  arrives in ~15 s bursts with minute-long gaps and *no error anywhere*. Seen
  for real 2026-09-13 when a task restart left the old python process alive.
  The bridge now claims `127.0.0.1:47677` (was 49677 until 2026-11-01, when Windows took that port) at startup and exits if it is taken.
  **Do not diagnose this with process lists**: the bridge runs as SYSTEM, so a
  non-elevated `Win32_Process` query returns an empty CommandLine and silently
  matches nothing - it reported "0 bridge processes" while one was running.
- **Load policy and the overcurrent trip are separate layers** (user,
  2026-09-13). The trip (ESP32-B, 15 A RMS) is wiring protection. The
  "phones, power banks, laptops only" policy and energy-based credit use live
  in `server_main/src/services/loadMeteringService.ts`, **and never act on
  untrusted readings**: enforcement is off by default, and a port is trusted
  only after a near-zero reading with its relay OFF. Don't loosen either guard
  to "make detection work" on uncalibrated sensors. **Trust has a known blind
  spot:** it rejects a sensor that reports phantom load, but a sensor that
  reads ~0 because it is unwired, unpowered or dead also passes. With
  enforcement on, a dead current sensor never meters energy or catches an
  appliance (it fails toward time-only billing, not toward wrong rejections).
  So calibration against a real load must come before the enforcement switch,
  not after.
- **WIRING IS COMPLETE as of 2026-09-13 (user: "Everything is Wired" —
  sensors, relays, motors), but NOTHING IS CALIBRATED and two readings do not
  yet look right.** Do not describe the hardware as unwired again; do not treat
  any volts/amps figure as true. Measured baseline with relays OFF and nothing plugged in (2026-09-13, rev 5 RMS firmware): pin Vrms **P1 486-515 mV · P2 348-371 · P3 303-321 · P4 21-42**; pin Irms 8-18 mV on every port (the ACS712 noise floor); **real power -0.1 to +0.2 W everywhere**; `relays=0x0 oc=0x0 link=up`; ultrasonics **entrance / bin-top / bin-bot all exactly 400.0 cm**, which is `ULTRASONIC_MAX_DISTANCE_CM` — the no-echo timeout value, not a distance.
  Two things to resolve at the bench before trusting the numbers:
  1. **`VOLTAGE_SCALE` is wrong and cannot be one global constant.** Ports 1-3
     sit at 486 / 351 / 306 mV for what should be the same mains — ZMPT101B
     modules have a per-board gain pot, so each port needs its OWN scale
     factor. With the placeholder 75.76 they read 37 / 28 / 25 V.
  2. **Every sensor module is POWERED — measured 2026-09-13 via the new DC-bias
     line in ESP32-B's log** (a powered ACS712/ZMPT idles at mid-rail): V
     channels 2183-2228 mV, I channels 2296-2478 mV, all eight healthy.
     So the remaining faults are on the AC side, not the supply side:
     **Port 4's voltage module read 20-22 mV** despite a normal 2212 mV bias —
     its **gain pot was wound all the way down**; turning it up fixed it
     (2026-09-13). **All four current sensors work**: they were never broken,
     just unable to see small loads — a soldering iron reads correctly. The ultrasonics are now WIRED and still
     return the 400 cm no-echo value — see the dedicated rule below.
- **RESOLVED 2026-09-19 22:37 — THE ULTRASONIC FAULT WAS FIRMWARE, fixed in
  A 5.8.0 and verified live: all three sensors return `fault=ok` on every read.**
  `_measure_cm()` waited for ECHO to rise with `vTaskDelay(1)`, commented
  "1 ms" — but `CONFIG_FREERTOS_HZ=100`, so each sleep was up to 10 ms while
  the echo pulse is ~0.9–4 ms: the task slept through it (`no_echo_start`) or
  woke mid-pulse and timed only the remainder (the scattered short readings).
  **Every supply, capacitor, divider and TRIG-level theory in the rules below
  was chasing this bug; treat them as history, not as open leads.** Lesson:
  never sleep inside a timing measurement, and never trust a comment's tick
  length — read `CONFIG_FREERTOS_HZ`. **Superseded 2026-09-24 (A 5.9.0):** the
  old "entrance reads a steady 3.5 cm" and "bin-top scatters 78–171 cm" are gone.
  With the machine idle the entrance now reads 27–74 cm (never under its 15 cm
  trigger) and both bin sensors read a steady ~37.5 cm. **The bin is calibrated
  to that empty reading:** bottle-in-bin fires when either bin sensor reads
  more than 5 cm shorter than its own empty distance (`ULTRASONIC_BIN_*_EMPTY_CM`
  in `config.h`), replacing a fixed "< 20 cm" that could never fire for a bottle
  landing on the far half of a 37.5 cm bin. The server's fullness gauge uses
  `bin_empty_cm` = 37.3 (set 2026-09-24); `bin_full_cm` is still the unmeasured
  12 cm default. Moving either bin sensor or the bin means re-measuring both
  places. **ESP32-A's
  stable wiring:** its own GND wire removed, ESP32-B's kept (7+ minutes, zero
  restarts, link up); with A's GND wire attached it crash-looped for two days.
- **HISTORY — The ultrasonics are POWERED, CONNECTED and INTERMITTENT — not dead, and
  not a wiring fault.** Narrowed 2026-09-17 with A 5.5.0's per-sensor fault
  reasons, in three steps that each overturned the previous theory: (1) all
  three report `no_echo_start`, so ECHO never rises — that rules out a stuck or
  shorted echo line; (2) **`echo_idle_high=0,0,0/20`** — every ECHO line reads
  LOW on all twenty idle samples, so the lines are **driven**, which rules out
  the unpowered-sensor and disconnected-wire theories *and* the
  divider-below-threshold one; (3) the entrance sensor has twice returned a
  real 12.3 cm and taken the FSM into `scanning`. Powered, connected, holding
  their lines low, firing only occasionally **points at a marginal supply** —
  an HC-SR04 on a sagging or 3.3 V rail holds ECHO low but often fails to emit.
  **Measure VCC AT THE SENSOR while it is running**, and check whether all three
  share one rail. Do not go back to checking continuity: that question is
  answered. **Measured 2026-09-19: 4.7 V at all three sensors**, which are fed
  from the PSU's 5 V output, not the ESP32 (DC meter, so the real dips during
  each ping go lower). TRIG/ECHO reading ~0 V on a DC meter is expected either
  way and proves nothing. Equal voltage cannot explain bin-bottom's 66% against
  the others' ~2%, so something per-sensor differs too. **CORRECTED 2026-09-19:
  the PSU is the kiosk PC's own ATX supply** (user), feeding the PC and the
  sensors (5 V = red wires, COM = black). ATX supplies have **no V.ADJ pot** —
  the earlier "turn up the V.ADJ pot" advice was written for a bench switcher
  and does not apply; never open an ATX PSU. 4.7 V is at or just under the ATX
  5 V tolerance (4.75–5.25 V), so compare the PSU's own connector against the
  sensor end to see how much is lost in the tap wiring. **Do not try to raise
  it anyway until the TRIG-level test is done** — see the next two rules.
- **ESP32-A's crash loop was caused by something wired to its pins, not the
  board (2026-09-19): bare on USB it ran 8 minutes with zero restarts; wired,
  it restarted every 10–20 s for two days.** One ATX PSU feeds the PC and all
  peripherals, so the ESP32's USB ground IS the PSU's ground. A separate GND
  wire from the ESP32 to the peripherals makes a second path, and peripheral
  return current then flows through the ESP32 board and its USB cable. The fix
  being tested: **ESP32-A grounded ONLY through its USB cable**; every sensor
  and motor-driver ground on its own wire to an ATX black wire; the ECHO
  dividers' bottom resistors to ESP32-A's GND pin (the only thing on it).
  Conditions: never also feed ESP32-A from the ATX 5 V while USB is plugged in,
  and never unplug its USB while the peripherals are powered. **It looped
  again 2026-10-11..12 (~60 boots/h, then silent), and a raw capture on 10-12 showed why: the BOOTLOADER fails its image checksum with a different value every boot, and the bytes executed differ from the ELF - the board's flash reads are unreliable (power/ground on the flash bus, or a failing module), not a firmware fault.** Since A 5.11.0 the
  self-test skips its motor run after any crash reset, so a crash cannot drive
  the belt and feed the next one; keep that property. Boot events carry `rst`
  and `crashes`, the bridge logs `[ALARM]`, and the admin Alerts page shows a
  crash loop or a missing board (`services/boardHealthService.ts`). **ESP32-B is
  stable — leave its wiring alone**: its eight analog sensors read relative to
  its own GND, and a changed ground path would shift every reading.
- **TRIG is 3.3 V from the ESP32 with no level shifter** (2026-09-19). Many
  HC-SR04 clones need ~0.7 × VCC (3.36 V at 4.8 V) to see a high, so the
  trigger sits on their threshold — the leading explanation for
  `no_echo_start`. Test with a 5 V level shifter on one TRIG line before
  changing the supply voltage.
- **UPDATE 2026-09-18: ALL THREE sensors now intermittently return real
  echoes — this is the strongest evidence yet for the marginal-supply theory,
  not against it.** Quantified from ~3,200 live samples during user bench
  work (`C:\EcoCharge\logs\bridge.log`, not just eyeballed): entrance real
  **2.0%** of samples (13.3-14.4 cm), bin-top real **2.4%** (0.7-19.4 cm) —
  bin-top's first real reading EVER recorded — bin-bottom real **66.4%**
  (0.4-180 cm). All three flip back to `no_echo_start`/400.0 within seconds;
  it is genuinely random moment-to-moment, not a settled state. **Three
  independent connector faults producing intermittent success at the same
  time in the same session is a coincidence; one shared rail sagging under
  combined load, with each sensor's own margin setting its individual
  success rate, is not.** Bin-bottom's much higher rate likely just means it
  has the most margin of the three, not that it has a different root cause.
  Do not treat any of the three as fixed or as stable enough to calibrate
  against — this is a live-diagnosis update, not a repair.
- **The old framing, kept because the reasoning still applies:** wiring was
  never the fault. User confirmed the wiring 2026-09-14; measured the same day through
  the bridge's new `SENSORS` line: `entrance_cm=400.0 bin_top_cm=400.0
  bin_bot_cm=400.0`. 400.0 is `ULTRASONIC_MAX_DISTANCE_CM`, the no-echo timeout
  constant, so all three sensors are connected and none is returning an echo.
  Look at the 5 V rail and the ECHO divider, not the harness. **Never map that
  number to a distance**: for a downward-facing bin sensor "very far" reads as
  "empty", so a naive gauge shows 0% full on a bin that may be overflowing.
  `services/binLevelService.ts` returns **null**, not 0, for any reading at or
  above the max — and the kiosk renders null as an explicit "sensor not
  responding", never as an empty battery.
- **Five telemetry fields were silently dropped by the rev 5.0.0 rewrite, and
  one of them broke deposits.** `api_client.c` sent `bottle_at_entrance`,
  `bottle_in_bin`, `scan_timed_out`, `fsm_state` and `bin_level`;
  `host_link.c`, which replaced it in 9d8cdf0, sent none. Every one is
  `.optional()` in the server's zod schema, so an absent field raises nothing.
  The server only looks for a pending deposit on `bottle_in_bin=true`, and the
  kiosk deposit screen waits on the `bottleInBin` event that follows — so from
  2026-09-11 to 2026-09-14 **every deposit ran out its bin-confirmation
  timeout**. What hid it: the API's own log printed defaults for absent fields,
  so `fsm=idle bin=?% entrance=false inBin=false` read exactly like
  measurements. It now prints `MISSING` and names the bin fault. Restored in A
  5.3.0. **When a schema is all-optional, a missing field and a false reading
  are indistinguishable — log which one you actually got.**
- **Never let stdio bypass an installed UART driver on the console UART.**
  `host_link.c` installed the driver on UART0 for RX and left `printf` writing
  to the same FIFO in polling mode, with a comment claiming this *avoided*
  "racing two writers" — it was what created them. ESP-IDF requires
  `uart_vfs_dev_use_driver()` once the driver owns the console UART; it was
  never called anywhere in this repo. Cost: every ~5 minutes ESP32-A dumped
  ~260 kB in twenty seconds — **15,179 copies of one 15-byte fragment**, a
  partial write retried against a FIFO the ISR was mutating. Fixed in A 5.2.2,
  which also builds each telemetry frame in one buffer and emits it with a
  single `fwrite`: six separate `printf`s gave another task's `ESP_LOG` six
  chances to land *inside* a frame, and the bridge silently drops such a line
  as unparseable, so the loss looked like a missed sample.
- **The kiosk touchscreen autoruns from the TAILSCALE address, not the tunnel**
  (`ops/kiosk_autorun.ps1`, Scheduled Task `EcoChargeKioskUI`, set 2026-09-17).
  Two reasons, and both bite: the tunnel hostname rotates on every restart, and
  **camera permission is stored per origin**, so every rotation would re-prompt
  the bottle scanner for camera access on a screen with nobody there to click
  Allow. `http://desktop-gklhcri:30013` never rotates, and Edge is told to treat
  that one fixed private origin as secure so `getUserMedia` works — which is
  what makes the grant permanent. The page still calls the API over HTTPS at its
  baked tunnel URL; an HTTP page may call an HTTPS endpoint, only the reverse is
  blocked. Fallback if the tailnet is down: `/api/app-config` publishes
  `kiosk_url`, kept current by `repoint_tunnels.ps1`. **Registered AT LOGON with
  an Interactive principal** — the opposite of the host's `/RU SYSTEM` services,
  because a browser needs a desktop to draw on.
- **The kiosk PC signs in by itself and the touchscreen browser is SUPERVISED
  (2026-10-03).** Its `EcoCharge` account has a BLANK password (verified with
  `LogonUser`: error 1327, not 1326), so Windows already signed it in 9 s after
  boot, and `AutoAdminLogon=1` is now set explicitly with an empty
  `DefaultPassword`: nothing secret is stored. The real failure was the
  autorun itself: after the 2026-10-02 power cut Edge launched at 19:11:32,
  closed 30 s later, and the script ENDED NORMALLY. Task Scheduler only
  restarts a task that FAILS, so the screen stayed empty. `ops/kiosk_autorun.ps1`
  now checks every 10 s for the Edge process on the kiosk profile (by command
  line, not by PID: Edge often hands a launch off and that PID exits) and
  relaunches it, backing off after 5 deaths in 5 min. Verified by killing the
  browser: it was back in 2 s. **For maintenance, create
  `C:\EcoCharge\kiosk-ui.pause`** (or stop `EcoChargeKioskUI`), or it will
  keep reopening. If a password is ever set on that account, auto sign-in
  stops and storing one becomes the user's call.
- **A single sensor sample must never start a motor.** `BOTTLE_FSM_IDLE ->
  SCANNING` calls `conveyor_forward()`, so one spurious sub-threshold ultrasonic
  reading ran the belt for up to `BOTTLE_SCAN_TIMEOUT_MS` and then reversed it —
  observed repeatedly on 2026-09-17 with nothing in the machine, while the
  sensors were intermittent. `ultrasonic_bottle_at_entrance()` is debounced to
  `ULTRASONIC_ENTRANCE_CONFIRM_SAMPLES` consecutive sweeps (A 5.6.0), the same
  shape as `BOTTLE_BIN_CONFIRM_SAMPLES`. Keep that property when touching either
  path: noisy input reaching an actuator without confirmation is the bug.
- **The API connects to MySQL as `ecocharge_app`, NOT root (2026-09-18).** Two
  accounts, because the API runs `prisma migrate deploy` on every start:
  `ecocharge_app` (SELECT/INSERT/UPDATE/DELETE on `ecocharge.*`) in
  `DATABASE_URL`, and `ecocharge_migrate` (ALL on `ecocharge.*`, nothing
  outside) in `MIGRATION_DATABASE_URL`. **One data-only account would have been
  a trap**: with nothing pending, `migrate deploy` succeeds even as a data-only
  user, so the break would surface only at the next schema-changing deploy —
  at boot, fatally. `startup.ts` routes the Prisma CLI through
  `MIGRATION_DATABASE_URL` and falls back to `DATABASE_URL` when unset.
  **Root now lives only inside the container**; `backup_mysql.ps1` and
  `restore_test.ps1` read it there from `MYSQL_ROOT_PASSWORD` and were never
  affected. Rotate with `ops/db_create_least_privilege_users.ps1` then
  `ops/db_switch_to_least_privilege.ps1`. A schema migration now needs
  `MIGRATION_DATABASE_URL` set — a deploy that only sets `DATABASE_URL` will
  fail at boot.
- **Judge an API restart on `[Startup] Ready`, never on the port alone.** The
  API binds its port BEFORE running migrations, so a crash-looping API still
  answers telemetry with 200 between restarts. During the 2026-09-18 database
  switch a malformed `DATABASE_URL` produced exactly that: port bound, telemetry
  200, and `Connecting to database…` every ~7 s as the process died and the
  `.bat` loop relaunched it. A port-plus-telemetry check would have called that
  healthy.
- **Temporary kiosk accounts are ONE PER PERSON — never a shared guest**
  (user, 2026-10-03, branch `feature/kiosk-temp-account`). "Continue as Guest"
  → `/guest`; "No PIN code yet? Click here" creates a NEW user row with its
  own 5-digit guest number and 6-digit PIN (server CSPRNG, PIN bcrypt-hashed,
  shown once), its own balance in the normal ledger. Sign-in issues a KIOSK
  token like pairing; unknown, wrong and expired give ONE answer; wrong PINs
  lock the number (escalating), the kiosk and the IP, each its own limiter.
  3 days without a sign-in closes it and forfeits the credits (a
  `guest_expired` SPEND); there is no PIN recovery. It is saved into a real
  account from the app (number + PIN) or at the kiosk after pairing, in one
  transaction that awards once. **History, still binding:** the OLD guest
  mode (removed 2026-09-18) gave every guest the same `guest@kiosk.local`
  row, so credits went into a pool that could never reach the person who
  earned them. Never reuse that row, `isGuestUser()` or a shared account for
  anything; if a design puts two people's credits in one account, it is wrong.
- **The kiosk QR is an https URL on purpose** (user, 2026-09-18). The
  phone-app path starts by scanning the code on the kiosk screen with the
  app. The QR encodes
  `<WEBSITE_URL>/pair?token=…&kiosk=…` rather than JSON or an `ecocharge://`
  scheme **so that a phone WITHOUT the app still lands somewhere useful** — the
  `/pair` page on the public website, which points at the download. Do not
  "simplify" it back to a custom scheme: a phone with no handler for one does
  nothing at all, silently. Three properties are load-bearing and each was a
  bug once: the code is **server-minted** (`services/pairingService.ts`, 128
  CSPRNG bits — the kiosk browser used to invent it with `Math.random()`, and
  that code is worth an access token); it is handed over **exactly once** and
  destroyed; and an expired code reads as **"unknown", never "expired"**, so
  the endpoint is not an oracle. The pairing rate limits are sized from what
  the kiosk actually does — 900/15 min for a 2 s poll, 60/15 min for minting.
  **Never reuse a limiter from another endpoint here**: the first attempt put
  the 5-per-15-min guest limiter on the poll, which would have broken pairing
  for every real person while reviewing as correct.
- **A kiosk token dies with its kiosk session — keep it that way** (2026-09-19,
  brief 16 §11b K2). `/qr-status` signs a *kiosk* token (`ksid` = session id,
  `isAdmin:false` always, 30 min), and `requireAuth` refuses it once that
  session is ended. A new `/qr-link` ends every other open session on that
  kiosk. Before this, the screen held an ordinary user token, so ending a visit
  left a working token (and an admin's rights, if an admin paired) on a public
  machine. Never sign a kiosk token as a plain user token, and never end a
  visit by clearing storage alone: go through `leaveToStart()` in
  `kiosk_web/lib/api.ts`. Refresh tokens are also refused as bearer tokens now.
- **Android App Links cannot work while the hostname rotates.** They need a
  fixed domain serving `assetlinks.json` with the app's signing fingerprint,
  and every Cloudflare quick-tunnel restart changes the hostname. `/pair`
  therefore tells the person to open the app and scan again, rather than
  offering a button that would silently do nothing. This is waiting on a
  permanent domain, not on more code.
- **One person may hold more than one charging port at the same time** (user,
  2026-09-18). The only exclusivity is per physical port
  (`kioskId + portNumber + status:active`); nothing keys on the user, and
  nothing should. Verified by reading `routes/charging.ts` and both clients on
  2026-09-18 — not yet by a live test, which needs energised ports.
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
- **The UI is being REDONE, not improved — and the rules are MANDATORY**
  (user, 2026-09-19): *"in the next session all i said ... with the Proper
  Layouting and redo of all designs are MANDATORY RULES to follow."* All of it
  lives in `docs/planning/16-ui-overhaul-brief.md`: a full revamp of all 48
  pages on four surfaces, **one page at a time** against a real template found
  online and compared in a Playwright session (layout AND components), each
  page passing its gate before the next starts; proper layout, responsiveness
  and animation on every page; the kiosk start page built to **the exact image**
  in `docs/design-reference/brand/` (colours, fonts, icons measured there);
  **the two mascots in those images everywhere** a mascot fits, the male one as
  a **1-in-100 easter egg**; **the logo in that image on every surface**; the app
  **named EcoCharge** everywhere a person can see; real theming; and the
  anti-bland rules B1–B11. **Every image asset is checked for cut edges every
  time it changes** — `python ops/check-image-edges.py`, then a look on light and
  dark, then the page it sits on. `bash ops/ui-audit.sh` is the objective half of
  "is it themed properly" (baseline 2026-09-19: 351 hard-coded colours in the
  kiosk, 146 in the app, no dark mode on the website). Both images are flattened
  composites and both mascots are **cut at the waist in the source** — there is
  no lower body to recover.
- **ALWAYS UPDATE THE WEBSITE** (user, 2026-10-14). The website is how people
  learn what changed, so **every change a person can see or feel, and every
  significant system-wide change, gets a dated entry in
  `client/web/lib/changelog-data.ts`, the website deployed, and the live
  `/changelog` checked, in the SAME pass as the change** - whether or not the
  app changed. That covers kiosk screens, **API behaviour** (rules like guest expiry,
  points and limits, new or changed endpoints, error and refusal messages),
  machine behaviour, firmware and anything that changes what the kiosk, the
  app or the admin console does (user, 2026-10-14: "the API also"). A change with no app build skips the APK and version steps below
  but not this one. Purely internal work nobody can observe (tests, refactors,
  logs) needs no entry; say so in the report rather than leaving it unsaid.
  Build the release from the LIVE website plus the release files (see the
  worktree rule below), never from half-done pages.
- **A shipped app change is not shipped until the APK, the version, and the
  changelog all move together** (user, 2026-09-18). Whenever the mobile app
  changes, or anything significant changes system-wide, do all four, in the
  same pass:
  1. **Bump the app version** in `client/flutter_app/pubspec.yaml`
     (`version: x.y.z+build`) — both halves, never just one.
  2. **Rebuild the APK** and put it at `client/web/public/downloads/ecocharge.apk`,
     then deploy the website. **Rebuild AFTER the version bump**, or the APK
     reports the old version and the update gate reads it as stale.
  3. **Add a changelog entry** to `client/web/lib/changelog-data.ts` —
     newest-first, real dated history, written for the person using the kiosk,
     not for the repo. It feeds both `/changelog` and `/update-required`.
  4. **Keep `APK_VERSION` in `components/DownloadClient.tsx` equal to the
     pubspec version and to the file actually being served.** A download page
     naming a version it is not serving is worse than one naming none.
  5. **Deploy the website and check it LIVE** (user, 2026-10-01: "when an apk
     update always do this and update the website and changelogs"). An APK
     update is not done until, on the live website URL, the download card reads
     **`Android · v<new version>`**, the downloaded file's hash equals the
     built APK's, and `/changelog` shows the new entry. A repo commit or a local
     build is not evidence. **Every APK rebuild counts as an update**, including
     one made only to bake a new tunnel URL: it gets the bump, the changelog
     entry and the website deploy like any other.
  6. **The kiosk's "No app yet?" QR points at the website's MAIN PAGE** (user,
     2026-10-01), never at the APK file or `/download`. It is read at runtime
     from `/api/app-config`'s `website_url`, so a release never edits the QR;
     the main page is where a first-timer learns what EcoCharge is and finds
     the download. (The PAIRING QR is different: `/pair?token=…`, see below.)
  **A release may not drag unfinished website work live.** If the repo's
  website holds half-done pages, build the release from the website as it is
  LIVE plus only the release files (APK, `APK_VERSION`, changelog), in a
  worktree on drive D:. That is how 1.4.0 and 1.4.1 shipped while the dark-mode
  token layer (`290ddd4`) waited for its pages.
  For a change that breaks older installs — the 2026-09-18 QR format, for
  instance — also raise **`MIN_APP_VERSION`** on the host so old apps hard-block
  instead of failing in a person's hands at the machine; raise
  `LATEST_APP_VERSION` for everything else, which only nudges.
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

## The AI model

**Since 2026-10-03 the bottle SIZE comes from the detector**, the user's
`v3.pt` (Ultralytics Platform "EcoCharge Bottle Detection v3", YOLO26s,
classes `190ml`...`2000ml`, 1,557 conveyor images). Deployed as
`server_AI/models/best_detector_v3.pt` via `YOLO_WEIGHTS` in the host's
`server_AI/.env`. The old `best_detector.pt` is kept for rollback (one `.env`
line). On v3's own 155-image test split: 150 sized correctly (96.8%), 1
missed, and no mistake overpays. The previous detector plus classifier, on
the same images: 47 of 155 bottles found, 8 sized correctly. The classifier
now supplies brand and condition only; `inference.py` switches the volume
source by itself when every detector class is named `<n>ml`, and logs any
disagreement with the classifier. The `.ndjson` manifest in the repo root
carries signed CDN links and is gitignored.

## Testing reality

Vitest unit + integration suites on the Node API. **Run integration tests ONLY
with `npm run test:integration`.** The developer `.env` points at the LIVE
database with root credentials; only that command attaches the guard. A bare
`npx vitest run src/__tests__` skipped it on 2026-10-12 and wrote test kiosks,
users, deposits and credits into production (`vitest.config.mts` now makes that
command run nothing). The integration suite
refuses to run unless `DATABASE_URL` contains `ecocharge_test` — a guard
that has already done its job once, skipping 6 tests rather than running
them against production when a tunnel died mid-session. ESP firmware has a
boot-time hardware self-test (`self_test.c`). The Flutter app has one unit
test file since 2026-09-18 (`test/kiosk_qr_test.dart`, 13 tests on the QR
parser) and still no widget tests.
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
`AutoStart` is enabled for MySQL, **but on 2026-10-14 Docker Desktop's engine
hung after a reboot (`MountDisk/HCS/E_ACCESSDENIED`: it launches with a limited
token) and the API sat without a database for ~12 h.** Scheduled Task
`EcoChargeDockerGuard` (`ops/docker_guard.ps1`, `ops/register_docker_guard.ps1`)
now runs elevated at logon of `transfer`: it does nothing if the engine answers,
else relaunches Docker Desktop elevated and runs `docker compose up -d`; log
`D:\EcoCharge\logs\docker_guard.log`. **`AutoAdminLogon` is still unset, so with
nobody signing in after a reboot neither Docker nor the guard runs** (storing
that password is the user's call). Never kill `com.docker.service` when
restarting Docker (it is on-demand and a kill silently repeats a failed try).

Kiosk PC: `ecocharge@100.113.67.13` (Tailscale). Since rev 5.0.0
(2026-09-11) it is part of the running system, not just a flashing bench:
ESP32-A has no WiFi, so `ops/kiosk_bridge.py` (Scheduled Task
`EcoChargeBridge`, plus `EcoChargeBridgeWatchdog`) owns COM5 and relays
telemetry and commands to the API. Python and PlatformIO were installed there
2026-09-11 on explicit request; an unpinned `platform = espressif32` still
pulls whatever ESP-IDF release is current.

**Addresses that deliberately do NOT use a tunnel — never re-point these to
one** (set 2026-09-13):
- Kiosk PC bridge `ECOCHARGE_API_URL` = `http://desktop-gklhcri:30010`, over
  Tailscale (WireGuard-encrypted). It had silently stayed on a dead
  ninth-rotation hostname through two rotations, because re-pointing it was
  never in the runbook.
- Host server-side calls use localhost: API `AI_SERVER_URL` and kiosk_web
  `AI_URL` = `http://localhost:30012`; kiosk_web `API_INTERNAL_URL` =
  `http://localhost:30010`. Calling a same-host service through its public
  tunnel is a hairpin — measured 11.9 s for the API and a hard failure for the
  AI server, which made the kiosk report a healthy AI server as offline.
- Only the browser-facing values still follow the tunnels:
  `NEXT_PUBLIC_API_URL`, `ALLOWED_ORIGINS`, `APP_DOWNLOAD_URL`, and the Flutter
  built-in fallback in `lib/services/api_endpoint.dart`.
- **The phone app finds the API by itself from app 1.4.2** (2026-10-12):
  `ApiEndpoint` reads the public gist
  `gist.github.com/Shaloh69/933e972ca36b8ddb6ab475a6448e2a79` (`endpoint.json`,
  `{"api": "https://…trycloudflare.com"}`) at start-up, uses it only if its
  `/health` answers, else the last address that worked, else the built-in one.
  **After every rotation, update the gist** (runbook step 3b) - otherwise
  every phone falls back to an address that is dead. Only https
  `*.trycloudflare.com` is accepted. Whoever controls that GitHub account can
  redirect every phone's login token, so guard it. Kiosk, admin and website
  still bake the host at build time.

## Brownout / power-loss recovery — STANDING RULE

The host has gone down **five times** (2026-09-03, 2026-09-12, 2026-09-13,
2026-09-18 — host-only, with the kiosk PC still up — and 2026-09-23, an unclean
power loss at 18:33 after which everything restarted by itself and only the
tunnel re-point was needed).
User's standing instruction, 2026-09-13: **every time it happens, rerun the
entire service stack and record the incident in `ops/BROWNOUT-LOG.md`** — a
file, not chat, so the history survives `/clear`.

**Symptom:** every tunnel URL returns `530` and SSH to the host times out. If
the kiosk PC is unreachable too, it is a site-wide power event, not a host bug.

**Procedure — run it, don't re-derive it:**
1. Host: copy `ops/brownout_recovery.ps1` to `C:\Users\transfer\` and run it.
   It waits for MySQL, starts any service whose **port** is not bound, and
   prints the rotated hostnames. It probes ports on purpose: after the
   2026-09-03 brownout the AI server's task read `Running` for six minutes
   while port 30012 was never bound.
2. Verify all five new URLs from outside (`/health`, `/login`, `/`).
3. Host: `ops/repoint_tunnels.ps1 -ApiUrl … -AdminUrl … -AiUrl … -KioskUrl … -WebUrl …`
   — BOM-free, key-scoped, and it keeps the localhost values above.
   **3b.** Publish the new API address to the app's gist:
   `ops/publish_endpoint.ps1` on the host (needs its token file), or from the
   dev machine `gh gist edit 933e972ca36b8ddb6ab475a6448e2a79 -f endpoint.json
   <file>`. Read it back from the raw URL before calling it done.
4. Dev machine: update both apps' `.env.local` and `api_service.dart`, rebuild
   `web_console` and `kiosk_web`, confirm the new hostname is in
   `.next/static/chunks` and no old hostname exists outside `.next/cache`.
5. Ship each build as a tarball; **extract into a staging folder, then swap**.
   Deleting `.next` before extracting is how the 2026-09-13 deploy was left
   half-done when power dropped mid-command.
6. Restart `EcoChargeAPI`. Verify `/api/app-config` shows the new download URL,
   CORS preflight returns the new kiosk and admin origins, and kiosk
   `/api/health-ai` and `/api/health-backend` both say `online:true`.
   **6b. Reload the kiosk touchscreen**: a page loaded before the swap keeps
   the OLD build, and its JavaScript calls the dead API host (found
   2026-10-12: Edge had been open since before the reboot). Close the Edge
   process on the kiosk profile; the supervisor relaunches it in seconds.
7. Confirm a fresh `POST /telemetry 200` in
   `D:\EcoCharge\logs\server_main\stdout.log`. If none: is the kiosk PC on?
   Read `C:\EcoCharge\logs\bridge.log` there.
8. Append the incident to `ops/BROWNOUT-LOG.md`, then report phase standings.

**"All services listening" is half of recovery, not the end of it.**

**Every long-running host task must have `ExecutionTimeLimit = PT0S`.**
`schtasks /Create` defaults to PT72H, and on 2026-10-01, exactly 72 h after
boot, Windows killed all ten EcoCharge tasks at once (`0x41306`). The watchdog
revived the services and nothing revived the tunnels: ~11.5 h offline with
every port bound. `brownout_recovery.ps1` re-enforces it. **This host is
shared** with UniThrift (31000-31005) and EngiRent (3000/3001/5000/3307). Stop
EcoCharge processes by port owner or by command line, **never
`taskkill /IM node.exe` or `/IM cloudflared.exe`**, which would take the other
projects down with ours.

## Claude Code process

Practices, context-management gates, task-handling rules, and prompt
templates for working this repo live in
[`docs/planning/15-claude-code-playbook.md`](docs/planning/15-claude-code-playbook.md).
Read it before a long or multi-session piece of work; the gates in
`.claude/hooks/ecocharge-gates.sh` restate the sharpest points on every turn
so they don't erode as context fills.
