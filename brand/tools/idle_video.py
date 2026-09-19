"""Fix the idle video (brief 16 §3.5 V1): loop, key, upscale, de-mark.

Source: docs/design-reference/brand/video/idle-welcome-source.mp4 - 720x1280,
24 fps, 240 frames, Buer full-body on black, speaking four lines.

What was measured before any of this was written (2026-09-20):
  * Her bottle is in hand through frame 214 (8.92 s) and gone at 216 (9.00 s).
    Frames from 208 on are her lowering it, so nothing past 207 is used.
  * The speech runs past that point: "...plastic waste." ends at 8.64 s, and
    "Shall we begin?" is 8.83-9.66 s (10 ms loudness envelope, not whisper's
    word times, which were ~0.1 s off). A plain trim at the bottle would have
    cut her closing line.
  * Frames 0-38 are a hop: one leg kicked up, then settling to a standing pose.
    Frame 38 (eyes shut, closed smile) is the closest frame in the whole clip
    to frame 207 (mean |diff| 10.4 at 90x160; consecutive frames ~1.5), and
    both have the mouth closed.

So the loop is built from real frames only, plus a short interpolated bridge:
  forward 0..207  ->  RIFE bridge 207->38 (BRIDGE frames)  ->  38..1 reversed
The last frame is frame 1, so the wrap to frame 0 is one real frame step: a
seamless loop. Played in reverse, 38..0 is her hopping back into the opening
pose, and frames 31..0 have her mouth moving (it is "Welcome..." backwards),
which carries the moved "Shall we begin?".

  * The sparkle in the bottom-right corner (Google's visible AI-content mark)
    is static, neutral grey and semi-transparent - and in the hop it sits over
    her shoe heel, so it is un-blended (stage_sparkle), not painted black, at
    720p before the upscaler can see it. The user chose to remove it, so the
    about page credits the animation and voice as AI-made.
  * Her fingertips leave the source frame on the RIGHT in frames 0-31. Nothing
    can recover them, so - like the waist cut on the stills - the page must
    pin the video's right edge to the screen's right edge. Recorded in
    idle-welcome.json as rightEdgeFlush.

Keying (the background is black, and so is her dress):
  * Pure background = pixels with max(R,G,B) <= 6 in a connected region that
    touches the frame border or covers >= 150 px. The dress, sleeves and shoes
    never qualify (checked); the black gaps between ponytail and neck do - the
    segmentation model marked those as figure.
  * Figure = isnet-anime's mask, plus anything brighter than 14 within 8 px of
    it (thin hair tips the model misses), minus pure background.
  * Dim pixels just outside the figure get alpha from a brightness ramp and are
    un-premultiplied against black (C = aF). Bright edge pixels stay opaque: a
    colour-projection alpha was tried first and bit a notch out of the bottle
    cap and left a dashed grey fringe on the hair (its "nearest foreground
    colour" was a different material), so it is not used. The silhouette is
    then softened by a 0.7 px blur of alpha (core kept solid) - without it the
    hair tips and frills stair-step on cream.
  * Transparent pixels take the nearest figure colour for 6 px, so the video's
    4:2:0 chroma cannot drag black into her edges; beyond that, cream.

Upscale: Real-ESRGAN realesr-animevideov3 x2 (1440x2560), Lanczos to 1080x1920.

Audio: forward speech 0-8.66 s in sync; "Shall we begin?" (8.80-9.70 s) slowed
to 0.92x and placed at 9.21 s, where the reversed frames start moving her
mouth; the stray sound at 9.88 s is dropped. Loudness-normalised to -16 LUFS,
true peak -1.5 dBTP (the source decodes to a 1.30 peak - over full scale).

Outputs (brand/video/): idle-welcome.webm (VP9 with alpha + Opus - the kiosk's
Edge plays this), idle-welcome.mp4 (H.264 on the kiosk cream + AAC, fallback),
idle-welcome-poster.webp (frame 0, RGBA), idle-welcome.json.

Run from the repo root:  python brand/tools/idle_video.py [--from STAGE]
Stages: extract, sparkle, bridge, sequence, upscale, key, floor, audio, encode, check.
(key is ~6 s a frame and resumes; floor lifts her 7 px so her soles clear the
bottom edge - the source frame ends at her shoes.)
Then:   look at the frames it writes to <work>/review on light and dark.

Needs: pillow numpy scipy "rembg[cpu]" imageio-ffmpeg, plus two GPU tools
(Vulkan) unzipped under ECOCHARGE_VIDEO_TOOLS (default ~/.cache/ecocharge-video-tools):
  realesrgan-ncnn-vulkan  https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.5.0/realesrgan-ncnn-vulkan-20220424-windows.zip  (BSD-3-Clause)
  rife-ncnn-vulkan        https://github.com/nihui/rife-ncnn-vulkan/releases/download/20221029/rife-ncnn-vulkan-20221029-windows.zip       (MIT)
"""
import argparse
import json
import os
import pathlib
import shutil
import subprocess
import sys
import tempfile

