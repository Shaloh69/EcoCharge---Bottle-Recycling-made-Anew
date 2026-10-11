import type { Alert } from "@/lib/api";

import { OFFLINE_AFTER_MS, spanSince, type Tone } from "@/lib/format";

/**
 * What the Alerts page says about each alert the server raised.
 *
 * The server's `/alerts` is not a history. It is worked out on every request
 * from two facts (silence for 2 minutes, a bin at or over its threshold), so
 * there is nothing to acknowledge or dismiss: an alert is gone the moment its
 * cause is. The page says that, rather than offering a button that could not
 * do anything.
 */
export type AlertKind = "offline" | "bin" | "other";

export interface AlertView {
  key: string;
  kind: AlertKind;
  tone: Tone;
  severity: string;
  /** What is wrong, in two or three words. */
  title: string;
  /** One sentence: how bad, and what a person should do about it. */
  detail: string;
  /** "Not heard for 22 h" / "Reading 22 h ago". */
  since: string;
  /** When it started or was read, for the absolute time under `since`. */
  at: string;
  /** The reading behind this alert is old, so it may no longer be true. */
  stale: boolean;
}

const SEVERITY: Record<string, { tone: Tone; rank: number; label: string }> = {
  critical: { tone: "bad", rank: 0, label: "Critical" },
  high: { tone: "bad", rank: 1, label: "High" },
  medium: { tone: "warn", rank: 2, label: "Medium" },
  low: { tone: "muted", rank: 3, label: "Low" },
};

export const severityLabel = (s: string) => SEVERITY[s]?.label ?? s;
export const severityTone = (s: string): Tone => SEVERITY[s]?.tone ?? "muted";
const rank = (s: string) => SEVERITY[s]?.rank ?? 99;

/**
 * The bin percentage the server put in its message ("... bin level is at 84%").
 * The API sends only text for this, not the number; the server decided the
 * severity from that same reading, so this is the figure the severity was
 * judged on. `null` when the wording ever changes, so the sentence simply
 * drops the number rather than printing a wrong one.
 */
function binLevelOf(message: string): number | null {
  const m = /(\d{1,3})\s*%/.exec(message);

  return m ? Math.min(100, Number(m[1])) : null;
}

const abs = (iso: string) => {
  const d = new Date(iso);

  return Number.isNaN(d.getTime())
    ? ""
    : d.toLocaleString("en", {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      });
};

/**
 * @param neverSeen the kiosk list says `last_seen_at` is null. The alert's own
 *   timestamp is then the kiosk's creation time, and "not heard for 3 days"
 *   would claim a silence that never began.
 */
export function describeAlert(
  a: Alert,
  now = Date.now(),
  neverSeen = false,
): AlertView {
  const span = spanSince(a.timestamp, now);
  const key = `${a.kiosk_id}-${a.type}`;
  const at = abs(a.timestamp);

  if (a.type === "offline") {
    return {
      key,
      kind: "offline",
      tone: severityTone(a.severity),
      severity: a.severity,
      title: "Not reporting",
      detail: neverSeen
        ? "It has never sent a reading. Check that it is powered and connected."
        : "Nothing has arrived from it. Check its power and network.",
      since: neverSeen
        ? "Never heard"
        : span
          ? `Not heard for ${span}`
          : "Not heard lately",
      at: neverSeen ? "" : at,
      stale: false,
    };
  }

  if (a.type === "bin_full") {
    const level = binLevelOf(a.message);
    const full = a.severity === "critical";
    // A bin alert is judged from the LAST reading, however old. If the kiosk has
    // gone quiet, that reading says nothing about the bin today.
    const stale = now - new Date(a.timestamp).getTime() > OFFLINE_AFTER_MS;
    const lead =
      level != null
        ? `The bin is ${level}% full.`
        : full
          ? "The bin is full."
          : "The bin is nearly full.";
    const ask = full
      ? "Empty it so people can keep depositing."
      : "Empty it soon.";

    return {
      key,
      kind: "bin",
      tone: severityTone(a.severity),
      severity: a.severity,
      title: full ? "Bin is full" : "Bin is filling up",
      detail: stale
        ? `${lead} That reading is old, so the bin may be different now.`
        : `${lead} ${ask}`,
      since:
        span === "under a minute"
          ? "Reading just now"
          : span
            ? `Reading ${span} ago`
            : "Latest reading",
      at,
      stale,
    };
  }

  // The controller board (ESP32-A), from services/boardHealthService.ts on the
  // API. "Missing" is the specific reason a kiosk is not reporting, so it
  // files under the same filter and the server drops the generic alert.
  if (a.type === "board_missing") {
    return {
      key,
      kind: "offline",
      tone: severityTone(a.severity),
      severity: a.severity,
      title: "Controller board not answering",
      detail:
        "The kiosk PC cannot find it on any USB port. Unplug its USB cable and plug it back in; a restart from here will not bring it back.",
      since: span ? `Missing for ${span}` : "Missing",
      at,
      stale: false,
    };
  }

  if (a.type === "board_restarting") {
    // The server's sentence carries the count and the reset reason.
    const body = a.message.replace(/^Kiosk ".*?"'s controller board /, "It ");

    return {
      key,
      kind: "other",
      tone: severityTone(a.severity),
      severity: a.severity,
      title: "Controller board keeps restarting",
      detail: body,
      since: span ? `Since ${span} ago` : "",
      at,
      stale: false,
    };
  }

  // A kind the server may add later: show its own words, never a guess.
  return {
    key,
    kind: "other",
    tone: severityTone(a.severity),
    severity: a.severity,
    title: a.message,
    detail: "",
    since: span ? `${span} ago` : "",
    at,
    stale: false,
  };
}

/** Worst first, then by kiosk name ("Kiosk 2" before "Kiosk 10"), then kind. */
export function sortAlerts(list: Alert[]): Alert[] {
  return [...list].sort(
    (a, b) =>
      rank(a.severity) - rank(b.severity) ||
      a.kiosk_name.localeCompare(b.kiosk_name, undefined, { numeric: true }) ||
      a.type.localeCompare(b.type),
  );
}
