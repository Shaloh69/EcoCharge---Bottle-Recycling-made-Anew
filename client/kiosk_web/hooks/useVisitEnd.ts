"use client";
import { useEffect, useRef, useState } from "react";

import { endKioskSession, leaveToStart } from "@/lib/api";

/** Outlasts a double mount's first copy; see the effect below. */
const VISIT_END_DELAY_MS = 350;

/** How long a receipt stays up before the screen goes home by itself. */
export const RECEIPT_RETURN_S = 15;

/**
 * For a screen that is the END of a visit - both receipts (brief §11b K2).
 *
 * `snapshot` runs first, while the session still exists: read what the screen
 * needs to show (from sessionStorage, or one last API call) into state. Then
 * the visit is ended at once - not when the person taps "Thank you" - so
 * someone who walks away from a receipt leaves nothing behind. Returns the
 * seconds left on the visible countdown; at zero the screen goes home.
 */
export function useVisitEnd(
  snapshot: () => Promise<void> | void,
  seconds = RECEIPT_RETURN_S,
): number {
  const [left, setLeft] = useState(seconds);
  const snapshotRef = useRef(snapshot);

  useEffect(() => {
    let cancelled = false;

    // A short wait before the snapshot. Found 2026-10-03: while KioskRoot
    // still played route EXITS, the exiting layer rendered this page too, and
    // against a fast API that invisible copy ended the visit and cleared
    // storage before the real one read it (the receipt showed "—"). The exits
    // are gone now (KioskRoot); this stays as a cheap guard against any
    // double mount, React's dev StrictMode included.
    const start = setTimeout(() => {
      void (async () => {
        try {
          await snapshotRef.current();
        } catch {
          /* a receipt with missing figures still has to end the visit */
        }
        // Skipped by an unmounted copy (the exit above, or React's dev-mode
        // double mount), whose live twin ends it.
        if (!cancelled) await endKioskSession();
      })();
    }, VISIT_END_DELAY_MS);

    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);

    return () => {
      cancelled = true;
      clearTimeout(start);
      clearInterval(tick);
    };
  }, []);

  useEffect(() => {
    if (left === 0) void leaveToStart();
  }, [left]);

  return left;
}
