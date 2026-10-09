# Kiosk event matrix (brief 16 §11b, rule K3)

Every event, reject reason, machine state and fault the kiosk can meet, against
the pages it can meet them on: what the person sees, and where the screen goes
next. Written 2026-09-20 from the code, before any kiosk page after `/start`
was redone (K3 requires that order). Each row names the page that must design
it; the **Shot** column is filled when that page passes its gate, with the
screenshot under `docs/design-screenshots/revamp/kiosk/<page>/`.

**Sources read, not recalled:** `server/server_main/src/routes/devices.ts`
(every `broadcastToKiosk`), `routes/kiosk.ts`, `services/binLevelService.ts`,
`esp/ecocharge/src/bottle_fsm.c` + `ultrasonic.c` (state and fault names),
`client/kiosk_web/lib/api.ts`, `lib/rejection.ts`, `hooks/usePorts.ts`, and
every `app/**/page.tsx`.

## The rules the designed column follows

- **K1 — no dead ends.** Every outcome screen shows **the mascot, one warm
  sentence, one action and a visible countdown**, then goes to `/start` by
  itself. A tap may leave sooner; nothing waits forever.
- **K2 — a visit ends completely** (done, `201d48c`): `leaveToStart()` ends the
  server session, clears storage and lands on `/start`.
- **K4 — a hardware fault mid-flow** shows its fault state, ends the visit and
  returns to `/start`. **Credits are never at risk** — they live on the account,
  not the kiosk session — so the copy says so, and ending the visit loses
  nothing.
- **One shared component** carries every outcome: `OutcomeScreen` (to build
  with the first page that needs it) — mascot, tone (`success` / `warn` /
  `fault`), one sentence, one optional detail line, one action, a countdown
  ring. Countdowns: **15 s** after a success or a person-fixable failure (time
  to read and tap "Try again"), **10 s** after a machine fault (there is
  nothing for the person to do).

## How rows are exercised without hardware

No row may be marked done from reading code. **Decided 2026-09-20: rows are
driven from OUTSIDE the app**, by Playwright harness scripts that script the
long-poll's frames (the exact `ports` / `bottleInBin` / `nudgeDone` /
`unsupportedLoad` events a real machine sends), answer the API and the
kiosk's own `/api/detect` and `/api/health-ai`, and stub the camera with a
synthetic feed (or a denial, for F4). The pages run their real code paths.

The `?sim=<ROW-ID>` switch first planned here was dropped for this: any
in-app way to fake events would also exist on the live kiosk, where it could
put a "credits earned" screen in front of someone who earned nothing. The
harness lives in `.playwright-mcp/` (git-ignored, the only folder the MCP
browser can load scripts from); copies are kept with each page's screenshots.
Rules learned writing it: seed a visit on a 404 page (the K2 guard ends a
visit it finds on home or `/auth`), assert DPR 1 before every capture, and
close the browser after any `addInitScript` (it persists for the page).

---

## A. Events the server pushes to the kiosk

The kiosk's live channel is a long-poll (`GET /api/kiosk/:id/events`, since
2026-09-13 — Cloudflare quick tunnels do not carry SSE). The server sends the
kiosk exactly four event types.

