/**
 * Is a kiosk's controller board (ESP32-A) healthy, as far as anyone can tell
 * from outside it?
 *
 * Why this exists: ESP32-A crash-looped three times (2026-09-17..19,
 * 09-30..10-01, 10-11..12), each for hours, and nothing said so. Telemetry
 * kept arriving between crashes, so the kiosk looked online, and the only
 * trace was a bare `boot` line in a log on the kiosk PC. The third loop ended
 * with the board going silent altogether, which needs a person to unplug and
 * replug it.
 *
 * Two facts arrive through POST /api/devices/events:
 *   - `boot`, which the board sends on every start. Since A 5.11.0 it carries
 *     `rst` (what reset the chip) and `crashes` (crash resets in a row, kept in
 *     RTC memory, so it counts even when a boot line was lost).
 *   - `controller_missing` / `controller_back`, which the BRIDGE sends when it
 *     cannot find the board on any serial port. Only the bridge can say this:
 *     a board that is gone sends nothing at all.
 *
 * Kept in memory on purpose. Both alerts are about the last few minutes, and
 * after an API restart they rebuild from the next boot or the bridge's next
 * report (it repeats every minute while the board is missing).
 */

/** Boots within this window that make a crash loop. */
export const BOOT_WINDOW_MS = 10 * 60 * 1000;
/**
 * One boot is a replug, two or three are a bench session with a reflash. The
 * three loops ran at roughly 6, 30 and 55 boots per ten minutes.
 */
export const BOOT_LOOP_COUNT = 4;
/** The board's own count of crash resets in a row that also makes a loop. */
export const CRASH_STREAK_LOOP = 3;
/**
 * The bridge repeats `controller_missing` every minute. Past this, the report
 * is stale: the bridge itself has stopped, and the plain "not reporting"
 * alert is the honest one again.
 */
export const MISSING_FRESH_MS = 3 * 60 * 1000;

export interface BoardHealth {
  boots: number[];
  lastReset: string | null;
  crashStreak: number | null;
  missingSince: number | null;
  missingReportedAt: number | null;
}

const EMPTY: BoardHealth = {
  boots: [],
  lastReset: null,
  crashStreak: null,
  missingSince: null,
  missingReportedAt: null,
};

const state = new Map<number, BoardHealth>();

function get(kioskId: number): BoardHealth {
  return state.get(kioskId) ?? { ...EMPTY, boots: [] };
}

/** Test seam only. */
export function _resetBoardHealth() {
  state.clear();
}

/**
 * Record one board event. Returns true when the event was one of ours, so the
 * route knows it was handled.
 */
export function recordBoardEvent(
  kioskId: number,
  body: Record<string, unknown>,
  now = Date.now(),
): boolean {
  const h = get(kioskId);

  if (body.t === "boot") {
    h.boots = [...h.boots.filter((t) => now - t < BOOT_WINDOW_MS), now];
    h.lastReset = typeof body.rst === "string" ? body.rst.slice(0, 20) : null;
    h.crashStreak = typeof body.crashes === "number" ? body.crashes : null;
    // A board that just booted is, by definition, not missing.
    h.missingSince = null;
    h.missingReportedAt = null;
  } else if (body.t === "controller_missing") {
    const secs = typeof body.missing_s === "number" ? body.missing_s : 0;

    h.missingSince ??= now - Math.max(0, secs) * 1000;
    h.missingReportedAt = now;
  } else if (body.t === "controller_back") {
    h.missingSince = null;
    h.missingReportedAt = null;
  } else {
    return false;
  }
  state.set(kioskId, h);

  return true;
}

export interface BoardAlert {
  type: "board_restarting" | "board_missing";
  severity: "high";
  message: string;
  timestamp: Date;
}

/** The plain-words name for a reset reason the board sends. */
export function describeReset(rst: string | null): string | null {
  switch (rst) {
    case "panic":
      return "it crashed";
    case "int_wdt":
    case "task_wdt":
    case "wdt":
      return "it froze and its watchdog restarted it";
    case "brownout":
      return "its power dipped";
    case "power_on":
    case "external":
      return "it was powered on";
    case null:
      return null;
    default:
      return "an unexpected reset";
  }
}

/** What, if anything, a person needs to hear about this kiosk's board. */
export function boardAlerts(
  kioskId: number,
  kioskName: string,
  now = Date.now(),
): BoardAlert[] {
  const h = state.get(kioskId);

  if (!h) return [];
  const out: BoardAlert[] = [];

  if (h.missingReportedAt !== null && now - h.missingReportedAt < MISSING_FRESH_MS) {
    out.push({
      type: "board_missing",
      severity: "high",
      message:
        `Kiosk "${kioskName}"'s controller board is not answering on any USB port. ` +
        "Unplug its USB cable and plug it back in; a software reset will not bring it back.",
      timestamp: new Date(h.missingSince ?? h.missingReportedAt),
    });
  }

  const recent = h.boots.filter((t) => now - t < BOOT_WINDOW_MS);
  const streak = h.crashStreak ?? 0;

  if (recent.length >= BOOT_LOOP_COUNT || (recent.length > 0 && streak >= CRASH_STREAK_LOOP)) {
    const why = describeReset(h.lastReset);

    out.push({
      type: "board_restarting",
      severity: "high",
      message:
        `Kiosk "${kioskName}"'s controller board restarted ${recent.length} ` +
        `time${recent.length === 1 ? "" : "s"} in 10 minutes` +
        (streak > 0 ? `, ${streak} crash${streak === 1 ? "" : "es"} in a row` : "") +
        (why ? ` (last time ${why})` : "") +
        ". Check its wiring: it should be grounded only through its USB cable.",
      timestamp: new Date(recent[0]),
    });
  }

  return out;
}

/** True while the bridge says the board is gone - the specific cause of silence. */
export function boardMissing(kioskId: number, now = Date.now()): boolean {
  const h = state.get(kioskId);

  return (
    !!h && h.missingReportedAt !== null && now - h.missingReportedAt < MISSING_FRESH_MS
  );
}
