# Run ON THE HOST as an administrator: install the Docker guard (see docker_guard.ps1).
#   ops\register_docker_guard.ps1
# Copies the script to D:\EcoCharge\ops and registers Scheduled Task
# EcoChargeDockerGuard: at logon of `transfer`, elevated, no time limit.
# Pure ASCII on purpose.
$ErrorActionPreference = "Stop"
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
New-Item -ItemType Directory -Force D:\EcoCharge\ops | Out-Null
New-Item -ItemType Directory -Force D:\EcoCharge\logs | Out-Null
Copy-Item (Join-Path $here "docker_guard.ps1") D:\EcoCharge\ops\docker_guard.ps1 -Force

$action = New-ScheduledTaskAction -Execute "powershell.exe" `
  -Argument "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File D:\EcoCharge\ops\docker_guard.ps1"
$trigger = New-ScheduledTaskTrigger -AtLogOn -User "transfer"
$principal = New-ScheduledTaskPrincipal -UserId "transfer" -LogonType Interactive -RunLevel Highest
# PT0S: schtasks defaults to 72 h and that once killed every EcoCharge task at once.
$settings = New-ScheduledTaskSettingsSet -ExecutionTimeLimit ([TimeSpan]::Zero) -StartWhenAvailable `
  -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
Register-ScheduledTask -TaskName EcoChargeDockerGuard -Action $action -Trigger $trigger `
  -Principal $principal -Settings $settings -Force | Out-Null

$t = Get-ScheduledTask -TaskName EcoChargeDockerGuard
"registered: {0}  RunLevel={1}  LogonType={2}  TimeLimit={3}" -f $t.TaskName, $t.Principal.RunLevel, $t.Principal.LogonType, $t.Settings.ExecutionTimeLimit
