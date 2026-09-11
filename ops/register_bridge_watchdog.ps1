<#
  Registers the bridge watchdog as a Scheduled Task on the KIOSK PC.

  Run this ON THE KIOSK PC. /RU SYSTEM /RL HIGHEST is load-bearing: a task
  registered under an interactive account gets Logon Mode "Interactive only",
  which cannot fire ONSTART. That mistake cost this project a 7-hour outage.

  Verified from the watchdog's own log, not from "State: Running" - the whole
  reason this watchdog exists is that a running process proves nothing.
#>
param([switch] $Arm)

$ErrorActionPreference = "Stop"

$script = "C:\Users\EcoCharge\Documents\bridge_watchdog.ps1"
$q = [char]34
$argLine = "-ExecutionPolicy Bypass -WindowStyle Hidden -File " + $q + $script + $q
if ($Arm) { $argLine += " -Arm" }

$action    = New-ScheduledTaskAction -Execute "powershell.exe" -Argument $argLine
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
             -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName "EcoChargeBridgeWatchdog" -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

# Stop any instance running the OLD definition first. Without this the start is
# refused with 0x800710E0 under the default IgnoreNew policy and the script
# reports success while the previous mode keeps running - the exact bug that
# shipped once on the server watchdog.
Stop-ScheduledTask -TaskName "EcoChargeBridgeWatchdog" -ErrorAction SilentlyContinue
$deadline = (Get-Date).AddSeconds(20)
while ((Get-Date) -lt $deadline) {
  $running = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue |
               Where-Object { $_.CommandLine -and $_.CommandLine -match "bridge_watchdog" })
  if ($running.Count -eq 0) { break }
  Start-Sleep -Seconds 2
}

$wantMode = if ($Arm) { "ARMED" } else { "REPORT-ONLY" }
$log = "C:\EcoCharge\logs\bridge-watchdog.log"
$startsBefore = 0
if (Test-Path $log) { $startsBefore = (Select-String -Path $log -Pattern "\[START\]").Count }

Start-ScheduledTask -TaskName "EcoChargeBridgeWatchdog"
Start-Sleep -Seconds 12

$t = Get-ScheduledTask -TaskName "EcoChargeBridgeWatchdog"
$i = $t | Get-ScheduledTaskInfo
Write-Output ("requested:  " + $wantMode)
Write-Output ("state:      " + $t.State)
Write-Output ("lastResult: " + ("{0} = 0x{1:X}" -f $i.LastTaskResult, $i.LastTaskResult))
Write-Output ("logon:      " + (schtasks /Query /TN "EcoChargeBridgeWatchdog" /FO LIST /V | Select-String "Logon Mode"))

# VERIFY FROM THE ARTIFACT, not the parameter we were handed.
$verified = $false
if (Test-Path $log) {
  $starts = @(Select-String -Path $log -Pattern "\[START\]" | ForEach-Object { $_.Line })
  if ($starts.Count -gt $startsBefore) {
    $last = $starts[-1]
    Write-Output ("log says:   " + $last.Trim())
    if ($last -match ("mode=" + [regex]::Escape($wantMode))) { $verified = $true }
  } else {
    Write-Output "log says:   NO NEW [START] LINE - the task did not actually (re)start"
  }
}

if ($verified) {
  Write-Output ("RESULT:     VERIFIED running in " + $wantMode + " mode")
  exit 0
}
Write-Output ("RESULT:     FAILED - could not confirm " + $wantMode + " from the log")
exit 1
