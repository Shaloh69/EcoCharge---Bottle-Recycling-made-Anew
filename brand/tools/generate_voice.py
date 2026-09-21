"""Generate the kiosk lines the source recording never said (brief 16 §3.5).

Two of them:

  V3  The first touch says "Hi, hello, how are you?" in Buer's voice. The
      source only ever says "Hi!" (0.37 s), which is why this is generated
      rather than cut.
  V4  Every line again in a male voice, played ONLY when the 1-in-100 suit
      mascot is the one on screen.

Tool: Chatterbox (Resemble AI), MIT licensed - code AND weights - which is
why it was chosen over the better-known XTTS-v2 (CPML, non-commercial: a
public pilot could not use it). It clones from a few seconds of reference
audio, runs offline, and needs no GPU. Recorded in
docs/design-reference/REFERENCES.md with its version.

It does NOT run in the repo's own Python: chatterbox pins torch==2.6.0 and
would downgrade the machine's torch. Make a throwaway venv instead:

    python -m venv voice-venv
    voice-venv/Scripts/python -m pip install chatterbox-tts "setuptools<81"
    voice-venv/Scripts/python brand/tools/generate_voice.py <ref.wav> buer

The `setuptools<81` is not optional. Chatterbox watermarks everything it
generates through resemble-perth, which imports `pkg_resources`; setuptools
81 removed it, perth swallows that ImportError and sets its watermarker class
to None, and the model then dies on "'NoneType' object is not callable" -
after loading two gigabytes of weights, and with **exit code 0**.

The reference for Buer is her own three cut lines (brand/audio/*.m4a)
concatenated - the same voice, the same recording, so the generated line
sits beside them without a seam.

Output goes to brand/audio/ as 48 kHz mono WAV, then the same loudnorm and
encode as event_audio.py, so every line matches at -16 LUFS.
"""

import pathlib
import subprocess
import sys

ROOT = pathlib.Path(__file__).resolve().parents[2]
AUDIO = ROOT / "brand/audio"
FFMPEG = (
    pathlib.Path.home()
    / "AppData/Local/Programs/Python/Python313/Lib/site-packages"
    / "imageio_ffmpeg/binaries/ffmpeg-win-x86_64-v7.1.exe"
)
LUFS, PEAK = -16, -1.5

# The line the kiosk says on the first touch, and the three it already has -
# regenerated in the male voice for V4 so the easter egg speaks the same words.
LINES = [
    {"id": "hello", "text": "Hi, hello, how are you?"},
    {"id": "welcome", "text": "Welcome to EcoCharge!"},
    {"id": "choose", "text": "Please select an option."},
    {"id": "goodbye", "text": "See you next time!"},
]


def encode(wav: pathlib.Path, stem: str) -> None:
    """Normalise and encode to the two formats the kiosk serves."""
    norm = wav.with_name(f"_{stem}_norm.wav")
    subprocess.run(
        [
            str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-i", str(wav),
            "-af",
            "silenceremove=start_periods=1:start_silence=0.03:start_threshold=-45dB:"
            "detection=peak,areverse,"
            "silenceremove=start_periods=1:start_silence=0.05:start_threshold=-45dB:"
            "detection=peak,areverse,"
            f"loudnorm=I={LUFS}:TP={PEAK}:LRA=11",
            "-ar", "48000", "-ac", "1", str(norm),
        ],
        check=True,
    )
    for ext, args in ((".webm", ["-c:a", "libopus", "-b:a", "96k"]),
                      (".m4a", ["-c:a", "aac", "-b:a", "128k"])):
        subprocess.run(
            [str(FFMPEG), "-hide_banner", "-loglevel", "error", "-y", "-i", str(norm)]
            + args + [str(AUDIO / f"{stem}{ext}")],
            check=True,
        )
    norm.unlink()
    wav.unlink()


def main() -> None:
    import torchaudio  # noqa: PLC0415 - only exists inside the voice venv

    if len(sys.argv) < 3:
        sys.exit(
            "usage: generate_voice.py <reference.wav|none> <buer|male> [line-id ...]\n"
            "  buer   clone the reference (her own cut lines) - the V3 line\n"
            "  male   the easter egg (V4): the SAME English words, generated\n"
            "         through the multilingual model conditioned on Arabic,\n"
            "         which is what gives the accent the brief asks for.\n"
            "         Pass 'none' as the reference to use the model's own voice."
        )
    ref_arg = sys.argv[1]
    voice = sys.argv[2]
    wanted = sys.argv[3:] or None
    reference = None if ref_arg == "none" else pathlib.Path(ref_arg)

    if reference is not None and not reference.exists():
        sys.exit(f"no reference at {reference}")
    if voice not in ("buer", "male"):
        sys.exit("voice must be 'buer' or 'male'")
    AUDIO.mkdir(parents=True, exist_ok=True)

    print("loading Chatterbox (first run downloads the weights)…")
    if voice == "male":
        from chatterbox.mtl_tts import ChatterboxMultilingualTTS  # noqa: PLC0415

        model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")
    else:
        from chatterbox.tts import ChatterboxTTS  # noqa: PLC0415

        model = ChatterboxTTS.from_pretrained(device="cpu")

    for line in LINES:
        if wanted and line["id"] not in wanted:
            continue
        # Buer only needs the one line she never said; the male voice needs
        # all four, suffixed so the player can pick them by mascot.
        if voice == "buer" and line["id"] != "hello":
            continue
        stem = line["id"] if voice == "buer" else f"{line['id']}-male"
        print(f"  {stem}: {line['text']!r}")
        kwargs = {}
        if reference is not None:
            kwargs["audio_prompt_path"] = str(reference)
        if voice == "male":
            # English words, Arabic conditioning: the accent the brief asks
            # for (user: "English, Arabic accent"), without needing a
            # reference recording of an Arabic-accented speaker.
            kwargs["language_id"] = "ar"
        wav = model.generate(line["text"], **kwargs)
        raw = AUDIO / f"_{stem}.wav"
        torchaudio.save(str(raw), wav, model.sr)
        encode(raw, stem)
        print(f"    wrote {stem}.webm / .m4a")

    print("done")


if __name__ == "__main__":
    main()
