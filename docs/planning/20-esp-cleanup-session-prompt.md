# 20 - ESP firmware cleanup session (requested by the user, 2026-10-14)

Paste this as the first message of the next session.

> **Read first:** `CLAUDE.md`, then the 2026-10-12 and 2026-10-14 entries of
> `memory.md`, then the ESP32-A items in `docs/planning/08-master-checklist.md`
> (search "crash loop #3"). Do NOT read the whole planning series.

## The ask

"A full cleanup of the ESP code." Both boards: `esp/ecocharge` (ESP32-A, the
controller) and `esp/esp32_sensor` (ESP32-B, the charging node). Plus one fault
to chase while in there: **the top bin ultrasonic sensor loses its connection to
the ESP and regains it**.

Cleanup means **no behaviour change you cannot name and test**. This firmware
runs a belt and switches 220 V; the rules in `CLAUDE.md` about it are not
negotiable (see "Do not break" below).

## State at the start (verified 2026-10-14, not assumed)

- A is on **5.12.1**, B on 5.1.1. A builds clean (`pio run`, 279 KB, 6.7% flash).
- A restarts about once a minute on the real kiosk. A raw capture on 10-12 showed
  the **bootloader** failing its image checksum with a different value every boot,
  and executed bytes that differ from the ELF: the board's flash reads are
  unreliable. That is hardware (power/ground, or a failing module), not something
  this cleanup can or should try to fix in software. The user has fitted a 100 uF
  capacitor across A's 3V3/GND; **the result is not yet known**, so the first thing
  to do is count `[boot]` events per 10 min in `C:\EcoCharge\logs\bridge.log` on
  the kiosk PC (`ssh ecocharge@100.113.67.13`) and compare with ~10 per 10 min.
- If A is still looping, **do not flash anything for the cleanup until a stable A
  is on the bench** (or a spare is swapped in): you cannot tell a cleanup
  regression from the fault. Do the cleanup on the branch, build it, and hold the
  flash.

## Part 1 - the cleanup (a concrete list, found by reading, not guessing)

> **Progress 2026-10-14 (branch `fix/esp-cleanup`, built on the kiosk PC, not flashed):** items 1-6 and 8 done, item 7 partly (see `memory.md`, "ESP firmware cleanup, part 1"). Left: item 9 (B read-through), the `sdkconfig` trim in item 4, and all of Part 2 (the top-bin sensor, which needs the user at the machine). Toolchain finding: laptop and kiosk PC built with different ESP-IDF versions; now pinned to the kiosk's.


Dead code and settings left from before rev 5.0.0 (WiFi was removed 2026-09-11):

1. `esp/ecocharge/include/config.h`: `WIFI_SSID_DEFAULT`, `WIFI_PASS_DEFAULT`,
   `WIFI_RECONNECT_MS`, `WIFI_MAX_RETRIES`, the whole GPIO22 `WIFI_RESET_*` block,
   `HEALTH_PING_MS` ("keep Render awake"), `WIFI_AP_*`, `WEB_SERVER_PORT`.
   **grep each one first**; delete only what has zero users. Note `WIFI_AP_PASSWORD`
   is a hard-coded credential string in a repo: gone is better than kept.
2. `esp/ecocharge/src/servo_control.c` + `include/servo_control.h`: referenced only
   by themselves. Confirm it is not in a `CMakeLists.txt` `SRCS` list and not
   wired to a pin in `WIRING.md`, then remove (move to a `docs/` note if the
   servo is a planned feature, never silently).
3. Stale comments that describe a system that no longer exists, in `main.c`
   (LED mode comments talk about WiFi/AP/provisioning; `command_poll_task`
   mentions backoff and Render), `host_link.c` ("the old HTTP poller"), and
   `main.c`'s header. The LED modes `TRIPLE`/`DOUBLE` may be unreachable: check,
   and either delete or give them a real meaning.
