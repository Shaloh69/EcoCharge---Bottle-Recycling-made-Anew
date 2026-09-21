import s from "./primitives.module.css";

import { binTone, type Tone } from "@/lib/format";

/**
 * A status as a tinted pill: green healthy, amber degraded, red critical,
 * grey unknown (mandate §2's convention, identical everywhere). Colour is never
 * the only signal - the label says it, and a dot echoes it.
 */
export function StatusPill({
  tone,
  children,
}: {
  tone: Tone;
  children: React.ReactNode;
}) {
  return (
    <span className={s.pill} data-tone={tone}>
      <i aria-hidden className={s.dot} />
      {children}
    </span>
  );
}

/**
 * The bin gauge: a track, a fill in the level's tone, and the number in Plex
 * Mono. `null` is "no reading" and renders as an explicit dash, never as an
 * empty bin: an unread sensor must not look like a bin with room in it.
 */
export function BinMeter({ level }: { level: number | null | undefined }) {
  const tone = binTone(level);
  const has = level != null;

  return (
    <div
      aria-label={
        has ? `Bin ${Math.round(level)} percent full` : "No bin reading"
      }
      className={s.meter}
      role="img"
    >
      <span className={s.track}>
        <span
          className={s.fill}
          data-tone={tone}
          style={{ width: has ? `${Math.min(100, Math.max(0, level))}%` : 0 }}
        />
      </span>
      <span className={`${s.level} ec-num`}>
        {has ? `${Math.round(level)}%` : "—"}
      </span>
    </div>
  );
}
