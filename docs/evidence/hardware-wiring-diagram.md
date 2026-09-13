# EcoCharge — Hardware Wiring Diagram


> ### 2026-09-13 — WIRING COMPLETE (user), first live sensor readings
>
> The user confirmed the kiosk is fully wired: **sensors, relays and motors**. Everything below
> describes the intended wiring; this note records what the hardware actually reported once it
> was connected, with rev 5 true-RMS firmware on both boards.
>
> Measured baseline with relays OFF and nothing plugged in (2026-09-13, rev 5 RMS firmware): pin Vrms **P1 486-515 mV · P2 348-371 · P3 303-321 · P4 21-42**; pin Irms 8-18 mV on every port (the ACS712 noise floor); **real power -0.1 to +0.2 W everywhere**; `relays=0x0 oc=0x0 link=up`; ultrasonics **entrance / bin-top / bin-bot all exactly 400.0 cm**, which is `ULTRASONIC_MAX_DISTANCE_CM` — the no-echo timeout value, not a distance.
>
> **Reads correctly:** the A-B UART link (`sensor_link: true`, `link=up`), the relay states
> (`relays=0x0`, all off at boot as the fail-safe requires), and the overcurrent flags (`oc=0x0`).
> Current sensors sit at their noise floor, which is the right answer with no load.
>
> **Does not read correctly yet:** port 4's voltage sensor (~15x below ports 1-3) and all three
> ultrasonics (returning the 400 cm no-echo constant). See `08-master-checklist.md` Phase C.
>
> **Nothing is calibrated.** `VOLTAGE_SCALE` is still the 75.76 placeholder and must become
> per-port, because each ZMPT101B module has its own gain pot.

Part of the thesis evidence pack (`docs/planning/08-master-checklist.md` Phase H). Transcribed directly from the real pin maps in `esp/ecocharge/include/config.h` (ESP32-A) and `esp/esp32_sensor/src/main.c` (ESP32-B). **Both firmwares compile clean** — verified 2026-08-25.

> **Hardware revision 5.0.0 — 2026-09-11. WiFi is gone from ESP32-A; the kiosk PC is the uplink.**
>
> A no longer has a radio, an IP stack, a web server, or the backend's address. It speaks line-framed JSON over its USB console to `ops/kiosk_bridge.py` on the kiosk PC, which forwards to the API. Two problems went away together:
>
> * **The radio's power draw was crashing the board.** A crash-looped at `phy_init` on the kiosk's USB hub — `invalid magic number 0x0` reading the partition table, `IllegalInstruction` executing `0xFF`, both *failed flash reads* while esptool read the same bytes back digest-perfect. Removing WiFi took **189 resets in 30 s down to 1, and 4 panics to 0.** ESP32-B, which never starts its radio, had been stable on that identical hub throughout — the comparison that identified the cause.
> * **Tunnel URLs rotate on every restart** (eight times so far) and each rotation meant reflashing. The PC owns the URL now.
>
> **Wiring changes in rev 5:** the **GPIO22 WiFi-reset button is removed** (nothing left to reset; the pin is free). Everything else — the two-board split, the UART2 link, all sensor and relay pins — is unchanged from rev 4 below.
>
> **Verified against physical hardware 2026-09-11:** both boards flashed and running, A↔B UART link confirmed live (`ESP32-B link UP — telemetry flowing`), telemetry reaching the production database through the bridge.
>
> ---
>
> **Hardware revision 4.0.0 — 2026-08-25.** Two changes from rev 3, both forced by real constraints rather than preference:
>
> 1. **GPIO36 and GPIO39 do not exist on the boards actually in use.** Rev 3 put two ultrasonic ECHO lines there. They moved to **GPIO34/35**, which are also input-only — the property that made 36/39 the right pick is preserved.
> 2. **The two boards were badly unbalanced.** Rev 3 gave ESP32-A eleven jobs and ESP32-B four ADC reads. Rev 4 splits by **subsystem**: A owns the bottle path and networking, B owns charging entirely.
>
> **Not verified against physical hardware** — both boards were disconnected when this revision was built. Firmware compiles and is ready to flash; nothing has been probed.

---

## Why the split is what it is

Four charging ports each need voltage **and** current — **eight analog channels**. That number drives the whole design.

| Constraint | Consequence |
|---|---|
| GPIO36–39 absent on these boards | **ADC1 offers only four usable channels**: 32, 33, 34, 35 |
| ADC2 is unusable while WiFi is active | A board with a radio can never supply the other four |
| ESP32-B never starts its radio | **B is the only board that can use ADC2** |

So all eight channels must live on B — there is nowhere else for them. Once they do, the relays should follow: **the overcurrent trip belongs on the same microcontroller as the relay it cuts**, so protection never waits on a serial link.