4. `platformio.ini` for A: comments mention HTTP client, TLS, WiFi, and
   `-DCONFIG_ESP_TLS_SKIP_SERVER_CERT_VERIFY=y` **disables TLS certificate
   verification** for a board that has no TLS. Remove it. Check
   `sdkconfig.esp32dev` / `sdkconfig.defaults` for the WiFi/lwIP/TLS/HTTP-client
   components still being compiled in (they cost flash and attack surface), but
   change sdkconfig only with a before/after size and a successful build.
5. **`platform = espressif32` is unpinned** (it pulls whatever ESP-IDF is
   current; this has already broken a build once). Pin it to the version that
   built today's A and B, and write the version in the commit message.
6. `esp/ecocharge/README.md` and `WIRING.md`: reconcile with the real wiring
   (`CLAUDE.md` has the per-board facts: A grounded ONLY through USB, B's eight
   analog channels, the ECHO dividers). A doc that disagrees with the harness is
   worse than none.
7. The compile-time conveyor constants in `config.h` are now only *defaults* for
   runtime-configurable values (A 5.12.0, `bottle_fsm.c` `s_cfg`; the admin
   Conveyor page sets them). Say so next to each, and remove `SELFTEST_*`
   duplicates if any.
8. `host_link.c`'s JSON field readers are a few `strstr()` calls on a 320-byte
   line. Leave the approach; add a **host-side unit test** for them (they are
   pure C, no hardware) covering a key that is a prefix of another, a missing
   value, and a line at the length limit. This is the one place cleanup should
   *add* tests.
9. `ESP32-B` (`esp32_sensor/src/main.c`, 541 lines, one file): read it for the
   same classes of leftovers. **Do not change its wiring or its measurement
   code** (RMS maths, per-port scaling): see "Do not break".

Method: one commit per item above, each with `pio run` output for **both**
boards (read the `[SUCCESS]` line and the size line, not the exit code) and the
firmware version bumped only if behaviour changed.

## Part 2 - the top bin sensor that loses its connection

**The symptom (user, 2026-10-14):** the top-bin ultrasonic sensor "doesn't have a
complete connection to the ESP, sometimes losing it and regaining it."

