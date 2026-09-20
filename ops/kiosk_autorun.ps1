# Launch the EcoCharge touchscreen UI full-screen on the kiosk PC.
#
# Runs at logon as Scheduled Task `EcoChargeKioskUI`. Written 2026-09-17.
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
# into an error page and calling it done.
$target = $null
$deadline = (Get-Date).AddSeconds($WaitSeconds)
while ((Get-Date) -lt $deadline) {
  try {
    $r = Invoke-WebRequest -Uri $TailscaleUrl -UseBasicParsing -TimeoutSec 10
    if ($r.StatusCode -eq 200) { $target = $TailscaleUrl; break }
  } catch { }
  Say "kiosk web not up yet on the tailnet - retrying in 5s"
  Start-Sleep -Seconds 5
}

if (-not $target) {
  Say "tailnet address never answered - asking the API where the kiosk lives"
  try {
    $cfg = (Invoke-WebRequest -Uri ($ApiUrl + "/api/app-config") -UseBasicParsing -TimeoutSec 15).Content | ConvertFrom-Json
    if ($cfg.kiosk_url) { $target = $cfg.kiosk_url; Say ("discovered kiosk_url: " + $target) }
  } catch { Say ("app-config lookup failed: " + $_.Exception.Message) }
}

if (-not $target) {
  Say "FATAL: no reachable kiosk URL. Is the host up? Is Tailscale connected?"
  exit 1
}
Say ("target: " + $target)

# A dedicated profile directory. Without it the camera grant and the kiosk flags
# would land in the operator's ordinary browsing profile.
$profileDir = "C:\EcoCharge\edge-kiosk-profile"
New-Item -ItemType Directory -Force $profileDir | Out-Null

$argList = @(
  "--kiosk", $target,
  "--edge-kiosk-type=fullscreen",
  "--user-data-dir=$profileDir",
  # Treat ONLY the fixed tailnet origin as secure, so getUserMedia works over
  # plain HTTP there. Harmless when the target is the HTTPS tunnel instead.
  "--unsafely-treat-insecure-origin-as-secure=$TailscaleUrl",
  # Chromium refuses the flag above unless origin trials are allowed for it.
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
  # the screen (brief 16 §3.5 V3). Edge otherwise blocks audio until a user
  # gesture, so an unattended kiosk would loop the welcome silently forever.
  # The video still starts muted and unmutes itself only when /diag's sound
  # setting says so - this flag permits that, it does not force sound on.
  "--autoplay-policy=no-user-gesture-required"
)

Say ("launching: " + ($argList -join " "))
$p = Start-Process -FilePath $edge -ArgumentList $argList -PassThru
Say ("edge started, pid " + $p.Id)

# Hold the task open for the life of the browser, so Task Scheduler's own
# restart-on-failure applies to the UI actually being gone rather than to this
# script having finished launching it.
Wait-Process -Id $p.Id
Say "edge exited"
