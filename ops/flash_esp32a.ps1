# Flash ESP32-A (the kiosk controller) from the kiosk PC. RUN THIS AT THE BENCH,
# with the board in reach - if a flash wedges the chip it needs a physical
# unplug/replug, and no software reset flag has ever recovered one on this
# project (confirmed by two separate esptool implementations).
#
# Why a script rather than a bare `pio run -t upload`:
#
#   1. The two USB adapters are IDENTICAL CP210x parts and Windows re-enumerates
#      them across reboots. Writing A's firmware onto ESP32-B would take out the
#      relay controller. So the port is not guessed and not remembered - the
#      bridge's own detector is asked, which identifies A by the "EC>" prefix
#      only A emits.
#   2. The bridge owns that port. It must be stopped first, and it runs as
#      SYSTEM, so a non-elevated taskkill cannot touch it - a one-shot SYSTEM
#      scheduled task can.
#   3. An exit code is not evidence on this project. The upload is judged on
#      "Hash of data verified", which is the line that actually distinguishes a
#      written image from a failed one.
#
# ESP32-B does NOT need flashing alongside this change: the A<->B link is a bare
# "P\n" heartbeat with no version handshake. Flash both together only when the
# T3 frame format itself changes.
#
# Pure ASCII on purpose - a previous host script failed to parse on em-dashes.
param([switch] $SkipRestart)

$ErrorActionPreference = "Continue"
$py    = "C:\Users\EcoCharge\AppData\Local\Programs\Python\Python312\python.exe"
$pio   = "C:\Users\EcoCharge\AppData\Local\Programs\Python\Python312\Scripts\platformio.exe"
$proj  = "C:\Users\EcoCharge\Documents\EcoCharge\esp\ecocharge"
$bridge = "C:\Users\EcoCharge\Documents\kiosk_bridge.py"
$log   = "C:\Users\EcoCharge\flash_a.log"

Write-Output "=============================================="
Write-Output " Flash ESP32-A"
Write-Output (" started: " + (Get-Date))
Write-Output "=============================================="

# ---- 1. Free the port --------------------------------------------------------
Write-Output ""
Write-Output "[1/5] Stopping the bridge so the port is free"
Stop-ScheduledTask -TaskName EcoChargeBridgeWatchdog -ErrorAction SilentlyContinue
Stop-ScheduledTask -TaskName EcoChargeBridge -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3

$killer = "EcoChargeKillStaleBridge"
$action = New-ScheduledTaskAction -Execute "cmd.exe" -Argument "/c taskkill /F /IM python.exe"
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $killer -Action $action -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $killer
Start-Sleep -Seconds 6
Unregister-ScheduledTask -TaskName $killer -Confirm:$false
Write-Output "  bridge stopped (killed as SYSTEM)"

# ---- 2. Ask which port is A, never assume ------------------------------------
Write-Output ""
Write-Output "[2/5] Identifying ESP32-A by what it says, not by COM number"
$detect = & $py $bridge --detect-only 2>&1
$port = ($detect | Where-Object { $_ -match "^COM\d+$" } | Select-Object -Last 1)
foreach ($l in $detect) { Write-Output ("  " + $l) }

if (-not $port) {
  Write-Output ""
  Write-Output "  ESP32-A NOT FOUND - nothing was flashed. Is the board plugged in?"
  if (-not $SkipRestart) {
    Start-ScheduledTask -TaskName EcoChargeBridge
    Start-Sleep -Seconds 8
    Start-ScheduledTask -TaskName EcoChargeBridgeWatchdog
  }
  exit 1
}
Write-Output ("  ESP32-A is on " + $port)

# ---- 3. Upload ---------------------------------------------------------------
Write-Output ""
Write-Output ("[3/5] Uploading to " + $port)
Set-Location $proj
& $pio run -t upload --upload-port $port | Out-File -FilePath $log -Encoding utf8
Write-Output ("  pio exit code: " + $LASTEXITCODE + "  (not the evidence - see below)")

# ---- 4. Judge on the line that matters ---------------------------------------
Write-Output ""
Write-Output "[4/5] Verdict"
$text = Get-Content $log
$hashes = ($text | Select-String -Pattern "Hash of data verified" -SimpleMatch)
$fails  = ($text | Select-String -Pattern "A fatal error|Failed to|does not match|Timed out")
Write-Output ("  'Hash of data verified' lines: " + $hashes.Count + "   (expect 3)")
if ($fails) {
  Write-Output "  FAILURE MARKERS FOUND:"
  $fails | Select-Object -First 10 | ForEach-Object { Write-Output ("    " + $_) }
} else {
  Write-Output "  no failure markers"
}
$ok = ($hashes.Count -ge 3) -and (-not $fails)
if ($ok) { Write-Output "  UPLOAD OK" }
else     { Write-Output ("  UPLOAD NOT PROVEN - read " + $log + " before trusting the board") }

# ---- 5. Put the bridge back --------------------------------------------------
if (-not $SkipRestart) {
  Write-Output ""
  Write-Output "[5/5] Restarting the bridge"
  Start-ScheduledTask -TaskName EcoChargeBridge
  Start-Sleep -Seconds 20
  Start-ScheduledTask -TaskName EcoChargeBridgeWatchdog
  Write-Output "  --- bridge log ---"
  Get-Content C:\EcoCharge\logs\bridge.log -Tail 10
}

Write-Output ""
Write-Output "=============================================="
Write-Output " After this, watch for what the fix is supposed to change:"
Write-Output "   - the boot event should read the version you just built"
Write-Output "   - NO more '10s carried NNNNNN bytes' lines in bridge.log"
Write-Output "     (those were ~260 kB floods every ~5 minutes)"
Write-Output "   - telemetry should stay at ~30 per STATS minute"
Write-Output "=============================================="
