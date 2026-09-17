# Create the least-privilege MySQL accounts for EcoCharge and PROVE them.
#
# Does NOT touch the API's .env. It stages the new connection strings in
# .env.dbusers.pending for the next step, so a failure here changes nothing the
# running system depends on.
#
# Secrets: new passwords come from a cryptographic RNG and are never printed.
# Root's password never leaves the container - it is read there from
# MYSQL_ROOT_PASSWORD, exactly as backup_mysql.ps1 does.
#
# Pure ASCII on purpose.
$ErrorActionPreference = "Stop"
$C = "ecocharge-mysql"
$pending = "D:\EcoCharge\app\server_main\.env.dbusers.pending"

function New-Secret([int]$n = 32) {
  $chars = [char[]]"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
  $bytes = New-Object byte[] $n
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
  return -join ($bytes | ForEach-Object { $chars[$_ % $chars.Length] })
}

# Two Windows PowerShell 5.1 traps shape these helpers:
#  * It does not escape embedded double quotes when passing an argument to a
#    native program, so `-e "SELECT ..."` would be split at its first space.
#    Hence: no double quotes anywhere in the sh -c string, and SQL goes over
#    stdin rather than on the command line.
#  * Piping to a native program appends CRLF, so `read` would capture the
#    password WITH a trailing carriage return and every login would fail with a
#    false "access denied". Hence: `tr -d \\r` on the whole stream first.
# Passwords here are alphanumeric, so they need no quoting inside sh.

# Run SQL as root, root password resolved INSIDE the container.
function Invoke-AsRoot([string]$sql) {
  $out = $sql | docker exec -i $C sh -c 'tr -d \\r | MYSQL_PWD=$MYSQL_ROOT_PASSWORD mysql -u root -N 2>&1'
  return ($out | Where-Object { $_ -notmatch "Using a password" })
}

# Run SQL as a given account. First stdin line is the password, the rest is
# SQL - so the password never appears in a process argument list.
function Invoke-As([string]$user, [string]$pw, [string]$sql) {
  $cmd = 'tr -d \\r | { read -r P; MYSQL_PWD=$P exec mysql -u ' + $user + ' -N 2>&1; }'
  # Exactly one terminating semicolon: none and the last statement may not run,
  # two and mysql reports "No query specified", which would read as a failure.
  $s = $sql.TrimEnd()
  if (-not $s.EndsWith(";")) { $s += ";" }
  $out = ($pw + "`n" + $s) | docker exec -i $C sh -c $cmd
  return (($out | Where-Object { $_ -notmatch "Using a password" }) -join " ")
}

$fail = 0
function Expect-Ok([string]$label, [string]$result) {
  if ($result -match "ERROR") { Write-Output ("  FAIL  " + $label + "  -> " + $result); $script:fail++ }
  else { Write-Output ("  ok    " + $label) }
}
function Expect-Denied([string]$label, [string]$result) {
  if ($result -match "denied|ERROR 1142|ERROR 1044|ERROR 1045|ERROR 1227|ERROR 1410") { Write-Output ("  ok    refused: " + $label) }
  else { Write-Output ("  FAIL  NOT refused: " + $label + "  -> " + $result); $script:fail++ }
}

$appPw = New-Secret
$migPw = New-Secret

Write-Output "[1/3] creating accounts"
# '%' rather than the Docker gateway address: MySQL is published only on the
# host's loopback, so the network boundary is already the host, and pinning a
# 172.x address would break the API the day Docker recreates its network - a
# trap for the next brownout recovery. The restriction that matters here is
# PRIVILEGES, which is what these grants limit.
$sql = @"
CREATE USER IF NOT EXISTS 'ecocharge_app'@'%' IDENTIFIED BY '$appPw';
ALTER USER 'ecocharge_app'@'%' IDENTIFIED BY '$appPw';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'ecocharge_app'@'%';
GRANT SELECT, INSERT, UPDATE, DELETE ON ``ecocharge``.* TO 'ecocharge_app'@'%';