import imageio_ffmpeg
import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "docs" / "design-reference" / "brand" / "video" / "idle-welcome-source.mp4"
OUT = ROOT / "brand" / "video"
TOOLS = pathlib.Path(os.environ.get("ECOCHARGE_VIDEO_TOOLS", pathlib.Path.home() / ".cache" / "ecocharge-video-tools"))
WORK = pathlib.Path(os.environ.get("ECOCHARGE_VIDEO_WORK", pathlib.Path(tempfile.gettempdir()) / "ecocharge-idle-video"))
FF = imageio_ffmpeg.get_ffmpeg_exe()
ESRGAN = TOOLS / "realesrgan" / "realesrgan-ncnn-vulkan.exe"
RIFE_DIR = TOOLS / "rife-ncnn-vulkan-20221029-windows"

FPS = 24
LAST_FORWARD = 207          # last frame used before she lowers the bottle
REVERSE_FROM = 38           # the frame that best matches LAST_FORWARD
BRIDGE = 5                  # interpolated frames between them
FINGERTIP_FRAMES = (0, 31)  # source frames whose fingertips leave the frame on the right
SPARKLE_BOX = (560, 1120, 640, 1200)  # 720p x0, y0, x1, y1 - the AI mark lives inside
W, H = 1080, 1920
CREAM = (0xFC, 0xF9, 0xF3)

FLOOR_LIFT = 7              # px: the source frame ends at her soles; lift her clear of the bottom edge

STAGES = ["extract", "sparkle", "bridge", "sequence", "upscale", "key", "floor", "audio", "encode", "check"]


def fingertip_frames():
    """Output frames whose fingertips leave the frame on the right (pinned flush by the page)."""
    fwd, n = LAST_FORWARD + 1, len(plan())
    return [(0, FINGERTIP_FRAMES[1]), (fwd + BRIDGE + REVERSE_FROM - FINGERTIP_FRAMES[1], n - 1)]


