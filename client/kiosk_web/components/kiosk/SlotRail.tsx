"use client";
import type { PortStatus, UnsupportedLoadNotice } from "@/lib/api";

import { useEffect, useState } from "react";
import { Plug, Zap } from "lucide-react";

/**
 * The persistent four-socket rail — `02-design-mandate.md` §4.7.2.
 *
 * Anchored at the bottom of the main page and always visible, rather than being
 * a separate picker screen you navigate to. Four slots, not the deck's six:
 * the hardware has four ports and `getPortStatus` loops 1..4 (§4.6 banner).
 *
 * Colour follows the surface's existing rule (§4): eco-green is "available /
 * go", volt-amber is anything about charging or power — so an occupied slot
 * reads amber because it is actively delivering power, not because it is a
 * problem. Occupied is a *good* state here; it means the machine is being used.
 */

/** Live-ticking clock so elapsed/remaining move between SSE pushes. */
function useSecondsTick() {
  const [, force] = useState(0);

  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 1000);

    return () => clearInterval(id);
  }, []);
}

function formatDuration(totalSeconds: number): string {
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
  /** Omit to render read-only (the default for the main page). */
  onSelect?: (port: number) => void;
  selected?: number | null;
  /**
   * `rail` — bottom-anchored on the main page (top border, upward shadow).
   * `inline` — a plain panel, for the charging flow's port picker.
   *
   * One component, two contexts, rather than a second near-identical grid:
   * the charging picker previously had its own `StationGrid` which could not
   * show how long an occupied port had been running, so a user choosing a slot
   * could not see which one was about to free up.
   */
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

  // Tick forward from the server's own number rather than recomputing from
  // `started_at` against the browser clock: the kiosk PC's clock and the
  // server's need not agree, and a skewed clock would show a wrong — possibly
  // negative — duration. Offsetting the server's value by locally-measured
  // elapsed time is immune to that.
  const driftSeconds = (Date.now() - receivedAt) / 1000;

  return (
    <div
      className="w-full"
      style={{
        background: "#FFFFFF",
        ...(variant === "rail"
          ? {
              borderTop: "1px solid #E5EFE8",
              boxShadow: "0 -4px 24px rgba(20,35,27,0.07)",
            }
          : {
              border: "1px solid #E5EFE8",
              borderRadius: 24,
              boxShadow: "0 4px 20px rgba(20,35,27,0.06)",
            }),
        padding: "20px 24px 24px",
      }}
    >
      <div
        className="flex items-baseline justify-between"
        style={{ marginBottom: 14 }}
      >
        <span
          className="uppercase font-semibold"
          style={{ color: "#4A6B58", fontSize: 20, letterSpacing: "0.14em" }}
        >
          Charging Slots
        </span>
        <span style={{ color: "#4A6B58", fontSize: 20 }}>
          {ports.filter((p) => p.available).length} of {ports.length} free
        </span>
      </div>

      {rejection && (
        // role="alert": announced immediately, because the slot the user just
        // plugged into has gone idle and this is the only explanation.
        <div
          role="alert"
          style={{
            background: "#FEF2F2",
            border: "1px solid #FCA5A5",
            borderRadius: 16,
            color: "#991B1B",
            fontSize: 20,
            lineHeight: 1.35,
            marginBottom: 14,
            padding: "14px 18px",
          }}
        >
          <strong>Slot {rejection.port} was switched off.</strong>{" "}
          {rejection.message}
        </div>
      )}

      <div className="grid grid-cols-4" style={{ gap: 14 }}>
        {ports.map((p) => {
          const occupied = !p.available;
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

          return (
            <button
              key={p.port}
              aria-label={
                occupied
                  ? `Slot ${p.port}, in use${
                      elapsed !== null
                        ? `, charging for ${formatDuration(elapsed)}`
                        : ""
                    }`
                  : `Slot ${p.port}, available`
              }
              className="flex flex-col items-center transition-transform active:scale-[0.97]"
              disabled={!selectable}
              style={{
                background: occupied
                  ? "#FFFBEB"
                  : isSelected
                    ? "#DCFCE7"
                    : "#F6FBF7",
                border: `2px solid ${
                  occupied ? "#FDE68A" : isSelected ? "#16A34A" : "#D6E7DC"
                }`,
                borderRadius: 20,
                padding: "16px 8px 14px",
                minHeight: 168,
                cursor: selectable ? "pointer" : "default",
                gap: 6,
              }}
              type="button"
              onClick={() => selectable && onSelect?.(p.port)}
            >
              {occupied ? (
                <Zap color="#B45309" size={34} strokeWidth={2.5} />
              ) : (
                <Plug color="#16A34A" size={34} strokeWidth={2.5} />
              )}

              <span
                className="font-extrabold"
                style={{ color: "#14231B", fontSize: 24, lineHeight: 1.1 }}
              >
                Slot {p.port}
              </span>

              {portTypes?.[p.port] && (
                <span style={{ color: "#7C9587", fontSize: 17 }}>
                  {portTypes[p.port]}
                </span>
              )}

              {occupied ? (
                <>
                  {/* The number the user actually asked for: how long this slot
                      has been charging. Tabular figures so the digits don't
                      jitter as the seconds tick. */}
                  <span
                    className="font-bold"
                    style={{
                      color: "#B45309",
                      fontSize: 21,
                      fontVariantNumeric: "tabular-nums",
                    }}
                  >
                    {elapsed === null ? "In use" : formatDuration(elapsed)}
                  </span>
                  {remaining !== null && (
                    <span
                      style={{
                        color: "#7C6114",
                        fontSize: 18,
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {remaining <= 0
                        ? "finishing"
                        : `${formatDuration(remaining)} left`}
                    </span>
                  )}
                  {/* Only once the sensor is trusted: a label derived from
                      noise would be worse than no label. */}
                  {p.device_label && p.metering !== "untrusted" && (
                    <span style={{ color: "#4A6B58", fontSize: 16 }}>
                      {p.device_label}
                    </span>
                  )}
                </>
              ) : (
                <span
                  className="font-bold"
                  style={{ color: "#15803D", fontSize: 21 }}
                >
                  Available
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/**
 * Placeholder rail for the moment before the first port payload arrives.
 * Renders the same four-slot geometry so the page doesn't reflow underneath the
 * user when real data lands — a real failure mode on a touchscreen, where a
 * shifting layout means a mis-tap.
 */
export function SlotRailSkeleton() {
  return (
    <div
      className="w-full"
      style={{
        background: "#FFFFFF",
        borderTop: "1px solid #E5EFE8",
        padding: "20px 24px 24px",
      }}
    >
      <div style={{ marginBottom: 14 }}>
        <span
          className="uppercase font-semibold"
          style={{ color: "#4A6B58", fontSize: 20, letterSpacing: "0.14em" }}
        >
          Charging Slots
        </span>
      </div>
      <div className="grid grid-cols-4" style={{ gap: 14 }}>
        {[1, 2, 3, 4].map((n) => (
          <div
            key={n}
            style={{
              background: "#F6FBF7",
              border: "2px solid #E5EFE8",
              borderRadius: 20,
              minHeight: 168,
            }}
          />
        ))}
      </div>
    </div>
  );
}
