<#
.SYNOPSIS
  Probes each EcoCharge service's actual HTTP endpoint and restarts the ones
  that stop answering.

.DESCRIPTION
  Written after the 2026-09-03 brownout, which exposed a blind spot nothing
  else would have found: the AI server hung during startup with its Scheduled
  Task reporting `Running`, four live `python` processes, and a restarts.log
  that had not grown by a single line - while port 30012 was never bound and
  the service was dead for six minutes.

  The `.bat` restart loops only catch a process that EXITS. A process that
  hangs without exiting is invisible to them, and "the task says Running" was
  never evidence a service works. Every service here has that same blind spot.

  So this probes the thing that actually matters - does the port answer - and
  acts on the answer rather than on process liveness.

.PARAMETER Arm
  Without this switch the watchdog is REPORT-ONLY: it probes, logs, and names
  the restart it would have performed, but changes nothing. That is the default
  on purpose - an auto-restarter loose on a live host is exactly the kind of
  thing that should be watched doing nothing before it is trusted to act.

  Run armed only once the log shows it making correct calls.

.PARAMETER FailureThreshold
  Consecutive failed probes before acting. A single failed probe is a blip
  (a GC pause, a slow query); three in a row is a service that is down.

.PARAMETER CooldownMinutes
  Minimum gap between restarts of the same service. Prevents a service that is
  crash-looping for a real reason - a bad config, a dead database - from being
  restarted every cycle forever, which turns one broken service into a machine
  under constant load and buries the actual cause.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File ops\health_watchdog.ps1
  powershell -ExecutionPolicy Bypass -File ops\health_watchdog.ps1 -Arm
#>
[CmdletBinding()]
param(
  [switch] $Arm,
  [int]    $FailureThreshold = 3,
  [int]    $CooldownMinutes  = 10,
  [int]    $IntervalSeconds  = 60,
  [int]    $ProbeTimeoutSec  = 10,
  [switch] $Once
)

$ErrorActionPreference = "Continue"

$LogDir  = "D:\EcoCharge\logs"
$LogFile = Join-Path $LogDir "watchdog.log"
$StateFile = Join-Path $LogDir "watchdog-state.json"

if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force $LogDir | Out-Null }

# Each service: the task that runs it, and the URL that proves it is alive.
# `Healthy` lists acceptable status codes - the admin console 307s to /login,
# which is a correct, healthy response, not a failure.
$Services = @(
  @{ Name = "API";     Task = "EcoChargeAPI";           Url = "http://127.0.0.1:30010/health"; Healthy = @(200) },
  @{ Name = "Admin";   Task = "EcoChargeAdminConsole";  Url = "http://127.0.0.1:30011/";       Healthy = @(200, 307, 302) },
  @{ Name = "AI";      Task = "EcoChargeAIServer";      Url = "http://127.0.0.1:30012/health"; Healthy = @(200) },
  @{ Name = "Kiosk";   Task = "EcoChargeKioskWeb";      Url = "http://127.0.0.1:30013/";       Healthy = @(200) },
  @{ Name = "Website"; Task = "EcoChargeWeb";           Url = "http://127.0.0.1:30014/";       Healthy = @(200) }
)

function Write-Log([string] $Level, [string] $Message) {
  $line = "{0} [{1}] {2}" -f (Get-Date -Format "yyyy-MM-dd HH:mm:ss"), $Level, $Message
  Write-Output $line
  Add-Content -Path $LogFile -Value $line -Encoding UTF8
}

function Read-State {
  if (-not (Test-Path $StateFile)) { return @{} }
  try {
    $raw = Get-Content $StateFile -Raw
    if ([string]::IsNullOrWhiteSpace($raw)) { return @{} }
    $obj = $raw | ConvertFrom-Json
    $h = @{}
    foreach ($p in $obj.PSObject.Properties) { $h[$p.Name] = $p.Value }
    return $h
  } catch { return @{} }
}

function Write-State($state) {
  try {
    ($state | ConvertTo-Json -Depth 4) | Set-Content -Path $StateFile -Encoding UTF8
  } catch {
    Write-Log "WARN" "could not persist state: $($_.Exception.Message)"
  }
}