| ID | Event | Pages | Today (read in code) | Designed outcome | Exercised by | Shot |
|---|---|---|---|---|---|---|
| A1 | `ports` — every telemetry frame (~2 s): port status, `fsmState`, `bottleAtEntrance`, `scanTimedOut`, bin level/status/almost-full/full, `ultrasonic`, `ultrasonicFault`, `sensorLink` | `/session`, `/session/charging`, `/diag` (via `usePorts`); `/session/deposit` (own listener) | Slot rail, bin gauge and diag update live | Live update, no screen change | `?sim=A1` | `session/hub-normal.png` (live rail, bin, slots) |
| A2 | `ports.bottleAtEntrance = true` | `/session/deposit` (phase `waiting`) | Starts the scan loop | Deposit moves to "Scanning your bottle…" | `?sim=A2` | `session-deposit/deposit-scanning.png` (entrance frame starts the scan) |
| A3 | `ports.scanTimedOut = true` / `fsmState: "rejecting"` | `/session/deposit` | Ignored: the page classifies its own scan loop (C1–C3) | Same — the kiosk's classification decides the reject reason; the firmware's timeout only returns the bottle | `?sim=A3` | |
| A4 | `ports.binAlmostFull` / `binFull` | `/session` (banner), `/session/deposit` | Hub shows an almost-full banner | Hub: banner (warn). Deposit refused at the server → **B2** | `?sim=A4` | `session/hub-A4-almost-full.png` |
| A5 | `ports.sensorLink = false` (ESP32-B unreachable — it cuts every relay) | `/session`, `/session/charging`, `/receipt/charge` | `/diag` shows DOWN; the hub does not react | Hub: "Charge now" disabled with the reason. Mid charging flow → **fault outcome** (K4), 10 s → `/start` | `?sim=A5` | `session-charging/charging-K4-link-down.png` (fault outcome); `diag/diag-faults.png` (DOWN, with what it means) |
| A6 | `ports.ultrasonicFault.entrance ≠ "ok"` | `/session/deposit` (waiting), `/session` | **Dropped:** the kiosk's `KioskSensors` type never reads `ultrasonicFault` — only `/diag` guesses from the distance | Deposit: **fault outcome** "The bottle slot isn't seeing anything right now…" (K4). Hub: "Add to credits" disabled with the reason | `?sim=A6-<code>` | `session/hub-A6-entrance-fault.png` (deposit disabled after 3 bad frames); `session-deposit/deposit-K4-A6-entrance-fault.png` (K4) |
| A7 | `ports.ultrasonicFault.bin_top` / `bin_bot ≠ "ok"` | `/session/deposit`, `/session` | Dropped (as A6); the bin gauge says "Bin sensor not responding" from the bin status only | Before a bottle goes in: fault outcome (the bin cannot confirm, so no credit could be awarded). Hub: deposit disabled | `?sim=A7-<code>` | |
| A8 | `bottleInBin {confirmed: true, credits_awarded}` | `/session/deposit` (phase `approved`) | 1.5 s "confirmed", then `/session/result?status=accepted`, which waits for a tap | **Success outcome** with the credits earned, action "Deposit another", 15 s → credit receipt | `?sim=A8` | `session-deposit/deposit-bin-confirmed.png` → `session-result/result-A8-accepted.png` (15 s → receipt) |
| A9 | `bottleInBin {confirmed: false}` | `/session/deposit` (approved) | 2.5 s, then result `bin_not_detected` (waits for a tap) | → **C4** | `?sim=A9` | C4's screen: `session-result/result-bin_not_detected.png` (the event itself not yet scripted) |
| A10 | `nudgeDone {seq, stillMs}` | `/session/deposit` (scanning) | Triggers the frame capture | No UI change (it times the camera) | `?sim=A2` script | `session-deposit/deposit-scanning.png` (nudgeDone frames drive the looks) |
| A11 | `unsupportedLoad {port, watts, maxWatts, refundedCredits, message}` | `/session`, `/session/charging` (via `usePorts`), `/receipt/charge` | A notice for `REJECTION_NOTICE_MS` on pages using `usePorts`; the charge receipt does not listen | **Warn notice** on whatever page is showing: which port, "phones, power banks and laptops only", credits refunded. On the charge receipt it replaces the "charging" message | `?sim=A11` | `session/hub-A11-refused-device.png` (in the notice band; the rail stays on screen); `session-charging/charging-A11-refused-device.png` (the load-policy panel hides while the banner is up) |

## B. Names on the brief's list that are not kiosk events

The brief lists `telemetry`, `bin_full`, `offline`, `refresh`, `EARN` and `SPEND`
next to the events. None of them reaches the kiosk as an event — here is what
each one is, and where it does touch the kiosk.

