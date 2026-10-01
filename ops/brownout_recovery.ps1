# EcoCharge brownout / power-loss recovery. Run this ON THE HOST after any
# unplanned shutdown of desktop-gklhcri.
#
# Why this exists: this project has now lost the host three times (2026-09-03,
# 2026-09-12, 2026-09-13). Each time the recovery was re-derived by hand from
# chat history, and each time something was missed. The three recurring traps:
#
#   1. A task reading "Running" proves nothing. The 2026-09-03 brownout left
#      the AI server's task Running with four python processes alive while port
#      30012 was never bound for six minutes, and restarts.log had ZERO lines
#      because the .bat loop only catches a process that EXITS, not one that
#      hangs. So this script probes PORTS, never task state.
#   2. Every tunnel hostname rotates on restart. Recovery is not done when the
#      services are up - every client still points at dead URLs.
#   3. Docker Desktop must be up before MySQL, and AutoAdminLogon is still
#      unset, so a reboot with nobody signing in can leave the database absent.
#
# This script recovers and REPORTS. It deliberately does not re-point clients:
# the Next.js apps bake NEXT_PUBLIC_* at build time and the host cannot build
# them (it cannot reach Google Fonts), so that half must run on the dev machine.
# It prints the exact next commands.
#
# Pure ASCII on purpose - a previous host script failed to parse on em-dashes.
param([int] $SettleSeconds = 25)

$ErrorActionPreference = "Continue"

# Long-running services only. Backup / LogRotate / Train / TrainResume are
# scheduled jobs, not services, and must NOT be force-started here.
$services = @(
  @{ Task = "EcoChargeAPI";          Port = 30010; Name = "API" },
  @{ Task = "EcoChargeAdminConsole"; Port = 30011; Name = "Admin console" },
  @{ Task = "EcoChargeAIServer";     Port = 30012; Name = "AI server" },
  @{ Task = "EcoChargeKioskWeb";     Port = 30013; Name = "Kiosk web" },
  @{ Task = "EcoChargeWeb";          Port = 30014; Name = "Website" }
)
$tunnels = @("EcoChargeTunnelAPI", "EcoChargeTunnelAdmin", "EcoChargeTunnelAI",
             "EcoChargeTunnelKiosk", "EcoChargeTunnelWeb")

function Test-Port {
  param([int] $Port)
  $c = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
  return [bool] $c
}

Write-Output "=============================================="
Write-Output " EcoCharge brownout recovery"
Write-Output (" started: " + (Get-Date))
Write-Output (" last boot: " + (Get-CimInstance Win32_OperatingSystem).LastBootUpTime)
Write-Output "=============================================="

# ---- 1. Database first. Everything else depends on it. -----------------------
Write-Output ""
Write-Output "[1/5] Database"
$docker = Get-Process "Docker Desktop" -ErrorAction SilentlyContinue
if (-not $docker) {
  Write-Output "  Docker Desktop not running - starting it"
  $dd = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
  if (Test-Path $dd) { Start-Process $dd | Out-Null } else { Write-Output "  WARNING: not found at $dd" }
}
Start-ScheduledTask -TaskName "EcoChargeMySQLUp" -ErrorAction SilentlyContinue

# Poll for health rather than sleeping a fixed guess.
$deadline = (Get-Date).AddMinutes(4)
$dbReady = $false
while ((Get-Date) -lt $deadline) {
  $line = (docker ps --filter "name=ecocharge-mysql" --format "{{.Status}}" 2>$null)
  if ($line -and $line -match "healthy") { $dbReady = $true; break }
  Start-Sleep -Seconds 10
}
if ($dbReady) { Write-Output "  ecocharge-mysql: healthy" }
else { Write-Output "  ecocharge-mysql: NOT HEALTHY after 4 min - fix this before trusting anything below" }