CREATE USER IF NOT EXISTS 'ecocharge_migrate'@'%' IDENTIFIED BY '$migPw';
ALTER USER 'ecocharge_migrate'@'%' IDENTIFIED BY '$migPw';
REVOKE ALL PRIVILEGES, GRANT OPTION FROM 'ecocharge_migrate'@'%';
GRANT ALL PRIVILEGES ON ``ecocharge``.* TO 'ecocharge_migrate'@'%';

FLUSH PRIVILEGES;
SELECT CONCAT('created ', user, '@', host) FROM mysql.user WHERE user IN ('ecocharge_app','ecocharge_migrate');
"@
$r = Invoke-AsRoot $sql
$r | ForEach-Object { Write-Output ("  " + $_) }
if (($r -join " ") -match "ERROR") { throw "account creation failed - nothing else was changed" }

Write-Output "[2/3] ecocharge_app - may read and write rows, nothing more"
Expect-Ok     "read a real table"              (Invoke-As ecocharge_app $appPw "SELECT COUNT(*) FROM ecocharge.kiosks")
Expect-Denied "create a table"                 (Invoke-As ecocharge_app $appPw "CREATE TABLE ecocharge.zz_probe_app (id INT)")
Expect-Denied "read the grant tables"          (Invoke-As ecocharge_app $appPw "SELECT user FROM mysql.user LIMIT 1")
Expect-Denied "open the test database"         (Invoke-As ecocharge_app $appPw "SELECT 1 FROM ecocharge_test.kiosks LIMIT 1")
Expect-Denied "create another account"         (Invoke-As ecocharge_app $appPw "CREATE USER 'zz_probe'@'%' IDENTIFIED BY 'x'")

Write-Output "[3/3] ecocharge_migrate - may change EcoCharge's schema, nothing outside it"
Expect-Ok     "read the migrations table"      (Invoke-As ecocharge_migrate $migPw "SELECT COUNT(*) FROM ecocharge._prisma_migrations")
# A real DDL round-trip, because 'no pending migrations' at boot would not
# prove the account can actually migrate. Self-cleaning, unmistakably named.
Expect-Ok     "create + drop a probe table"    (Invoke-As ecocharge_migrate $migPw "CREATE TABLE ecocharge.zz_probe_migrate (id INT); DROP TABLE ecocharge.zz_probe_migrate")
Expect-Denied "read the grant tables"          (Invoke-As ecocharge_migrate $migPw "SELECT user FROM mysql.user LIMIT 1")
Expect-Denied "open the test database"         (Invoke-As ecocharge_migrate $migPw "SELECT 1 FROM ecocharge_test.kiosks LIMIT 1")
Expect-Denied "create another account"         (Invoke-As ecocharge_migrate $migPw "CREATE USER 'zz_probe'@'%' IDENTIFIED BY 'x'")

$leftover = Invoke-AsRoot "SELECT COUNT(*) FROM information_schema.tables WHERE table_name LIKE 'zz_probe%';"
Write-Output ("  probe tables left behind: " + ($leftover -join ""))

if ($fail -gt 0) {
  Write-Output ""
  Write-Output ("STOPPED: " + $fail + " check(s) failed. The API still uses its old login; nothing it depends on was changed.")
  exit 1
}

# Stage the connection strings for the switch. Same exposure as .env itself.
$enc = New-Object System.Text.UTF8Encoding($false)
# Each element parenthesised. In PowerShell the comma binds TIGHTER than `+`,
# so the unparenthesised form built ONE string - both URLs joined by a space -
# and the first switch attempt crash-looped the API on that malformed URL.
$pendingLines = @(
  ("DATABASE_URL=mysql://ecocharge_app:" + $appPw + "@127.0.0.1:13306/ecocharge"),
  ("MIGRATION_DATABASE_URL=mysql://ecocharge_migrate:" + $migPw + "@127.0.0.1:13306/ecocharge")
)
if ($pendingLines.Count -ne 2) { throw "staging built $($pendingLines.Count) lines, expected 2" }
foreach ($l in $pendingLines) { if ($l -match '\s') { throw "a staged line contains whitespace - refusing" } }
[System.IO.File]::WriteAllLines($pending, [string[]]$pendingLines, $enc)
Write-Output ""
Write-Output "ALL CHECKS PASSED. New connection strings staged (not yet active)."
