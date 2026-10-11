# Run ON THE HOST: deploy a compiled API build (dist/ + prisma/) shipped as a
# tarball, then restart and pass only on a NEW "[Startup] Ready" line.
#
#   ops\deploy_api.ps1 -Tarball C:\Users\transfer\api_build.tgz
#
# The host runs dist/ only (memory.md: "compare dist on the host, never src").
# prisma/ travels too, because a schema change needs its migration folder AND a
# regenerated Prisma client: the API runs `prisma migrate deploy` itself at
# start-up (through MIGRATION_DATABASE_URL), but the client in node_modules is
# only rebuilt by `prisma generate`, and a stale client throws on the new model.
#
# Take a database backup first (schtasks /Run /TN EcoChargeBackup) whenever the
# build carries a migration. The previous dist/ and prisma/ are kept as
# *_prev_<timestamp> for rollback.
#
# Pure ASCII on purpose: a previous host script failed to parse on em-dashes.
param(
  [Parameter(Mandatory = $true)] [string] $Tarball,
  [string] $Root = "D:\EcoCharge\app\server_main",
  [int] $Port = 30010
)
$ErrorActionPreference = "Stop"
$ts = Get-Date -Format "yyyyMMdd_HHmmss"
$stage = "$Root\_deploy_staging"
$log = "D:\EcoCharge\logs\server_main\stdout.log"

if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory $stage | Out-Null
tar -xzf $Tarball -C $stage
if (-not (Test-Path "$stage\dist\index.js")) { throw "staging has no dist\index.js - extract failed" }
if (-not (Test-Path "$stage\prisma\schema.prisma")) { throw "staging has no prisma\schema.prisma" }
Write-Output ("staged; migrations in build: " + ((Get-ChildItem "$stage\prisma\migrations" -Directory | Select-Object -Last 2 | ForEach-Object Name) -join ", "))

Rename-Item "$Root\dist" "dist_prev_$ts"
Rename-Item "$Root\prisma" "prisma_prev_$ts"
Move-Item "$stage\dist" "$Root\dist"
Move-Item "$stage\prisma" "$Root\prisma"
Remove-Item -Recurse -Force $stage
Write-Output "swapped dist and prisma (previous kept as *_prev_$ts)"

# The running API holds Prisma's query-engine DLL open, so `generate` fails
# with EPERM while it runs (found 2026-10-12, the first live run of this
# script). End the task FIRST so its .bat loop cannot relaunch node, then
# generate, then start it again. The API is down for well under a minute.
$before = (Get-Item $log).Length
schtasks /End /TN EcoChargeAPI | Out-Null
$owner = (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
if ($owner) { Stop-Process -Id $owner -Force; Write-Output "stopped pid $owner on port $Port" }
for ($i = 0; $i -lt 15; $i++) { Start-Sleep 1; if (-not (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue)) { break } }

Push-Location $Root
try {
  $ErrorActionPreference = "Continue"
  $gen = cmd /c "npx prisma generate 2>&1" | Out-String
  $ErrorActionPreference = "Stop"
  if ($gen -notmatch "Generated Prisma Client") {
    schtasks /Run /TN EcoChargeAPI | Out-Null
    throw "prisma generate did not report success (API restarted on the OLD client - roll back dist/prisma):`n$gen"
  }
  Write-Output "prisma client regenerated"
} finally { Pop-Location }

schtasks /Run /TN EcoChargeAPI | Out-Null
Write-Output "API task started"

for ($i = 0; $i -lt 120; $i++) {
  Start-Sleep -Seconds 2
  $fs = [System.IO.File]::Open($log, 'Open', 'Read', 'ReadWrite')
  $fs.Seek($before, 'Begin') | Out-Null
  $new = (New-Object System.IO.StreamReader($fs)).ReadToEnd(); $fs.Close()
  $clean = $new -replace "\x1b\[[0-9;]*m", ""
  if ($clean -match "\[Startup\] Ready") {
    Write-Output ("Ready after " + (($i + 1) * 2) + " s")
    ($clean -split "`n" | Select-String "migrat|Startup|applied|Error" | Select-Object -Last 12) | ForEach-Object { $_.Line.Trim() }
    exit 0
  }
}
Write-Output "NO Ready line within 240 s - last output:"
$clean.Substring([Math]::Max(0, $clean.Length - 2500))
exit 1
