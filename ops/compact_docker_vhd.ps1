# Run ON THE LAPTOP (not the server). Gives back to Windows the space that
# Docker has already freed inside its own disk file.
#
#   powershell -ExecutionPolicy Bypass -File D:\Projects-Shem\Thesis\2026\EcoCharge\ops\compact_docker_vhd.ps1
#
# Why it exists (2026-10-14): after `docker image prune -a` and a build-cache
# prune the laptop's docker_data.vhdx still measured 28 GB, because a Docker
# disk file only grows by itself. Compacting it needs administrator rights, so
# this script asks for them (a normal Windows prompt: click Yes).
#
# What it does: quits Docker Desktop, shuts WSL down, compacts the disk file
# with diskpart, and prints the size before and after. It does NOT delete any
# image, container or volume: the databases in your volumes are untouched. Docker
# Desktop is not restarted; open it when you next need it.
# Pure ASCII on purpose.
$ErrorActionPreference = "Stop"
$vhd = Join-Path $env:LOCALAPPDATA "Docker\wsl\disk\docker_data.vhdx"
$isAdmin = ([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)

if (-not $isAdmin) {
  Write-Output "Asking for administrator rights (click Yes on the Windows prompt)..."
  # The elevated copy is the same user, so $env:LOCALAPPDATA is the same folder.
  Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
  return
}

if ($env:COMPUTERNAME -eq "DESKTOP-GKLHCRI") { throw "This is the server. Nothing was changed." }
if (-not (Test-Path $vhd)) { throw "Docker disk not found at $vhd. Nothing was changed." }

$before = (Get-Item $vhd).Length / 1GB
Write-Output ("Docker disk before: {0:N2} GB" -f $before)

Write-Output "Quitting Docker Desktop and shutting WSL down..."
Get-Process | Where-Object { $_.Name -eq "Docker Desktop" -or $_.Name -in "com.docker.backend", "com.docker.build" } |
  ForEach-Object { Stop-Process -Id $_.Id -Force -ErrorAction SilentlyContinue }
Start-Sleep 5
wsl --shutdown
Start-Sleep 8

$script = Join-Path $env:TEMP "compact_docker.diskpart"
@(
  "select vdisk file=`"$vhd`"",
  "attach vdisk readonly",
  "compact vdisk",
  "detach vdisk",
  "exit"
) | Set-Content -Path $script -Encoding ascii
Write-Output "Compacting (can take a few minutes)..."
diskpart /s $script | Select-String -Pattern "100 percent|successfully|Error|error" | ForEach-Object { "  " + $_.Line.Trim() }
Remove-Item $script -Force -ErrorAction SilentlyContinue

$after = (Get-Item $vhd).Length / 1GB
Write-Output ("Docker disk after:  {0:N2} GB  (freed {1:N2} GB)" -f $after, ($before - $after))
Write-Output ("C: free now: {0:N1} GB" -f ((Get-PSDrive C).Free / 1GB))
Read-Host "Done. Press Enter to close"
