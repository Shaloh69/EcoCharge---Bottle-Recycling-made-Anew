# Switch the API from MySQL root to the least-privilege accounts.
#
# Rolls back on its own if the API does not come back healthy: it keeps the
# current .env, and restores + restarts if the port never binds, migrations do
# not finish, or telemetry stops being stored.
#
# Pure ASCII. Prints no secrets.
$ErrorActionPreference = "Stop"
$envFile = "D:\EcoCharge\app\server_main\.env"
$pending = "D:\EcoCharge\app\server_main\.env.dbusers.pending"
$log     = "D:\EcoCharge\logs\server_main\stdout.log"
$errLog  = "D:\EcoCharge\logs\server_main\stderr.log"
$enc     = New-Object System.Text.UTF8Encoding($false)

if (-not (Test-Path $pending)) { throw "no staged credentials - run create_db_users.ps1 first" }

# Validate the staged file BEFORE touching anything. The first attempt wrote
# both URLs onto one line (a PowerShell comma-precedence bug), which was only
# discovered after the API had crash-looped on the malformed value. Cheap to
# check here; expensive to discover there.
$stagedLines = [System.IO.File]::ReadAllLines($pending) | Where-Object { $_.Trim() -ne "" }
$needed = @("DATABASE_URL", "MIGRATION_DATABASE_URL")
if ($stagedLines.Count -ne $needed.Count) {
  throw "staged file has $($stagedLines.Count) line(s), expected $($needed.Count) - refusing"
}
foreach ($l in $stagedLines) {
  if ($l -match '\s') { throw "a staged line contains whitespace (two values on one line?) - refusing" }
  if ($l -notmatch '^[A-Z_]+=mysql://[^:@/\s]+:[^@/\s]+@127\.0\.0\.1:13306/ecocharge$') {
    throw "a staged line is not a single well-formed connection string - refusing"
  }
}
foreach ($k in $needed) {
  if (-not ($stagedLines | Where-Object { $_.StartsWith($k + "=") })) { throw "staged file is missing $k - refusing" }
}
Write-Output ("[0/4] staged file validated: " + $needed.Count + " well-formed connection strings")

function Restart-Api {
  Stop-ScheduledTask -TaskName EcoChargeAPI -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 4
  Start-ScheduledTask -TaskName EcoChargeAPI
}

# Is the API healthy? Polls rather than sleeping a guessed amount - the first
# attempt at this earlier today read the port too early and reported a healthy
# API as down.
function Test-Healthy([datetime]$since) {
  $deadline = (Get-Date).AddSeconds(150)
  $bound = $false; $ready = $false; $stored = $false
  while ((Get-Date) -lt $deadline) {
    if (-not $bound) { $bound = [bool](Get-NetTCPConnection -LocalPort 30010 -State Listen -ErrorAction SilentlyContinue) }
    $tail = Get-Content $log -Tail 400
    foreach ($l in $tail) {
      $clean = $l -replace '\x1b\[[0-9;]*m', ''
      if ($clean -match '^(\S+Z)') {
        $t = [datetime]::Parse($matches[1]).ToLocalTime()
        if ($t -lt $since) { continue }
        # Exact startup line - `-match` is case-insensitive, so a bare "Ready"
        # could be satisfied by some unrelated message.
        if ($clean -cmatch '\[Startup\] Ready') { $ready = $true }
        if ($clean -match 'POST\s+/telemetry' -and $clean -match '200') { $stored = $true }
      }
    }
    if ($bound -and $ready -and $stored) { break }
    Start-Sleep -Seconds 5
  }
  return @{ bound = $bound; ready = $ready; stored = $stored }
}

$stamp  = Get-Date -Format "yyyyMMdd_HHmmss"
$backup = $envFile + ".bak_rootuser_" + $stamp
Copy-Item $envFile $backup
Write-Output ("[1/4] kept the current .env as " + (Split-Path $backup -Leaf))

# Swap in the staged lines; append MIGRATION_DATABASE_URL if absent.
$staged = @{}
foreach ($l in [System.IO.File]::ReadAllLines($pending)) {
  $k = $l.Split("=")[0]; $staged[$k] = $l
}
$lines = [System.Collections.ArrayList]@([System.IO.File]::ReadAllLines($envFile))
$seen = @{}
for ($i = 0; $i -lt $lines.Count; $i++) {
  $k = ([string]$lines[$i]).Split("=")[0]
  if ($staged.ContainsKey($k)) { $lines[$i] = $staged[$k]; $seen[$k] = $true }
}
foreach ($k in $staged.Keys) { if (-not $seen[$k]) { [void]$lines.Add($staged[$k]) } }
[System.IO.File]::WriteAllLines($envFile, [string[]]$lines, $enc)
$b = [System.IO.File]::ReadAllBytes($envFile)
Write-Output ("[2/4] .env updated (first bytes " + $b[0] + " " + $b[1] + " " + $b[2] + "; 239 187 191 would be a BOM)")
foreach ($l in [System.IO.File]::ReadAllLines($envFile)) {
  if ($l -match '^(DATABASE_URL|MIGRATION_DATABASE_URL)=mysql://([^:]+):') {
    Write-Output ("      " + $matches[1] + " -> user " + $matches[2])
  }
}

$written = @()
foreach ($l in [System.IO.File]::ReadAllLines($envFile)) {
  if ($l -match '^(DATABASE_URL|MIGRATION_DATABASE_URL)=') { $written += $matches[1] }
}
foreach ($k in $needed) {
  if ($written -notcontains $k) {
    Copy-Item $backup $envFile -Force
    throw "$k did not land in .env - restored the original, API untouched"
  }
}

Write-Output "[3/4] restarting the API"
$since = Get-Date
Restart-Api
$h = Test-Healthy $since
Write-Output ("      port bound: " + $h.bound + "   migrations + Ready: " + $h.ready + "   telemetry stored: " + $h.stored)

if (-not ($h.bound -and $h.ready -and $h.stored)) {
  Write-Output ""
  Write-Output "UNHEALTHY - ROLLING BACK to the previous .env"
  Copy-Item $backup $envFile -Force
  $since2 = Get-Date
  Restart-Api
  $h2 = Test-Healthy $since2
  Write-Output ("      after rollback: port " + $h2.bound + "  ready " + $h2.ready + "  telemetry " + $h2.stored)
  Write-Output "--- recent stderr ---"
  Get-Content $errLog -Tail 15 | ForEach-Object { Write-Output ("  " + ($_ -replace '\x1b\[[0-9;]*m', '')) }
  exit 1
}

Write-Output "[4/4] who is the API connected as, according to MySQL itself?"
$q = "SELECT CONCAT(user, ' x', COUNT(*)) FROM information_schema.processlist WHERE db='ecocharge' GROUP BY user;"
$r = $q | docker exec -i ecocharge-mysql sh -c 'tr -d \\r | MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysql -u root -N 2>&1'
$r | Where-Object { $_ -notmatch "Using a password" } | ForEach-Object { Write-Output ("      " + $_) }

Remove-Item $pending -Force
Write-Output ""
Write-Output "SWITCHED. Staged credentials file removed. Rollback copy kept alongside .env."
