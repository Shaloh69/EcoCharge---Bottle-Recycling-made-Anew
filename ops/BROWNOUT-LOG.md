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

## 2026-12-01 07:40 - every EcoCharge scheduled task was Disabled; rotation 33

- **Shape:** host up since 11-18, but all 16 EcoCharge tasks read `Disabled` (not Docker guard), so no service or tunnel had started. The user asked for "everything back on".
- **Fix:** `Enable-ScheduledTask` on each, then `brownout_recovery.ps1`: four ports up in 25 s; the AI server took ~40 s more to bind (log showed t27, ten classes). Who disabled them is unknown.
- **Re-point:** `repoint_tunnels.ps1` (no BOM), gist read back, `kiosk_web` + `web_console` rebuilt (first parallel build failed in `next/font` reading Google's response; rebuilt one at a time) and swapped, API `Ready` in 28 s.
- **Verified:** app-config shows the new URLs and 1.4.5; CORS allows the new kiosk and admin origins; health-ai/health-backend online; served APK hash = built hash.
- **NOT done: the kiosk PC (`desktop-5nrh6ug`) did not answer SSH and Tailscale showed it offline, so no bridge, no machine telemetry and no touchscreen reload.**

## 2026-11-13 12:45 - host rebooted 11-12 04:33 (user asked for a server reset); rotation 32

- **Shape:** host restart, kiosk PC stayed up. After the 11-11 release attempt the host's SSH had been hanging; after the restart it answered normally. All five ports came up by themselves, MySQL healthy; every tunnel hostname had rotated.
- **Recovery run:** `brownout_recovery.ps1` -> `repoint_tunnels.ps1` (BOM check clean) -> gist read back from the raw URL -> `kiosk_web` and `web_console` rebuilt locally (new host in `.next/static`, old host in none) and swapped via staging -> API restarted (`[Startup] Ready`, 48 s) -> kiosk Edge relaunched in 8 s.
- **Also finished the app 1.4.5 release that the SSH hang had cut short:** APK uploaded and installed only after its SHA-256 matched the build (`4B87CB43...`), previous kept as `ecocharge-1.4.4.apk.bak`; `LATEST_APP_VERSION=1.4.5` (`.env.prev_20261113` kept). Live: card reads v1.4.5, served hash = built hash, changelog shows the 2026-11-11 entry.
- **Verified:** `/api/app-config` new URLs and 1.4.5; CORS allows the new kiosk and admin origins; kiosk health-ai and health-backend online; telemetry flowing.
- **Found:** a stray entrance detection (no visit active) puts ESP32-A in `holding` for the full 10-minute limit (seen 11-12 twice, 11-13 12:35). Nothing clears it because no kiosk session exists to send `clear_conveyor`.

## 2026-10-26 21:10 - host restarted 19:15 (kiosk PC stayed up); rotation 31

- **Shape:** host-only restart. The kiosk PC's last boot was 10-25 16:32, so power was
  not lost site-wide. The host was already up ~1 h 45 min when noticed.
- **Came back on its own?** Yes: all five ports bound, all five tunnels answered from
  outside, telemetry was already arriving (`POST /telemetry 200`). Only the clients were stale.
- **Recovery run:** `brownout_recovery.ps1` -> `repoint_tunnels.ps1` (BOM check clean) ->
  gist `endpoint.json` updated and read back from the raw URL -> `kiosk_web` and
  `web_console` rebuilt locally (new host in `.next/static`, old host in none) and swapped
  via staging -> API restarted (`[Startup] Ready` after 8 s) -> kiosk Edge closed, supervisor
  relaunched it in 6 s.
- **Verified:** `/api/app-config` shows the new download/kiosk/website URLs; CORS preflight
  allows the new kiosk and admin origins; kiosk `/api/health-ai` and `/api/health-backend`
  both `online:true`.
- **Two slips of mine, both harmless but worth knowing:** a stray `deploy_api.ps1` ran with
  the 10-15 tarball (the same build already live; the previous dist is kept as
  `dist_prev_20261026_210734`), and the first two `swap_next` calls failed on a mangled
  tarball path, which left the old builds running until the retry.
- **Not done:** the Flutter fallback address in `api_endpoint.dart` still names an old
  tunnel. The app reads the gist first, so no APK rebuild was made (any rebuild is a release).

## 2026-10-14 17:20 - host rebooted 05:33; Docker could not start its engine, so MySQL and the API were down ~12 h (rotation 30)
- Detected by: the user ("the server is down"); every tunnel returned no answer, host SSH worked.
- Down for: from the 05:33 reboot to ~18:00 (the API log shows it retrying the database from boot).
- Came back on its own?: services, tunnels and the API task all did. **Docker Desktop did not**: its engine sat 2 h 31 min+ at "waiting for the engine to respond to _ping", so `ecocharge-mysql` never started and the API exhausted its 12 database retries. A site-wide cause was ruled out first: the host answered SSH and Tailscale showed it direct; the kiosk PC had been offline since ~22:00 on 10-13 (before the reboot).
- Tunnel rotation #: 30 (API airport-navigate-else-training, admin twins-gained-puts-scuba, AI featured-watson-paths-findarticles, kiosk rare-communist-gmbh-cartridge, website knowing-automation-galaxy-finds).
- What broke that recovery didn't catch: `brownout_recovery.ps1` reports "all five services listening" and stops there; it does not check Docker or MySQL, and `EcoChargeMySQLUp` only runs `docker compose up` (useless while the engine is hung). **Root cause, from Docker's backend log:** `Wsl/Service/CreateInstance/MountDisk/HCS/E_ACCESSDENIED` when mounting `D:\DockerDesktopWSL\disk\docker_data.vhdx`. Docker Desktop launched in the user's session with a LIMITED token was refused; the same disk mounted fine for an administrator (`wsl --mount` succeeded), and launching Docker Desktop through a one-off task with RunLevel Highest brought the engine up in 5 s. Two things I tried first did nothing: restarting Docker (twice; the second time my own cleanup killed `com.docker.service`, so it repeated the first attempt), and resetting the data disk's ACL (it had 22 stale per-VM entries; saved to `D:\DockerDesktopWSL\docker_data.vhdx.acl.bak`, now 4 entries, harmless but not the cause).
- Verified by: `docker version` -> server 29.6.2; `ecocharge-mysql` health `healthy`; **74 users and 104 deposits** counted in it (data intact - MySQL's data is the bind mount `D:\EcoCharge\mysql\data`, not the Docker disk); API log `[Startup] Ready` after 8 migrations with none pending (twice: at recovery, and after the re-point restart); all five new URLs 200 from outside (AI 404 at its root, as always); `/api/app-config` shows the new download and website URLs; CORS preflight returns the new admin and kiosk origins; kiosk `/api/health-ai` and `/api/health-backend` both `online:true`; the app's gist reads back the new API address; both Next builds checked for the new host in `.next/static/chunks` and 0 old.
- Still open: **the kiosk PC is offline** (Tailscale: last seen ~22:00 on 10-13), so the bridge, the touchscreen reload (runbook 6b), a fresh `POST /telemetry` and ESP32-A are all unverified. **Docker would have failed the same way after the next reboot; fixed the same evening (user: "YES"):** Scheduled Task `EcoChargeDockerGuard` (elevated, at logon of `transfer`, PT0S) from `ops/docker_guard.ps1`. Tested both ways on the host: healthy Docker -> log says "engine already up - no repair needed", exit 0; Docker deliberately killed -> after its 4-minute grace it relaunched Docker elevated, the engine was up 40 s later, MySQL healthy, all four containers up, total 329 s, API unaffected. **Not tested: an actual reboot.** Known limit: it needs `transfer` to sign in, and `AutoAdminLogon` is 0. The app's built-in fallback address (`api_endpoint.dart`) is still rotation 29; phones use the gist, so it only matters if GitHub is unreachable.

---


## 2026-10-11 15:14 - another reboot, two days after the last re-point; rotation 29

- **Detected by:** reading the cloudflared logs while testing `publish_endpoint.ps1`:
  the API tunnel was `essence-choose-figures-bailey`, not the rotation-28 host
  re-pointed on 10-10. The host booted at 2026-10-11 15:14:37; everything came
  up by itself and nothing re-pointed, so the host config and both builds
  named dead hosts for about nine hours.
- **Tunnel rotation #:** **29.** api `essence-choose-figures-bailey`, admin
  `alot-rico-destination-openings`, ai `them-successfully-urban-authentic`,
  kiosk `neighbor-pharmaceuticals-costs-ladies`, web
  `rats-consultation-deliver-plugin`.
- **Recovery (2026-10-12 00:10-00:16 local):** the same runbook as 10-10, no
  script needed (every port was up). From outside: api 200, admin 200, ai 200,
  kiosk 307, web 200. `repoint_tunnels.ps1` (BOM bytes `35 32 63` / `78 69 88`
  / `78 69 88`). Rebuilt from `main` in a D: worktree: web_console
  `UHdpD5QQ5oDSzHNp4Isnr` and kiosk_web `BawiaaZq2u0efUcOT3NGg`, new host in 2
  and 4 chunks, no other tunnel host outside `.next/cache`. Swapped (30011 in
  16 s, 30013 in 26 s), API restarted by port owner: `[Startup] Ready` at
  16:15:15Z. `/api/app-config` shows the rotation-29 download, website and
  kiosk URLs; CORS echoes both new origins; kiosk `/api/health-ai` and
  `/api/health-backend` are `online:true`.
- **What would stop this being manual:** the phone app can now find the server
  by itself (a public gist, `ApiEndpoint`), fed by `ops/publish_endpoint.ps1`
  after each rotation. That only fixes the PHONE side: the kiosk, admin console
  and website still bake the API host at build time and still need the full
  runbook. A fixed domain would fix all four; it needs a domain.
- **Follow-up 2026-10-12 00:27:** the kiosk PC is up (telemetry every 1-2 s,
  all three ultrasonics `ok`, link up), and it is SERVED the new build (its
  JavaScript names only rotation 29). But the touchscreen's Edge had been open
  since 10-11 13:08, before the reboot and the swap, so the screen ran the OLD
  build calling the dead rotation-28 API: anyone touching it would have got
  nothing. Closed Edge; the supervisor had it back in 8 s on a fresh load.
  **Runbook step 6b added: reload the touchscreen after a kiosk swap.**
- **The app's gist** (`gist.github.com/Shaloh69/933e972ca36b8ddb6ab475a6448e2a79`)
  was created with rotation 29 and read back from its raw URL; the 1.4.2 APK
  was rebuilt to read it (SHA-256 `1bd9b12a…`).

## 2026-10-05 → 2026-10-09 — seven unclean power losses and three restarts in five days; eleven tunnel rotations, none re-pointed until 2026-10-10; rotation 28

- **Detected by:** the user, 2026-10-10 ("rehost everything for me to the
  server"). SSH answered; every EcoCharge task was `Running` and ports
  30010-30014 were bound, but `/api/app-config` still published rotation 17's
  website and kiosk hosts.
- **What happened (Windows System log, not inferred):** unclean power losses
  (`41` + `6008`) at 2026-10-05 13:24Z, 2026-10-07 03:29Z, 03:48Z and 04:32Z,
  and 2026-10-08 04:51Z, 06:14Z and 10:52Z. Clean restarts (`1074`) at
  2026-10-07 05:03Z, 2026-10-08 11:09Z and 2026-10-09 14:43Z (the last one
  during this recovery, before any recovery step ran). Every boot restarted
  the services and the tunnels by itself; each one rotated every hostname.
- **Tunnel rotations:** **18-28** - eleven, from the API tunnel's own log
  (10-03 12:34Z, 10-05 13:25Z, 10-07 ×4, 10-08 ×4, 10-09 14:44Z). Rotation
  **28**: api `colony-went-examinations-appreciate`, admin
  `matters-highlights-output-configure`, ai `dui-russia-specify-test`, kiosk
  `less-yrs-justify-survive`, web `pursuit-studios-beauty-estimates`.
- **Down for:** the public apps and the phone app since the 10-03 12:34Z
  rotation at the latest - about a week - because nothing re-points after a
  rotation. The services themselves were up.
- **Recovery (2026-10-10, 00:30-00:42 local):** `brownout_recovery.ps1` was
  NOT run (the user stopped it; every port was already bound). Hostnames read
  from `D:\EcoCharge\logs\cloudflared\*-err.log`.
  - From outside: api `/health` 200, admin `/login` 200, ai `/health` 200,
    kiosk `/` 307, web `/` 200.
  - `repoint_tunnels.ps1`: BOM bytes `35 32 63` / `78 69 88` / `78 69 88`;
    only rotation-28 hosts remain.
  - Rebuilt from `main` (`a8b06fd`) in a D: worktree, NOT from the feature
    branch (its guest-account migration is not deployed): web_console
    `KEbDD3R7IgKI-3w_t3Cc8` (new host in 2 chunks) and kiosk_web
    `kuGhMcwUzQU6ya6H1_EUm` (4 chunks); 0 other tunnel hosts outside
    `.next/cache`.
  - `swap_next.ps1` staged and swapped both (30011 back in 10 s, 30013 in
    8 s; previous builds kept as `.next_prev_20261010_0039*`/`_0040*`). Its
    first run failed safely ("staging has no BUILD_ID") because a backslash
    path lost a character through bash quoting; forward slashes worked.
  - API restarted by port owner: `[Startup] Ready` at 2026-10-09T16:40:38Z.
  - `/api/app-config` shows the rotation-28 download, website and kiosk URLs.
  - CORS echoes the new kiosk and admin origins and `http://desktop-gklhcri:30013`.
  - Kiosk `/api/health-ai` returns `online:true, auth:true`; `/api/health-backend` returns `online:true`.
- **Still open:**
  - **The kiosk PC is unreachable:** `ssh ecocharge@100.113.67.13` timed out,
    and the API log has no `POST /telemetry` in its last 400 lines. It probably
    shares the site's power. **Needs a person at the machine.**
  - **The public APK (1.4.1) bakes rotation 17's API host**, so every
    installed phone app is pointed at a dead address. The fix is a G9 release.
    The next one is planned as 1.4.2 with the guest-account claim screen on
    `feature/kiosk-temp-account`; whether to ship a URL-only build first is
    the user's call.
  - **Nothing re-points after a rotation.** Ten boots in five days on this
    host's power make the quick tunnels the weakest link: each rotation breaks
    every client until a person notices. A named Cloudflare tunnel on a fixed
    domain (or a watchdog that runs `repoint_tunnels.ps1` and alerts) would
    end this class of outage; it needs a domain, which is the user's call.

## 2026-10-01 08:35 — NOT a power event: Task Scheduler's 72 h limit killed all ten EcoCharge tasks; then a manual reboot at 20:14; seventeenth tunnel rotation

- **Detected by:** the user, who asked for "a full server reset" on
  2026-10-01 ~20:00 and warned that two other projects also host on this
  machine. Survey: ports 30010-30014 bound, but **all five
  `EcoChargeTunnel*` tasks `Ready` (not running)**, with only UniThrift's
  cloudflared processes alive, and no `POST /telemetry` in the API log, only
  health pings.
- **What happened (task metadata, not inferred):** all five tunnel err logs end
  in the same second, `2026-10-01T00:35:23Z` (08:35:23 local), each with
  `LastTaskResult 0x41306` (task terminated). The host booted at
  **2026-09-28 08:35:06** and the tasks started at 08:35:19, so they died
  **exactly 72 h later**. Every long-running EcoCharge task had
  `ExecutionTimeLimit = PT72H`, Task Scheduler's default for
  `schtasks /Create`. UniThrift's tasks and our own watchdog have `PT0S` and
  survived. The watchdog restarted the five services at 08:37:58; nothing
  restarts tunnels. **The other projects on the host (UniThrift on
  31000-31005, EngiRent on 3000/3001/5000/3307) were not the cause.**
- **Earlier, unlogged:** the 2026-09-28 08:35 boot rotated the tunnels too (16th
  rotation), and nobody re-pointed or logged it. The dev configs still held
  rotation 15's `uri-township-advertisements-and` host.
- **Down for:** public side ~11.5 h from the 72 h kill (08:35 → 20:23), on top
  of whatever the unre-pointed 16th rotation already broke from 09-28.
- **Recovery:** the user rebooted the host at 20:14:14. The fix was set
  before anything else: `ExecutionTimeLimit = PT0S` on the 10 tasks, read back
  as `PT0S`. Then EcoCharge's tasks only were restarted, killing by port owner
  and by cloudflared command line containing `:3001x`, never by image name,
  so UniThrift's tunnels on 31000/31002 stayed up (confirmed listening after).
  MySQL healthy after ~3 min.
- **Tunnel rotation #:** **17.** api `experienced-hey-beside-principle`, admin
  `wilson-assuming-super-webmasters`, ai `whats-friday-productive-dishes`,
  kiosk `sally-outstanding-tribe-respected`, web
  `feat-complimentary-strongly-divide`.
- **Verified by:**
  - From outside: api `/health` 200, admin `/login` 200, ai `/health` 200,
    kiosk `/` 307, web `/` 200.
  - `repoint_tunnels.ps1`: BOM bytes `35 32 63` / `78 69 88` / `78 69 88`.
  - Clean rebuilds with the new host in their chunks and the old host in 0
    files outside `.next/cache`: web_console `1ksiD8-Xeq5IQxh5XXRyD` (2 chunks)
    and kiosk_web `wPmzsHCskeOsOV5c5GS26` (4 chunks).
  - Staged and swapped (30011 back in 40 s, 30013 in 18 s).
  - API restarted: `[Startup] Ready` at `12:25:55Z`.
  - `/api/app-config` shows the new download and kiosk URLs.
  - CORS echoes both new origins.
  - Kiosk `/api/health-ai` returns `online:true, auth:true`; `/api/health-backend` returns `online:true`.
- **Prevention:** `brownout_recovery.ps1` now enforces `PT0S` on all ten tasks
  every run.
- **Still open:**
  - **RESOLVED 20:28:** the kiosk PC came back and telemetry resumed (fresh `POST /telemetry` at 12:37:22Z). But ESP32-A is crash-looping on an electrical fault; see `memory.md` 2026-10-01. It was earlier offline:
    `desktop-5nrh6ug offline, last seen 19h ago`; SSH times out. **Needs a
    person at the machine.**
  - **The public APK (1.4.0) bakes a dead API host.** `api_service.dart` is
    re-pointed in the repo, but phones run what they installed. The fix is a
    G9 release (1.4.1), and that release deploys the website, which would also
    ship its half-done token layer. **The user's call.**
  - The watchdog probes ports only. A dead tunnel goes unnoticed, which has now
    cost ~44 h (09-21) and ~11.5 h (10-01).
  - EngiRent's tasks also have `PT72H`. Not ours to change; told the user.

## 2026-09-23 18:33 — host lost power (unclean), came back 19:46 with everything running; fifteenth tunnel rotation; kiosk PC offline separately

- **Detected by:** the UI session on 2026-09-24 00:18, when the phone app on the
  emulator failed login with `Failed host lookup:
  'bones-its-perception-aircraft.trycloudflare.com'`. `nslookup` → Non-existent
  domain; SSH to the host by name answered normally.
- **What happened (System event log, not inferred):** `6008` "previous system
  shutdown at 6:33:01 PM … was unexpected" and Kernel-Power `41` "rebooted
  without cleanly shutting down" → a power loss at **18:33:01**. It booted at
  19:35, winlogon powered it off again at 19:35:52 (`1074`, reason untitled),
  and it booted for good at **19:46:05**. `LastBootUpTime` 2026-09-23 19:45:51.
- **Down for:** ~1 h 13 min for the machine (18:33 → 19:46). The public side
  was then down **~4.5 h more**: services and tunnels were back by 19:52, but
  every client still pointed at rotation 14's hostnames until this recovery
  (00:18-00:30 on 2026-09-24).
- **Came back on its own?:** **yes, all of it.** Ports 3306 and 30010-30014
  bound, all 16 `EcoCharge*` tasks in their normal state, 6 cloudflared
  processes. The tunnels logged ~20 s restart loops from 19:50:00 to 19:51:32
  (DNS not ready yet after boot), then held. Their err logs then show
  `Failed to refresh DNS local resolver … i/o timeout` every ~5 min all night
  without dropping the tunnel, so that line is noise, not an outage.
- **Tunnel rotation #:** **15.** api `uri-township-advertisements-and`, admin
  `porter-determination-closed-reply`, ai `moisture-initiatives-adam-processing`,
  kiosk `alternatively-ted-editions-packing`, web `boating-grand-alumni-pendant`.
- **Recovery, the runbook in order:** all five new URLs from outside before
  touching anything (api `/health` 200, admin `/login` 200, ai `/health` 200,
  kiosk `/` 307 → `/start`, web `/` 200) → `ops/repoint_tunnels.ps1` (BOM check
  `35 32 63` / `78 69 88` / `78 69 88`, every trycloudflare reference a new host,
  localhost values kept) → dev machine: both `.env.local` and `api_service.dart`
  re-pointed → clean rebuilds, **web_console** `N1vUrRVMmixYkYDqgB6mt` (new
  host in 2 chunks, old host in 0 files outside `.next/cache`) and **kiosk_web**
  `fbJNL_AnxSDXBbfTsd5B1` (4 chunks, 0) — neither app had a commit since its
  last deploy, so this shipped only the hostname → tarball, extract to a
  staging folder, swap, stop the port's node process and let the `.bat` loop
  restart it (console back on 30011 in 16 s, previous kept as
  `.next_prev_20260924_002504`; kiosk on 30013 in 10 s, previous
  `.next_prev_20260924_002528`) → API restarted.
- **Verified by:** a fresh `[Startup] Ready` at `2026-09-23T16:26:22Z`, 23 s
  after the restart; `GET /api/app-config` → `download_url`
  `boating-grand-alumni-pendant…/download`, `kiosk_url`
  `alternatively-ted-editions-packing…`; CORS preflight from the new kiosk and
  admin origins → `Access-Control-Allow-Origin` echoing each; kiosk
  `/api/health-ai` → `online:true, keyConfigured:true`; `/api/health-backend` →
  `online:true, status:200, url:http://localhost:30010`.
- **Still open:**
  - **No fresh `POST /telemetry`.** The kiosk PC (`desktop-5nrh6ug`) is
    **offline** — `tailscale status` from the host: `offline, last seen 3h ago`
    (≈ 21:30 on 2026-09-23, two hours AFTER the host was back, so not the same
    event); SSH to 100.113.67.13 timed out. **Needs a person at the machine.**
    This is the fourth time the two machines have gone down close together.
  - **`MIN_APP_VERSION`/`LATEST_APP_VERSION` read `1.1.0`** while the served
    APK is 1.2.0. Unchanged by this recovery; a deploy-session item.
  - **The public APK still bakes rotation 14's API host.** `api_service.dart` is
    re-pointed in the repo; the APK is rebuilt in the same pass as the pending
    app release (G9), not separately.

## 2026-09-21 04:32 — the HOST stayed up; every tunnel died at once and nothing restarted them; fourteenth tunnel rotation

- **Detected by:** the UI session on 2026-09-22 00:2x, before a deploy: every
  tunnel hostname `curl` → `000`, and `nslookup … 1.1.1.1` → **Non-existent
  domain** for all five. Local internet was fine (`cloudflare.com` 200).
- **Not a brownout, and not the host.** `tailscale status` showed
  `desktop-gklhcri` **active**; SSH by its tailnet IP worked (by name it timed
  out — use `transfer@100.122.239.125`); `LastBootUpTime` **2026-09-18 04:32**, so
  no reboot; ports 30010-30014 all listening.
- **What happened:** all five `D:\EcoCharge\logs\cloudflared\*-err.log` end at
  the **same second**, `2026-09-20T20:32:58Z` (04:32:58 local): `ERR no more
  connections active and exiting` → `Tunnel server stopped`. Five independent
  tunnels dying in one second is a network drop at the host, not five faults.
  cloudflared **exits** when it loses its edge connections, and the
  `EcoChargeTunnel*` tasks do not loop like the services' `.bat` wrappers do —
  all five read `Ready` (not running) until this recovery started them. The
  health watchdog probes **ports**, and every port was fine, so nothing noticed.
- **Down for:** the whole public side — website, admin console, the phone app,
  and the kiosk's tunnel origin — **~44 hours** (2026-09-21 04:32 → 2026-09-22
  00:39). The services themselves never stopped.
- **A second, separate event:** telemetry kept arriving **after** the tunnels
  died (last `POST /telemetry` 2026-09-20T22:10:38Z = 06:10 local) — correct,
  the bridge reaches the API over Tailscale, not a tunnel — and then stopped
  because the **kiosk PC** (`desktop-5nrh6ug`) went offline: `tailscale
  status` → `offline, last seen 18h ago`, SSH to 100.113.67.13 timed out. That
  is the third time two machines have gone down close together (see
  2026-09-18); the shared-cause question (circuit, router, UPS) stands.
- **Came back on its own?:** services — never went down. Tunnels — **no**, needed
  the push. Kiosk PC — no, still offline at the end of this recovery.
- **Tunnel rotation #:** **14.** api `bones-its-perception-aircraft`, admin
  `academics-swimming-parts-executed`, ai `limited-respective-sitemap-somebody`,
  kiosk `shaft-scotland-jason-juvenile`, web `worldcat-explore-radar-citysearch`.
- **Recovery, 2026-09-22 00:29-00:48 local, the runbook in order:**
  `ops/brownout_recovery.ps1` (started all five tunnel tasks, port roll-call all
  OK) → all five new URLs **200** from outside (api `/health`, admin `/login`,
  ai `/health`, kiosk `/start`, web `/`) before touching anything →
  `ops/repoint_tunnels.ps1` (BOM check `35 32 63` / `78 69 88` — no BOM; every
  remaining trycloudflare reference a NEW host; localhost values kept) → on the
  dev machine, both `.env.local` files and `api_service.dart` re-pointed; clean
  rebuilds of **kiosk_web** (`pqrkgIYA31S7xUgNJ3uhf`, new host in 4 chunks, old
  host in 0 outside `.next/cache`) and **web_console** (`MSuA05VPLfDoUugBANVuJ`,
  new host in 14 chunks, old in 0) → both stage-then-swapped (console
  `/login` 200, previous kept as `.next_prev_0922_0042`; kiosk live BUILD_ID
  confirmed, previous kept as `.next_prev_20260922_004305`) → API restarted.
- **Verified by:** a fresh `[Startup] Ready` at `2026-09-21T16:43:59Z`, 28 s after
  the restart (**beware:** the line is `[Startup]` + ANSI colour codes + `Ready`,
  so a plain `\[Startup\] Ready` regex does not match it — a script said "not
  ready" while the log said ready); `GET /api/app-config` → the new
  `download_url` and `kiosk_url`; CORS preflight from the new kiosk and admin
  origins → `Access-Control-Allow-Origin` echoing each; kiosk
  `/api/health-ai` → `online:true, keyConfigured:true`, `/api/health-backend` →
  `online:true` via `http://localhost:30010`.
- **Still open:**
  - **The kiosk PC is offline** — telemetry cannot resume until someone checks
    it at the machine. Needs a person.
  - **The APK was NOT rebuilt.** Its release build bakes the API hostname, so
    both installed apps AND the file the website serves
    (`client/web/public/downloads/ecocharge.apk`, built 2026-09-18) point at a
    dead host. There is **no Flutter SDK on this dev PC** (not on PATH, no
    `FLUTTER_ROOT`, none in the usual folders); `api_service.dart` is re-pointed
    in the repo, so it is one `flutter build apk` on a machine that has one.
  - **The real fix is for the tunnels to restart themselves.** A cloudflared that
    exits on a network blip, under a task that does not loop, will do this
    again. Either wrap each tunnel in the same restart loop the services use, or
    have `ops/health_watchdog.ps1` probe the TUNNELS too (resolve + GET), not
    just the local ports. A permanent domain would end the rotation entirely.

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
- Recovery, run 2026-09-18 16:00-16:22 local: host confirmed reachable at
  16:00; found it had already self-recovered roughly 7 hours earlier
  (`docker ps` showed MySQL `Up 7 hours`) after a rocky ~17-minute restart
  window (`restarts.log` 08:49-09:06 UTC) before the API settled and printed
  a genuine `[Startup] Ready` at 09:06 UTC. **A second, separate fault showed
  up on the way in**: telemetry had stopped at 02:44 UTC despite the API
  being healthy and answering `/health` continuously since - the KIOSK PC
  (`desktop-5nrh6ug`) had itself gone offline about 5 hours before this
  recovery started (`tailscale status` from the host: `offline, last seen 5h
  ago`), and was unreachable by direct SSH. It came back on its own partway
  through this recovery (bridge log resumed `[SENSORS]` lines at 16:15
  local, unprompted) - nothing was done to it remotely; it simply returned.
  **Two independent machines went down within the same window and recovered
  independently, at different times, with no action taken on either.** Worth
  watching for a shared cause (mains circuit, router, UPS) rather than
  treating them as unrelated.
- Ran the full runbook once both were confirmed up: got all 5 new hostnames
  from `D:\EcoCharge\logs\cloudflared\*.log`, verified each from outside
  (api `/health`, admin `/login` 200, ai `/health`, kiosk 200, web 200)
  before touching anything, `ops/repoint_tunnels.ps1` (no BOM, `WEBSITE_URL`
  and the kiosk-display origin `http://desktop-gklhcri:30013` both carried
  over correctly - the fix from earlier today held), rebuilt `kiosk_web` +
  `web_console` on the dev machine (confirmed exactly one new hostname baked
  into each, zero old ones), deployed both with stage-then-swap, restarted
  the API and confirmed a fresh `[Startup] Ready` plus live telemetry at
  matching wall-clock time (not a stale log tail).
- **Also closed a real gap found mid-recovery**: `MIN_APP_VERSION` and
  `LATEST_APP_VERSION` were still `1.0.0` on the host despite the 1.1.0
  release (with its breaking QR-format change) having been deployed hours
  earlier, pre-outage. Raised both to `1.1.0` and confirmed via
  `/api/app-config`. Also rebuilt the Flutter APK (same version, this is a
  URL rotation not a feature change) since its release build bakes the API
  hostname in as a native-library string constant - confirmed via a direct
  scan of `libapp.so` inside the APK, not assumed - and re-served it, keeping
  the previous file as a dated backup rather than deleting it.
- **A real hardware finding surfaced on the kiosk PC's live sensor feed
  during this recovery, unprompted**: the bin-bottom ultrasonic is now
  returning genuine echoes (43-56 cm, fault status `ok`) intermittently,
  where every reading of all three sensors had previously been the 400 cm
  no-echo timeout with zero exceptions ever recorded. Entrance and bin-top
  are still `no_echo_start`. This is user bench-work progress, not something
  this recovery did - noted here because it changes the ultrasonic status
  from "two sensors have zero readings ever" to "one of the two now
  intermittently works."
- Verified end to end after every step landed: minted a real pairing code
  through the new API hostname, confirmed its QR resolves 200 on the new
  website hostname, confirmed the poll endpoint answers correctly before a
  claim. Kiosk display browser was stale (it had loaded before `kiosk_web`'s
  post-outage rebuild finished) - killed and relaunched via
  `EcoChargeKioskUI` once all deploys had landed, confirmed a clean reload.
- Still open: the shared-cause question above; the kiosk PC's own restart
  history was not investigated (it is not the machine `brownout_recovery.ps1`
  targets) - if this repeats, check it too, not just the host.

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
