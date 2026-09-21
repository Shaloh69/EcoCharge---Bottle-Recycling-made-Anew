"""Cut the kiosk's event voice lines out of the source clip (brief 16 §3.5 V3).

The source, `docs/design-reference/brand/video/event-voice-lines-source.mp4`,
is 8.5 s of Buer speaking four lines with silence between them. This script
finds nothing by itself - the boundaries below were read off a
faster-whisper (MIT) transcription with word timestamps, recorded in
WHISPERED so the next person does not have to run it again:

    [ 0.00 ->  1.88]  Welcome to EcoCharge!
    [ 2.18 ->  3.76]  Please select an option.
    [ 4.48 ->  5.58]  See you next time!
    [ 7.18 ->  7.94]  Hi!

Each clip is cut a little wide, trimmed back to its own speech with
silenceremove, loudness-normalised to the same -16 LUFS / -1.5 dBTP as the
idle video (so no line jumps out against it), and written twice: Opus in WebM
(what Edge actually plays) and AAC in M4A (a fallback that costs 20 kB).

"Hi!" is cut and kept, but the kiosk does not use it: the first-touch line is
"Hi, hello, how are you?", which the source never says. That one is generated
- see REFERENCES.md for the tool and its licence.

Run:  python brand/tools/event_audio.py
Out:  brand/audio/<id>.webm, <id>.m4a, and event-lines.json
"""

import json
import pathlib
import subprocess
import sys

FFMPEG = (
    pathlib.Path.home()
    / "AppData/Local/Programs/Python/Python313/Lib/site-packages"
    / "imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe"
)
ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "docs/design-reference/brand/video/event-voice-lines-source.mp4"
OUT = ROOT / "brand/audio"

# What the transcription found, with a little air either side of the speech.
WHISPERED = [
    {
        "id": "welcome",
        "text": "Welcome to EcoCharge!",
        "start": 0.00,
        "end": 2.05,
        "event": "a visit starts (the phone has just linked)",
    },
    {
        "id": "choose",
        "text": "Please select an option.",
        "start": 2.60,
        "end": 4.05,
        "event": "the hub is shown, with something to choose",
    },
    {
        "id": "goodbye",
        "text": "See you next time!",
        "start": 4.60,
        "end": 5.80,
        "event": "a receipt - the visit is over",
    },
    {
        "id": "hi-source",
        "text": "Hi!",
        "start": 7.05,
        "end": 8.05,
        "event": "NOT USED - the first touch says 'Hi, hello, how are you?', which is generated",
    },
]

# Same loudness as the idle video, so no line jumps out against it.
LUFS = -16
PEAK = -1.5


def run(args: list[str]) -> None:
    p = subprocess.run(args, capture_output=True, text=True)
    if p.returncode != 0:
        sys.exit(f"ffmpeg failed:\n{' '.join(args)}\n{p.stderr[-1500:]}")


def measured_duration(path: pathlib.Path) -> float:
    p = subprocess.run(
        [str(FFMPEG), "-hide_banner", "-i", str(path)],
        capture_output=True,
        text=True,
    )
    for line in p.stderr.splitlines():
        if "Duration:" in line:
            h, m, s = line.split("Duration:")[1].split(",")[0].strip().split(":")
            return round(int(h) * 3600 + int(m) * 60 + float(s), 3)
    return 0.0


def main() -> None:
    if not FFMPEG.exists():
        sys.exit(f"no ffmpeg at {FFMPEG}")
    if not SRC.exists():
        sys.exit(f"no source at {SRC}")
    OUT.mkdir(parents=True, exist_ok=True)

    manifest = []
    for clip in WHISPERED:
        raw = OUT / f"_{clip['id']}.wav"
        # Cut wide, then trim the silence off both ends: the transcription's
        # word times are close but not sample-exact, and a clip that starts
        # mid-syllable is worse than one with 30 ms of air.
        run(
            [
                str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y",
                "-ss", str(clip["start"]), "-to", str(clip["end"]), "-i", str(SRC),
                "-vn", "-ac", "1", "-ar", "48000",
                "-af",
                "silenceremove=start_periods=1:start_silence=0.03:start_threshold=-45dB:"
                "detection=peak,areverse,"
                "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB:"
                "detection=peak,areverse,"
                f"loudnorm=I={LUFS}:TP={PEAK}:LRA=11",
                str(raw),
            ]
        )
        for ext, args in (
            (".webm", ["-c:a", "libopus", "-b:a", "96k"]),
            (".m4a", ["-c:a", "aac", "-b:a", "128k"]),
        ):
            run(
                [str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-i", str(raw)]
                + args
                + [str(OUT / f"{clip['id']}{ext}")]
            )
        dur = measured_duration(OUT / f"{clip['id']}.webm")
        raw.unlink()
        manifest.append({**clip, "duration": dur})
        print(f"{clip['id']:<10} {dur:5.2f}s  {clip['text']}")

    (OUT / "event-lines.json").write_bytes(
        json.dumps(
            {
                "source": str(SRC.relative_to(ROOT)).replace("\\", "/"),
                "transcribed_with": "faster-whisper 1.2.1 (MIT), model small, int8 CPU",
                "loudness": f"{LUFS} LUFS integrated, {PEAK} dBTP",
                "clips": manifest,
            },
            indent=2,
        ).encode()
        + b"\n"
    )
    print(f"\nwrote {OUT}/event-lines.json")


if __name__ == "__main__":
    main()