# ---- 1b. No 72 h kill switch -------------------------------------------------
# schtasks /Create gives every task Task Scheduler's default ExecutionTimeLimit
# of PT72H. On 2026-10-01 08:35:23, exactly 72 h after the 09-28 boot, Windows
# terminated all ten of these tasks at once (result 0x41306). The watchdog
# revived the five services; nothing revived the tunnels, and EcoCharge was
# off the internet for ~11.5 h. Enforce "no limit" on every recovery, so a
# re-registered task cannot quietly bring the default back.
foreach ($t in @($services | ForEach-Object { $_.Task }) + $tunnels) {
  $def = Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
  if ($def -and $def.Settings.ExecutionTimeLimit -ne "PT0S") {
    $def.Settings.ExecutionTimeLimit = "PT0S"
    Set-ScheduledTask -InputObject $def | Out-Null
    Write-Output ("  " + $t + ": time limit removed (was a 72 h kill switch) - restart it to apply")
  }
}

# ---- 2. Services -------------------------------------------------------------
Write-Output ""
Write-Output "[2/5] Services"
foreach ($s in $services) {
  if (Test-Port $s.Port) {
    Write-Output ("  " + $s.Name + " already listening on " + $s.Port)
    continue
  }
  Write-Output ("  starting " + $s.Task)
  Stop-ScheduledTask  -TaskName $s.Task -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 3
  Start-ScheduledTask -TaskName $s.Task -ErrorAction SilentlyContinue
}

# ---- 3. Tunnels --------------------------------------------------------------
Write-Output ""
Write-Output "[3/5] Tunnels"
foreach ($t in $tunnels) {
  $info = Get-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
  if ($null -eq $info) { Write-Output ("  " + $t + ": TASK MISSING"); continue }
  if ($info.State -ne "Running") {
    Write-Output ("  starting " + $t)
    Start-ScheduledTask -TaskName $t -ErrorAction SilentlyContinue
  } else {
    Write-Output ("  " + $t + " already running")
  }
}

Write-Output ""
Write-Output ("  settling for " + $SettleSeconds + "s")
Start-Sleep -Seconds $SettleSeconds

# ---- 4. Verify by probing ports, never by reading task state -----------------
Write-Output ""
Write-Output "[4/5] Port roll-call (the only evidence that counts)"
$down = @()
foreach ($s in $services) {
  if (Test-Port $s.Port) {
    Write-Output ("  OK    " + $s.Port + "  " + $s.Name)
  } else {
    Write-Output ("  DOWN  " + $s.Port + "  " + $s.Name)
    $down += $s.Name
  }
}

# ---- 5. The rotated hostnames ------------------------------------------------
Write-Output ""
Write-Output "[5/5] Current tunnel hostnames (THESE HAVE ROTATED - clients are stale)"
$map = @{ "api" = "API"; "admin" = "Admin console"; "ai" = "AI server"; "kiosk" = "Kiosk web"; "web" = "Website" }
$found = @{}
foreach ($k in @("api", "admin", "ai", "kiosk", "web")) {
  $f = "D:\EcoCharge\logs\cloudflared\$k-err.log"
  if (-not (Test-Path $f)) { Write-Output ("  " + $map[$k] + ": no log"); continue }
  $u = (Select-String -Path $f -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" -AllMatches |
        ForEach-Object { $_.Matches } | ForEach-Object { $_.Value }) | Select-Object -Last 1
  $found[$k] = $u
  Write-Output ("  " + $map[$k].PadRight(14) + " " + $u)
}

Write-Output ""
Write-Output "=============================================="
if ($down.Count -eq 0) { Write-Output " All five services are listening." }
else { Write-Output (" STILL DOWN: " + ($down -join ", ")) }
Write-Output ""
Write-Output " NOT DONE YET. Recovery is only half finished - every client still"
Write-Output " points at the previous hostnames. On the DEV MACHINE run:"
Write-Output ""
Write-Output ("   ops/repoint_tunnels.ps1 (on host) with the five URLs above,")
Write-Output ("   then rebuild web_console + kiosk_web locally and ship them,")
Write-Output ("   then confirm telemetry resumed: a POST /telemetry line in")
Write-Output ("   D:\EcoCharge\logs\server_main\stdout.log within a few seconds.")
Write-Output ""
Write-Output " NOT needed any more (as of 2026-09-13): the kiosk PC bridge reaches the"
Write-Output " API over Tailscale (http://desktop-gklhcri:30010), and every server-side"
Write-Output " call on this host uses localhost, so none of those rotate."
Write-Output ""
Write-Output " Full runbook: docs/planning/08-master-checklist.md Phase A banner."
Write-Output "=============================================="
