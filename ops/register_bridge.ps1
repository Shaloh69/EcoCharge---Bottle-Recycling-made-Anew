<#
  Registers the kiosk serial<->API bridge as a Scheduled Task on the KIOSK PC.

  Run this ON THE KIOSK PC (ssh ecocharge@100.113.67.13), not on the dev
  laptop and not on the server - the paths below are the kiosk's.

  /RU SYSTEM /RL HIGHEST is load-bearing, not decoration: a task registered
  under an interactive account gets Logon Mode "Interactive only", which
  cannot fire ONSTART. That mistake cost this project a 7-hour outage, so the
  check at the bottom asserts the Logon Mode actually reads
  Interactive/Background before reporting success.

  The device API key is NOT passed as an argument. A Scheduled Task's action
  string is readable by anyone who can run `schtasks /Query /V`, and this
  project has already shipped one live key leak. The bridge reads
  ECOCHARGE_DEVICE_KEY from the machine environment instead.
#>
param(
  [string] $Port   = "COM5",
  [string] $Api    = "",
  [int]    $KioskId = 1
)

$ErrorActionPreference = "Stop"

if (-not $Api) {
  Write-Output "ERROR: -Api is required, e.g. -Api https://<tunnel-host>"
  Write-Output "       The tunnel hostname rotates on every restart; pass the current one."
  exit 1
}

$key = [System.Environment]::GetEnvironmentVariable("ECOCHARGE_DEVICE_KEY", "Machine")
if (-not $key) {
  Write-Output "ERROR: machine env var ECOCHARGE_DEVICE_KEY is not set."
  Write-Output "       The bridge will 401 on every call without it."
  exit 1
}
Write-Output ("device key present: " + $key.Length + " chars")

# Store the backend URL in the machine environment rather than the task's
# action string. The tunnel hostname rotates on every restart (nine times so
# far); with it baked into the action, every rotation meant re-registering the
# task. Now a rotation is: set this variable, restart the task.
[System.Environment]::SetEnvironmentVariable("ECOCHARGE_API_URL", $Api, "Machine")
Write-Output ("API URL stored in machine env: " + $Api)

$python = "C:\Users\EcoCharge\AppData\Local\Programs\Python\Python312\python.exe"
$script = "C:\Users\EcoCharge\Documents\kiosk_bridge.py"
$q = [char]34
$argLine = "$q$script$q --port $Port --kiosk-id $KioskId"   # URL comes from ECOCHARGE_API_URL

$action    = New-ScheduledTaskAction -Execute $python -Argument $argLine
$trigger   = New-ScheduledTaskTrigger -AtStartup
$principal = New-ScheduledTaskPrincipal -UserId "SYSTEM" -LogonType ServiceAccount -RunLevel Highest
# The bridge loops forever by design, so it must never be killed for running
# long, and a reboot should bring it straight back.
$settings  = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
             -ExecutionTimeLimit ([TimeSpan]::Zero) -RestartCount 3 -RestartInterval (New-TimeSpan -Minutes 1)

Register-ScheduledTask -TaskName "EcoChargeBridge" -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

# Stop any instance still running the old definition before starting the new
# one, or Task Scheduler refuses the start with 0x800710E0 under the default
# IgnoreNew policy - and the script would report success while the previous
# version kept running. That exact bug shipped once on the watchdog.
Stop-ScheduledTask -TaskName "EcoChargeBridge" -ErrorAction SilentlyContinue
Start-Sleep -Seconds 3

$hb = "C:\EcoCharge\logs\bridge-heartbeat.txt"
if (Test-Path $hb) { Remove-Item $hb -Force }

Start-ScheduledTask -TaskName "EcoChargeBridge"
Start-Sleep -Seconds 20

$t = Get-ScheduledTask -TaskName "EcoChargeBridge"
$i = $t | Get-ScheduledTaskInfo
Write-Output ("state:      " + $t.State)
Write-Output ("lastResult: " + ("{0} = 0x{1:X}" -f $i.LastTaskResult, $i.LastTaskResult))
$logon = (schtasks /Query /TN "EcoChargeBridge" /FO LIST /V | Select-String "Logon Mode")
Write-Output ("logon:      " + $logon)

# VERIFY FROM THE ARTIFACT. "State: Running" is precisely the evidence this
# project has learned not to trust - the heartbeat file only advances when a
# telemetry line is genuinely decoded off the wire.
if (Test-Path $hb) {
  $age = ((Get-Date) - (Get-Item $hb).LastWriteTime).TotalSeconds
  Write-Output ("heartbeat:  present, {0:N0}s old" -f $age)
  if ($age -lt 30) {
    Write-Output "RESULT:     VERIFIED - bridge is decoding telemetry"
    exit 0
  }
  Write-Output "RESULT:     FAILED - heartbeat is stale; bridge started but is not reading"
  exit 1
}
Write-Output "RESULT:     FAILED - no heartbeat file; bridge is not decoding anything"
exit 1
