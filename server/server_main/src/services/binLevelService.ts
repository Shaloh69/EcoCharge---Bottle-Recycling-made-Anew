/**
 * How full is the bin?
 *
 * ESP32-A reports raw ultrasonic distances; the percentage is derived HERE
 * rather than on the board, for the same reason the per-port calibration
 * multipliers live in settings: the bin's empty/full distances are physical
 * measurements that will be taken, re-taken and argued about at the bench, and
 * none of that should require reflashing a microcontroller.
 *
 * The one rule this module exists to enforce
 * ------------------------------------------
 * A sensor that is not echoing must read as UNKNOWN, never as 0% full.
 *
 * That is not hypothetical. On 2026-09-14, with the ultrasonics wired, all
 * three returned exactly 400.0 cm -- `ULTRASONIC_MAX_DISTANCE_CM`, the
 * firmware's no-echo timeout constant, not a distance. Mapped naively that
 * reads as "very far away", which for a downward-facing bin sensor means
 * "empty", and the kiosk would have cheerfully shown 0% full on a bin that
 * could be overflowing. The kiosk deposit page has in fact been rendering
 * `level={binLevel ?? 0}` against a value that never arrived at all.
 *
 * So: no echo -> null. Out-of-range -> null. Only a distance that is actually
 * inside the bin becomes a number.
 */

export interface UltrasonicReading {
  entrance_cm?: number;
  bin_top_cm?: number;
  bin_bot_cm?: number;
}

export interface BinLevel {
  /** 0-100, or null when the sensor cannot be believed. */
  percent: number | null;
  /** Why it is null, for the UI to say something honest. */
  status: "ok" | "no_echo" | "no_reading" | "out_of_range";
  /** The distance the percentage came from, for diagnostics. */
  distanceCm: number | null;
  almostFull: boolean;
  full: boolean;
}

function num(settings: Record<string, string>, key: string, fallback: number) {
  const raw = settings[key];
  if (raw === undefined) return fallback;
  const v = Number(raw);
  return Number.isFinite(v) ? v : fallback;
}

/**
 * A reading at or above the firmware's max distance is the no-echo timeout
 * value, not a measurement. Compared with a small tolerance because the value
 * makes a float round-trip through JSON.
 */
export function isNoEcho(cm: number, maxCm: number): boolean {
  return cm >= maxCm - 0.5;
}

export function binLevelFrom(
  ultrasonic: UltrasonicReading | null | undefined,
  settings: Record<string, string>,
): BinLevel {
  const maxCm = num(settings, "ultrasonic_max_cm", 400);
  const emptyCm = num(settings, "bin_empty_cm", 60);
  const fullCm = num(settings, "bin_full_cm", 12);
  const almostPct = num(settings, "bin_almost_full_pct", 80);
  const fullPct = num(settings, "bin_full_pct", 95);

  const unknown = (status: BinLevel["status"], distanceCm: number | null): BinLevel => ({
    percent: null,
    status,
    distanceCm,
    almostFull: false,
    full: false,
  });

  const cm = ultrasonic?.bin_top_cm;
  if (typeof cm !== "number" || !Number.isFinite(cm)) {
    return unknown("no_reading", null);
  }
  if (isNoEcho(cm, maxCm)) {
    return unknown("no_echo", cm);
  }
  // A distance further than "empty" or nearer than "full" means the geometry
  // constants are wrong or the sensor is seeing something else entirely. Both
  // are reasons to say nothing rather than to clamp and look confident. A
  // little slack each way absorbs ordinary measurement spread.
  if (cm > emptyCm * 1.5 || cm < fullCm * 0.5) {
    return unknown("out_of_range", cm);
  }

  // Distance shrinks as the bin fills: `emptyCm` maps to 0%, `fullCm` to 100%.
  const span = emptyCm - fullCm;
  const raw = span <= 0 ? 0 : ((emptyCm - cm) / span) * 100;
  const percent = Math.round(Math.max(0, Math.min(100, raw)));

  return {
    percent,
    status: "ok",
    distanceCm: cm,
    almostFull: percent >= almostPct,
    full: percent >= fullPct,
  };
}
