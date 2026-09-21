import { MascotHead } from "./brand/MascotHead";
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
export function BinMeter({
  level,
  dim = false,
  showValue = true,
}: {
  level: number | null | undefined;
  /** False when the number is printed larger elsewhere (the kiosk detail's bin card). */
  showValue?: boolean;
  /** An old reading (the kiosk is not reporting): shown, but visibly past. */
  dim?: boolean;
}) {
  const tone = binTone(level);
  const has = level != null;

  return (
    <div
      aria-label={has ? "Bin level" : "No bin reading"}
      aria-valuemax={has ? 100 : undefined}
      aria-valuemin={has ? 0 : undefined}
      aria-valuenow={has ? Math.round(level) : undefined}
      aria-valuetext={has ? `${Math.round(level)} percent full` : undefined}
      className={s.meter}
      data-dim={dim || undefined}
      role={has ? "meter" : "img"}
    >
      <span className={s.track}>
        <span
          className={s.fill}
          data-tone={tone}
          style={{ width: has ? `${Math.min(100, Math.max(0, level))}%` : 0 }}
        />
      </span>
      {showValue && (
        <span className={`${s.level} ec-num`}>
          {has ? `${Math.round(level)}%` : "—"}
        </span>
      )}
    </div>
  );
}

/**
 * An empty list is a small scene, never a bare "No data" (B7): the mascot, one
 * warm sentence, and one clear thing to do about it.
 */
export function EmptyScene({
  title,
  children,
  action,
}: {
  title: string;
  children?: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <div className={s.scene}>
      <MascotHead size={88} />
      <div className={s.sceneText}>
        <p className={s.sceneTitle}>{title}</p>
        {children && <p className={s.sceneBody}>{children}</p>}
        {action && <div className={s.sceneAction}>{action}</div>}
      </div>
    </div>
  );
}