| ID | Name | What it actually is | Where the kiosk meets it | Designed outcome | Exercised by | Shot |
|---|---|---|---|---|---|---|
| B1 | `telemetry` | The **admin** broadcast of each frame | The kiosk gets the same data as `ports` (A1) | — (A1) | — | — |
| B2 | `bin_full` | An **admin alert type**, and the API's **409 `{error:"bin_full"}`** on a deposit at ≥ 95 % | `/session/deposit` → `/session/bin-full`, which **waits for a tap forever** (K1 violation) | **Warn outcome**: "Thanks for recycling — the bin is full right now." "No credits were taken." Action "Charge with my credits" if the balance > 0, else "Done"; 15 s → `/start` | Seeded 409 | `session-bin-full/bin-full-with-credits.png`, `bin-full-no-credits.png` |
| B3 | `offline` | An **admin alert type** (kiosk unseen for 2 min) | Its kiosk-side equivalents are **F3** (no telemetry) and **F1** (API unreachable) | — (F1, F3) | — | — |
| B4 | `refresh` | A **token type**; refresh tokens are refused as bearer tokens since K2 | Its kiosk-side equivalent is **F2** (401) | — (F2) | — | — |
| B5 | `EARN` | The **credit transaction** written when the bin confirms | `credits_awarded` in A8; the balance on `/session` and `/receipt/credit` | Shown on the success outcome (A8) and the receipt | `?sim=A8` | `session-result/result-A8-accepted.png` (+2 credits) |
| B6 | `SPEND` | The **credit transaction** written when charging starts | `/session/charging` → `/receipt/charge` | Shown on the charge receipt | Real call on a seeded account | |

## C. Reject reasons (`lib/rejection.ts`) — all end on `/session/result`

Today `/session/result` **waits for a tap forever** in every one of these (K1
violation; `result/page.tsx` has no timer). Designed: one outcome each, the
reason's own sentence, action **"Try again"** (→ `/session/deposit`), **15 s →
`/start`**.

| ID | Reason | Cause | Designed sentence (tone) | Exercised by | Shot |
|---|---|---|---|---|---|
| C1 | `nothing_detected` | Every scan reached the AI and saw no bottle | "I couldn't see a bottle — try placing it label-up in the slot." (warn) | `/session/result?status=rejected&reason=nothing_detected` | `session-result/result-nothing_detected.png`; K1 verified: left alone it went to `/start` with storage cleared |
| C2 | `low_confidence` | A bottle was seen, below the 0.5 accept floor | "That one's hard to read — turn the label toward the camera." Shows the best % (warn) | `…&reason=low_confidence&conf=0.31` | `session-result/result-low_confidence.png` |
| C3 | `scanner_unavailable` | No attempt reached the AI server | "The scanner is taking a break — it's not your bottle." (fault) | `…&reason=scanner_unavailable` | `session-result/result-scanner_unavailable.png` (fault tone, 10 s) |
| C4 | `bin_not_detected` | The bottle was accepted but the bin sensor never fired (A9) | "Your bottle was accepted, but the bin didn't register it, so no credits were added." (warn) | `…&reason=bin_not_detected` | `session-result/result-bin_not_detected.png` |
| C5 | `bin_timeout` | No `bottleInBin` within 12 s (10 s firmware + 2 s travel) | As C4, "the bin took too long to answer" (warn) | `…&reason=bin_timeout` | `session-result/result-bin_timeout.png` |

## D. The bottle FSM (`esp/ecocharge/src/bottle_fsm.c`)

Five states, sent as `fsmState` in every `ports` frame. The person never sees
them by name; they surface as the deposit page's status line.

| ID | State | Deposit shows | Designed | Exercised by | Shot |
|---|---|---|---|---|---|
| D1 | `idle` | "Waiting for bottle…" | "Put your bottle in the slot" + an animated hint | `?sim=D1` | `session-deposit/deposit-waiting.png` |
| D2 | `scanning` | Scan attempt N of 6 | "Scanning your bottle…" + progress | `?sim=A2` | `session-deposit/deposit-scanning.png` |
| D3 | `dropping` | (still "approved") | "Dropping it in…" | `?sim=D3` | |
| D4 | `confirming` | Waiting for the bin | "Checking the bin…" with the bin gauge | `?sim=D4` | `session-deposit/deposit-bin-wait.png` |
| D5 | `rejecting` | (the reject path) | "Returning your bottle" → C1–C3 | `?sim=A3` | |
| D6 | Any non-`idle` state **for > 30 s** with no progress | Nothing — the page waits; since K2 the idle-suspension cap (180 s) ends the visit | **Fault outcome** (K4) after 30 s, 10 s → `/start` | Scripted `/api/detect`: a 503, and a request that never answers | **Done for the scan loop 2026-09-20**: `detectBottle` has a 15 s limit and the loop stops after two failed looks with nothing judged — measured **5.1 s** (503) and **34.8 s** (no answer), both → `result-scanner_unavailable.png`. Other non-idle states still rely on the 180 s cap |

