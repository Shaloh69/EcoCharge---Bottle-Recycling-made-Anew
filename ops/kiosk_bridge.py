"""
EcoCharge kiosk bridge - serial <-> backend.

Runs on the kiosk PC. Owns the USB serial port to ESP32-A, forwards the
board's telemetry to the API, and pushes the API's queued commands back down
to the board.

Why this exists (rev 5.0.0, 2026-09-11)
---------------------------------------
ESP32-A used to hold WiFi credentials and the backend URL itself and talk HTTP
directly. Two things made that untenable:

  * The radio's power draw crashed the board at `phy_init` on the kiosk's USB
    hub -- failed flash reads (`invalid magic number 0x0`, `IllegalInstruction`
    executing 0xFF) even though esptool read the same bytes back perfectly.
    With WiFi removed: 189 resets in 30 s became 1, and 4 panics became 0.
  * The backend sits behind a Cloudflare quick tunnel whose hostname rotates on
    every restart -- eight times so far -- and each rotation meant reflashing
    firmware.

The kiosk PC already has connectivity, already knows the backend URL, and is
physically inside the kiosk anyway. So it owns both concerns now, and the
board owns none of them.

Protocol
--------
Line-framed JSON over the console UART, prefixed so it can be told apart from
ordinary ESP_LOG output on the same wire:

    board -> PC    EC>{"t":"telemetry", ...}
    PC    -> board EC<{"cmd":"activate_port","port":1,"duration":600}

Anything without the prefix is log noise and is ignored.

The bridge also holds ESP32-B's console port open and reads it into the bin.
That is not tidiness: an unread second adapter stalls A's stream for ~70 s at
a time. See drain_loop().

Usage
-----
    python kiosk_bridge.py --port COM5 --api https://<host> [--kiosk-id 1]
    python kiosk_bridge.py --port COM5 --api https://<host> --dry-run
"""

import argparse
import os
import json
import socket
import sys
import threading
import time
from datetime import datetime

try:
    import serial  # pyserial, already present as a PlatformIO dependency
    from serial.tools import list_ports
except ImportError:
    print("pyserial is required:  python -m pip install pyserial", file=sys.stderr)
    sys.exit(1)

try:
    import requests
except ImportError:
    print("requests is required:  python -m pip install requests", file=sys.stderr)
    sys.exit(1)


TX_PREFIX = "EC>"   # board -> PC
RX_PREFIX = "EC<"   # PC -> board

# How long a probe listens to one port for an "EC>" line before moving on.
PROBE_SECONDS = 5.0
# Silence this long on an open port means we are listening to the wrong board
# (or the right one has stopped), so re-detect rather than sit there quietly.
SILENCE_SECONDS = 60.0
# The fields of a queued command that are passed on to the board. Everything
# else is dropped on purpose: the board's parser is a few strstr() calls on a
# 320-byte line, and an unlisted key should never reach it. Integers only (a
# bool is sent as 0/1). `set_conveyor_config` and `dataset_mode` arrived with
# A 5.12.0; their key names are the board's (host_link.c), not the API's.
COMMAND_FIELDS = frozenset((
    "port", "duration",
    "on", "lease_s",
    "scan_ms", "nudge_ms", "scan_timeout_s", "bin_ms", "recheck_ms",
    "reject_ms", "settle_ms", "spd_scan", "spd_fast", "spd_rev", "spd_ds",
))
# Seconds the API may hold a command poll open before answering "nothing".
COMMAND_WAIT_S = 20

# Crash-loop alarm. ESP32-A crash-looped three times (2026-09-17..19,
# 09-30..10-01, 10-11..12) for hours each, and every boot was logged at INFO
# while telemetry kept arriving between crashes - so the log looked healthy and
# nobody looked. One boot is a replug, two or three a reflash; the loops ran at
# about 6, 30 and 55 per ten minutes. Same numbers as the API's
# services/boardHealthService.ts, which raises the admin alert from the same
# boot events.
BOOT_LOOP_WINDOW_S = 600
BOOT_LOOP_COUNT = 4
# The board gone from every port (the end of the 10-12 loop) is reported to the
# API after this long, then repeated, so the admin Alerts page can say "unplug
# and replug it" instead of the generic "not reporting". The API treats a
# report older than 3 minutes as stale, so the repeat must stay well under it.
MISSING_REPORT_AFTER_S = 60
MISSING_REPEAT_S = 60

# An ultrasonic distance moving by at least this much gets logged the moment it
# happens, instead of waiting for the next once-a-minute SENSORS line. This is
# what makes "is the sensor echoing?" answerable by a person: tail the log, put
# a hand in front of the sensor, and watch. A stuck sensor reporting the no-echo
# constant never moves, so it stays silent and says so by saying nothing.
ULTRASONIC_CHANGE_CM = 2.0
# Floor between change lines, so a noisy sensor cannot flood the log.
ULTRASONIC_LOG_MIN_S = 0.5

