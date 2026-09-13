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
# Seconds the API may hold a command poll open before answering "nothing".
COMMAND_WAIT_S = 20

# Single-instance guard. Two bridges are worse than none: each opens the same
# COM port, and when one loses the handle it re-detects after 60 s of silence
# and steals the port back from the other. Telemetry then arrives in ~15 s
# bursts separated by minute-long gaps, with no error logged anywhere -
# observed for real on 2026-09-13 after a task restart left the previous
# python process alive. A bound socket is the check that cannot be fooled:
# process enumeration lies here, because the bridge runs as SYSTEM and a
# non-elevated query cannot even read its command line.
SINGLE_INSTANCE_PORT = 49677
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
                found = self.detect_port()
                if not found:
                    log("WARN", "ESP32-A not found on any port -- retrying in 5s")
                    self.stop.wait(5)
                    continue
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
        if self.dry_run:
            return
        try:
            r = requests.post(f"{self.api}/api/devices/telemetry",
                              json=payload, headers=self._headers, timeout=10)
            if r.status_code >= 400:
                log("WARN", f"telemetry POST {r.status_code}: {r.text[:120]}")
                self.counts["errors"] += 1
        except Exception as e:
            # A dead tunnel must never take the bridge down -- the board keeps
            # streaming and the next POST will succeed once it is back.
            log("WARN", f"telemetry POST failed: {e}")
            self.counts["errors"] += 1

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
        while not self.stop.is_set():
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
                chunk = self.ser.read(256).decode("utf-8", errors="replace")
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
                    continue           # ordinary log output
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
                obj.update({k: v for k, v in payload.items()
                            if k in ("port", "duration")})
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

    def stats_loop(self):
        # A heartbeat even when nothing is wrong, for the same reason the
        # watchdog logs a roll-call: silence is indistinguishable from a dead
        # process, and this runs unattended.
        while not self.stop.is_set():
            self.stop.wait(60)
            if self.stop.is_set():
                break
            log("STATS", f"telemetry={self.counts['telemetry']} "
                         f"events={self.counts['events']} "
                         f"commands={self.counts['commands']} "
                         f"errors={self.counts['errors']} "
                         f"serial={'up' if self.ser else 'down'}")

    def run(self):
        log("START", f"bridge starting -- port={self.port_name} api={self.api} "
                     f"kiosk_id={self.kiosk_id} dry_run={self.dry_run}")
        if not self.open_serial():
            return 1
        threads = [threading.Thread(target=t, daemon=True)
                   for t in (self.reader_loop, self.command_loop, self.stats_loop)]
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
    ap.add_argument("--port", required=True, help="serial port, e.g. COM5")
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
    args = ap.parse_args()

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