| Board | Owns | WiFi | GPIO |
|---|---|---|---|
| **ESP32-A** "Controller" | WiFi/TLS/HTTP, bottle FSM, conveyor, 3 ultrasonics, reset button, LED | **ON** | **13** |
| **ESP32-B** "Charging Node" | 4 relays + all 8 analog channels, local overcurrent trip | **never started** | **14** |

Rev 3 was 21 pins vs 6. Rev 4 is 13 vs 14 — and A still carries the heavier *compute* (TLS, HTTP, FSM), which is the honest way to read "even".

---

## System diagram

```mermaid
flowchart TB
    ESPA["<b>ESP32-A — Controller</b><br/>WiFi STA · HTTP · bottle FSM<br/>conveyor · 3 ultrasonics<br/>reset button · status LED<br/><b>13 GPIO</b>"]
    ESPB["<b>ESP32-B — Charging Node</b><br/>WiFi never started<br/>4 relays + 8 analog channels<br/>local overcurrent trip<br/><b>14 GPIO</b>"]

    ESPA -- "UART2 115200 8N1 · COMMON GND<br/>A→B  R,port,0|1 · X · P (heartbeat)<br/>B→A  T,v1,i1..v4,i4,relaymask,ocmask @100ms" --> ESPB
    ESPB --> ESPA

    subgraph bottle["Bottle path — ESP32-A"]
        L298N["L298N<br/>IN1 19 · IN2 23 · ENA 18"]
        U1["Entrance · TRIG 13 · ECHO 34"]
        U2["Bin top · TRIG 14 · ECHO 35"]
        U3["Bin bottom · TRIG 25 · ECHO 26"]
        BTN["GPIO22 · FREE since rev 5.0.0"]
        LED["Status LED · GPIO27"]
    end

    subgraph charging["Charging path — ESP32-B"]
        R["Relays<br/>P1 19 · P2 23 · P3 18 · P4 5"]
        A1["ADC1 · SW1 V32 I33 · SW2 V34 I35"]
        A2["ADC2 · SW3 V25 I26 · SW4 V27 I14"]
    end

    ESPA --- bottle
    ESPB --- charging
```

---

## ESP32-A — Controller (13 pins)

| GPIO | Dir | Connects to | Notes |
|---|---|---|---|
| 19 | OUT | L298N **IN1** | conveyor direction A |
| 23 | OUT | L298N **IN2** | conveyor direction B |
| 18 | OUT PWM | L298N **ENA** | LEDC ch0, 1 kHz, 8-bit |
| 13 | OUT | Ultrasonic **entrance TRIG** | 10 µs pulse |
| **34** | **IN only** | Ultrasonic **entrance ECHO** | **was GPIO36** — needs divider |
| 14 | OUT | Ultrasonic **bin-top TRIG** | |
| **35** | **IN only** | Ultrasonic **bin-top ECHO** | **was GPIO39** — needs divider |
| 25 | OUT | Ultrasonic **bin-bottom TRIG** | |
| 26 | IN | Ultrasonic **bin-bottom ECHO** | needs divider |
| 22 | free | **unused since rev 5.0.0** | was the WiFi reset button; WiFi is gone |
| 27 | OUT | Status LED | |
| 17 | UART2 RX | ← ESP32-B GPIO17 (TX) | telemetry in |
| 4 | UART2 TX | → ESP32-B GPIO16 (RX) | relay commands out |

**No analog inputs and no relays on this board any more.**

## ESP32-B — Charging Node (14 pins)

| GPIO | Dir | Connects to | ADC |
|---|---|---|---|
| 19 | OUT | Relay **port 1** | — **active LOW** |
| 23 | OUT | Relay **port 2** | — |
| 18 | OUT | Relay **port 3** | — |
| 5 | OUT | Relay **port 4** | — |
| 32 | AIN | **SW1 voltage** | ADC1_CH4 |
| 33 | AIN | **SW1 current** | ADC1_CH5 |
| 34 | AIN | **SW2 voltage** | ADC1_CH6 |
| 35 | AIN | **SW2 current** | ADC1_CH7 |
| 25 | AIN | **SW3 voltage** | ADC2_CH8 |
| 26 | AIN | **SW3 current** | ADC2_CH9 |
| 27 | AIN | **SW4 voltage** | ADC2_CH7 |
| 14 | AIN | **SW4 current** | ADC2_CH6 |
| 17 | UART2 TX | → ESP32-A GPIO17 (RX) | — |
| 16 | UART2 RX | ← ESP32-A GPIO4 (TX) | — |
| **GND** | — | **→ ESP32-A GND** | **mandatory** |

