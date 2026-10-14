# Run ON THE HOST, elevated, at logon (Scheduled Task EcoChargeDockerGuard).
# Makes sure Docker's engine and ecocharge-mysql are up, and repairs them if not.
#
# Why this exists (2026-10-14): after a reboot Docker Desktop autostarted with a
# LIMITED token and its engine hung forever on
#   Wsl/Service/CreateInstance/MountDisk/HCS/E_ACCESSDENIED
# so MySQL never started and the API sat retrying a missing database for ~12 h
# while every service and tunnel read as healthy. The same disk mounts fine for
# an administrator, and launching Docker Desktop ELEVATED brought the engine up
# in 5 s. This task is that fix, applied by itself.
#
# It does nothing when Docker is already healthy. Otherwise it waits for Docker's
# own autostart a while first (so a normal boot is never disturbed), then stops
# ONLY the Docker Desktop UI/backend (never com.docker.service: that is on-demand
# and killing it silently repeats a failed attempt), shuts WSL down, starts the
# service, launches Docker Desktop elevated, waits for the engine, and runs
# `docker compose up -d` for MySQL.
#
# Log: D:\EcoCharge\logs\docker_guard.log. Pure ASCII on purpose.
$ErrorActionPreference = "Continue"
$log = "D:\EcoCharge\logs\docker_guard.log"
$exe = "C:\Program Files\Docker\Docker\Docker Desktop.exe"
$compose = "D:\EcoCharge\mysql"
function Log($m) {
  $line = "{0:yyyy-MM-dd HH:mm:ss} {1}" -f (Get-Date), $m
  Add-Content -Path $log -Value $line
  Write-Output $line
}
function EngineUp {
  $v = docker version --format "{{.Server.Version}}" 2>$null
  return ($LASTEXITCODE -eq 0 -and [bool]$v)
}
function MysqlHealthy {
  return ((docker inspect -f "{{.State.Health.Status}}" ecocharge-mysql 2>$null) -eq "healthy")
}

Log "guard started"

# 1. Give Docker's own autostart time. A healthy boot reaches the engine well inside this.
for ($i = 0; $i -lt 24; $i++) {          # up to 4 min
  if (EngineUp) { break }
  Start-Sleep 10
}

if (-not (EngineUp)) {
  Log "engine not answering after 4 min - repairing (elevated relaunch)"
  Get-Process | Where-Object { $_.Name -eq "Docker Desktop" -or $_.Name -in "com.docker.backend", "com.docker.build" } |
    ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
  Start-Sleep 4
  wsl --shutdown 2>&1 | Out-Null
  Start-Sleep 4
  Start-Service com.docker.service -ErrorAction SilentlyContinue
  # This script is elevated, so a child it starts is elevated too.
  Start-Process -FilePath $exe
  $up = $false
  for ($i = 0; $i -lt 60; $i++) {        # up to 5 min
    Start-Sleep 5
    if (EngineUp) { $up = $true; break }
  }
  if (-not $up) { Log "FAILED: engine still down after the elevated relaunch - needs a person"; exit 1 }
  Log "engine up after the elevated relaunch"
} else {
  Log "engine already up - no repair needed"
}

# 2. MySQL: compose up is idempotent (restart: unless-stopped usually did it already).
if (-not (MysqlHealthy)) {
  Log "ecocharge-mysql not healthy - docker compose up -d"
  Push-Location $compose
  docker compose up -d 2>&1 | ForEach-Object { Log "  compose: $_" }
  Pop-Location
  for ($i = 0; $i -lt 30; $i++) { if (MysqlHealthy) { break }; Start-Sleep 5 }
}
if (MysqlHealthy) { Log "ecocharge-mysql healthy" } else { Log "FAILED: ecocharge-mysql not healthy - needs a person"; exit 1 }
Log "guard done"