## E. Sensor faults (`esp/ecocharge/src/ultrasonic.c`, `services/binLevelService.ts`)

Per-sensor codes, one per ultrasonic (`entrance`, `bin_top`, `bin_bot`), in
`ports.ultrasonicFault`. **The kiosk must read this field** (A6/A7) and stop
deciding "no echo" from a distance ≥ 399.5 cm — a real echo can read up to
≈ 514 cm (brief §11).

| ID | Code | Meaning | Person sees | `/diag` shows | Shot |
|---|---|---|---|---|---|
| E1 | `ok` | A real echo | Nothing | the distance | |
| E2 | `no_echo_start` | ECHO never rose | A6/A7 fault outcome | "no echo — sensor not answering" | |
| E3 | `stuck_high` | ECHO never fell | A6/A7 | "echo stuck high — check the wiring" | |
| E4 | `high_before_trig` | ECHO already high before the trigger | A6/A7 | "echo line busy before the ping" | |
| E5 | `out_of_range` | An echo outside the measurable range (A 5.8.0) | A6/A7 | "reading out of range" | |

Bin level has its own status (`binLevelService.ts`), shown by the bin gauge:

| ID | `binStatus` | Gauge shows (today, `BinBatteryGauge.tsx`) | Designed | Shot |
|---|---|---|---|---|
| E6 | `ok` | the level | the level, with almost-full / full tiers | `session-deposit/deposit-bin-wait.png` (bin 42 %) |
| E7 | `no_echo` | "Bin sensor not responding" | same words, fault tone — **never a 0 % battery** | |
| E8 | `no_reading` | "Waiting for bin sensor" | same, neutral | |
| E9 | `out_of_range` | "Bin sensor reading looks wrong" | same, fault tone | |
| E10 | `bad_calibration` | (falls to the generic text) | "Bin needs calibrating" — technician wording, fault tone | |

**The screen the user saw on 2026-09-19** ("sensors not reading normally",
which then never went back to main) matches no literal string in the code.
The nearest are E7/E9 on the bin gauge, shown on `/session` and during the
deposit's bin wait — both screens where, until K2's 180 s cap, a missing
sensor could hold the page indefinitely. It is reproduced as `?sim=A7-no_echo_start`
on `/session/deposit` when that page is redone, and the designed A7 outcome
replaces it.

## G. The voice (brief §3.5 V3/V4)

Four lines, each on one event. `lib/speech.ts` plays them; **the machine ships
muted**, so every row below is silent until someone turns sound on at `/diag`.
Two lines never overlap: starting one stops the other, and a touch on the idle
screen stops whatever is speaking.

**The voice follows the mascot the screen already drew** — with the 1-in-100
suit mascot up, the same English words play in the male voice (`*-male.webm`);
the other 99 times it is Buer. The voice never rolls for itself.

| ID | Line | Said on | Source | Verified |
|---|---|---|---|---|
| G1 | "Hi, hello, how are you?" | the first touch on `/start`, **only with the suit mascot up** | **generated**, the Arabic-accented voice ONLY — Buer has no such line (user, 2026-09-22); the recording only ever says "Hi!" | at 1080×1920 with `Audio` instrumented: Buer → no Audio object, lands on `/auth`; suit mascot → one `hello-male.webm`, `play()` called; the file serves 200 (29,395 B); `hello.webm` is 404 by design. **The accent itself is unheard by any script.** |
| G2 | "Welcome to EcoCharge!" | `/auth/linked` — the phone has just linked | cut from `event-voice-lines-source.mp4` 0.00–1.88 | same, plus transcribed back word-for-word after the cut |
| G3 | "Please select an option." | `/session`, the hub | cut 2.18–3.76 | same |
| G4 | "See you next time!" | either receipt — the visit is over | cut 4.48–5.58 | same |

Cut and normalised by `brand/tools/event_audio.py` (−16 LUFS, the same as the
idle video, so no line jumps out against it); generated by
`brand/tools/generate_voice.py`. A line whose file is missing is simply
silent — nothing throws.