> **The ADC2 channels only work because this firmware never calls `esp_wifi_init()`.** If WiFi is ever added to ESP32-B, ports 3 and 4 silently start reading garbage. That constraint is written at the top of `esp32_sensor/src/main.c` where someone adding WiFi would see it.

---

## The three wires between the boards

```
ESP32-B GPIO17 (TX) ─────────────► ESP32-A GPIO17 (RX)
ESP32-B GPIO16 (RX) ◄───────────── ESP32-A GPIO4  (TX)
ESP32-B GND        ◄────────────►  ESP32-A GND
```

**Common ground is mandatory.** Without it the UART reads garbage or nothing at all, and it is the single most common failure when bringing up a two-board bench.

### Protocol

**B → A**, every 100 ms (matches A's FSM tick, so bin-confirmation re-sampling lines up exactly):

```
T,<v1>,<i1>,<v2>,<i2>,<v3>,<i3>,<v4>,<i4>,<relaymask>,<ocmask>
```

Eight raw 12-bit ADC counts, then two bitmasks (bit0 = port 1 … bit3 = port 4): which relays are closed, and which have tripped. **Raw counts, not volts and amps** — A owns the calibration constants, so recalibrating means reflashing one board.

**A → B**, on demand:

| Command | Meaning |
|---|---|
| `R,<port>,<0\|1>` | set one relay, port 1–4 |
| `X` | all relays off |
| `P` | heartbeat — the controller is alive |

### Three independent safety layers

1. **Local overcurrent trip on B** — raw count ≥ 3908 (the 15 A equivalent) held for 2 s cuts that relay. No serial link involved. A tripped port refuses to re-close until explicitly switched off and on again, so a server retry loop cannot re-energise a genuine fault every few seconds.
2. **Link-loss watchdog on B** — if A goes quiet for 5 s, B cuts every relay itself. **A dead or unplugged controller cannot leave mains switched on.** A sends its heartbeat from the *safety task*, so it stops precisely when the safety loop stops, not merely when the network drops.
3. **Independent max-on ceiling on B** — 1 hour per port, regardless of what A asked for.

A still tracks the server-issued duration and switches ports off normally; these three are what happens when that fails.

---

## WiFi reset button — REMOVED in rev 5.0.0 (2026-09-11)

> **This button no longer exists in firmware and GPIO22 is free.** It was the field
> recovery path for stored WiFi credentials pointing at a network that had gone
> away. Rev 5.0.0 deleted WiFi entirely — ESP32-A reaches the backend over USB
> serial through the kiosk PC — so there are no credentials to erase and nothing
> for the button to reset. The wiring below is kept only as a record of what was
> built; do not fit it on a new build.

### Original wiring, historical

```
   ESP32-A GPIO22 ──────┬────── [ momentary NO button ] ────── GND
                        │
                    (optional)
                     100 nF
                        │
                       GND
```

No external resistor — internal pull-up. **Hold 3 s** → WiFi credentials erased from NVS → reboot into the provisioning AP. A tap does nothing. Held at power-on it is ignored until released once, so a stuck button cannot wipe credentials on every boot. A failed NVS erase logs and does **not** reboot.

**GPIO22 is the only free non-strapping pin on ESP32-A.** GPIO0/2/12/15 all influence boot mode or flash voltage, so a button on any of them held during a power cut could stop the kiosk booting.

Must be **momentary** — a latching switch left closed reads as permanently held.

---

## Every ECHO line needs a divider

HC-SR04 drives ECHO at **5 V**; ESP32 pins are **not** 5 V tolerant.

```
ECHO ──[ 1kΩ ]──┬── ESP32 GPIO
                │
             [ 2kΩ ]
                │
               GND
```

TRIG is fine driven at 3.3 V. GPIO34/35 are input-only, which is exactly why they carry two of the three ECHO lines.

---

## For the thesis write-up

> A single ESP32 cannot provide eight trustworthy analog inputs while maintaining a WiFi connection: its second ADC block is disabled by the radio, and on the boards used here the first offers only four usable channels. Rather than accept an unmonitored charging port, the system divides across two identical ESP32 modules by subsystem — a controller owning the bottle-detection path and all networking, and a charging node whose radio is never started, owning the four relays and all eight analog channels. Because the relays and the current sensors that protect them sit on the same microcontroller, the overcurrent trip executes without depending on the serial link; the charging node additionally de-energises every relay if the controller stops signalling. This keeps all measurements on a WiFi-safe ADC, gives all four ports working overcurrent protection, and reduces the bill of materials to a single microcontroller part number.

The conveyor-vs-servo substitution and the Node-vs-Flask backend divergence are tracked in `docs/planning/10-paper-vs-repo-gap.md` as decisions to document rather than defects to fix.
