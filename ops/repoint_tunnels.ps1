# Re-points every host env file at the current quick-tunnel hostnames.
#
# Run this ON THE HOST (desktop-gklhcri) after any tunnel rotation.
#
# Two rules this script exists to enforce, both learned the hard way:
#   1. Writes are BOM-free. Set-Content -Encoding utf8 on PowerShell 5.1 emits
#      a BOM that corrupts line 1 of a .env, which once silently broke a key.
#   2. Replacement is scoped to the named key. A whole-file rewrite would
#      clobber the secrets sitting next to these URLs.
#
# Pure ASCII on purpose: a previous host script failed to parse because it
# carried em-dashes.
param(
  [Parameter(Mandatory = $true)] [string] $ApiUrl,
  [Parameter(Mandatory = $true)] [string] $AdminUrl,
  [Parameter(Mandatory = $true)] [string] $AiUrl,
  [Parameter(Mandatory = $true)] [string] $KioskUrl,
  [Parameter(Mandatory = $true)] [string] $WebUrl
)

$ErrorActionPreference = "Stop"

function Set-EnvLine {
  param([string] $Path, [string] $Key, [string] $Value)

  if (-not (Test-Path $Path)) { throw ("no such file: " + $Path) }
  $lines = [System.IO.File]::ReadAllLines($Path)
  $found = $false
  for ($i = 0; $i -lt $lines.Length; $i++) {
    if ($lines[$i] -match ("^" + [regex]::Escape($Key) + "=")) {
      $lines[$i] = $Key + "=" + $Value
      $found = $true
    }
  }
  # A missing key is appended, not silently skipped, so the file always ends
  # up holding the value asked for.
  if (-not $found) { $lines = @($lines) + ($Key + "=" + $Value) }

  $enc = New-Object System.Text.UTF8Encoding($false)
  [System.IO.File]::WriteAllLines($Path, $lines, $enc)
  Write-Output ("  set " + $Key)
}

$server  = "D:\EcoCharge\app\server_main\.env"
$console = "D:\EcoCharge\app\web_console\.env.local"
$kiosk   = "D:\EcoCharge\app\kiosk_web\.env.local"

Write-Output ("server_main\.env")
# Server-side, same host: localhost, never the tunnel. Hairpinning out through
# Cloudflare and back measured 11.9s for the API and a hard failure for the AI
# server on 2026-09-13. localhost also never rotates.
Set-EnvLine $server "AI_SERVER_URL" "http://localhost:30012"
# desktop-gklhcri:30013 is the kiosk DISPLAY's own origin. The kiosk PC loads
# the UI over Tailscale, not through a tunnel, so that a rotating hostname
# cannot keep losing the camera permission - which means its origin is fixed
# and must be listed here every time. It was missing until 2026-09-18, when the
# auth screen started asking the API for a pairing code instead of inventing
# one in the browser: the first cross-origin call it had ever made was blocked.
Set-EnvLine $server "ALLOWED_ORIGINS" ("http://localhost:3000,http://localhost:3001,http://desktop-gklhcri:30011,http://desktop-gklhcri:30013," + $AdminUrl + "," + $KioskUrl + "," + $WebUrl)
Set-EnvLine $server "APP_DOWNLOAD_URL" ($WebUrl + "/download")
# Where the kiosk's pairing QR points: <website>/pair?token=...&kiosk=... The
# API falls back to APP_DOWNLOAD_URL minus its /download if this is unset, so a
# host that missed this line still produces a working link - but only by
# accident, which is exactly how a URL survives two rotations unnoticed.
Set-EnvLine $server "WEBSITE_URL" $WebUrl
# Published via /api/app-config so the kiosk PC's autorun can look up where to
# point its browser, rather than carrying a hostname that dies at the next
# rotation. Added 2026-09-17 with ops/kiosk_autorun.ps1.
Set-EnvLine $server "KIOSK_URL" $KioskUrl

Write-Output ("web_console\.env.local")
Set-EnvLine $console "NEXT_PUBLIC_API_URL" $ApiUrl

Write-Output ("kiosk_web\.env.local")
Set-EnvLine $kiosk "NEXT_PUBLIC_API_URL" $ApiUrl
Set-EnvLine $kiosk "AI_URL" "http://localhost:30012"
Set-EnvLine $kiosk "API_INTERNAL_URL" "http://localhost:30010"

# Verify no BOM landed. EF BB BF on line 1 is the failure mode being guarded.
Write-Output ""
Write-Output "BOM check (first 3 bytes; 239 187 191 would be a BOM):"
foreach ($f in @($server, $console, $kiosk)) {
  $b = [System.IO.File]::ReadAllBytes($f)
  Write-Output ("  " + $b[0] + " " + $b[1] + " " + $b[2] + "  " + $f)
}

Write-Output ""
Write-Output "Remaining trycloudflare references (should all be the NEW hosts):"
foreach ($f in @($server, $console, $kiosk)) {
  Select-String -Path $f -Pattern "trycloudflare" | ForEach-Object { Write-Output ("  " + $_.Line) }
}