**Measured 2026-10-14 (kiosk PC back online): over the last ~4,900 readings `bin_top` was `no_echo_start` 44% of the time versus 0.3% for the entrance and 0.7% for bin-bottom; and A still restarted ~10 times per 10 min with the 100 uF capacitor fitted (mostly `int_wdt`).** A single bad wire on the top sensor could plausibly cause both (a flaky VCC/GND disturbing A's supply), so do the **unplug test first**: remove the top sensor's four wires, count `[boot]` events for 10 min; if the restarts stop, that sensor's harness was the cause of the crash loop as well.

**What the record already says (do not re-derive):**
- 2026-09-24 20:37: bin-top started returning `no_echo_start` while the other two
  sensors stayed `ok` (memory.md, 09-24 entry).
- 2026-09-30 23:45 (bridge log): `bin_top_cm=400.0 ... fault[entrance=ok
  bin_top=no_echo_start bin_bot=ok]`, then a few seconds later
  `bin_top_cm=37.1 ... fault[... bin_top=ok ...]`. One sensor drops and returns
  while its neighbours stay up - which is what a **loose or marginal connection
  on that sensor's own wires** looks like, and not what a shared-supply or
  firmware-timing fault looks like (those hit all three; the firmware timing bug
  was already fixed in A 5.8.0).
- `echo_idle_high=0,0,0/20` throughout: the ECHO lines are driven low even when
  the sensor misses, so the failure is "no echo starts", not "the pin floats".
  A bad ECHO or TRIG wire/joint, a bad VCC or GND joint on that module, or a
  failing HC-SR04 would all give exactly this.

**What to do, in order (the cheapest first; the user is at the hardware):**
1. **Measure it before touching it.** From the bridge log, count `bin_top`
   `no_echo_start` frames per hour versus the other two sensors, and the length
   of each dropout (the SENSORS lines carry the fault codes). One sensor at 5% and
   two at 0% confirms a per-sensor fault.
2. **Wiggle test (user):** with the machine idle and the bridge log tailing
   (`Get-Content C:\EcoCharge\logs\bridge.log -Tail 20 -Wait`), gently move each
   of the top sensor's four wires (VCC, TRIG, ECHO, GND) one at a time and at the
   module end and the board end. The wire whose movement makes `bin_top` flip to
   `no_echo_start` is the culprit. Reseat or reflow/crimp it. This takes minutes.
3. **Swap test:** swap the top-bin module with the (working) bottom-bin module
   *on the same wires*. If the fault follows the module, replace the module; if
   it stays with the wires/pins, the harness or the ESP pin is at fault.
4. **Only then firmware:** make the dropout *visible and non-fatal*, not hidden.
   Today a single no-echo reading is reported at once. Count consecutive failures
   per sensor in `ultrasonic.c` (a `fail_streak` and a `total_dropouts` counter),
   send both in the telemetry `ultrasonic_fault` block, and show dropouts on the
   admin kiosk page. **Never smooth a dropout into a plausible distance**: a bin
   gauge that invents a reading is the bug `binLevelService.ts` exists to prevent.
5. Pins, checked 2026-10-14 from `config.h`: bin-top TRIG = GPIO14, ECHO = GPIO35 (input-only, no internal pull-up); entrance 13/34; bin-bottom 25/26. None is a strapping pin (0/2/12/15), so this sensor cannot be what makes the board's *boot* depend on a wire - that is ruled out. Remaining pin-level suspects: GPIO14 is driven briefly at reset by the ROM (it can glitch a TRIG line, harmless), and GPIO35 has no pull-up, so a **broken ECHO wire** floats - but `echo_idle_high=0,0,0/20` shows it reads low, i.e. the module's own output is holding it, which again points at VCC/GND/TRIG on the module rather than at ECHO.

Add to the report which of 1-5 found it, with the log lines that show it.

## Do not break (these are in CLAUDE.md for reasons that cost days)

- **`relay_control.c` boot-off fail-safe**: every relay OFF at boot, before any
  task starts; `sensor_init()` before `relay_init()` (the UART2 driver must exist).
- **A single sensor sample must never start a motor**: the entrance debounce
  (`ULTRASONIC_ENTRANCE_CONFIRM_SAMPLES`) and `BOTTLE_BIN_CONFIRM_SAMPLES`.
- **Crash guard (5.11.0/5.12.1)**: the self-test skips the motor after any reset
  that is not power-on/external/deep-sleep (a software reset counts as a crash),
  and the boot event carries `rst` and `crashes`. `main.c` `reset_was_crash()`.
- **Dataset lease (5.12.0)**: dataset mode runs the belt on a lease the server
  renews; no renewal means the belt stops. Keep it.
- **stdio goes through the UART driver** (`uart_vfs_dev_use_driver`), and
  telemetry is one `fwrite` per frame. Do not "simplify" either.
- **Both boards are flashed together** when the A-B link or telemetry frame
  changes; a mismatched pair makes B cut every relay. A cleanup that touches
  neither may flash A alone - say which.
- **A wedged ESP32 needs a physical unplug/replug**, not another reset flag.
- **Identify boards by what they SAY** (`EC>` = A, `ECOCHARGE-B:` = B), never by
  COM number. Stop the bridge before reading A directly, and restart it.
- The ports are 220 V AC: nothing here changes how it is measured.

## Finish

- Both boards build clean from a clean checkout (`pio run` on each, with the pinned
  platform), sizes before/after in the report.
- Flash only with the user present at the kiosk, A first on its own if only A
  changed, and judge it on `Hash of data verified` x3 plus the boot event version,
  then 10 minutes of restart counts.
- Update `docs/planning/08-master-checklist.md`, `memory.md`, and - **per the
  standing rule, always update the website** - add a `/changelog` entry only if
  something a person at the kiosk can see changed; otherwise say in the report that
  none was needed. End with `bash ops/phase-status.sh`.
