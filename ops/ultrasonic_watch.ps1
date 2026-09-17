# Live ultrasonic readout. Run this on the KIOSK PC, then put your hand in
# front of each sensor in turn.
#
# How to read it
# --------------
#   A line appears when a distance MOVES by 2 cm or more.
#   entrance_cm / bin_top_cm / bin_bot_cm are the three HC-SR04s.
#
#   400.0 is NOT a distance. It is ULTRASONIC_MAX_DISTANCE_CM, the value the
#   firmware returns when no echo came back before the timeout. A sensor stuck
#   at 400.0 is not seeing anything at all - and since nothing moves, this
#   script stays silent. THE SILENCE IS THE RESULT.
#
#   A working sensor: wave a hand 10-40 cm away and lines appear immediately
#   with a real number (e.g. entrance_cm=23.4). That is an echo.
#
# A heartbeat line also prints once a minute regardless, so you can tell this
# script is alive and not just wedged.
$ErrorActionPreference = "Continue"
$log = "C:\EcoCharge\logs\bridge.log"

Write-Output "=============================================="
Write-Output " Ultrasonic live watch"
Write-Output ""
Write-Output " Put a hand 10-40 cm in front of each sensor."
Write-Output "   a real number appearing   = that sensor ECHOES (good)"
Write-Output "   nothing ever appears      = no echo; it is stuck at 400.0"
Write-Output "   400.0 in every line       = no echo"
Write-Output ""
Write-Output " Ctrl+C to stop."
Write-Output "=============================================="

if (-not (Test-Path $log)) { Write-Output "bridge.log not found - is the bridge running?"; exit 1 }

Get-Content $log -Wait -Tail 2 | ForEach-Object {
  if ($_ -match "\[SENSORS\]") {
    # Pull just the three distances out of the line so it reads at a glance.
    $e = if ($_ -match "entrance_cm=([\d.]+)") { $matches[1] } else { "?" }
    $t = if ($_ -match "bin_top_cm=([\d.]+)")  { $matches[1] } else { "?" }
    $b = if ($_ -match "bin_bot_cm=([\d.]+)")  { $matches[1] } else { "?" }
    $moved = if ($_ -match "MOVED") { "  <- MOVED" } else { "" }
    $flag  = if ($e -eq "400.0" -and $t -eq "400.0" -and $b -eq "400.0") { "   (all three: NO ECHO)" } else { "" }
    Write-Output ((Get-Date -Format "HH:mm:ss") + "  entrance=" + $e.PadRight(7) +
                  "bin_top=" + $t.PadRight(7) + "bin_bot=" + $b.PadRight(7) + $moved + $flag)
  }
}
