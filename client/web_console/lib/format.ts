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

export type Tone = "ok" | "warn" | "bad" | "muted";

/**
 * Bin-level tone, with the thresholds the server's alert logic uses (mandate
 * §3, so the console never invents its own): green below 80, amber 80-94, red
 * from 95. `null` is "no reading", which is NOT the same as an empty bin.
 */
export function binTone(level: number | null | undefined): Tone {
  if (level == null) return "muted";
  if (level >= 95) return "bad";
  if (level >= 80) return "warn";

  return "ok";
}