# Single-instance guard. Two bridges are worse than none: each opens the same
# COM port, and when one loses the handle it re-detects after 60 s of silence
# and steals the port back from the other. Telemetry then arrives in ~15 s
# bursts separated by minute-long gaps, with no error logged anywhere -
# observed for real on 2026-09-13 after a task restart left the previous
# python process alive. A bound socket is the check that cannot be fooled:
# process enumeration lies here, because the bridge runs as SYSTEM and a
# non-elevated query cannot even read its command line.
# 47677, NOT 49677 (2026-11-01): 49152-65535 is Windows' dynamic port range. After
# the kiosk PC rebooted, services.exe took 49677 for itself, every bridge start
# failed with "another bridge instance is already running", and telemetry was
# silent until it was found. Keep this below 49152.
SINGLE_INSTANCE_PORT = 47677
_instance_lock = None


def claim_single_instance():
    """Return True if this process is the only bridge, False if one is running."""
    global _instance_lock
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    try:
        # No SO_REUSEADDR on purpose: the point is to FAIL when taken.
        sock.bind(("127.0.0.1", SINGLE_INSTANCE_PORT))
        sock.listen(1)
    except OSError:
        sock.close()
        return False
    _instance_lock = sock          # held for the life of the process
    return True


# Scheduled Tasks discard stdout, so a bridge that only printed would be
# completely silent in production -- which is how the AI server's six-minute
# hang went unnoticed. Mirror every line to a file as well.
LOG_PATH = os.environ.get("ECOCHARGE_BRIDGE_LOG",
                          r"C:\EcoCharge\logs\bridge.log")


def log(level, msg):
    line = f"{datetime.now():%Y-%m-%d %H:%M:%S} [{level}] {msg}"
    print(line, flush=True)
    try:
        os.makedirs(os.path.dirname(LOG_PATH), exist_ok=True)
        with open(LOG_PATH, "a", encoding="utf-8") as f:
            f.write(line + "\n")
    except Exception:
        pass  # logging must never be the thing that takes the bridge down


