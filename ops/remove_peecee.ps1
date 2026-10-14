# Run ON THE SERVER (desktop-gklhcri) as an administrator. Removes the unused
# local account PeeCee, its profile folder (about 15 GB real) and the scheduled
# tasks that belonged to it. Requested by the user 2026-10-14 ("Delete PeeCee").
#
#   ssh transfer@desktop-gklhcri powershell -ExecutionPolicy Bypass -File remove_peecee.ps1
#
# It refuses to run on any machine that is not desktop-gklhcri, and refuses if
# the profile is loaded (the account is signed in). Checked before writing it:
# no EcoCharge, UniThrift or EngiRent file, service or Docker mount refers to it.
# Pure ASCII on purpose.
$ErrorActionPreference = "Stop"
if ($env:COMPUTERNAME -ne "DESKTOP-GKLHCRI") { throw "This is $env:COMPUTERNAME, not the server. Nothing was changed." }
function Free { (Get-PSDrive C).Free / 1GB }
$f0 = Free
"C: free before: {0:N2} GB" -f $f0

$prof = Get-CimInstance Win32_UserProfile | Where-Object { $_.LocalPath -eq "C:\Users\PeeCee" }
if ($prof -and $prof.Loaded) { throw "PeeCee is signed in (profile loaded). Nothing was changed." }

$tasks = Get-ScheduledTask | Where-Object { $_.Principal.UserId -match "PeeCee" }
foreach ($t in $tasks) {
  Unregister-ScheduledTask -TaskName $t.TaskName -TaskPath $t.TaskPath -Confirm:$false
  "removed task: " + $t.TaskName
}
if ($prof) { Remove-CimInstance -InputObject $prof; "profile removed through Windows (folder and registry entry)" } else { "no registered profile object" }
if (Test-Path "C:\Users\PeeCee") { Remove-Item "C:\Users\PeeCee" -Recurse -Force -ErrorAction SilentlyContinue }
if (Get-LocalUser -Name PeeCee -ErrorAction SilentlyContinue) { Remove-LocalUser -Name PeeCee; "local account removed" } else { "no local account named PeeCee" }

"C:\Users\PeeCee still exists: " + (Test-Path "C:\Users\PeeCee")
"C: free after: {0:N2} GB (gained {1:N2} GB)" -f (Free), ((Free) - $f0)
