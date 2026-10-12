/** "just now", "5 min ago", "3 h ago", or a short date. Never throws on junk. */
export function timeAgo(iso: string | null | undefined, now = Date.now()) {
  if (!iso) return "never";
  const t = new Date(iso).getTime();

  if (Number.isNaN(t)) return "unknown";
  const s = Math.max(0, Math.round((now - t) / 1000));

  if (s < 45) return "just now";
  if (s < 3600) return `${Math.max(1, Math.round(s / 60))} min ago`;
  if (s < 86400) return `${Math.round(s / 3600)} h ago`;

  return new Date(t).toLocaleDateString("en", {
    month: "short",
    day: "numeric",
  });
}

/** How long, as a phrase that follows "for": "3 min", "22 h", "4 days". Never throws on junk. */
export function spanSince(iso: string | null | undefined, now = Date.now()) {
  const t = iso ? new Date(iso).getTime() : NaN;

  if (Number.isNaN(t)) return null;
  const s = Math.max(0, Math.round((now - t) / 1000));

  if (s < 60) return "under a minute";
  if (s < 3600) return `${Math.round(s / 60)} min`;
  if (s < 86400) return `${Math.round(s / 3600)} h`;
  const days = Math.round(s / 86400);

  return days === 1 ? "1 day" : `${days} days`;
}

/** "Sep 22, 6:29 PM" - compact enough for a dense table column. Never throws on junk. */
export function shortDateTime(iso: string | null | undefined) {
  if (!iso) return "—";
  const t = new Date(iso);

  if (Number.isNaN(t.getTime())) return "unknown";

  return t.toLocaleString("en", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

export type Tone = "ok" | "warn" | "bad" | "muted";

/**
 * Bin-level tone, with the thresholds the server's alert logic uses (mandate
 * §3, so the console never invents its own): green below 80, amber 80-94, red
 * from 95. `null` is "no reading", which is NOT the same as an empty bin.
 */
export function binTone(level: number | null | undefined): Tone {
  if (level == null) return "muted";
  const pct = Math.round(level);

  if (pct >= 95) return "bad";
  if (pct >= 80) return "warn";

  return "ok";
}

/** The server raises its own "offline" alert after 2 minutes of silence; the
 *  console judges a kiosk by the same rule. */
export const OFFLINE_AFTER_MS = 120_000;

/**
 * A kiosk's status as it should be SHOWN. The `status` column is only as fresh
 * as whoever last wrote it: seen live on 2026-09-22, it said "online" for a
 * kiosk last seen 22 hours earlier, while the server's own alert said "offline
 * for more than 2 minutes" - so the overview claimed "every kiosk is up". Silence
 * longer than the alert threshold overrides an "online" claim.
 */
export function shownStatus(
  status: "online" | "offline" | "error",
  lastSeenMs: number,
  now = Date.now(),
): "online" | "offline" | "error" {
  return status === "online" && now - lastSeenMs > OFFLINE_AFTER_MS
    ? "offline"
    : status;
}

/** 1536 -> "1.5 KB"; 3.2e9 -> "3.0 GB". */
export function formatBytes(n: number | null | undefined) {
  if (n === null || n === undefined || !Number.isFinite(n)) return "-";
  const u = ["B", "KB", "MB", "GB", "TB"];
  let v = n;
  let i = 0;

  while (v >= 1024 && i < u.length - 1) {
    v /= 1024;
    i++;
  }

  return `${v >= 100 || i === 0 ? Math.round(v) : v.toFixed(1)} ${u[i]}`;
}

/** 754 -> "12 min 34 s"; 45 -> "45 s"; 7300 -> "2 h 2 min". */
export function formatDuration(totalSeconds: number) {
  const t = Math.max(0, Math.round(totalSeconds));
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const s = t % 60;

  if (h > 0) return `${h} h ${m} min`;
  if (m > 0) return `${m} min ${s} s`;

  return `${s} s`;
}
