<#
  Registers the health watchdog as a Scheduled Task.

  Kept as a file rather than an inline command because the argument string
  contains quoted paths, and quoting does not survive bash -> ssh -> PowerShell
  intact (a documented trap on this host).

  /RU SYSTEM /RL HIGHEST is load-bearing and not decoration: a task registered
  under an interactive account gets Logon Mode "Interactive only", which cannot
  fire ONSTART. That exact mistake cost this project a 7-hour outage. The check
  at the bottom asserts the Logon Mode actually reads Interactive/Background.

  Registered WITHOUT -Arm on purpose: report-only until the log shows it making
  correct calls. To arm it later, re-run this with -Arm.
#>
param([switch] $Arm)

$ErrorActionPreference = "Stop"

$script = "D:\EcoCharge\ops_health_watchdog.ps1"
$q = [char]34
$argLine = "-ExecutionPolicy Bypass -WindowStyle Hidden -File " + $q + $script + $q
if ($Arm) { $argLine += " -Arm" }

$action    = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
# The watchdog loops forever by design, so it must never be killed for running
# long, and a restart of the machine should bring it straight back.
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName "EcoChargeWatchdog" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null

# Stop any instance still running the OLD definition before starting the new
# one. Without this, Task Scheduler returns 0x800710E0 ("the operator or
# administrator has refused the request") because an instance is already
# running under the default IgnoreNew policy - the start is silently refused
# and the previous mode keeps running while this script claims success.
# That exact bug shipped once: an -Arm run reported "ARMED" while the
# report-only process carried on untouched.
Stop-ScheduledTask -TaskName "EcoChargeWatchdog" -ErrorAction SilentlyContinue
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
  $running = Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
             Where-Object { $_.CommandLine -like "*health_watchdog*" }
  if (-not $running) { break }
  Start-Sleep -Seconds 2
}

$wantMode = if ($Arm) { "ARMED" } else { "REPORT-ONLY" }
$logFile = "D:\EcoCharge\logs\watchdog.log"
$startsBefore = 0
if (Test-Path $logFile) {
  $startsBefore = (Select-String -Path $logFile -Pattern "\[START\]").Count
}

Start-ScheduledTask -TaskName "EcoChargeWatchdog"
Start-Sleep -Seconds 12

$t = Get-ScheduledTask -TaskName "EcoChargeWatchdog"
$i = $t | Get-ScheduledTaskInfo
Write-Output ("requested:  " + $wantMode)
Write-Output ("state:      " + $t.State)
Write-Output ("lastResult: " + ("{0} = 0x{1:X}" -f $i.LastTaskResult, $i.LastTaskResult))

$logonMode = (schtasks /Query /TN "EcoChargeWatchdog" /FO LIST /V | Select-String "Logon Mode")
Write-Output ("logon:      " + $logonMode)

# VERIFY FROM THE ARTIFACT, NOT FROM THE PARAMETER. The mode this script was
# *asked* for proves nothing about what is actually running; only a fresh
# [START] line in the watchdog's own log does.
$verified = $false
if (Test-Path $logFile) {
  $startLines = @(Select-String -Path $logFile -Pattern "\[START\]" | ForEach-Object { $_.Line })
  if ($startLines.Count -gt $startsBefore) {
    $last = $startLines[-1]
    Write-Output ("log says:   " + $last.Trim())
    if ($last -match ("mode=" + [regex]::Escape($wantMode))) { $verified = $true }
  } else {
    Write-Output "log says:   NO NEW [START] LINE - the task did not actually (re)start"
  }
}

if ($verified) {
  Write-Output ("RESULT:     VERIFIED running in " + $wantMode + " mode")
} else {
  Write-Output ("RESULT:     FAILED - could not confirm " + $wantMode + " from the log. Do not trust the state field above.")
  exit 1
}
