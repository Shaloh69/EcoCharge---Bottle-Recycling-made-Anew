# Brownout / power-loss log — desktop-gklhcri

**Standing rule (user, 2026-09-13):** every time the host loses power, rerun the
entire service stack and add an entry here. This file exists so the history
survives `/clear` and never has to be rebuilt from chat.

Procedure: `CLAUDE.md` → "Brownout / power-loss recovery". Tooling:
`ops/brownout_recovery.ps1` (recover + report), `ops/repoint_tunnels.ps1`
(host env re-point).

Times are host-local (UTC+8) unless marked Z.

---

## How to add an entry

Newest first. Keep each field factual and say how each claim was verified.

```
## YYYY-MM-DD HH:MM — <one-line summary>
- Detected by:
- Down for:
- Came back on its own?:     (services / MySQL / tunnels — which needed a push)
- Tunnel rotation #:
- What broke that recovery didn't catch:
- Verified by:               (the specific output lines, not task states)
- Still open:
```

---

## 2026-09-18 04:30 — host went down alone; the kiosk PC stayed up, so this was NOT a site-wide power event

- Detected by: an SSH that had worked seconds earlier timed out mid-deploy, and
  the API tunnel answered Cloudflare **1033** (tunnel unresolvable). All four
  tunnels then returned **530**.
- **Not a brownout, on the evidence.** The standing symptom check is "if the
  kiosk PC is unreachable too, it is site-wide". `ssh ecocharge@100.113.67.13`
  answered normally throughout, the bridge kept reading ESP32-A (`serial=up`,
  SENSORS lines every few seconds), so **there was power and network at the
  kiosk**. Whatever happened was specific to `desktop-gklhcri`: its own power,
  a crash, a reboot, or its network.
- Down for: unresolved at time of writing.
- Came back on its own?: no. Nothing can be done remotely — the recovery script
  runs ON the host, so this one needs a person at the machine.
- Tunnel rotation #: will be the **13th** once it is restarted. The hostnames in
  use until 04:30 were api `bundle-profession-delivers-departments`, kiosk
  `quoted-irrigation-boc-opinions`, web `broadcast-burner-phi-trembl`, admin
  `followed-species-acc-til`, ai `built-processes-victor-coal`. All five are
  dead; do not reuse them.
- Verified by: `tailscale status` from the kiosk PC — `desktop-gklhcri ...
  offline, last seen 7m ago, tx 936 rx 0`; `Test-NetConnection desktop-gklhcri
  -Port 30010` → False; and `C:\EcoCharge\logs\bridge.log` filling with
  `ConnectTimeoutError ... connect timeout=10` from 04:30 onward. Not inferred
  from the tunnel error alone.
- What was in flight: the pairing release had already been deployed and verified
  end to end (API, kiosk_web, web all swapped and proven at 04:11-04:22), so the
  **code on the host's disk is the new code** and survives the outage. What did
  NOT get done before it went away: uploading the rebuilt APK to the website's
  `public/downloads`, and raising `MIN_APP_VERSION`/`LATEST_APP_VERSION` to
  1.1.0. Both are repo-side ready and are the first things to do after recovery.
- Still open: power the host on, then run the full runbook — it is a rotation as
  well as a restart. `ops/brownout_recovery.ps1`, then
  `ops/repoint_tunnels.ps1` with the five new hostnames (it now also writes
  `WEBSITE_URL` and the kiosk display origin `http://desktop-gklhcri:30013`),
  then rebuild `web_console` + `kiosk_web` + `web` on the dev machine against
  the new API hostname and ship them, then the two APK items above.

---

## 2026-09-13 ~00:25 — power lost again mid-deploy; eleventh tunnel rotation

- **Detected by:** an SSH command died with `Connection reset`; every tunnel then
  returned `530` and SSH timed out. The kiosk PC had already been unreachable,
  so this was site-wide. **User confirmed it was a brownout.**
- **Down for:** roughly 00:25 → 15:00, when the user reported both machines up.
- **Came back on its own?** Yes, fully. `ops/brownout_recovery.ps1` found MySQL
  healthy and all five ports already bound; it started nothing.
- **Tunnel rotation:** #11. API `phillips-owners-containing-book`, admin
  `browsers-winner-jail-ministries`, AI `loads-forums-infant-bon`, kiosk
  `what-permalink-teenage-tigers`, website `protecting-turn-theater-unable`.
- **What broke that recovery didn't catch:**
  - **A half-finished deploy.** Power dropped during a kiosk_web swap that
    deleted `.next` before extracting. It happened to die before the delete —
    `.next` was intact — but the new `API_INTERNAL_URL` env key was never
    written. Fixed the procedure: extract to a staging folder, then swap.
  - **The kiosk PC bridge was still on the ninth-rotation API hostname**, so
    no telemetry had reached the API through two whole rotations — re-pointing
    the bridge was never in the runbook. Moved it to Tailscale
    (`http://desktop-gklhcri:30010`: 251 ms vs 818 ms via tunnel), which does
    not rotate.
- **Verified by:** all five URLs 200 from outside; `/api/app-config` returning
  the new download URL; CORS preflight echoing the new kiosk and admin origins;
  kiosk `health-ai` `{"online":true,"auth":true}` and `health-backend`
  `{"online":true,"status":200,"url":"http://localhost:30010"}`; a fresh
  `POST /telemetry 200` in 258 ms; newest `device_telemetry` row (id 2160)
  holding all four ports with `port` and `overcurrent` intact.
- **Still open:** readings are floating-pin noise until sensors are wired;
  `AutoAdminLogon` still unset.

## 2026-09-12 23:47 — unattended reboot; tenth tunnel rotation

- **Detected by:** `LastBootUpTime` = 2026-09-12 23:47:59, found while checking
  why every probe to the 2026-09-11 hostnames failed. Cause not confirmed;
  treated as a power event given the pattern.
- **Came back on its own?** Yes — ten services, MySQL healthy, ports
  30010-30014 bound. The `/RU SYSTEM` fix and the watchdog both held.
- **Tunnel rotation:** #10 (API `zoning-translations-suspended-colony`).
- **What broke that recovery didn't catch:**
  - **Telemetry had stopped** — the API log showed only `/health` pings.
  - **The deployed API was well behind the repo**: `appConfig.ts` missing, so
    `GET /api/app-config` 404'd in production; and the 2026-09-11 telemetry
    fixes (`portData` broadcast, `port`/`overcurrent` zod keys) had never been
    deployed. Schema and runtime dependencies hashed identical, so `src/` was
    synced and rebuilt.
  - **Hairpin routing**: kiosk_web and the API called same-host services via
    their public tunnels — AI via tunnel failed outright (000 after 22 s) while
    localhost answered in 0.21 s. Moved every server-side call to localhost.
  - A comment line in the host's `kiosk_web/.env.local` was multi-round
    double-encoded (mojibake from past non-BOM-safe writes). Rewritten as ASCII.
- **Verified by:** as above, re-run after the 2026-09-13 outage.

## 2026-09-03 — brownout; AI server hung silently; seventh tunnel rotation

- **Came back on its own?** Mostly. **The AI server did not**: its task read
  `Running`, four `python` processes existed, but port 30012 was never bound
  for six minutes and `restarts.log` had zero lines — the `.bat` loop only
  catches a process that *exits*, not one that hangs. A clean restart
  recovered it in 75 s.
- **What it led to:** `ops/health_watchdog.ps1`, which probes ports instead of
  trusting task state, and which later restarted a hung AI server unattended
  in ~4 min during a subsequent blackout.
- **Detail:** `docs/planning/08-master-checklist.md`, Phase A banner.
