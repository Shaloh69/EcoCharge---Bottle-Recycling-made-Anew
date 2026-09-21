"""Check a generated voice line without being able to hear it.

Two things a machine can judge, and one it cannot:

  words  transcribed back with faster-whisper (MIT). A line that says the
         wrong thing is the failure that matters most, and it is the one a
         person skimming a waveform would miss.
  pitch  median fundamental frequency, by autocorrelation. Roughly: a male
         voice sits near 85-165 Hz, a female one near 165-255 Hz. This is
         what tells us the easter-egg lines really came out male-register
         without listening to them.
  ACCENT No. Whether V4's lines actually sound Arabic-accented is a
         judgement only a person can make - this script cannot, and says so
         rather than implying the check passed.

Runs in the REPO's python (faster-whisper + numpy), not the voice venv.

    python brand/tools/check_voice.py brand/audio/*.webm
"""

import pathlib
import subprocess
import sys
import wave

FFMPEG = (
    pathlib.Path.home()
    / "AppData/Local/Programs/Python/Python313/Lib/site-packages"
    / "imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe"
)
SR = 16000


def to_wav(src: pathlib.Path, dst: pathlib.Path) -> None:
    subprocess.run(
        [str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-i", str(src),
         "-ac", "1", "-ar", str(SR), str(dst)],
        check=True,
    )


def median_f0(path: pathlib.Path) -> float | None:
    """Median pitch over the voiced frames, by autocorrelation."""
    import numpy as np

    with wave.open(str(path)) as w:
        a = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16)
    x = a.astype(np.float32) / 32768
    if x.size < SR // 4:
        return None
    lo, hi = SR // 300, SR // 70  # 70-300 Hz search window
    win, hop = 1024, 256
    f0s = []

    for i in range(0, len(x) - win, hop):
        frame = x[i : i + win]
        if float(np.sqrt(np.mean(frame**2))) < 0.02:
            continue  # silence
        frame = frame - frame.mean()
        c = np.correlate(frame, frame, mode="full")[win - 1 :]
        if c[0] <= 0:
            continue
        seg = c[lo:hi]
        if seg.size == 0:
            continue
        lag = int(np.argmax(seg)) + lo
        # Reject frames with no real periodicity (unvoiced consonants).
        if c[lag] / c[0] < 0.3:
            continue
        f0s.append(SR / lag)

    return float(np.median(f0s)) if f0s else None


def main() -> None:
    files = [pathlib.Path(p) for p in sys.argv[1:]]
    if not files:
        sys.exit("usage: check_voice.py <audio> [audio ...]")

    from faster_whisper import WhisperModel

    model = WhisperModel("small", device="cpu", compute_type="int8")
    tmp = pathlib.Path(files[0]).parent / "_check.wav"

    for f in files:
        if not f.exists():
            print(f"{f.name:<22} MISSING")
            continue
        to_wav(f, tmp)
        segs, _ = model.transcribe(str(tmp), language="en", vad_filter=False)
        said = " ".join(s.text.strip() for s in segs).strip()
        f0 = median_f0(tmp)
        register = "?" if f0 is None else "male-range" if f0 < 165 else "female-range"
        print(f"{f.name:<22} f0={f0 and round(f0)}Hz {register:<12} said={said!r}")

    tmp.unlink(missing_ok=True)
    print("\nNote: accent is NOT checked here - only a person can judge that.")


if __name__ == "__main__":
    main()
