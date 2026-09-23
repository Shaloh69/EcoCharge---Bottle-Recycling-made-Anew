# Run ON THE HOST: extract a .next tarball to a staging folder, swap it in
# (previous kept as .next_prev_<ts>), then stop the port's node process so the
# service's .bat loop restarts it on the new build. Staging first is the rule
# from the 2026-09-13 half-finished deploy.
# e.g. -App kiosk_web -Port 30013 -Tarball C:\Users\transfer\kiosk_next.tgz
param(
  [Parameter(Mandatory = $true)] [string] $App,
  [Parameter(Mandatory = $true)] [int] $Port,
  [Parameter(Mandatory = $true)] [string] $Tarball
)
$ErrorActionPreference = "Stop"
$root = "D:\EcoCharge\app\$App"
$stage = "$root\.next_staging"
$ts = Get-Date -Format "yyyyMMdd_HHmmss"

if (Test-Path $stage) { Remove-Item -Recurse -Force $stage }
New-Item -ItemType Directory $stage | Out-Null
tar -xzf $Tarball -C $stage
if (-not (Test-Path "$stage\.next\BUILD_ID")) { throw "staging has no BUILD_ID - extract failed" }
Write-Output ("staged BUILD_ID " + (Get-Content "$stage\.next\BUILD_ID"))

Rename-Item "$root\.next" ".next_prev_$ts"
Move-Item "$stage\.next" "$root\.next"
Remove-Item -Recurse -Force $stage
Write-Output ("live BUILD_ID " + (Get-Content "$root\.next\BUILD_ID") + " (previous kept as .next_prev_$ts)")

$owner = (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue | Select-Object -First 1).OwningProcess
if ($owner) {
  Stop-Process -Id $owner -Force
  Write-Output ("stopped pid $owner on port $Port; the .bat loop restarts it")
}

for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) {
    Write-Output ("port $Port listening again after " + (($i + 1) * 2) + " s")
    exit 0
  }
}
throw "port $Port did not come back within 120 s"