def run(cmd):
    r = subprocess.run([str(c) for c in cmd], capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit(f"FAILED ({r.returncode}): {' '.join(map(str, cmd))}\n{r.stderr[-2000:]}")
    return r


def fresh(d):
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    return d


def plan():
    """The output sequence as a list of ('src', i) / ('bridge', k) entries."""
    seq = [("src", i) for i in range(LAST_FORWARD + 1)]
    seq += [("bridge", k) for k in range(1, BRIDGE + 1)]
    seq += [("src", i) for i in range(REVERSE_FROM, 0, -1)]
    return seq


def stage_extract():
    d = fresh(WORK / "src")
    run([FF, "-hide_banner", "-loglevel", "error", "-i", SRC, "-vsync", "0", "-start_number", "0", d / "f%04d.png"])
    n = len(list(d.glob("*.png")))
    print(f"extract: {n} frames")
    assert n == 240, n


def stage_sparkle():
    """Un-blend the corner mark from every frame.

    In the hop (frames 0-31) the mark sits over her shoe heel, so painting it
    black would cut a notch out of the heel. The mark is static and
    semi-transparent: learned as the per-pixel median over frames 40-239 (where
    the box is pure background) it is neutral grey peaking at 81, i.e. white at
    ~32% - so the heel is recovered as H = (C - M) / (1 - M/255).
    """
    src, d = WORK / "src", fresh(WORK / "clean")
    x0, y0, x1, y1 = SPARKLE_BOX
    files = sorted(src.glob("*.png"))
    stack = np.stack([np.asarray(Image.open(f).convert("RGB"))[y0:y1, x0:x1].astype(np.float32) for f in files[40:]])
    bg = np.median(stack[:, :6, :6])
    mark = np.clip(np.median(stack, axis=0) - bg, 0, None)
    spread = stack.std(axis=0).max()
    grey = np.abs(mark[..., 0] - mark[..., 2]).max()
    if spread > 4 or grey > 4 or not 40 < mark.max() < 160:
        sys.exit(f"sparkle: the mark does not look static and neutral (spread {spread:.1f}, tint {grey:.1f}, peak {mark.max():.0f})")
    mark[mark < 3] = 0  # background noise is not part of the mark
    alpha = np.clip(mark / 255.0, 0, 0.9)
    for f in files:
        a = np.asarray(Image.open(f).convert("RGB")).astype(np.float32)
        a[y0:y1, x0:x1] = np.clip((a[y0:y1, x0:x1] - mark) / (1 - alpha), 0, 255)
        Image.fromarray(a.round().astype(np.uint8)).save(d / f.name)
    print(f"sparkle: un-blended from {len(files)} frames (mark peak {mark.max():.0f}, spread {spread:.1f})")


def stage_bridge():
    d = fresh(WORK / "bridge")
    a = WORK / "clean" / f"f{LAST_FORWARD:04d}.png"
    b = WORK / "clean" / f"f{REVERSE_FROM:04d}.png"
    # rife-ncnn-vulkan exits 0 and writes a frame even when an input is missing.
    for p in (a, b):
        if not p.exists():
            sys.exit(f"bridge: missing input {p} - run the sparkle stage first")
    for k in range(1, BRIDGE + 1):
        t = k / (BRIDGE + 1)
        out = d / f"b{k:02d}.png"
        run([RIFE_DIR / "rife-ncnn-vulkan.exe", "-0", a, "-1", b, "-o", out,
             "-m", RIFE_DIR / "rife-v4.6", "-s", f"{t:.4f}"])
        if Image.open(out).size != (720, 1280) or np.asarray(Image.open(out)).max() < 100:
            sys.exit(f"bridge: {out.name} is not a real frame")
    print(f"bridge: {BRIDGE} frames, {LAST_FORWARD} -> {REVERSE_FROM}")


def stage_sequence():
    d = fresh(WORK / "seq")
    for n, (kind, i) in enumerate(plan()):
        s = WORK / "clean" / f"f{i:04d}.png" if kind == "src" else WORK / "bridge" / f"b{i:02d}.png"
        shutil.copyfile(s, d / f"{n:04d}.png")
    print(f"sequence: {len(plan())} frames = {len(plan()) / FPS:.3f} s")


def stage_upscale():
    d = fresh(WORK / "up")
    run([ESRGAN, "-i", WORK / "seq", "-o", d, "-n", "realesr-animevideov3", "-s", "2", "-f", "png"])
    n = len(list(d.glob("*.png")))
    print(f"upscale: {n} frames at {Image.open(next(d.glob('*.png'))).size}")
    assert n == len(plan())


def matte(rgb, m):
    """rgb: float HxWx3 over black. m: segmentation mask 0..1. Returns straight RGB and alpha."""
    L = rgb.max(axis=2)
    dark = L <= 6
    lab, n = ndi.label(dark)
    area = np.bincount(lab.ravel())
    border = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    keep = np.zeros(n + 1, bool)
    keep[border] = True
    keep[area >= 150] = True
    keep[0] = False
    bg = keep[lab]

    seg = m > 0.5
    near = ndi.binary_dilation(seg, iterations=8)
    fg = (seg | (near & (L >= 14))) & ~bg
    lab2, n2 = ndi.label(fg)
    if n2 > 1:
        sizes = np.bincount(lab2.ravel())
        sizes[0] = 0
        fg = sizes[lab2] >= max(200, sizes.max() * 0.002)
    fg |= ndi.binary_fill_holes(fg) & ~bg

    ramp = np.clip((L - 4) / 10, 0, 1)
    a = fg.astype(np.float32)
    ring = ~fg & ~bg & ndi.binary_dilation(fg, iterations=2)
    a[ring] = ramp[ring]
    a[a < 0.03] = 0

    out = rgb.copy()
    semi = (a > 0) & (a < 1)
    out[semi] = np.clip(rgb[semi] / np.maximum(a[semi, None], 0.1), 0, 255)
    # A figure pixel is either in or out, which stair-steps the silhouette
    # (hair tips and frills, seen at 3x on cream). Soften the edge by a
    # sub-pixel blur; the core one pixel in stays solid.
    core = ndi.binary_erosion(a >= 1, iterations=1)
    a = ndi.gaussian_filter(a, 0.7)
    a[core] = 1
    a[a < 0.03] = 0
    # Bleed the figure's colour into the transparent pixels next to it, so
    # 4:2:0 chroma at her edge is averaged with her own colour, not black.
    solid = a > 0
    dist, (iy, ix) = ndi.distance_transform_edt(~solid, return_indices=True)
    near6 = (~solid) & (dist <= 6)
    out[near6] = out[iy[near6], ix[near6]]
    out[(~solid) & (dist > 6)] = CREAM
    return out, a


def done(out, src):
    """A keyed frame can be reused if it is newer than its input and loads whole."""
    if not out.exists() or out.stat().st_mtime < src.stat().st_mtime:
        return False
    try:
        with Image.open(out) as im:
            im.load()
        return True
    except OSError:
        return False


def stage_key():
    """Resumable: ~8 s a frame, and an interrupted run should not start over."""
    from rembg import new_session, remove
    d, up = WORK / "rgba", WORK / "up"
    d.mkdir(parents=True, exist_ok=True)
    session = new_session("isnet-anime")
    files = sorted(up.glob("*.png"))
    todo = [f for f in files if not done(d / f.name, f)]
    print(f"key: {len(files) - len(todo)} already keyed, {len(todo)} to go", flush=True)
    for k, f in enumerate(todo):
        im = Image.open(f).convert("RGB").resize((W, H), Image.LANCZOS)
        rgb = np.asarray(im).astype(np.float32)
        m = np.asarray(remove(im, session=session, only_mask=True).convert("L")).astype(np.float32) / 255
        # Matte only the figure's box (+40 px of pure background on every side
        # that is not the frame edge); everything outside it is transparent.
        ys, xs = np.nonzero(m > 0.02)
        y0, y1 = max(0, ys.min() - 40), min(H, ys.max() + 41)
        x0, x1 = max(0, xs.min() - 40), min(W, xs.max() + 41)
        out = np.empty((H, W, 4), np.float32)
        out[..., :3] = CREAM
        out[..., 3] = 0
        crgb, ca = matte(rgb[y0:y1, x0:x1], m[y0:y1, x0:x1])
        out[y0:y1, x0:x1, :3] = crgb
        out[y0:y1, x0:x1, 3] = ca * 255
        Image.fromarray(out.round().clip(0, 255).astype(np.uint8), "RGBA").save(d / f.name)
        if k % 25 == 0:
            print(f"key: {k}/{len(todo)}", flush=True)
    n = sum(done(d / f.name, f) for f in files)
    print(f"key: {n}/{len(files)} frames keyed")
    if n != len(files):
        sys.exit("key: some frames are missing or unreadable")


def stage_floor():
    """Lift the figure FLOOR_LIFT px so her soles clear the bottom edge.

    The source frame ends at her shoes: on its last row only 12 px of one
    sole's curve remain, so the soles are whole but touch the frame, and the
    edge check fails them. Her hair clears the top by >= 13 px in every frame,
    so there is room. The right edge is left alone - it is flush on purpose.
    """
    src, d = WORK / "rgba", fresh(WORK / "final")
    for f in sorted(src.glob("*.png")):
        a = np.asarray(Image.open(f).convert("RGBA"))
        if a[:FLOOR_LIFT, :, 3].any():
            sys.exit(f"floor: {f.name} has figure pixels in the top {FLOOR_LIFT} rows - cannot lift")
        out = np.empty_like(a)
        out[:-FLOOR_LIFT] = a[FLOOR_LIFT:]
        out[-FLOOR_LIFT:] = CREAM + (0,)
        Image.fromarray(out, "RGBA").save(d / f.name)
    print(f"floor: {len(list(d.glob('*.png')))} frames lifted {FLOOR_LIFT} px")


def stage_audio():
    total = len(plan()) / FPS
    raw = WORK / "audio-raw.wav"
    graph = (
        "[0:a]atrim=0:8.66,asetpts=PTS-STARTPTS,afade=t=out:st=8.62:d=0.04[a0];"
        "[0:a]atrim=8.80:9.70,asetpts=PTS-STARTPTS,atempo=0.92,adelay=9210|9210[a1];"
        f"[a0][a1]amix=inputs=2:normalize=0,apad,atrim=0:{total:.4f}[out]"
    )
    run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", SRC, "-filter_complex", graph,
         "-map", "[out]", "-ar", "48000", "-ac", "2", "-c:a", "pcm_f32le", raw])
    target = "I=-16:TP=-1.5:LRA=11"
    r = run([FF, "-hide_banner", "-i", raw, "-af", f"loudnorm={target}:print_format=json", "-f", "null", "-"])
    txt = r.stderr
    meas = json.loads(txt[txt.rindex("{"):txt.rindex("}") + 1])
    af = (f"loudnorm={target}:measured_I={meas['input_i']}:measured_TP={meas['input_tp']}"
          f":measured_LRA={meas['input_lra']}:measured_thresh={meas['input_thresh']}"
          f":offset={meas['target_offset']}:linear=true")
    run([FF, "-hide_banner", "-loglevel", "error", "-y", "-i", raw, "-af", af, "-ar", "48000",
         "-c:a", "pcm_s16le", WORK / "audio.wav"])
    r = run([FF, "-hide_banner", "-i", WORK / "audio.wav", "-af", f"loudnorm={target}:print_format=json", "-f", "null", "-"])
    txt = r.stderr
    post = json.loads(txt[txt.rindex("{"):txt.rindex("}") + 1])
    print(f"audio: {total:.3f} s, source {meas['input_i']} LUFS / {meas['input_tp']} dBTP"
          f" -> {post['input_i']} LUFS / {post['input_tp']} dBTP")
    (WORK / "loudness.json").write_text(json.dumps({"before": meas, "after": post}, indent=2))


