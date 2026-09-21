"""Generate the Arabic-accented voice for the 1-in-100 easter egg (brief 16 §3.5 V4).

Every kiosk voice line again, in a male voice with an Arabic accent, played
ONLY when the suit mascot has been rolled onto the screen. Buer's voice is never
generated: her lines are the three cut from the source recording, and the
"Hi, hello, how are you?" first-touch line exists ONLY in this Arabic-accented
voice (user, 2026-09-22) - Buer has no such line.

Tool: Chatterbox (Resemble AI), MIT licensed - code AND weights - which is
why it was chosen over the better-known XTTS-v2 (CPML, non-commercial: a
public pilot could not use it). It runs offline and needs no GPU. Recorded in
docs/design-reference/REFERENCES.md with its version.

The accent: the same ENGLISH words, generated through the multilingual model
conditioned on Arabic (`language_id="ar"`), with the model's own voice. That is
what the brief asks for ("English, Arabic accent") without needing a recording
of an Arabic-accented speaker. NO SCRIPT CAN JUDGE THE ACCENT: check_voice.py
transcribes each line back and measures its pitch, but a person has to listen.

It does NOT run in the repo's own Python: chatterbox pins torch==2.6.0 and
would downgrade the machine's torch. Make a throwaway venv on the big drive
(C: is nearly full) and keep pip's cache out of C:

    python -m venv D:/Projects-Shem/voice-venv
    D:/Projects-Shem/voice-venv/Scripts/python -m pip install --no-cache-dir chatterbox-tts "setuptools<81"
    D:/Projects-Shem/voice-venv/Scripts/python brand/tools/generate_voice.py

The `setuptools<81` is not optional. Chatterbox watermarks everything it
generates through resemble-perth, which imports `pkg_resources`; setuptools
81 removed it, perth swallows that ImportError and sets its watermarker class
to None, and the model then dies on "'NoneType' object is not callable" -
after loading two gigabytes of weights, and with **exit code 0**. Read for the
"wrote <line>-male.webm" lines, not the exit code.

It also needs ~4 GB of free RAM: with 0.7 GB free the OS refused to map the
2 GB weights twice (Windows error 1455, "the paging file is too small").

Output goes to brand/audio/ as 48 kHz mono WAV, then the same loudnorm and
encode as event_audio.py, so every line matches at -16 LUFS.

    generate_voice.py                       all five lines, one take each
    generate_voice.py hello choose          only these
    generate_voice.py --tries 4 choose      4 seeded candidates of `choose` into
                                            brand/audio/_candidates/ (git-ignored)
    generate_voice.py --tries 8 --from 6 --temp 0.6 intro
                                            8 MORE candidates (seeds 6-13) so the first
                                            six are kept, at a lower sampling temperature
                                            (default 0.8): steadier words, less variety

One take is not reliable: sampling is random, and on 2026-09-22 a single run gave
a line whose words came back as "He selects an auction." and two that measured
in the female pitch range. So generate candidates, then let
brand/tools/pick_voice.py keep one that says the right words in a male register
(both machine-checkable) - and a person still listens for the accent.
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

# The five kiosk lines. `hello` and `intro` are the two the recording never said,
# and the two with no Buer version at all. `intro` is the suit mascot's own
# introduction on the idle screen (user, 2026-09-22: "I am Bryle Pactoress yessir!!!
# thats the Line"); the comma keeps the name and the sign-off apart.
LINES = [
    {"id": "hello", "text": "Hi, hello, how are you?"},
    {"id": "intro", "text": "I am Bryle Pactoress, yessir!"},
    {"id": "welcome", "text": "Welcome to EcoCharge!"},
    {"id": "choose", "text": "Please select an option."},
    {"id": "goodbye", "text": "See you next time!"},
]


def encode(wav: pathlib.Path, stem: str, out_dir: pathlib.Path = AUDIO) -> None:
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
            + args + [str(out_dir / f"{stem}{ext}")],
            check=True,
        )
    norm.unlink()
    wav.unlink()


def main() -> None:
    import torch  # noqa: PLC0415 - only exists inside the voice venv
    import torchaudio  # noqa: PLC0415

    args = sys.argv[1:]
    tries = 1
    if "--tries" in args:
        i = args.index("--tries")
        tries = int(args[i + 1])
        del args[i : i + 2]
    first = 0
    if "--from" in args:
        i = args.index("--from")
        first = int(args[i + 1])
        del args[i : i + 2]
    temp = 0.8  # the model's own default
    if "--temp" in args:
        i = args.index("--temp")
        temp = float(args[i + 1])
        del args[i : i + 2]
    wanted = args or None
    known = {line["id"] for line in LINES}
    if wanted and not set(wanted) <= known:
        sys.exit(f"unknown line id(s) {sorted(set(wanted) - known)}; known: {sorted(known)}")
    AUDIO.mkdir(parents=True, exist_ok=True)

    print("loading Chatterbox multilingual (first run downloads the weights)...")
    from chatterbox.mtl_tts import ChatterboxMultilingualTTS  # noqa: PLC0415

    model = ChatterboxMultilingualTTS.from_pretrained(device="cpu")

    for line in LINES:
        if wanted and line["id"] not in wanted:
            continue
        stem = f"{line['id']}-male"
        print(f"  {stem}: {line['text']!r}")
        for k in range(tries):
            out_dir, name = AUDIO, stem
            if tries > 1:
                # Candidates: a fixed seed each, so a good one can be reproduced.
                torch.manual_seed(1000 + first + k)
                out_dir = AUDIO / "_candidates"
                out_dir.mkdir(exist_ok=True)
                name = f"{stem}-s{first + k}"
            # English words, Arabic conditioning: the accent the brief asks for.
            wav = model.generate(line["text"], language_id="ar", temperature=temp)
            raw = out_dir / f"_{name}.wav"
            torchaudio.save(str(raw), wav, model.sr)
            encode(raw, name, out_dir)
            print(f"    wrote {name}.webm / .m4a")

    print("done")


if __name__ == "__main__":
    main()
