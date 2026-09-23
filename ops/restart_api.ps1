# Run ON THE HOST: restart the API and pass only on a NEW "[Startup] Ready"
# line (ANSI codes stripped) - the port alone proves nothing, since the API
# binds it before running migrations.
$log = "D:\EcoCharge\logs\server_main\stdout.log"
$before = (Get-Item $log).Length
$owner = (Get-NetTCPConnection -LocalPort 30010 -State Listen | Select-Object -First 1).OwningProcess
Stop-Process -Id $owner -Force
Write-Output ("stopped API pid $owner at " + (Get-Date -Format "HH:mm:ss"))
for ($i = 0; $i -lt 60; $i++) {
  Start-Sleep -Seconds 2
  $fs = [System.IO.File]::Open($log, 'Open', 'Read', 'ReadWrite')
  $fs.Seek($before, 'Begin') | Out-Null
  $new = (New-Object System.IO.StreamReader($fs)).ReadToEnd()
  $fs.Close()
  $clean = $new -replace "\x1b\[[0-9;]*m", ""
  $ready = $clean -split "`n" | Where-Object { $_ -match "\[Startup\]\s*Ready" }
  if ($ready) { Write-Output ("READY after " + (($i + 1) * 2) + " s: " + (@($ready)[0]).Trim()); exit 0 }
}
Write-Output "NO Ready line within 120 s. New log tail:"
($clean -split "`n") | Select-Object -Last 15
exit 1
