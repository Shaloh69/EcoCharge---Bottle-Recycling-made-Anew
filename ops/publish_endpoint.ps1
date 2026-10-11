# Publishes the CURRENT API address to the public gist the phone app reads at
# start-up (client/flutter_app/lib/services/api_endpoint.dart), so a tunnel
# rotation means running this, not releasing a new APK.
#
# Run ON THE HOST after any tunnel rotation (it is also step 3b of the
# brownout runbook, right after repoint_tunnels.ps1). It reads the API tunnel's
# hostname from the cloudflared log, proves it answers /health from the host,
# and only then writes it. A dead address is never published.
#
#   ops\publish_endpoint.ps1 -DryRun     # show what it WOULD send
#   ops\publish_endpoint.ps1
#
# The gist is https://gist.github.com/Shaloh69/933e972ca36b8ddb6ab475a6448e2a79
# (created 2026-10-12). Until a token is placed on the host, update it from the
# dev machine instead, with the GitHub CLI signed in as Shaloh69:
#   gh gist edit 933e972ca36b8ddb6ab475a6448e2a79 -f endpoint.json <local file>
#
# The GitHub token (a classic token with only the "gist" scope, or a
# fine-grained one with Gists read+write) is read from -TokenFile, a file only
# SYSTEM and the owner can read. It is never printed, never put on a command
# line, and never written to a log.
#
# Pure ASCII on purpose: a previous host script failed to parse on em-dashes.
param(
  [string] $GistId = "933e972ca36b8ddb6ab475a6448e2a79",
  [string] $FileName = "endpoint.json",
  [string] $TokenFile = "C:\EcoCharge\secrets\gist_token.txt",
  [string] $LogFile = "D:\EcoCharge\logs\cloudflared\api-err.log",
  [switch] $DryRun
)
$ErrorActionPreference = "Stop"

# 1. The current hostname: the LAST one the API tunnel printed.
$m = Select-String -Path $LogFile -Pattern "https://[a-z0-9-]+\.trycloudflare\.com" -AllMatches |
  Select-Object -Last 1
if (-not $m) { throw "no trycloudflare hostname found in $LogFile" }
$api = $m.Matches[$m.Matches.Count - 1].Value.ToLower()

# 2. It must answer from here. Publishing a dead address would send every
#    phone to nothing.
try {
  $h = Invoke-WebRequest -UseBasicParsing -TimeoutSec 15 -Uri "$api/health"
  if ($h.StatusCode -ne 200) { throw "status $($h.StatusCode)" }
} catch {
  throw "refusing to publish: $api/health did not answer 200 ($($_.Exception.Message))"
}

$body = @{ files = @{ $FileName = @{ content = (@{ api = $api; updated = (Get-Date).ToUniversalTime().ToString("s") + "Z" } | ConvertTo-Json -Compress) } } } | ConvertTo-Json -Depth 5
Write-Output ("api address: " + $api + " (answers /health)")

if ($DryRun) {
  Write-Output "dry run - would PATCH https://api.github.com/gists/$GistId with:"
  Write-Output $body
  exit 0
}

# 3. Write it. UTF-8 without a BOM so the app's JSON parser is never fed one.
if (-not (Test-Path $TokenFile)) { throw "token file not found: $TokenFile" }
$token = (Get-Content -Raw $TokenFile).Trim()
$headers = @{
  Authorization          = "Bearer $token"
  Accept                 = "application/vnd.github+json"
  "X-GitHub-Api-Version" = "2022-11-28"
  "User-Agent"           = "ecocharge-publish-endpoint"
}
$bytes = [System.Text.UTF8Encoding]::new($false).GetBytes($body)
$r = Invoke-RestMethod -Method Patch -Uri "https://api.github.com/gists/$GistId" -Headers $headers -Body $bytes -ContentType "application/json; charset=utf-8"
$token = $null

# 4. Read it back through the public raw URL, the way the phone will.
$raw = ($r.files.$FileName.raw_url)
Start-Sleep -Seconds 2
$back = (Invoke-RestMethod -UseBasicParsing -Uri ($raw + "?t=" + [DateTimeOffset]::UtcNow.ToUnixTimeSeconds())).api
if ($back -ne $api) { throw "read-back mismatch: gist says '$back', expected '$api'" }
Write-Output ("published and read back: " + $back)
Write-Output ("raw url the app should use: " + $raw.Substring(0, $raw.LastIndexOf("/raw/") + 5) + $FileName)