def stage_encode():
    OUT.mkdir(parents=True, exist_ok=True)
    frames = WORK / "final" / "%04d.png"
    webm, mp4 = OUT / "idle-welcome.webm", OUT / "idle-welcome.mp4"
    run([FF, "-hide_banner", "-loglevel", "error", "-y", "-framerate", FPS, "-i", frames, "-i", WORK / "audio.wav",
         "-map", "0:v", "-map", "1:a", "-c:v", "libvpx-vp9", "-pix_fmt", "yuva420p", "-b:v", "0", "-crf", "30",
         "-deadline", "good", "-cpu-used", "2", "-row-mt", "1", "-auto-alt-ref", "0",
         "-c:a", "libopus", "-b:a", "96k", "-shortest", webm])
    c = "0x%02X%02X%02X" % CREAM
    run([FF, "-hide_banner", "-loglevel", "error", "-y", "-f", "lavfi", "-i", f"color=c={c}:s={W}x{H}:r={FPS}",
         "-framerate", FPS, "-i", frames, "-i", WORK / "audio.wav",
         "-filter_complex", "[0:v][1:v]overlay=shortest=1,format=yuv420p[v]", "-map", "[v]", "-map", "2:a",
         "-c:v", "libx264", "-crf", "20", "-preset", "slow", "-profile:v", "high", "-movflags", "+faststart",
         "-c:a", "aac", "-b:a", "128k", "-shortest", mp4])
    Image.open(WORK / "final" / "0000.png").save(OUT / "idle-welcome-poster.webp", quality=90, method=6)
    n = len(plan())
    fwd = LAST_FORWARD + 1
    meta = {
        "source": "docs/design-reference/brand/video/idle-welcome-source.mp4",
        "size": [W, H], "fps": FPS, "frames": n, "duration": round(n / FPS, 3),
        "loop": f"source frames 0-{LAST_FORWARD} forward, {BRIDGE} RIFE frames to {REVERSE_FROM}, "
                f"{REVERSE_FROM}-1 reversed; the last frame is source frame 1, so it wraps to 0 seamlessly",
        "rightEdgeFlush": {
            "why": "her fingertips leave the source frame on the right; pin the video's right edge to the screen edge",
            "outputFrames": [list(r) for r in fingertip_frames()],
        },
        "speech": [
            {"text": "Welcome to EcoCharge! I am Buer, your guide.", "start": 0.0, "end": 2.96},
            {"text": "Recycle empty bottles here.", "start": 3.44, "end": 4.88},
            {"text": "Scan and deposit your bottle.", "start": 5.30, "end": 6.78},
            {"text": "Help reduce plastic waste.", "start": 7.08, "end": 8.64},
            {"text": "Shall we begin?", "start": 9.24, "end": 10.14},
        ],
        "audio": {"loudness": "-16 LUFS integrated, -1.5 dBTP"},
        "files": {"alpha": "idle-welcome.webm", "fallbackOnCream": "idle-welcome.mp4", "poster": "idle-welcome-poster.webp"},
        "credit": "Animation and voice are AI-generated (the source carried Google's visible AI mark, removed at the user's request) - credit on the about page.",
    }
    (OUT / "idle-welcome.json").write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    for f in (webm, mp4, OUT / "idle-welcome-poster.webp"):
        print(f"encode: {f.name} {f.stat().st_size / 1e6:.2f} MB")


