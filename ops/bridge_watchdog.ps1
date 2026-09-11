<#
.SYNOPSIS
  Watches the kiosk serial bridge and restarts it when it stops doing work.

.DESCRIPTION
  Runs on the KIOSK PC (not the server). The server's health_watchdog.ps1
  probes HTTP ports; the bridge has no port, so it needs a different signal.

  Checking that a `python.exe` exists would repeat precisely the mistake the
  2026-09-03 brownout exposed: the AI server's Scheduled Task read `Running`
  with four live python processes and a restarts.log that never grew, while
  its port was never bound and it was dead for six minutes. Process liveness
  is not evidence of work.

  So this watches the heartbeat file instead. kiosk_bridge.py stamps it only
  when a telemetry line is genuinely decoded off the serial wire, which means
  a stale heartbeat is the one signal that actually distinguishes "bridge is
  reading the board" from "bridge process exists". It catches a hang, which is
  exactly what Task Scheduler's own RestartCount cannot: that only fires when
  a process EXITS.

.PARAMETER Arm
  Without this the watchdog is REPORT-ONLY: it checks, logs, and names the
  restart it would have performed, but changes nothing. Same default as the
  server watchdog, for the same reason - an auto-restarter on a live machine
  should be watched doing nothing before it is trusted to act.

.PARAMETER StaleSeconds
  How old the heartbeat may get before the bridge counts as hung. The board
  emits telemetry every ~5 s, so 60 s is a dozen missed samples - comfortably
  past a transient stall, comfortably short of a useful outage.

.PARAMETER CooldownMinutes
  Minimum gap between restarts. A bridge that keeps dying for a real reason -
  the board unplugged, a bad COM port - must not be restarted every cycle
  forever; that buries the cause under noise. After the cooldown it logs
  "This needs a person" instead.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File ops\bridge_watchdog.ps1 -Once
  powershell -ExecutionPolicy Bypass -File ops\bridge_watchdog.ps1 -Arm
#>
[CmdletBinding()]
param(
  [switch] $Arm,
  [int]    $StaleSeconds     = 60,
  [int]    $CooldownMinutes  = 10,
  [int]    $IntervalSeconds  = 30,
  [switch] $Once
)

$ErrorActionPreference = "Continue"

$TaskName  = "EcoChargeBridge"
$Heartbeat = "C:\EcoCharge\logs\bridge-heartbeat.txt"
$LogDir    = "C:\EcoCharge\logs"
$LogFile   = Join-Path $LogDir "bridge-watchdog.log"
$StateFile = Join-Path $LogDir "bridge-watchdog-state.txt"

if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force $LogDir | Out-Null }

function Write-Log([string] $Level, [string] $Message) {
  $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Level, $Message
  Write-Output $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Get-LastRestart {
  if (-not (Test-Path $StateFile)) { return $null }
  try { return [datetime](Get-Content $StateFile -Raw).Trim() } catch { return $null }
}

function Set-LastRestart($when) {
  try { $when.ToString("o") | Set-Content -Path $StateFile -Encoding UTF8 } catch {}
}

function Invoke-Cycle {
  $now = Get-Date

  $task = Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
  if (-not $task) {
    Write-Log "ERROR" "scheduled task $TaskName does not exist - run register_bridge.ps1"
    return
  }

  if (-not (Test-Path $Heartbeat)) {
    Write-Log "WARN" "no heartbeat file at $Heartbeat - bridge has never decoded a line"
    $age = [double]::MaxValue
  } else {
    $age = ((Get-Date) - (Get-Item $Heartbeat).LastWriteTime).TotalSeconds
  }

  # Roll-call every cycle even when healthy. A watchdog whose healthy output is
  # silence cannot be told apart from one that never ran - the same class of
  # mistake it exists to catch. The server watchdog learned this on its own
  # first run.
  if ($age -le $StaleSeconds) {
    Write-Log "CYCLE" ("OK - heartbeat {0:N0}s old (limit {1}s), task {2}" -f $age, $StaleSeconds, $task.State)
    return
  }

  $ageText = if ($age -eq [double]::MaxValue) { "never" } else { "{0:N0}s" -f $age }
  Write-Log "WARN" ("STALE - heartbeat $ageText old (limit ${StaleSeconds}s), task state $($task.State)")

  $last = Get-LastRestart
  if ($last) {
    $since = ($now - $last).TotalMinutes
    if ($since -lt $CooldownMinutes) {
      Write-Log "ERROR" ("still stale but last restart was {0:N1} min ago (cooldown {1}) - NOT restarting. This needs a person: check the board is plugged in and COM5 exists." -f $since, $CooldownMinutes)
      return
    }
  }

  if (-not $Arm) {
    Write-Log "DRYRUN" "would restart $TaskName now. Re-run with -Arm to act."
    return
  }

  Write-Log "ACTION" "restarting $TaskName - heartbeat stale"
  try {
    Stop-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue
    Start-Sleep -Seconds 3
    Start-ScheduledTask -TaskName $TaskName -ErrorAction Stop
    Set-LastRestart $now
    Write-Log "ACTION" "restart issued"
  } catch {
    Write-Log "ERROR" "restart FAILED: $($_.Exception.Message)"
  }
}

Write-Log "START" ("bridge watchdog starting - mode={0} stale>{1}s cooldown={2}min" -f $(if ($Arm) { "ARMED" } else { "REPORT-ONLY" }), $StaleSeconds, $CooldownMinutes)

if ($Once) {
  Invoke-Cycle
} else {
  while ($true) {
    Invoke-Cycle
    Start-Sleep -Seconds $IntervalSeconds
  }
}