function Test-Service($svc) {
  # A timeout, a refused connection and a 500 are all "not working" - the
  # distinction matters for the log message, not for the verdict.
  try {
    $r = Invoke-WebRequest -Uri $svc.Url -UseBasicParsing -TimeoutSec $ProbeTimeoutSec
    if ($svc.Healthy -contains [int]$r.StatusCode) {
      return @{ Ok = $true;  Detail = "HTTP $($r.StatusCode)" }
    }
    return @{ Ok = $false; Detail = "HTTP $($r.StatusCode) (not in healthy set)" }
  } catch {
    $code = $null
    if ($_.Exception.Response) { $code = [int]$_.Exception.Response.StatusCode }
    if ($code -and ($svc.Healthy -contains $code)) {
      # Invoke-WebRequest throws on 3xx/4xx; a 307 to /login is still healthy.
      return @{ Ok = $true; Detail = "HTTP $code" }
    }
    $msg = $_.Exception.Message
    if ($msg.Length -gt 90) { $msg = $msg.Substring(0, 90) }
    return @{ Ok = $false; Detail = $msg }
  }
}

function Invoke-Cycle {
  $state = Read-State
  $now = Get-Date

  # Every cycle ends with an explicit roll-call, even when everything is fine.
  # A watchdog whose healthy output is silence cannot be distinguished from a
  # watchdog that never ran - which is the same class of mistake this script
  # exists to fix (a task reporting Running while its port was never bound).
  $summary = @()

  foreach ($svc in $Services) {
    $key = $svc.Name
    if (-not $state.ContainsKey($key)) {
      $state[$key] = @{ Failures = 0; LastRestart = $null }
    }

    # ConvertFrom-Json hands back PSCustomObject, not hashtable - normalise.
    $failures = [int]($state[$key].Failures)
    $lastRestart = $state[$key].LastRestart

    $result = Test-Service $svc

    if ($result.Ok) {
      if ($failures -gt 0) {
        Write-Log "INFO" "$key recovered ($($result.Detail)) after $failures failed probe(s)"
      }
      $summary += "$key=OK"
      $state[$key] = @{ Failures = 0; LastRestart = $lastRestart }
      continue
    }

    $summary += "$key=DOWN"
    $failures++
    $state[$key] = @{ Failures = $failures; LastRestart = $lastRestart }
    Write-Log "WARN" "$key probe failed ($failures/$FailureThreshold): $($result.Detail)"

    if ($failures -lt $FailureThreshold) { continue }

    # Cooldown: refuse to restart the same service repeatedly. A service that
    # keeps dying needs a human reading the log, not another restart.
    if ($lastRestart) {
      $since = ($now - [datetime]$lastRestart).TotalMinutes
      if ($since -lt $CooldownMinutes) {
        Write-Log "ERROR" ("$key still down but last restart was {0:N1} min ago (cooldown {1}) - NOT restarting. This needs a person." -f $since, $CooldownMinutes)
        continue
      }
    }

    if (-not $Arm) {
      Write-Log "DRYRUN" "$key would be restarted now (task $($svc.Task)). Re-run with -Arm to act."
      # Reset so report-only mode doesn't spam an identical line every cycle.
      $state[$key] = @{ Failures = 0; LastRestart = $lastRestart }
      continue
    }

    Write-Log "ACTION" "$key down $failures consecutive probes - restarting task $($svc.Task)"
    try {
      Stop-ScheduledTask -TaskName $svc.Task -ErrorAction SilentlyContinue
      Start-Sleep -Seconds 3
      Start-ScheduledTask -TaskName $svc.Task -ErrorAction Stop
      $state[$key] = @{ Failures = 0; LastRestart = $now.ToString("o") }
      Write-Log "ACTION" "$key restart issued"
    } catch {
      Write-Log "ERROR" "$key restart FAILED: $($_.Exception.Message)"
    }
  }

  $okCount = ($summary | Where-Object { $_ -like "*=OK" }).Count
  Write-Log "CYCLE" ("{0}/{1} healthy - {2}" -f $okCount, $Services.Count, ($summary -join " "))

  Write-State $state
}

Write-Log "START" ("watchdog cycle starting - mode={0} threshold={1} cooldown={2}min" -f $(if ($Arm) { "ARMED" } else { "REPORT-ONLY" }), $FailureThreshold, $CooldownMinutes)

if ($Once) {
  Invoke-Cycle
} else {
  while ($true) {
    Invoke-Cycle
    Start-Sleep -Seconds $IntervalSeconds
  }
}