class Bridge:
    def __init__(self, port, api, kiosk_id, api_key=None, baud=115200,
                 dry_run=False, command_poll_s=0.2):
        self.port_name = port
        self.api = api.rstrip("/")
        self.kiosk_id = kiosk_id
        # Never accepted as a command-line argument: a Scheduled Task's action
        # string is world-readable via schtasks /Query, and this project has
        # already leaked one live key. Read from the environment instead.
        self.api_key = api_key
        self.baud = baud
        self.dry_run = dry_run
        self.command_poll_s = command_poll_s
        self.heartbeat_path = os.environ.get(
            "ECOCHARGE_BRIDGE_HEARTBEAT",
            r"C:\EcoCharge\logs\bridge-heartbeat.txt")
        try:
            os.makedirs(os.path.dirname(self.heartbeat_path), exist_ok=True)
        except Exception:
            pass
        self.ser = None
        self.stop = threading.Event()
        self.last_telemetry = None
        # Wall clock of the last EC> line, for the silence check below.
        self.last_rx = time.time()
        self.counts = {"telemetry": 0, "events": 0, "commands": 0, "errors": 0}
        # Newest-frame handoff from the reader to telemetry_loop.
        self._tele_lock = threading.Lock()
        self._tele_latest = None
        self._tele_ready = threading.Event()
        self._tele_dropped = 0
        # Kept-alive connection, used ONLY by telemetry_loop (requests.Session
        # is not safe to share across threads).
        self._tele_http = requests.Session()
        # The OTHER board's console port -- opened and read purely to keep it
        # drained. See drain_loop() for why that is load-bearing.
        self.secondary = {}
        self._sec_lock = threading.Lock()
        self.secondary_bytes = 0
        # Board health: recent boot times, and since when A has been missing.
        self.boot_times = []
        self._boot_alarm_at = 0.0
        self.missing_since = None
        self._missing_reported_at = 0.0
        # Last ultrasonic triple logged, for change detection.
        self._last_us = None
        self._last_us_at = 0.0

    # -- liveness ----------------------------------------------------------
    def _touch_heartbeat(self):
        """Stamp a file every time a telemetry line is actually parsed.

        The watchdog on this machine probes HTTP ports, and this process has
        none. Checking that a `python.exe` exists would repeat exactly the
        mistake the 2026-09-03 brownout exposed -- the AI server's task read
        `Running` with four live processes while its port was never bound.
        A file whose mtime only advances when a line is genuinely decoded
        proves work is happening, which is the thing worth knowing.
        """
        try:
            with open(self.heartbeat_path, "w") as f:
                f.write(datetime.now().isoformat())
        except Exception:
            pass  # never let a failed heartbeat write take down the bridge

    # -- serial ------------------------------------------------------------
    def detect_port(self):
        """Find the port ESP32-A is actually on, by listening for the EC>
        prefix that only A emits.

        Needed because Windows re-enumerates USB serial adapters: after the
        kiosk PC rebooted on 2026-09-13 the two identical CP210x boards swapped
        (A moved from COM5 to COM9, and COM8 stopped existing altogether). The
        bridge was pinned to COM5, so it sat happily connected to ESP32-B --
        serial "up", zero telemetry, and no error anywhere. Detecting a board
        by what it SAYS rather than by a port number cannot be fooled that way.
        """
        candidates = []
        try:
            for p in list_ports.comports():
                # Both boards are CP210x (VID 0x10C4); prefer those, but fall
                # back to anything if the VID is not reported.
                is_cp210 = p.vid == 0x10C4 or "CP210" in (p.description or "")
                candidates.append((0 if is_cp210 else 1, p.device))
        except Exception as e:
            log("WARN", f"cannot list serial ports: {e}")
            return None
        candidates.sort()

        log("INFO", "detecting ESP32-A on: " +
                    (", ".join(d for _, d in candidates) or "(no ports found)"))
        for _, dev in candidates:
            if self.stop.is_set():
                return None
            try:
                probe = serial.Serial()
                probe.port = dev
                probe.baudrate = self.baud
                probe.timeout = 0.5
                probe.dtr = False      # never reset a board just to look at it
                probe.rts = False
                probe.open()
            except Exception as e:
                log("INFO", f"  {dev}: cannot open ({e})")
                continue
            try:
                deadline = time.time() + PROBE_SECONDS
                buf = ""
                while time.time() < deadline:
                    buf += probe.read(256).decode("utf-8", errors="replace")
                    if TX_PREFIX in buf:
                        log("INFO", f"  {dev}: ESP32-A found")
                        return dev
                head = buf.strip().splitlines()[:1]
                log("INFO", f"  {dev}: not ESP32-A "
                            f"({head[0][:60] if head else 'silent'})")
            finally:
                try:
                    probe.close()
                except Exception:
                    pass
        return None

    def open_serial(self):
        """Open the port, retrying forever. The board may be unplugged or
        mid-reflash; that is a normal condition, not a reason to exit."""
        while not self.stop.is_set():
            if not self.port_name or self.port_name.lower() == "auto":
                # Let go of the other board's port first: detection has to be
                # able to open every candidate, and after a reboot the adapter
                # we were draining may well be the one A is now on.
                self.close_secondary("re-detecting A")
                found = self.detect_port()
                if not found:
                    log("WARN", "ESP32-A not found on any port -- retrying in 5s")
                    self._note_missing()
                    self.stop.wait(5)
                    continue
                self._note_found()
                self.port_name = found
            try:
                # DTR/RTS must be de-asserted BEFORE the port is opened. On
                # these dev boards they drive EN/IO0, and pyserial asserts both
                # by default on open -- which resets the ESP32. Observed for
                # real during bring-up: the board emitted a fresh `boot` event
                # every time the bridge connected. A bridge that reboots the
                # controller each time it reconnects is worse than one that is
                # briefly offline, so construct the port unopened, clear the
                # lines, then open.
                self.ser = serial.Serial()
                self.ser.port = self.port_name
                self.ser.baudrate = self.baud
                self.ser.timeout = 1
                self.ser.dtr = False
                self.ser.rts = False
                self.ser.open()
                log("INFO", f"serial open on {self.port_name} @ {self.baud} "
                            f"(DTR/RTS held low -- board not reset)")
                return True
            except Exception as e:
                log("WARN", f"cannot open {self.port_name}: {e} -- retrying in 5s")
                self.stop.wait(5)
        return False

    # -- the other board's port ---------------------------------------------
    #
    # ESP32-B logs to its own USB console continuously and nothing was reading
    # it. Measured 2026-09-13/14: with COM5 (B) unopened, ESP32-A's telemetry
    # arrived in ~25 s bursts separated by ~70 s of total silence -- zero bytes
    # at the PC, no reset marker, and B still reporting `link=up`, so A's CPU
    # was running the whole time. The decisive observation: in a 150 s capture
    # holding only A's port open, A went quiet at 30 s and resumed at 95.2 s,
    # the exact instant a script opened COM5. Two identical CP210x adapters
    # share one USB path here, and an unread one stalls the other.
    #
    # So the second port is not optional book-keeping -- keeping it drained is
    # what keeps A's stream flowing. B's lines are discarded, except the few
    # that say a relay was cut, which are worth having in the bridge log.
    SECONDARY_ALERTS = ("OVERCURRENT", "CUTTING", "ALL RELAYS OFF", "ceiling")

    def secondary_candidates(self):
        """Every serial port that is not the one ESP32-A is on."""
        out = []
        try:
            for p in list_ports.comports():
                if p.device == self.port_name:
                    continue
                if p.vid == 0x10C4 or "CP210" in (p.description or ""):
                    out.append(p.device)
        except Exception as e:
            log("WARN", f"drain: cannot list serial ports: {e}")
        return out

    def close_secondary(self, why):
        with self._sec_lock:
            for dev, s in list(self.secondary.items()):
                try:
                    s.close()
                except Exception:
                    pass
                log("INFO", f"released {dev} ({why})")
            self.secondary.clear()

    def drain_loop(self):
        buf = {}
        while not self.stop.is_set():
            # Only ever hold a second port while A is positively identified and
            # open. Otherwise let everything go: the adapters are identical and
            # re-enumerate across reboots, so a port drained on a guess could
            # be A itself -- which would lock the bridge out of its own board.
            if not self.ser or not self.port_name or self.port_name.lower() == "auto":
                if self.secondary:
                    self.close_secondary("A not open")
                self.stop.wait(1)
                continue

            for dev in self.secondary_candidates():
                if dev in self.secondary:
                    continue
                try:
                    s = serial.Serial()
                    s.port = dev
                    s.baudrate = self.baud
                    s.timeout = 0.2
                    s.dtr = False      # never reset a board just to drain it
                    s.rts = False
                    s.open()
                except Exception as e:
                    log("INFO", f"drain: cannot open {dev} ({e})")
                    continue
                with self._sec_lock:
                    self.secondary[dev] = s
                buf[dev] = ""
                log("INFO", f"draining {dev} -- second board's console")

            for dev, s in list(self.secondary.items()):
                try:
                    raw = s.read(4096)
                except Exception as e:
                    log("WARN", f"drain: read failed on {dev}: {e}")
                    with self._sec_lock:
                        self.secondary.pop(dev, None)
                    try:
                        s.close()
                    except Exception:
                        pass
                    continue
                if not raw:
                    continue
                self.secondary_bytes += len(raw)
                buf[dev] += raw.decode("utf-8", errors="replace")
                release = False
                while "\n" in buf[dev]:
                    line, buf[dev] = buf[dev].split("\n", 1)
                    line = line.strip()
                    if line.startswith(TX_PREFIX):
                        # This is ESP32-A. Detection put the reader on the
                        # wrong port, so hand this one back immediately rather
                        # than sit on the board the bridge actually needs.
                        log("ERROR", f"{dev} emits {TX_PREFIX} -- that is "
                                     f"ESP32-A, not the sensor board. Releasing.")
                        release = True
                        break
                    if any(k in line for k in self.SECONDARY_ALERTS):
                        log("WARN", f"<- B {line[:160]}")
                if release:
                    with self._sec_lock:
                        self.secondary.pop(dev, None)
                    try:
                        s.close()
                    except Exception:
                        pass
                    continue
                if len(buf[dev]) > 8192:
                    buf[dev] = buf[dev][-1024:]   # partial line, never a leak

            self.stop.wait(0.05)

    def send_command(self, obj):
        if not self.ser:
            return False
        try:
            line = RX_PREFIX + json.dumps(obj, separators=(",", ":")) + "\n"
            self.ser.write(line.encode("ascii", errors="ignore"))
            log("INFO", f"-> board {obj}")
            return True
        except Exception as e:
            log("ERROR", f"serial write failed: {e}")
            self.counts["errors"] += 1
            return False

    # -- backend -----------------------------------------------------------
    @property
    def _headers(self):
        # Devices authenticate with the kiosk's own apiKey from the database
        # (middleware/deviceAuth.ts), which identifies WHICH kiosk is calling --
        # there is no kiosk id in the URL. The key lives here on the PC rather
        # than compiled into firmware, which is strictly better: rotating it no
        # longer means reflashing a board.
        return {"Authorization": f"Bearer {self.api_key}"} if self.api_key else {}

    def post_telemetry(self, payload):
        """Hand the newest frame to telemetry_loop and return at once.

        This used to POST right here, on the READER thread. At 2 frames/s
        (A 5.10.0) the API briefly took 3-9 s per frame (a slow MySQL commit,
        2026-09-24), and every one of those seconds the reader stopped reading
        the board - so bottle_detected, nudge_done and bin_result, which are
        the time-critical lines, waited behind stale telemetry and the kiosk
        felt sluggish. Now the reader never waits on the network for
        telemetry, and a slow API costs superseded frames, not event latency.
        """
        if self.dry_run:
            return
        with self._tele_lock:
            if self._tele_latest is not None:
                self._tele_dropped += 1
            self._tele_latest = payload
        self._tele_ready.set()

    def telemetry_loop(self):
        while not self.stop.is_set():
            if not self._tele_ready.wait(1):
                continue
            self._tele_ready.clear()
            with self._tele_lock:
                payload, self._tele_latest = self._tele_latest, None
            if payload is not None:
                self._send_telemetry(payload)

    def _send_telemetry(self, payload):
        try:
            r = self._timed("telemetry POST", lambda: self._tele_http.post(
                f"{self.api}/api/devices/telemetry",
                json=payload, headers=self._headers, timeout=10))
            if r.status_code >= 400:
                log("WARN", f"telemetry POST {r.status_code}: {r.text[:120]}")
                self.counts["errors"] += 1
        except Exception as e:
            # A dead tunnel must never take the bridge down -- the board keeps
            # streaming and the next POST will succeed once it is back.
            log("WARN", f"telemetry POST failed: {e}")
            self.counts["errors"] += 1

    def post_event(self, obj):
        """Send one board event to the API. Never fatal: a dropped event costs
        one camera sync, while an exception here would cost the whole stream."""
        if self.dry_run:
            return
        try:
            r = requests.post(f"{self.api}/api/devices/events",
                              json=obj, headers=self._headers, timeout=5)
            if r.status_code >= 400:
                log("WARN", f"event POST {r.status_code}: {r.text[:120]}")
                self.counts["errors"] += 1
        except Exception as e:
            log("WARN", f"event POST failed: {e}")
            self.counts["errors"] += 1

    def _timed(self, what, fn):
        """Run fn, and log if it was slow. Telemetry no longer runs on the
        reader, so a slow POST now means superseded frames, not a stall."""
        t0 = time.time()
        try:
            return fn()
        finally:
            took = time.time() - t0
            if took > 3:
                log("WARN", f"{what} took {took:.1f}s -- API slow "
                            f"(newer frames replace older ones meanwhile)")

    def poll_commands(self):
        if self.dry_run:
            return []
        try:
            # GET /api/devices/commands -- no kiosk id in the path; the API key
            # identifies the kiosk (routes/devices.ts reads req.kiosk.id).
            # Long poll: the API holds this open until a command is queued,
            # so a relay reacts in milliseconds instead of waiting out a fixed
            # interval. Read timeout must exceed the server's hold, or every
            # quiet period would look like a network failure.
            r = requests.get(f"{self.api}/api/devices/commands",
                             params={"wait": COMMAND_WAIT_S},
                             headers=self._headers,
                             timeout=COMMAND_WAIT_S + 10)
            if r.status_code == 401:
                log("ERROR", "commands poll 401 -- device API key missing or wrong")
                self.counts["errors"] += 1
                return []
            if r.status_code >= 400:
                self.counts["errors"] += 1
                return []
            data = r.json()
            return data if isinstance(data, list) else data.get("commands", [])
        except Exception as e:
            log("WARN", f"command poll failed: {e}")
            self.counts["errors"] += 1
            return []

    # -- loops -------------------------------------------------------------
    def reader_loop(self):
        buf = ""
        self.last_rx = time.time()
        # Raw accounting, independent of parsing: separates "no bytes are
        # arriving" from "bytes arrive but no EC> line is recognised". This is
        # what proved the stall was upstream of the parser -- windows of
        # bytes=0 empty_reads=10 while the port was open and healthy. Reported
        # only when a window looks wrong: a healthy line every 10 s forever is
        # noise that buries the one that matters.
        win_start, win_bytes, win_reads, win_empty, win_lines = time.time(), 0, 0, 0, 0
        win_noise, win_noise_n = [], 0
        # A healthy 10 s window is ~2.8 kB: five telemetry lines plus a little
        # log text. One window on 2026-09-14 carried 249 kB - twenty seconds of
        # saturated wire - and the bridge threw all of it away unseen, because
        # anything without the EC> prefix is noise by definition. Telemetry was
        # unaffected, but "something printed a quarter of a megabyte and we do
        # not know what" is not a thing to leave in a log. Keep one sample.
        NOISE_BYTES = 20000
        while not self.stop.is_set():
            if time.time() - win_start >= 10:
                if win_bytes == 0 or win_lines == 0:
                    log("DIAG", f"10s of nothing usable: bytes={win_bytes} "
                                f"reads={win_reads} empty_reads={win_empty} "
                                f"ec_lines={win_lines} buf_len={len(buf)} "
                                f"port={self.port_name}")
                elif win_bytes > NOISE_BYTES:
                    # Counts first: whether these are whole lines or shredded
                    # ones is the difference between "A is printing too often"
                    # and "A's ring buffer is overflowing", and the samples say
                    # which without needing a serial capture and an outage.
                    log("DIAG", f"10s carried {win_bytes} bytes: "
                                f"ec_lines={win_lines} other_lines={win_noise_n} "
                                f"(avg {win_bytes // max(win_noise_n, 1)} B/line)")
                    for i, s in enumerate(win_noise):
                        log("DIAG", f"  sample {i + 1} ({len(s)} B): {s[:200]!r}")
                win_start, win_bytes, win_reads, win_empty, win_lines = time.time(), 0, 0, 0, 0
                win_noise, win_noise_n = [], 0
            # Connected but hearing nothing: either the wrong board, or the
            # right one went quiet. Both are fixed by detecting again.
            if self.ser and time.time() - self.last_rx > SILENCE_SECONDS:
                log("WARN", f"no EC> line for {SILENCE_SECONDS:.0f}s on "
                            f"{self.port_name} -- re-detecting")
                try:
                    self.ser.close()
                except Exception:
                    pass
                self.ser = None
                self.port_name = None
                self.last_rx = time.time()
                continue
            if not self.ser:
                if not self.open_serial():
                    return
            try:
                raw = self.ser.read(256)
                win_reads += 1
                win_bytes += len(raw)
                if not raw:
                    win_empty += 1
                chunk = raw.decode("utf-8", errors="replace")
            except Exception as e:
                log("WARN", f"serial read failed: {e} -- reopening")
                try:
                    self.ser.close()
                except Exception:
                    pass
                self.ser = None
                continue

            if not chunk:
                continue
            buf += chunk

            while "\n" in buf:
                line, buf = buf.split("\n", 1)
                line = line.strip()
                if not line.startswith(TX_PREFIX):
                    if line:
                        win_noise_n += 1
                        # Keep the first two and the most recent: a flood that
                        # starts mid-line but settles into whole lines looks
                        # different from one that is fragmented throughout.
                        if len(win_noise) < 2:
                            win_noise.append(line)
                        elif len(win_noise) == 2:
                            win_noise.append(line)
                        else:
                            win_noise[2] = line
                    continue           # ordinary log output
                # Ground truth for "the console is slow": how long since the
                # previous line from the board, measured by the process that
                # owns the port. Anything over a few seconds is the board
                # pausing or this loop being blocked - both worth knowing.
                win_lines += 1
                gap = time.time() - self.last_rx
                if gap > 5:
                    log("WARN", f"{gap:.1f}s gap between board lines")
                self.last_rx = time.time()
                body = line[len(TX_PREFIX):]
                try:
                    obj = json.loads(body)
                except json.JSONDecodeError:
                    # A reset mid-line, or log text interleaved into ours.
                    # Dropping one sample is correct; telemetry repeats.
                    continue

                kind = obj.get("t")
                if kind == "telemetry":
                    self.counts["telemetry"] += 1
                    self.last_telemetry = obj
                    self._touch_heartbeat()
                    self._log_ultrasonic_change(obj)
                    if self.dry_run:
                        # Bring-up needs to SEE the data, not just a counter.
                        ports = obj.get("ports", [])
                        summary = " ".join(
                            f"p{p.get('port')}={p.get('voltage')}V/{p.get('current')}A"
                            for p in ports)
                        log("INFO", f"<- telemetry {summary} "
                                    f"link={obj.get('sensor_link')}")
                    self.post_telemetry(obj)
                else:
                    self.counts["events"] += 1
                    log("INFO", f"<- board event {obj}")
                    if kind == "boot":
                        self._note_boot(obj)
                    # Forward it. These used to be logged and dropped, which
                    # was harmless while they were only `boot` and `pong` and
                    # stopped being harmless with `nudge_done`: the kiosk needs
                    # it within the belt's ~1.7 s stationary window, so the
                    # POST goes out on the reader thread immediately rather
                    # than waiting to be folded into the next telemetry frame.
                    self.post_event(obj)

    def ack_command(self, command_id):
        """Tell the API a command was delivered.

        Without this the API keeps returning the same PENDING command on every
        poll, so the board receives it every 2 seconds forever. For
        `activate_port` that means re-triggering a relay endlessly -- the kind
        of bug that is invisible in a demo and dangerous with mains attached.
        """
        if self.dry_run or command_id is None:
            return
        try:
            r = requests.post(f"{self.api}/api/devices/commands/{command_id}/ack",
                              headers=self._headers, timeout=10)
            if r.status_code >= 400:
                log("WARN", f"ack {command_id} -> {r.status_code}")
                self.counts["errors"] += 1
        except Exception as e:
            log("WARN", f"ack {command_id} failed: {e}")
            self.counts["errors"] += 1

    def command_loop(self):
        while not self.stop.is_set():
            for cmd in self.poll_commands():
                payload = cmd.get("payload") or {}
                if isinstance(payload, str):
                    # The API stores payload as a TEXT column, so it can arrive
                    # as a JSON string rather than an object.
                    try:
                        payload = json.loads(payload)
                    except (json.JSONDecodeError, TypeError):
                        payload = {}
                obj = {"cmd": cmd.get("command_type") or cmd.get("type")
                       or cmd.get("command")}
                # The API names this field `duration_seconds`; the board's
                # protocol calls it `duration`. Found 2026-09-13: only "port"
                # and "duration" were copied, so every activate_port arrived
                # with NO duration, the firmware read 0 = unlimited, and its
                # own auto-off timer never armed. The port then stayed live
                # until the server sent a deactivate or ESP32-B's independent
                # one-hour ceiling fired - and that firmware timer exists for
                # exactly the case where the server or this bridge dies
                # mid-session.
                if "duration_seconds" in payload and "duration" not in payload:
                    payload = {**payload,
                               "duration": payload["duration_seconds"]}
                obj.update({k: (int(v) if isinstance(v, bool) else v)
                            for k, v in payload.items()
                            if k in COMMAND_FIELDS and isinstance(v, (int, bool))})
                if obj["cmd"]:
                    # Ack only after the line is actually on the wire. Acking
                    # first would lose the command if the serial write failed.
                    if self.send_command(obj):
                        self.counts["commands"] += 1
                        self.ack_command(cmd.get("id"))
            # Barely a pause: the request itself blocks for up to
            # COMMAND_WAIT_S, so this only avoids a hot loop when the API is
            # answering instantly (an error, or a burst of commands).
            self.stop.wait(self.command_poll_s)

    def _log_ultrasonic_change(self, obj):
        """Log the moment an ultrasonic distance actually moves.

        Bench tool. A sensor that is not echoing returns exactly
        ULTRASONIC_MAX_DISTANCE_CM forever, so it produces no lines at all -
        and the absence IS the diagnosis. A working one prints as soon as
        anything passes in front of it, which is a test a person can run alone
        with one hand.
        """
        us = obj.get("ultrasonic") or {}
        cur = tuple(us.get(k) for k in ("entrance_cm", "bin_top_cm", "bin_bot_cm"))
        if any(v is None for v in cur):
            return
        now = time.time()
        if self._last_us is not None:
            moved = any(abs(c - p) >= ULTRASONIC_CHANGE_CM
                        for c, p in zip(cur, self._last_us))
            if not moved or now - self._last_us_at < ULTRASONIC_LOG_MIN_S:
                return
        self._last_us, self._last_us_at = cur, now
        log("SENSORS", self._sensor_line() + "   <- MOVED")

    def _sensor_line(self):
        """Everything in a telemetry frame that is NOT a charging port.

        Worth its own line because the API's telemetry log prints defaults for
        absent fields - `fsm=idle bin=?% entrance=false inBin=false` looked
        like readings for three days when in fact ESP32-A sends none of those
        keys. Printing what actually arrived, and naming what did not, is the
        difference between a diagnosis and a guess.
        """
        t = self.last_telemetry
        if not t:
            return "no telemetry frame seen yet"
        us = t.get("ultrasonic") or {}
        parts = [
            "entrance_cm=" + str(us.get("entrance_cm", "-")),
            "bin_top_cm=" + str(us.get("bin_top_cm", "-")),
            "bin_bot_cm=" + str(us.get("bin_bot_cm", "-")),
            "sensor_link=" + str(t.get("sensor_link", "-")),
        ]
        # WHY a distance is the no-echo constant. Printed right after the
        # distances because "400.0" alone cannot tell a sensor that never
        # answered from one whose echo line is stuck high, and those two
        # faults are on opposite sides of the circuit.
        uf = t.get("ultrasonic_fault") or {}
        if uf:
            parts.append("fault[" + " ".join(
                k + "=" + str(uf.get(k, "-"))
                for k in ("entrance", "bin_top", "bin_bot")) + "]")
            # Highs seen on each ECHO line with nothing triggered, as
            # "e,t,b/samples". 0,0,0 means powered sensors are holding their
            # lines low; anything in between means the pin is FLOATING, i.e.
            # nothing is driving it - the sensor is unpowered or ECHO is not
            # connected. That is the one thing a distance reading cannot say.
            if uf.get("idle_high") is not None:
                parts.append("echo_idle_high=" + str(uf["idle_high"]))
        # Named explicitly so a missing key reads as MISSING rather than as a
        # plausible default invented downstream.
        for k in ("fsm_state", "bin_level", "bottle_at_entrance",
                  "bottle_in_bin", "scan_timed_out"):
            parts.append(k + "=" + (str(t[k]) if k in t else "MISSING"))
        return " ".join(parts)

    def stats_loop(self):
        # A heartbeat even when nothing is wrong, for the same reason the
        # watchdog logs a roll-call: silence is indistinguishable from a dead
        # process, and this runs unattended.
        while not self.stop.is_set():
            self.stop.wait(60)
            if self.stop.is_set():
                break
            log("SENSORS", self._sensor_line())
            log("STATS", f"telemetry={self.counts['telemetry']} "
                         f"events={self.counts['events']} "
                         f"commands={self.counts['commands']} "
                         f"errors={self.counts['errors']} "
                         f"superseded={self._tele_dropped} "
                         f"serial={'up' if self.ser else 'down'} "
                         f"drained={','.join(self.secondary) or 'none'} "
                         f"drain_bytes={self.secondary_bytes} "
                         f"boots_10min={self._recent_boots()}")

    # -- board health --------------------------------------------------------
    def _recent_boots(self, now=None):
        now = time.time() if now is None else now
        self.boot_times = [t for t in self.boot_times
                           if now - t < BOOT_LOOP_WINDOW_S]
        return len(self.boot_times)

    def _note_boot(self, obj, now=None):
        """Count a boot, and say so loudly when they come in a loop.

        Logged at ALARM, a level nothing else uses, so `Select-String ALARM`
        on the log answers "has the board been crash-looping?" in one line.
        Once per window, so a loop does not bury the log in its own alarms.
        The API raises the admin alert from the same forwarded boot events;
        this is the record on the kiosk PC itself.
        """
        now = time.time() if now is None else now
        self.boot_times.append(now)
        n = self._recent_boots(now)
        crashes = obj.get("crashes")
        looping = n >= BOOT_LOOP_COUNT or (
            isinstance(crashes, int) and crashes >= 3)
        if looping and now - self._boot_alarm_at >= BOOT_LOOP_WINDOW_S:
            self._boot_alarm_at = now
            log("ALARM", f"ESP32-A crash loop: {n} boots in "
                         f"{BOOT_LOOP_WINDOW_S // 60} min, "
                         f"crashes in a row={crashes if crashes is not None else '?'}, "
                         f"last reset={obj.get('rst', '?')} -- check its "
                         f"wiring; it should be grounded only through USB")
        return looping

    def _note_missing(self, now=None):
        """A full detection round found no ESP32-A. Past a minute, tell the
        API (and repeat), because a board that is gone cannot say so itself."""
        now = time.time() if now is None else now
        if self.missing_since is None:
            self.missing_since = now
        gone = now - self.missing_since
        if gone < MISSING_REPORT_AFTER_S:
            return False
        if now - self._missing_reported_at < MISSING_REPEAT_S:
            return False
        if self._missing_reported_at == 0.0:
            log("ALARM", f"ESP32-A missing from every port for {gone:.0f}s -- "
                         f"it needs a physical unplug/replug, not a software "
                         f"reset")
        self._missing_reported_at = now
        self.post_event({"t": "controller_missing",
                         "missing_s": int(gone)})
        return True

    def _note_found(self, now=None):
        """A is back. Clear the API's missing alert at once, rather than
        leaving it up until the report goes stale."""
        now = time.time() if now is None else now
        if self._missing_reported_at:
            gone = now - (self.missing_since or now)
            log("INFO", f"ESP32-A is back after {gone:.0f}s missing")
            self.post_event({"t": "controller_back"})
        self.missing_since = None
        self._missing_reported_at = 0.0

    def run(self):
        log("START", f"bridge starting -- port={self.port_name} api={self.api} "
                     f"kiosk_id={self.kiosk_id} dry_run={self.dry_run}")
        if not self.open_serial():
            return 1
        threads = [threading.Thread(target=t, daemon=True)
                   for t in (self.reader_loop, self.command_loop,
                             self.drain_loop, self.stats_loop,
                             self.telemetry_loop)]
        for t in threads:
            t.start()
        try:
            while True:
                time.sleep(1)
        except KeyboardInterrupt:
            log("STOP", "interrupted")
            self.stop.set()
        return 0


