# Design references, tools and licences

Every outside thing the UI redo copies from or is built with: templates (per
page, brief 16 §5 step 2), fonts, icons, and the tools that made the brand
assets. **Record the URL, licence and commit before using it**, not after.

Created 2026-09-20 (the brief has pointed here since 2026-09-19; the file had
not been made yet).

## Page templates (brief §5)

One row per page as it passes its gate. Must have a live demo, an MIT /
Apache-2.0 / BSD licence, commits within the last year, and must not be an
EngiRent reference (`design-sparx/mantine-analytics-dashboard`,
`qqharry21/nextjs-mantine-dashboard`, TailAdmin).

| Surface | Page | Template | Live demo | Licence | Commit | Taken |
|---|---|---|---|---|---|---|
| Kiosk | `/start` | the user's image, `brand/kiosk-start-default-mascot.png` (brief §2) — no template | — | own | — | layout, colours, fonts, icons (measured) |

## Fonts

| Font | Use | Licence |
|---|---|---|
| Barlow Condensed 800 | kiosk "Welcome!" (brief §2.4) | SIL OFL 1.1 (Google Fonts) |
| IBM Plex Sans 400 / Plex Mono | kiosk body; telemetry numbers | SIL OFL 1.1 |
| Outfit 500/600 | kiosk CTA and step labels | SIL OFL 1.1 |

## Icons

| Set | Surface | Licence |
|---|---|---|
| Tabler Icons (`@tabler/icons-react` 3.47) | kiosk | MIT |

## Tools that made the brand assets

| Tool | Used for | Source | Licence |
|---|---|---|---|
| rembg + isnet-anime model | mascot cut-outs; idle-video segmentation | github.com/danielgatis/rembg; model from github.com/SkyTNT/anime-segmentation | rembg MIT; model Apache-2.0 |
| vtracer | tracing the logo mark, start-page art, callout | github.com/visioncortex/vtracer | MIT |
| **Real-ESRGAN, `realesr-animevideov3` x2** (ncnn-vulkan build) | upscaling the idle video 720×1280 → 1080×1920 (V1) | github.com/xinntao/Real-ESRGAN, release v0.2.5.0, `realesrgan-ncnn-vulkan-20220424-windows.zip` | Real-ESRGAN and its models BSD-3-Clause; the ncnn-vulkan port MIT |
| **RIFE v4.6** (`rife-ncnn-vulkan`) | the 5-frame bridge that closes the idle video's loop (V1) | github.com/nihui/rife-ncnn-vulkan, release 20221029 | MIT (LICENSE in the zip, © 2020 nihui); RIFE model MIT (hzwer) |
| ffmpeg 7.1 (imageio-ffmpeg build) | frame extraction, loudness normalisation, VP9-alpha / H.264 encode | pypi.org/project/imageio-ffmpeg | LGPL/GPL build, used as a tool only — nothing of it ships |

Both GPU tools run offline on the dev machine's RTX 3050 via Vulkan. Download
URLs are in `brand/tools/idle_video.py`'s docstring so the video can be rebuilt.

## AI-generated content (credit on the about page)

- **Buer's animation and voice** (`idle-welcome-source.mp4`,
  `event-voice-lines-source.mp4`) are AI-generated. The idle video carried
  Google's visible AI-content sparkle, which the user chose to remove (brief
  §3.5 V1), so the about page must say the animation and voice are AI-made.

## Voice tools (V3, V4)

Not chosen yet. When chosen: tool, voice, licence, and whether it runs offline.