## F. Client-side conditions

| ID | Condition | Pages | Today | Designed | Exercised by | Shot |
|---|---|---|---|---|---|---|
| F1 | API unreachable / 5xx | Any page that calls the API | Mixed: deposit shows "Something went wrong" with **no action and no countdown** (phase `error`) — leaves only after the 120 s away-timer; others show an inline error or nothing | **Fault outcome** "I can't reach the EcoCharge server right now." Action "Try again", 10 s → `/start` | Seeded network error | `/auth`: `auth/auth-F1-server-unreachable.png` (the card retries on its own 15 s countdown — the visit has not started, so there is nothing to end); `session-deposit/deposit-F1-server.png` (approve failed → fault outcome, 10 s → `/start`) |
| F2 | 401 on any call or the long-poll (session ended elsewhere, token expired) | Every visit page | `leaveToStart()` immediately (K2, verified) | Same, plus one line on `/start` for 4 s: "Your visit ended." | Real: end the session via a second `/qr-link` | |
| F3 | **No telemetry frame for ≥ 15 s** (ESP32-A, the bridge or the kiosk PC is down) | `/session`, `/session/deposit` | **Not detected**: `sensors.receivedAt` exists but nothing compares it to now | Hub: deposit disabled "The machine is resting". Deposit: **fault outcome** (K4), 10 s → `/start` | `?sim=F3` (a stream that stops) | |
| F4 | Camera unavailable (`getUserMedia` fails) | `/session/deposit` | Phase `error` (as F1) | Fault outcome "The scanner camera isn't available." 10 s → `/start` | Deny the camera in Playwright | `session-deposit/deposit-F4-camera-off.png` (was a status line and an endless wait) |
| F5 | Idle timeout: 30 s at home → attract; 120 s away → visit ends | All | Done (K2) | Same; the attract becomes the idle cycle (V2) | Real | |
| F6 | Idle-suspension cap: a page suspended > 180 s | `/session/deposit` | Visit ends (K2) | Unchanged — the safety net under D6/F3 | Real (wait) | |
| F7 | Pairing code expires on `/auth` | `/auth` | A fresh code is minted at zero (K2) | Same, with a countdown ring | Real | `auth/auth-ours-default.png` (ring + "New code in m:ss") |
| F8 | Charging start refused (port taken 409, not enough credits) | `/session/charging` | **Done 2026-09-20** | Warn outcome with the reason, action "Pick another slot"/"Choose again", 15 s → `/session`; anything else is a fault outcome, 10 s → `/start` | Seeded 409 and 400 | `session-charging/charging-F8-port-taken.png`, `charging-F8-not-enough-credits.png`, `charging-F1-server.png` |
| F9 | Unspent-credit visit after a fault | any | — | Covered by K4's copy: credits stay on the account | — | |

## H. Temporary guest accounts (prompt 19, 2026-10-03)

Each guest is their OWN temporary account: a guest number and a 6-digit PIN,
one user row per person, never a shared guest. Written before the pages were
built (K3). Server side: `routes/guest.ts`, `services/guestAccountService.ts`.

