"use client";
import type { PortStatus, UnsupportedLoadNotice } from "@/lib/api";

import { useEffect, useState } from "react";
import { IconAlertTriangle, IconBolt, IconPlug } from "@tabler/icons-react";

/**
 * The four charging slots - `02-design-mandate.md` §4.7.2, redone 2026-09-20
 * in the start image's palette (brief 16 §2.1): the image has no amber, so the
 * two states read in its greens - a FREE slot is the pale step green with a
 * plug; a slot IN USE is solid green with a bolt that pulses while it charges.
 * In use is a good state (the machine is working), so it is never a warning
 * colour. Four slots, not the deck's six: the hardware has four ports.
 *
 * Two contexts, one component: `rail` on the session hub (read-only), and
 * `inline` in the charging flow's port picker (selectable).
 *
 * Live numbers tick forward from the SERVER's own elapsed/remaining, offset by
 * locally measured time, never recomputed from `started_at` against this
 * clock: the kiosk PC's clock and the server's need not agree, and a skewed
 * clock would show a wrong, even negative, duration. They are telemetry, so
 * IBM Plex Mono (brief B2).
 */

function useSecondsTick() {
  const [, force] = useState(0);

  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 1000);

    return () => clearInterval(id);
  }, []);
}

export function formatDuration(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;

  if (h > 0) return `${h}h ${String(m).padStart(2, "0")}m`;
  if (m > 0) return `${m}m ${String(sec).padStart(2, "0")}s`;

  return `${sec}s`;
}

export interface SlotRailProps {
  ports: PortStatus[];
  /** Wall-clock ms when `ports` was received, so timers tick without drifting. */
  receivedAt: number;
  /** Omit to render read-only (the default for the hub). */
  onSelect?: (port: number) => void;
  selected?: number | null;
  variant?: "rail" | "inline";
  /** Optional per-port connector label (e.g. "USB-C"), shown when picking. */
  portTypes?: Record<number, string>;
  /** A port just cut for an unsupported device - shown above the slots. */
  rejection?: UnsupportedLoadNotice | null;
}

