# Launch the EcoCharge touchscreen UI full-screen on the kiosk PC.
#
# Runs at logon as Scheduled Task `EcoChargeKioskUI`. Written 2026-09-17;
# since 2026-10-03 it SUPERVISES the browser (relaunches it if it closes).
#
# ---------------------------------------------------------------------------
# Which URL, and why it is NOT the public tunnel
# ---------------------------------------------------------------------------
# The obvious choice is the kiosk's https://<name>.trycloudflare.com address.
# It is the wrong one for an unattended kiosk, for two reasons:
#
#   1. That hostname ROTATES on every cloudflared restart - twelve times over
#      this project's life. Anything that remembers one is wrong by the next
#      reboot, so an autorun built on it breaks silently and shows a dead page.
#   2. The camera permission is stored PER ORIGIN. Every rotation is a new
#      origin, so the bottle scanner would re-prompt for camera access after
#      every restart - on a touchscreen with nobody standing there to click
#      "Allow". A kiosk that needs a human to approve a dialog is not a kiosk.
#
# So the primary URL is the Tailscale address, which never rotates:
#     http://desktop-gklhcri:30013
# `getUserMedia` needs a secure context and that is plain HTTP, so Edge is told
# to treat exactly that one origin as secure. It is a fixed, private,
# WireGuard-encrypted address on the tailnet - not a blanket weakening - and it
# buys a STABLE origin, which is what makes the camera grant stick for good.
#
# The page itself still calls the API over HTTPS at its baked-in tunnel URL.
# That is fine: an HTTP page may call an HTTPS endpoint. Only the reverse is
# blocked as mixed content.
#
# If the Tailscale address does not answer, the script falls back to ASKING the
# API where the kiosk lives (`/api/app-config` -> `kiosk_url`) rather than
# guessing - which is why that field exists.
#
# Pure ASCII on purpose - a previous host script failed to parse on em-dashes.
param(
  [string] $TailscaleUrl = "http://desktop-gklhcri:30013",
  [string] $ApiUrl       = "http://desktop-gklhcri:30010",
  [int]    $WaitSeconds  = 180
)

$ErrorActionPreference = "Continue"
$log = "C:\EcoCharge\logs\kiosk-ui.log"
New-Item -ItemType Directory -Force (Split-Path $log) | Out-Null

function Say($m) {
  $line = ((Get-Date -Format "yyyy-MM-dd HH:mm:ss") + " " + $m)
  Write-Output $line
  Add-Content -Path $log -Value $line
}

Say "=== kiosk UI autorun starting ==="

$edge = @(
  "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe",
  "C:\Program Files\Microsoft\Edge\Application\msedge.exe"
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $edge) { Say "FATAL: no Edge found - nothing to launch"; exit 1 }
Say ("browser: " + $edge)

# Boot order is not guaranteed: Tailscale, the network and the host's services
# all come up on their own schedule. Wait for a real 200 rather than launching
# into an error page and calling it done. Called again before every relaunch.
function Resolve-Target {
  $deadline = (Get-Date).AddSeconds($WaitSeconds)
  while ((Get-Date) -lt $deadline) {
    try {
      $r = Invoke-WebRequest -Uri $TailscaleUrl -UseBasicParsing -TimeoutSec 10
      if ($r.StatusCode -eq 200) { return $TailscaleUrl }
    } catch { }
    Say "kiosk web not up yet on the tailnet - retrying in 5s"
    Start-Sleep -Seconds 5
  }
  Say "tailnet address never answered - asking the API where the kiosk lives"
  try {
    $cfg = (Invoke-WebRequest -Uri ($ApiUrl + "/api/app-config") -UseBasicParsing -TimeoutSec 15).Content | ConvertFrom-Json
    if ($cfg.kiosk_url) { Say ("discovered kiosk_url: " + $cfg.kiosk_url); return $cfg.kiosk_url }
  } catch { Say ("app-config lookup failed: " + $_.Exception.Message) }
  # Never give up: an unattended kiosk has nobody to restart this script. Fall
  # back to the tailnet address; the page retries by itself once the host is up.
  Say "no address answered - launching the tailnet address anyway"
  return $TailscaleUrl
}

