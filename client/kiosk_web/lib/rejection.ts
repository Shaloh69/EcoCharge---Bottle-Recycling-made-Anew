/**
 * Why a bottle was rejected, in words the person at the kiosk can act on.
 *
 * Added 2026-09-13 (checklist Phase D, auto-reject behaviour). Until then the
 * scan loop collapsed three different failures into one message, "Bottle not
 * recognised. Please try again.":
 *
 *   - the AI server was unreachable on every attempt — an outage, reported to
 *     the user as if their bottle were at fault;
 *   - the camera never found a bottle at all;
 *   - a bottle WAS found, but below the 0.5 accept floor.
 *
 * Those need different advice (wait and retry / place the bottle properly /
 * turn the label toward the camera), so they get different copy. Kept free of
 * React and Next imports so the classification is a plain, checkable function.
 */

export type RejectReason =
  | "nothing_detected"
  | "low_confidence"
  | "scanner_unavailable"
  | "bin_not_detected"
  | "bin_timeout";

/** One pass of the scan loop: it either reached the AI server or it did not. */
export type ScanAttempt =
  | { ok: true; detected: boolean; confidence: number }
  | { ok: false };

export interface ScanFailure {
  reason: RejectReason;
  /** Best confidence among attempts that found a bottle, 0..1; else null. */
  bestConfidence: number | null;
}

/**
 * Classify a scan loop that ended without an accepted bottle.
 *
 * Any attempt that reached the AI server outranks the ones that did not: if
 * even one frame was actually judged, the result is about the bottle, not the
 * scanner. Only when EVERY attempt failed is it an outage.
 */
export function classifyScanFailure(attempts: ScanAttempt[]): ScanFailure {
  const judged = attempts.filter(
    (a): a is Extract<ScanAttempt, { ok: true }> => a.ok,
  );

  if (judged.length === 0) {
    return { reason: "scanner_unavailable", bestConfidence: null };
  }

  const found = judged.filter((a) => a.detected);

  if (found.length > 0) {
    return {
      reason: "low_confidence",
      bestConfidence: Math.max(...found.map((a) => a.confidence)),
    };
  }

  return { reason: "nothing_detected", bestConfidence: null };
}

const REASONS: readonly RejectReason[] = [
  "nothing_detected",
  "low_confidence",
  "scanner_unavailable",
  "bin_not_detected",
  "bin_timeout",
];

/** Parse an untrusted query-string value; unknown values fall back to generic copy. */
export function parseRejectReason(value: string | null): RejectReason | null {
  return value && (REASONS as readonly string[]).includes(value)
    ? (value as RejectReason)
    : null;
}

export interface RejectionCopy {
  title: string;
  body: string;
  /** Label for the retry button. */
  action: string;
}

export function rejectionCopy(
  reason: RejectReason | null,
  bestConfidence: number | null,
  acceptConfidence: number,
): RejectionCopy {
  switch (reason) {
    case "scanner_unavailable":
      return {
        title: "Scanner unavailable",
        body:
          "The bottle scanner isn't responding right now, so nothing was checked. " +
          "Your bottle is being returned — this isn't a problem with your bottle. " +
          "Please try again in a moment.",
        action: "Try Again",
      };
    case "low_confidence": {
      const pct =
        bestConfidence === null ? null : Math.round(bestConfidence * 100);
      const needs = Math.round(acceptConfidence * 100);

      return {
        title: "Bottle not confirmed",
        body:
          (pct === null
            ? "We could see a bottle, but not clearly enough to accept it. "
            : `We could see a bottle, but only ${pct}% sure (needs ${needs}%). `) +
          "Make sure it's a plastic PET bottle, turn the label toward the camera, and try again.",
        action: "Try Again",
      };
    }
    case "nothing_detected":
      return {
        title: "No bottle detected",
        body:
          "The camera couldn't find a bottle. Place one plastic bottle on the conveyor " +
          "with the label facing the camera, then try again.",
        action: "Try Again",
      };
    case "bin_not_detected":
      return {
        title: "Bottle didn't reach the bin",
        body:
          "Your bottle was accepted, but the bin sensor didn't register it, so no credits " +
          "were awarded. If the bottle is stuck, please ask for assistance.",
        action: "Deposit Another",
      };
    case "bin_timeout":
      return {
        title: "Bin didn't confirm in time",
        body:
          "Your bottle was accepted, but the bin didn't confirm it in time, so no credits " +
          "were awarded. If the bottle is stuck, please ask for assistance.",
        action: "Deposit Another",
      };
    default:
      return {
        title: "Bottle Rejected",
        body: "Bottle does not meet requirements. Please try again.",
        action: "Try Again",
      };
  }
}