export function SlotRail({
  ports,
  receivedAt,
  onSelect,
  selected = null,
  variant = "rail",
  portTypes,
  rejection = null,
}: SlotRailProps) {
  useSecondsTick();
  const driftSeconds = (Date.now() - receivedAt) / 1000;
  const free = ports.filter((p) => p.available).length;
  // The API always returns four ports; none means no data has arrived yet
  // (a failed first fetch left the hub rail EMPTY - "0 of 0 free" - found in
  // design review 2026-09-20). The four slots stay on screen regardless.
  const unknown = ports.length === 0;

  return (
    <section aria-label="Charging slots" className="w-full">
      <div
        className="flex items-baseline justify-between"
        style={{ marginBottom: 16 }}
      >
        <h2
          className="m-0 font-label text-ec-label"
          style={{ fontSize: 30, fontWeight: 600 }}
        >
          Charging slots
        </h2>
        <span className="font-sans text-ec-muted" style={{ fontSize: 24 }}>
          <span
            className="font-mono text-ec-heading"
            style={{ fontWeight: 600 }}
          >
            {unknown ? "—" : free}
          </span>{" "}
          of {unknown ? 4 : ports.length} free
        </span>
      </div>

      {rejection && (
        // role="alert": the slot the person just plugged into has gone quiet,
        // and this is the only explanation they will get (matrix row A11).
        <div
          className="flex items-start rounded-3xl bg-ec-warn-surface font-sans text-ec-warn-ink"
          role="alert"
          style={{
            gap: 14,
            padding: "18px 22px",
            marginBottom: 16,
            fontSize: 22,
            lineHeight: 1.35,
          }}
        >
          <IconAlertTriangle
            aria-hidden
            className="shrink-0 text-ec-warn"
            size={34}
            stroke={2.2}
          />
          <span>
            <strong className="font-label" style={{ fontWeight: 600 }}>
              Slot {rejection.port} was switched off.
            </strong>{" "}
            {rejection.message}
          </span>
        </div>
      )}

      <div
        className="grid grid-cols-4"
        role={onSelect ? undefined : "list"}
        style={{ gap: 16 }}
      >
        {unknown
          ? [1, 2, 3, 4].map((n) => (
              <div
                key={n}
                aria-label={`Slot ${n}, no data yet`}
                className="flex flex-col items-center justify-center rounded-[28px] bg-ec-sheet text-ec-muted inset-ring-4 inset-ring-ec-step-ring"
                role={onSelect ? undefined : "listitem"}
                style={{ gap: 6, minHeight: variant === "rail" ? 196 : 230 }}
              >
                <IconPlug aria-hidden size={40} stroke={2.2} />
                <span
                  className="font-label"
                  style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.1 }}
                >
                  Slot {n}
                </span>
                <span className="font-sans" style={{ fontSize: 20 }}>
                  No data yet
                </span>
              </div>
            ))
          : ports.map((p) => {
              const busy = !p.available;
              const isSelected = selected === p.port;
              const selectable = Boolean(onSelect) && p.available;
              const elapsed =
                p.elapsed_seconds === null
                  ? null
                  : p.elapsed_seconds + driftSeconds;
              const remaining =
                p.remaining_seconds === null
                  ? null
                  : Math.max(0, p.remaining_seconds - driftSeconds);

              const label = busy
                ? `Slot ${p.port}, in use${elapsed !== null ? `, charging for ${formatDuration(elapsed)}` : ""}`
                : `Slot ${p.port}, free`;
              const cls = [
                "flex flex-col items-center rounded-[28px] text-center outline-none transition-transform duration-100",
                "focus-visible:outline-4 focus-visible:outline-solid focus-visible:outline-offset-4 focus-visible:outline-ec-heading",
                selectable ? "active:scale-[0.97]" : "",
                busy ? "bg-ec-cta text-ec-on-cta" : "bg-ec-step text-ec-label",
                isSelected
                  ? "ring-[5px] ring-ec-heading ring-offset-4 ring-offset-ec-sheet"
                  : "",
              ].join(" ");
              const style = {
                padding:
                  variant === "rail" ? "18px 10px 16px" : "24px 10px 20px",
                gap: 6,
                minHeight: variant === "rail" ? 196 : 230,
              };
              const body = (
                <>
                  {busy ? (
                    <IconBolt
                      aria-hidden
                      className="slot-pulse"
                      size={40}
                      stroke={2.2}
                    />
                  ) : (
                    <IconPlug aria-hidden size={40} stroke={2.2} />
                  )}
                  <span
                    className="font-label"
                    style={{ fontSize: 28, fontWeight: 600, lineHeight: 1.1 }}
                  >
                    Slot {p.port}
                  </span>
                  {portTypes?.[p.port] && (
                    // Full opacity: at 80% this 18px label was 3.96:1 on the
                    // free tile, under the 4.5:1 minimum (6.09:1 without it).
                    <span className="font-sans" style={{ fontSize: 18 }}>
                      {portTypes[p.port]}
                    </span>
                  )}
                  {busy ? (
                    <>
                      <span
                        className="font-mono"
                        style={{ fontSize: 24, fontWeight: 600 }}
                      >
                        {elapsed === null ? "In use" : formatDuration(elapsed)}
                      </span>
                      {remaining !== null && (
                        <span
                          className="font-sans opacity-85"
                          style={{ fontSize: 19 }}
                        >
                          {remaining <= 0
                            ? "finishing"
                            : `${formatDuration(remaining)} left`}
                        </span>
                      )}
                      {/* Only once the sensor is trusted: a label derived from
                      noise would be worse than no label. */}
                      {p.device_label && p.metering !== "untrusted" && (
                        <span
                          className="font-sans opacity-85"
                          style={{ fontSize: 17 }}
                        >
                          {p.device_label}
                        </span>
                      )}
                    </>
                  ) : (
                    <span
                      className="font-label"
                      style={{ fontSize: 24, fontWeight: 500 }}
                    >
                      Free
                    </span>
                  )}
                </>
              );

              return onSelect ? (
                <button
                  key={p.port}
                  aria-label={label}
                  aria-pressed={isSelected}
                  className={cls}
                  disabled={!selectable}
                  style={style}
                  type="button"
                  onClick={() => selectable && onSelect(p.port)}
                >
                  {body}
                </button>
              ) : (
                <div
                  key={p.port}
                  aria-label={label}
                  className={cls}
                  role="listitem"
                  style={style}
                >
                  {body}
                </div>
              );
            })}
      </div>
    </section>
  );
}

export function SlotRailSkeleton() {
  return (
    <section aria-label="Charging slots, loading" className="w-full">
      <div
        className="skeleton-pulse rounded-full bg-ec-step"
        style={{ width: 240, height: 30, marginBottom: 16 }}
      />
      <div className="grid grid-cols-4" style={{ gap: 16 }}>
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            className="skeleton-pulse rounded-[28px] bg-ec-step"
            style={{ height: 196 }}
          />
        ))}
      </div>
    </section>
  );
}
