"use client";

import { useEffect, useState } from "react";

/**
 * The mascot roll (docs/planning/16-ui-overhaul-brief.md §3.4, R8).
 *
 * Buer (the maid) is the mascot. The suit mascot is the easter egg: 1 in 100.
 *  - One roll per APPEARANCE (a mount), never per render: it must not flip
 *    while someone is looking at it.
 *  - Cryptographic randomness, and no modulo bias: 2^32 is not a multiple of
 *    100, so values past the last whole multiple are re-drawn.
 *  - A force switch, because a 1% event cannot be screenshot-verified
 *    otherwise: `?mascot=male` (or `easter-egg`) and `?mascot=default`.
 *
 * The voice follows this roll (V4): whatever plays on a screen asks the
 * screen's mascot, it never rolls its own.
 */
export type Mascot = "buer" | "easterEgg";

export const EASTER_EGG_ONE_IN = 100;

const LIMIT = Math.floor(0x1_0000_0000 / EASTER_EGG_ONE_IN) * EASTER_EGG_ONE_IN;

export function rollMascot(): Mascot {
  const buf = new Uint32Array(1);

  do {
    crypto.getRandomValues(buf);
  } while (buf[0] >= LIMIT);

  return buf[0] % EASTER_EGG_ONE_IN === 0 ? "easterEgg" : "buer";
}

export function forcedMascot(search: string): Mascot | null {
  const v = new URLSearchParams(search).get("mascot");

  if (v === "male" || v === "easter-egg") return "easterEgg";
  if (v === "default" || v === "buer") return "buer";

  return null;
}

/**
 * The mascot for this appearance. `null` until mounted: rolling during
 * server render would hand the server and the browser different answers
 * (a hydration mismatch), so pages keep the mascot's region invisible until
 * the roll is in - the entrance animation covers the one frame this takes.
 */
export function useMascot(): Mascot | null {
  const [mascot, setMascot] = useState<Mascot | null>(null);

  useEffect(() => {
    setMascot(forcedMascot(window.location.search) ?? rollMascot());
  }, []);

  return mascot;
}
