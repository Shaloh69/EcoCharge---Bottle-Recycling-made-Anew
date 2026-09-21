"use client";
import { readSound } from "@/lib/sound";

/**
 * The kiosk's voice (brief 16 §3.5 V3, V4).
 *
 * Five lines. Three are cut from `event-voice-lines-source.mp4` by
 * `brand/tools/event_audio.py`; the other two exist only in the easter-egg voice
 * and are generated (`brand/tools/generate_voice.py`). Each plays on its own
 * event from the K3 matrix (docs/design-reference/KIOSK-EVENTS.md):
 *
 *   intro    the suit mascot introduces himself on the idle screen (easter-egg
 *            voice ONLY; user, 2026-09-22)
 *   hello    the first touch on /start (the easter-egg voice ONLY)
 *   welcome  a visit has just started (the phone linked)
 *   choose   the hub, with something to choose
 *   goodbye  a receipt - the visit is over
 *
 * Three rules, all from the brief:
 *  - **Never two at once.** Starting a line stops whatever was speaking; the
 *    kiosk is in a corridor, not a cinema.
 *  - **Only when the machine is allowed to speak.** `/diag`'s setting decides
 *    (lib/sound.ts), and the machine ships muted, so silence is the default
 *    everywhere until someone turns it on at the machine.
 *  - **The voice follows the mascot on screen** (V4). With the 1-in-100 suit
 *    mascot up, every line is the same English words in the male voice; the
 *    other 99 times it is Buer. The voice never rolls on its own - the caller
 *    passes the mascot the screen already drew.
 *
 * `hello` ("Hi, hello, how are you?") and `intro` exist ONLY in the easter-egg
 * voice (user, 2026-09-22): Buer has neither, so asking for one in her voice is
 * a no-op rather than a request for a file that does not exist. A missing file is
 * never an error either: until a generated line exists the kiosk is simply
 * silent for it. Nothing here ever throws into a render.
 */

/** The suit mascot's name and sign-off, exactly as generated and as shown on screen. */
export const INTRO_TEXT = "I am Bryle Pactoress, yessir!";

export type LineId = "intro" | "hello" | "welcome" | "choose" | "goodbye";
/** Which mascot is on screen; the voice follows it, it does not choose. */
export type Voice = "buer" | "easterEgg";

const FILE: Record<Voice, string> = { buer: "", easterEgg: "-male" };

let current: HTMLAudioElement | null = null;

/** Stop whatever is speaking. Called on a touch, and before any new line. */
export function stopSpeech(): void {
  if (!current) return;
  try {
    current.pause();
    current.currentTime = 0;
  } catch {
    /* a detached element is already as stopped as it needs to be */
  }
  current = null;
}

/**
 * Say one line, if this machine is allowed to speak. Safe to call during an
 * effect: it never throws, and a browser that refuses to autoplay just leaves
 * the kiosk silent (Edge is launched with --autoplay-policy=... by
 * ops/kiosk_autorun.ps1 for exactly this reason).
 */
export function playLine(id: LineId, voice: Voice = "buer"): void {
  if (typeof window === "undefined") return;
  if ((id === "hello" || id === "intro") && voice === "buer") return; // hers do not exist
  const sound = readSound();

  if (sound.muted) return;
  stopSpeech();
  try {
    const el = new Audio(`/brand/audio/${id}${FILE[voice]}.webm`);

    el.volume = Math.min(1, Math.max(0, sound.volume));
    current = el;
    el.addEventListener("ended", () => {
      if (current === el) current = null;
    });
    void el.play().catch(() => {
      // Autoplay refused, or the file is not there (the generated lines may
      // not exist yet). Silence is the correct outcome either way.
      if (current === el) current = null;
    });
  } catch {
    current = null;
  }
}
