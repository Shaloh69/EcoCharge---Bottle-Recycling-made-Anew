import type { Messages } from "./i18n/messages/en";

import en from "./i18n/messages/en";
import { fmt } from "./i18n/fmt";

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
  // The active language's catalog. Defaults to English so this stays a pure
  // function callers and tests can use without a React context.
  m: Messages = en,
): RejectionCopy {
  const r = m.reject;

  switch (reason) {
    case "scanner_unavailable":
      return { ...r.scannerUnavailable };
    case "low_confidence": {
      const pct =
        bestConfidence === null ? null : Math.round(bestConfidence * 100);
      const needs = Math.round(acceptConfidence * 100);

      return {
        title: r.lowConfidence.title,
        body:
          (pct === null
            ? r.lowConfidence.bodyUnknown
            : fmt(r.lowConfidence.bodyPct, { pct, needs })) +
          r.lowConfidence.advice,
        action: r.lowConfidence.action,
      };
    }
    case "nothing_detected":
      return { ...r.nothingDetected };
    case "bin_not_detected":
      return { ...r.binNotDetected };
    case "bin_timeout":
      return { ...r.binTimeout };
    default:
      return { ...r.generic };
  }
}
