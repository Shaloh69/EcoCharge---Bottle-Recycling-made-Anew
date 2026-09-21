"""Keep the best generated take of each easter-egg voice line (brief 16 §3.5 V4).

generate_voice.py --tries N writes N seeded candidates per line into
brand/audio/_candidates/. Sampling is random, so one take is not reliable: on
2026-09-22 a single run gave "He selects an auction." for "Please select an
option." and two lines whose pitch measured in the female range.

This scores every candidate (and the take already in brand/audio/) on the two
things a machine CAN judge, and promotes the best one that passes both:

  words  the transcription (faster-whisper, MIT) must match the intended line
  pitch  median f0 must be male-range (check_voice.median_f0, < 165 Hz)

It cannot judge the accent, and says so: whether a line sounds Arabic-accented
is for a person to decide by listening once. A line with no candidate that
passes both is reported FAILED and nothing is overwritten.

Runs in the REPO's python (faster-whisper + numpy), not the voice venv:

    python brand/tools/pick_voice.py            # every line
    python brand/tools/pick_voice.py intro      # just one
"""

import difflib
import pathlib
import re
import shutil
import sys

HERE = pathlib.Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

import check_voice as cv  # noqa: E402  (same folder)

AUDIO = HERE.parents[1] / "brand/audio"
CANDIDATES = AUDIO / "_candidates"

EXPECTED = {
    "hello": "Hi, hello, how are you?",
    "intro": "I am Bryle Pactoress, yessir!",
    "welcome": "Welcome to EcoCharge!",
    "choose": "Please select an option.",
    "goodbye": "See you next time!",
}
MALE_MAX_HZ = 165  # the cut check_voice.py already uses
WORDS_MIN = 0.9


def norm(text: str) -> str:
    """Letters only; whisper hears 'EcoCharge' as 'Echo Charge', which is fine."""
    text = re.sub(r"[^a-z ]", "", text.lower()).replace("echo", "eco")
    return text.replace(" ", "")


def words_ok(line: str, expected: str, said: str) -> tuple[bool, float]:
    """Do the words come back right? `intro` is judged on its fixed words only.

    A name the model has never seen ("Bryle Pactoress") is transcribed by ear
    ("Bri Pack to Rus"), so a whole-line match would fail every good take. The
    intro must instead OPEN "I am" and END "yes sir" (both machine-checkable) and
    match loosely overall. Whether the NAME is pronounced right is for a person.
    """
    ratio = difflib.SequenceMatcher(None, norm(expected), norm(said)).ratio()
    if line != "intro":
        return ratio >= WORDS_MIN, ratio
    heard = norm(said)
    opens = heard.startswith(("iam", "im"))
    tail = heard[-8:]
    ends = "yes" in tail and any(t in tail for t in ("sir", "ser", "sur"))

    return ratio >= 0.7 and opens and ends, ratio


def main() -> None:
    from faster_whisper import WhisperModel  # noqa: PLC0415

    model = WhisperModel("small", device="cpu", compute_type="int8")
    tmp = AUDIO / "_pick.wav"
    exit_code = 0

    only = sys.argv[1:]  # optional: judge just these line ids, e.g. `pick_voice.py intro`
    for line, expected in EXPECTED.items():
        if only and line not in only:
            continue
        files = sorted(CANDIDATES.glob(f"{line}-male-s*.webm")) if CANDIDATES.exists() else []
        current = AUDIO / f"{line}-male.webm"
        if current.exists():
            files.insert(0, current)
        if not files:
            print(f"{line}: no takes at all")
            exit_code = 1
            continue

        scored = []
        for f in files:
            cv.to_wav(f, tmp)
            segs, _ = model.transcribe(str(tmp), language="en", vad_filter=False)
            said = " ".join(s.text.strip() for s in segs).strip()
            f0 = cv.median_f0(tmp)
            words, ratio = words_ok(line, expected, said)
            ok = words and f0 is not None and f0 < MALE_MAX_HZ
            scored.append((ok, ratio, f0, f, said))
            mark = "PASS" if ok else "fail"
            print(f"  {mark}  {f.name:<24} f0={f0 and round(f0):>4}Hz  words={ratio:.2f}  said={said!r}")

        passing = [s for s in scored if s[0]]
        if not passing:
            print(f"{line}: FAILED - no take says the right words in a male register")
            exit_code = 1
            continue
        _, _, _, best, _ = max(passing, key=lambda s: (s[1], -(s[2] or 0)))
        print(f"{line}: keeping {best.name}")
        if best.parent == CANDIDATES:
            for ext in (".webm", ".m4a"):
                shutil.copyfile(best.with_suffix(ext), AUDIO / f"{line}-male{ext}")

    tmp.unlink(missing_ok=True)
    print("\nNote: accent is NOT checked here - only a person can judge that.")
    sys.exit(exit_code)


if __name__ == "__main__":
    main()