def stage_check():
    """Seam smoothness, edge check on sampled frames, and review sheets."""
    rgba = sorted((WORK / "final").glob("*.png"))

    def small(f):
        return np.asarray(Image.open(f).convert("RGBA").resize((90, 160), Image.BILINEAR)).astype(np.float32)

    diffs = [np.abs(small(rgba[i]) - small(rgba[(i + 1) % len(rgba)])).mean() for i in range(len(rgba))]
    fwd = LAST_FORWARD + 1
    print(f"check: consecutive-frame diff median {np.median(diffs):.2f}, p95 {np.percentile(diffs, 95):.2f}")
    print(f"check: seam (last -> first) {diffs[-1]:.2f}; bridge steps "
          + " ".join(f"{diffs[i]:.2f}" for i in range(fwd - 1, fwd + BRIDGE + 1)))

    # Every 6th frame plus the last. Frames whose fingertips leave the source
    # frame are checked with the right edge allowed (the page pins it flush);
    # every other frame, and every other edge, must be clear.
    ranges = fingertip_frames()
    flush, strict = fresh(WORK / "check-flush-right"), fresh(WORK / "check-strict")
    for i in sorted(set(range(0, len(rgba), 6)) | {len(rgba) - 1}):
        dest = flush if any(a <= i <= b for a, b in ranges) else strict
        shutil.copyfile(rgba[i], dest / rgba[i].name)
    checker = ROOT / "ops" / "check-image-edges.py"
    failed = False
    for folder, extra in ((strict, []), (flush, ["--allow", "right"])):
        r = subprocess.run([sys.executable, checker, folder, *extra], capture_output=True, text=True)
        tail = r.stdout.strip().splitlines()[-1]
        print(f"check: edges, {folder.name} {' '.join(extra)}: {tail}")
        if r.returncode != 0:
            failed = True
            print(r.stdout[-2500:])

    rev = fresh(WORK / "review")
    for i in list(range(0, len(rgba), 24)) + list(range(fwd - 2, fwd + BRIDGE + 3)) + [len(rgba) - 1]:
        im = Image.open(rgba[i]).convert("RGBA")
        for name, col in (("cream", CREAM), ("dark", (0x0A, 0x0F, 0x0D))):
            g = Image.new("RGBA", im.size, col + (255,))
            g.alpha_composite(im)
            g.convert("RGB").save(rev / f"{i:04d}-{name}.png")
    print(f"check: review frames in {rev}")
    if failed:
        sys.exit("check: FAILED - a frame has a cut edge it is not allowed")
    print("check: PASSED")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--from", dest="start", choices=STAGES, default="extract")
    ap.add_argument("--only", choices=STAGES)
    args = ap.parse_args()
    stages = [args.only] if args.only else STAGES[STAGES.index(args.start):]
    print(f"work dir: {WORK}")
    WORK.mkdir(parents=True, exist_ok=True)
    for s in stages:
        globals()[f"stage_{s}"]()


if __name__ == "__main__":
    main()
