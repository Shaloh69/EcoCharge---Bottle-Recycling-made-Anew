import s from "./heartbeat.module.css";

/** One bar per five seconds; 36 bars is three minutes. */
export const BUCKET_MS = 5_000;
export const BUCKETS = 36;

type Bar = "got" | "missed" | "before" | "now";

/**
 * Whether the kiosk's readings are actually arriving: one bar per five seconds,
 * filled if at least one reading landed in it (the heartbeat strip from Uptime
 * Kuma's monitor page, MIT). It is built from the readings THIS page has
 * received, so bars from before the page was opened are hollow ("we were not
 * looking"), never red: an unobserved interval is not a failed one.
 */
export function HeartbeatStrip({
  arrivals,
  since,
  now,
  quiet = false,
}: {
  /** When each reading arrived, in ms. */
  arrivals: number[];
  /** When this page started listening, in ms. */
  since: number;
  now: number;
  /**
   * The kiosk is already known to be offline or never heard from: silence is
   * the expected state, so it is drawn hollow, not as a wall of amber "missed"
   * bars that would manufacture an alarm the status pill already raised.
   */
  quiet?: boolean;
}) {
  const end = Math.floor(now / BUCKET_MS) * BUCKET_MS + BUCKET_MS;
  const bars: Bar[] = Array.from({ length: BUCKETS }, (_, i) => {
    const start = end - (BUCKETS - i) * BUCKET_MS;
    const stop = start + BUCKET_MS;
    const got = arrivals.some((t) => t >= start && t < stop);

    if (got) return "got";
    if (stop <= since || quiet) return i === BUCKETS - 1 ? "now" : "before";
    // The bar still filling is "now", not a miss: a reading may yet arrive in it.
    if (i === BUCKETS - 1) return "now";

    return "missed";
  });
  const gotN = bars.filter((b) => b === "got").length;
  const seen = bars.filter((b) => b === "got" || b === "missed").length;

  return (
    <div>
      <div
        aria-label={
          seen === 0
            ? "Listening for readings since you opened this page"
            : `${gotN} of ${seen} five-second intervals had a reading since you opened this page`
        }
        className={s.strip}
        role="img"
      >
        {bars.map((b, i) => (
          <span key={i} className={s.bar} data-state={b} />
        ))}
      </div>
      <div aria-hidden className={s.axis}>
        <span>3 min ago</span>
        <span>now</span>
      </div>
    </div>
  );
}
