"""Reset an ESP32 dev board over its CP210x and print what it says.

Usage (on the kiosk PC): python esp_capture.py COM9 8 [--no-reset]

Port numbers are not stable - Windows re-enumerated the two identical CP210x
adapters across a reboot on 2026-09-13 (A went COM5 -> COM9, COM8 vanished).
Identify a board by its output, not its number: lines starting with "EC>" are
ESP32-A, lines containing "ECOCHARGE-B:" are ESP32-B. Stop
EcoChargeBridgeWatchdog and EcoChargeBridge first if you are reading A, since
the bridge owns that port.

Fixed 2026-09-13: printing ESP_LOG output to a Windows console crashed with
UnicodeEncodeError on the em-dashes in the firmware logs (cp1252), losing the
ESP32-A boot capture right after the rev 5 flash. stdout is now forced to
UTF-8 with replacement.

On these boards RTS drives EN (reset) and DTR drives IO0 (boot mode). The port
is constructed unopened and both lines cleared BEFORE open, because pyserial
asserts them on open by default - the same trap kiosk_bridge.py documents.
Then a clean reset: EN low with IO0 high (normal boot, not bootloader).
"""
import re
import sys
import time

import serial

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

port = sys.argv[1]
seconds = float(sys.argv[2]) if len(sys.argv) > 2 else 6.0
reset = "--no-reset" not in sys.argv

s = serial.Serial()
s.port = port
s.baudrate = 115200
s.timeout = 0.2
s.dtr = False
s.rts = False
s.open()

if reset:
    s.dtr = False      # IO0 high -> normal boot
    s.rts = True       # EN low  -> hold in reset
    time.sleep(0.15)
    s.rts = False      # release
    s.reset_input_buffer()

end = time.time() + seconds
buf = b""
while time.time() < end:
    buf += s.read(4096)
s.close()

text = buf.decode("utf-8", errors="replace")
# Strip ANSI colour codes from ESP_LOG output.
text = re.sub(r"\x1b\[[0-9;]*m", "", text)
print(text)