| ID | Event | Pages | Designed outcome | Exercised by | Shot |
|---|---|---|---|---|---|
| H1 | Number + PIN don't match (unknown number, wrong PIN, or an account closed after 30 days unused — **one answer for all three**, `401 no_match`) | `/guest` | The PIN boxes shake once and clear, "That number and PIN don't match. Check them and try again." The number stays filled in. No countdown: the person is mid-task | Real call, wrong PIN, on the local API || `guest/guest-ours-H1-no-match.png` (a real wrong PIN on the local API) |
| H2 | Locked: too many wrong PINs (`429 too_many_tries`, `retry_after_seconds`) — per number, per kiosk or per IP | `/guest` | Warn panel with the mascot's sentence "Too many tries — this number is resting for N minutes." The pad is disabled; action "Make a new guest account" stays available; 15 s → `/start` (K1) | Real: six wrong PINs on the local API || `guest/guest-ours-H2-locked.png` (a real lock after five wrong PINs; verified it went to `/start` by itself) |
| H3 | API unreachable / 5xx on sign-in or create (F1) | `/guest`, `/guest/new` | Fault outcome "I can't reach the EcoCharge server right now." Action "Try again", 10 s → `/start` | Seeded network error (API stopped) || `guest/guest-ours-H3-server.png` (sign-in call aborted) |
| H4 | Create refused: `429` (too many new accounts at this kiosk) | `/guest/new` | Warn outcome "Lots of new guests right now — please wait a minute and try again." 15 s → `/start` | Seeded 429 || `guest/guest-ours-H4-busy.png` (create answered 429) |
| H5 | The one-time number and PIN, never shown again | `/guest/new` | Shown large with "Write this down or take a photo", the 30-day rule and the app nudge. Leaving needs a deliberate "I've saved it" tap; a reload of the page does NOT show them again (they live only in memory) | Real create, then reload || `guest-new/guest-new-ours-default.png`, `guest-new-ours-male.png`; reload: `guest-new/guest-new-H5-reload.png` (no PIN shown, none in sessionStorage) |
| H6 | Signed in as a guest: the nudge | `/session`, `/session/result` (accepted), `/receipt/credit`, `/receipt/charge`, `/receipt/guest` | One band: guest number, "Create an account in the EcoCharge app so you don't lose these credits", a QR to the website's MAIN page (`website_url`), and on the hub "Save to my app" | Real guest visit on the local API || `guest-nudge/hub-guest-nudge.png`, `result-accepted-guest.png`, `receipt-credit-guest.png`, `receipt-charge-guest.png` - **on the hub a machine notice (F3, the AI health check, A4-A7) still takes the band: it explains a disabled button; the nudge is on every other guest screen** |
| H7 | A guest taps "Done" (the sign-out screen) | `/receipt/guest` | A receipt of the guest account (number, credits, "keep it alive by signing in within 30 days"), the nudge, 15 s → `/start`; the visit is ended on arrival (K2) | Real || `guest-nudge/receipt-guest-signout.png` (real figures after client-side navigation; the visit ended) |
| H8 | "Save to my app" → the phone pairs → `guest_offer` | `/auth?save=1` → `/auth/linked` | Linked page shows "Move N credits from guest 12345 to <name>'s account?" — "Move them" / "Not now". Moved → the new balance; `409`/`404` → "Already saved" (warn line, no error page) | Real: guest code + a registered app user's `/qr-link` on the local API || `guest-nudge/auth-save-mode.png`, `linked-offer.png`, `linked-offer-moved.png` (8 credits moved, the guest number then refused), `linked-offer-declined.png` (nothing moved, the guest number still signs in) |
| H9 | A guest's token dies mid-visit (claimed from the app on another phone, expired, ended elsewhere) | every visit page | As F2: `leaveToStart()` | Real: claim from the API while the kiosk visit is open || Real, 2026-10-03: a guest on the hub, the account claimed from the app through the API - the next request got 401 and the kiosk went to `/start` with storage cleared |

## Found while writing this (read in code, 2026-09-20)

1. **FIXED 2026-09-20 (the hub and deposit redo).** ~~The kiosk drops `ultrasonicFault`~~ — the server sends it in every `ports`
   frame (`devices.ts`), but `KioskSensors` has no field for it, so no page can
   tell a faulted sensor from a missing one. Fix with the first sensor-aware
   page (`/session` or `/session/deposit`), and move `/diag`'s "no echo" test
   from distance to the field (brief §11).
2. **FIXED 2026-09-20** (`hooks/useMachineState.ts`, 15 s). ~~Stale telemetry is never noticed~~ (F3) — a dead ESP32-A leaves the
   deposit page waiting for a bottle that can never be detected.
3. **FIXED 2026-09-20** (one `OutcomeScreen` for all three). ~~Three dead ends violate K1 today:~~ `/session/result` (every outcome),
   `/session/bin-full`, and the deposit page's `error` phase.
4. **FIXED 2026-09-20 with the page's redo.** ~~`/session/charging`'s Back goes to `/session/result`~~, not the hub
   (`charging/page.tsx`, `StationConfirmBar onBack`) — fix when that page is
   redone.
5. **Still open** (the receipt ends the visit, so it holds no event stream): **the charge receipt does not listen for `unsupportedLoad`** (A11) — a
   refused device during the receipt is invisible there.