# A dedicated profile directory. Without it the camera grant and the kiosk flags
# would land in the operator's ordinary browsing profile. It is also how the
# kiosk browser is told apart from any other Edge window (see Get-KioskEdge).
$profileDir = "C:\EcoCharge\edge-kiosk-profile"
New-Item -ItemType Directory -Force $profileDir | Out-Null

function Get-KioskEdge {
  # The browser process for OUR profile, found by its command line rather than
  # by the PID Start-Process returned: Edge often hands a launch to an existing
  # process and that first PID exits at once, which read as "Edge exited".
  Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -match [regex]::Escape($profileDir) -and $_.CommandLine -notmatch '--type=' }
}

function Start-KioskEdge([string] $target) {
  $argList = @(
    "--kiosk", $target,
    "--edge-kiosk-type=fullscreen",
    "--user-data-dir=$profileDir",
    # Treat ONLY the fixed tailnet origin as secure, so getUserMedia works over
    # plain HTTP there. Harmless when the target is the HTTPS tunnel instead.
    "--unsafely-treat-insecure-origin-as-secure=$TailscaleUrl",
    "--disable-features=msEdgeIdentityFeatures,TranslateUI",
    "--no-first-run",
    "--no-default-browser-check",
    "--noerrdialogs",
    "--disable-session-crashed-bubble",
    "--disable-infobars",
    # A touchscreen should not back-navigate because someone swiped the bezel.
    "--overscroll-history-navigation=0",
    "--disable-pinch",
    # The idle video and the event clips have to play with NOBODY having touched
    # the screen (brief 16 section 3.5 V3). Edge otherwise blocks audio until a user
    # gesture, so an unattended kiosk would loop the welcome silently forever.
    # The video still starts muted and unmutes itself only when /diag's sound
    # setting says so - this flag permits that, it does not force sound on.
    "--autoplay-policy=no-user-gesture-required"
  )
  Say ("launching: " + ($argList -join " "))
  $p = Start-Process -FilePath $edge -ArgumentList $argList -PassThru
  Say ("edge started, pid " + $p.Id)
}

# ---------------------------------------------------------------------------
# Supervise: keep the kiosk browser up for the whole session.
# ---------------------------------------------------------------------------
# Until 2026-10-03 this launched Edge once and waited on that PID. On
# 2026-10-03 the kiosk PC came back from a power cut, signed in by itself and
# launched Edge at 19:11:32 - which closed 30 s later. The script then ended
# NORMALLY, and Task Scheduler's restart-on-failure never fires for a task that
# succeeded, so the screen stayed empty until somebody signed in again.
# Now the screen is checked every 10 s and the browser relaunched if it is gone.
#
# To close the kiosk browser for maintenance, create the pause file below (or
# stop the task: Stop-ScheduledTask EcoChargeKioskUI). Delete it to resume.
$pauseFile = "C:\EcoCharge\kiosk-ui.pause"
$recent = New-Object System.Collections.Generic.List[datetime]
$paused = $false

if (Get-KioskEdge) { Say "kiosk browser already running - supervising it" }

while ($true) {
  if (Test-Path $pauseFile) {
    if (-not $paused) { Say "pause file present - not relaunching ($pauseFile)"; $paused = $true }
    Start-Sleep -Seconds 10
    continue
  }
  if ($paused) { Say "pause file removed - resuming"; $paused = $false }

  if (-not (Get-KioskEdge)) {
    # Back off if it keeps dying, so a broken browser cannot spin the CPU.
    $cut = (Get-Date).AddMinutes(-5)
    $recent.RemoveAll([Predicate[datetime]] { param($t) $t -lt $cut }) | Out-Null
    if ($recent.Count -ge 5) {
      Say ("kiosk browser died " + $recent.Count + " times in 5 min - waiting 60 s before trying again")
      Start-Sleep -Seconds 60
    }
    $recent.Add((Get-Date))
    Say "kiosk browser not running - starting it"
    Start-KioskEdge (Resolve-Target)
    Start-Sleep -Seconds 15
    if (Get-KioskEdge) { Say "kiosk browser is up" } else { Say "kiosk browser did not stay up" }
  }
  Start-Sleep -Seconds 10
}