def main():
    ap = argparse.ArgumentParser(description="EcoCharge kiosk serial<->API bridge")
    # Defaults to auto-detection rather than being required: pinning a COM
    # number is the mistake this flag keeps re-learning (see detect_port).
    ap.add_argument("--port", default="auto",
                    help="serial port, e.g. COM5, or 'auto' (default)")
    # Optional on purpose. The tunnel hostname rotates on every restart (nine
    # times so far); baking it into the Scheduled Task's action string means
    # re-registering the task on every rotation, which is the same pain this
    # architecture was supposed to remove -- just moved from firmware to a
    # task definition. Read it from the environment so a rotation is
    # "set the variable, restart the task".
    ap.add_argument("--api", default=None,
                    help="backend base URL (default: $ECOCHARGE_API_URL)")
    ap.add_argument("--kiosk-id", type=int, default=1)
    ap.add_argument("--baud", type=int, default=115200)
    ap.add_argument("--dry-run", action="store_true",
                    help="read and print, never POST -- for first bring-up")
    # Flashing the wrong board is a real hazard: the two adapters are identical
    # and swap across reboots, and writing A's firmware onto B would take out
    # the relay controller. The bridge already knows how to tell them apart, so
    # the flashing script asks it rather than re-implementing the guess.
    ap.add_argument("--detect-only", action="store_true",
                    help="print the port ESP32-A is on, then exit")
    args = ap.parse_args()

    if args.detect_only:
        # No single-instance claim and no API needed: this neither holds a port
        # nor talks to the backend. It does need the running bridge stopped
        # first, since only one process can open the port.
        found = Bridge(args.port, "http://unused", args.kiosk_id,
                       baud=args.baud, dry_run=True).detect_port()
        if not found:
            log("ERROR", "ESP32-A not found on any port")
            sys.exit(1)
        print(found)
        sys.exit(0)

    if not claim_single_instance():
        log("ERROR", "another bridge instance is already running -- exiting. "
                     "Two bridges fight over the same COM port and telemetry "
                     "arrives in bursts with gaps.")
        sys.exit(0)   # not a failure: the other instance is doing the job

    api = (args.api or os.environ.get("ECOCHARGE_API_URL", "")).strip()
    if not api:
        log("ERROR", "no backend URL: pass --api or set ECOCHARGE_API_URL")
        sys.exit(2)

    # ECOCHARGE_DEVICE_KEY, not a flag -- see the note in Bridge.__init__.
    api_key = os.environ.get("ECOCHARGE_DEVICE_KEY", "").strip()
    if not api_key and not args.dry_run:
        log("ERROR", "ECOCHARGE_DEVICE_KEY is not set -- the API will reject "
                     "every call with 401. Set it, or use --dry-run.")
        sys.exit(2)

    sys.exit(Bridge(args.port, api, args.kiosk_id, api_key=api_key,
                    baud=args.baud, dry_run=args.dry_run).run())


if __name__ == "__main__":
    main()
