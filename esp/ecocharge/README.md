# ESP32-A - EcoCharge kiosk controller

**Rewritten 2026-10-14.** The previous README described a WiFi firmware (HTTP
polling, a setup access point, a test web page, a reset button). None of that
exists since rev 5.0.0 (2026-09-11). Where this file and the code disagree, the
code wins: `src/`, `include/config.h`, and `memory.md` at the repo root.

This is the board that runs the conveyor belt, reads the three ultrasonic
sensors, decides what a bottle is doing, and relays everything to the kiosk PC.
It has **no radio, no network stack and no web server**. ESP32-B
(`../esp32_sensor`) is the other board: it owns the four charging relays and
all eight analog channels, and trips on overcurrent by itself.

```
server API <-- HTTPS --> kiosk_bridge.py (kiosk PC) <-- USB serial --> ESP32-A <-- UART2 --> ESP32-B
                                                                         |                      |
                                                  belt, 3 ultrasonics, LED               4 relays, V/I sensors
```

## The USB host link (`src/host_link.c`)

Line-framed JSON on UART0 (115200). A line starting `EC>` is the board talking,
`EC<` is the kiosk PC talking; anything else is ordinary log output and is
ignored by both ends.

**Commands in** (`EC<{"cmd":...}`): `activate_port` {port, duration},
`deactivate_port`, `open_conveyor`, `close_conveyor`, `reverse_conveyor`,
`approve_bottle`, `reject_bottle`, `set_conveyor_config` (the belt timings and
speeds; the board clamps them and echoes what it applied), `dataset_mode`
{on, lease_s} (dataset gathering), `ping`. The bridge only forwards the
integer fields it knows (`COMMAND_FIELDS` in `ops/kiosk_bridge.py`); a new field
needs both ends changed. An unknown command comes back as an `unknown_cmd`
event, never silence.

**Out** (`EC>{"t":...}`): `telemetry` (every `TELEMETRY_POST_MS`, one `fwrite`
per frame), and the events `boot` (version, reset reason, crash streak),
`bottle_detected`, `nudge_done`, `bin_result`, `conveyor_cfg`, `dataset`, `pong`.

## Pins (from `include/config.h`; that file is the source)

| What | GPIO |
|---|---|
| Conveyor driver L298N: IN1 / IN2 / ENA (PWM) | 19 / 23 / 18 |
| Entrance ultrasonic TRIG / ECHO | 13 / 34 |
| Bin-top ultrasonic TRIG / ECHO | 14 / 35 |
| Bin-bottom ultrasonic TRIG / ECHO | 25 / 26 |
| Link to ESP32-B (UART2) RX / TX | 17 / 4 |
| Status LED | 27 |

ECHO lines go through a 5 V to 3.3 V divider. GPIO34/35 are input-only with no
internal pull-up. No pin here is a strapping pin (0/2/12/15). Details of the
motor driver: `WIRING.md` (motor only).

**Grounding matters more than anything else on this board.** It is grounded ONLY
through its USB cable; sensor and motor-driver grounds go to the ATX supply on
their own wires. A second ground wire from this board to the peripherals made it
crash-loop for two days (2026-09-19). Both boards need a common ground at the
link, but not through this one's pins. See `CLAUDE.md`.

## What it does

1. **Boot:** relays are driven OFF before any task starts, a self-test runs (B's
   link, sensors, ultrasonics, and the conveyor forward/stop/reverse), then the
   FSM, sensor, command and telemetry tasks start. After a **crash** reset (any
   reason other than power-on, the EN button or deep sleep; a software reset
   counts as a crash) the motor part of the self-test is skipped, so a crash can
   not drive the belt and cause the next one.
2. **Bottle FSM** (`bottle_fsm.c`): `idle` -> `scanning` (belt nudges in steps so
   the kiosk camera sees a still bottle; `nudge_done` per step) -> on
   `approve_bottle` `dropping` (belt fast, the two bin sensors watched every
   ~20 ms) -> `confirming` -> `idle`; on `reject_bottle` or a scan timeout
   `rejecting` (belt reverse until the entrance clears). A single sensor sample
   never starts the belt (the entrance is debounced).
3. **Dataset mode:** belt forward on a lease the server renews; no renewal, the
   belt stops by itself.
4. **Timings** are runtime values (defaults in `config.h`, edited from the admin
   console's Conveyor page); the board keeps them in RAM, so the server resends
   them on every boot.

## Build and flash

PlatformIO, ESP-IDF, **platform pinned to `espressif32@7.1.2`** (ESP-IDF 6.1.0),
the version the kiosk PC builds with, so every machine builds the same way (the
first build on a new machine downloads about 1.5 GB of toolchain; before the pin
the laptop built with ESP-IDF 5.3.2 and the kiosk with 6.1.0, which is how code
passed on one and failed on the other). **Flash only from the kiosk PC**
(`ops/flash_esp32a.ps1`). The script finds the board by what it says, not by COM number,
stops the bridge, flashes, and judges success on `Hash of data verified` x3.
Flash ESP32-B together with this board only when the link or the telemetry frame
changes.

```
pio run                      # build
ops/flash_esp32a.ps1         # on the kiosk PC: flash and verify
```

## Files

`main.c` (boot, tasks, LED) - `bottle_fsm.c` (state machine, belt timings) -
`host_link.c` (USB protocol) - `ultrasonic.c` (HC-SR04 sweeps and fault reasons) -
`conveyor_motor.c` (L298N PWM) - `relay_control.c` (commands to B over UART2) -
`sensor_monitor.c` (parses B's frames) - `self_test.c` (boot self-test).
