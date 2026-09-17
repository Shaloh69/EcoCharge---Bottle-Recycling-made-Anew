"use client";

/**
 * Kiosk-styled bin-level gauge — a vertical "battery" outline with a fill
 * level and a %+status line, per docs/planning/02-design-mandate.md SS4.6
 * (replaces the earlier 5-segment-bar BinIndicator, which didn't match the
 * real deck's battery shape). 5-state color scale from the deck's own
 * palette table, closer to the shared SS2 status convention than a separate
 * scale. Fill transitions smoothly (<400ms) on real telemetry changes, per
 * SS4.6's animation guidance — it's real-data-driven, not decorative, so no
 * fake gradual-fill implication.
 */
import type { BinStatus } from "@/lib/api";

/**
 * Why a reading is missing, in words a person at the kiosk can act on.
 *
 * Added 2026-09-14 with the nullable level. "no_echo" is the live state of
 * this hardware: the ultrasonics are wired but all three return exactly
 * 400.0 cm, the firmware's no-echo timeout constant. Saying "sensor offline"
 * is honest; drawing an empty battery would not be.
 */
const UNKNOWN_LABEL: Record<BinStatus, string> = {
  ok: "",
  no_echo: "Bin sensor not responding",
  no_reading: "Waiting for bin sensor",
  out_of_range: "Bin sensor reading looks wrong",
  bad_calibration: "Bin level not set up",
};

function levelColor(level: number): string {
  if (level >= 95) return "#DC2626"; // signal-red-500 - critical
  if (level >= 80) return "#D97706"; // amber-ish, matches server's 80% alert threshold
  if (level >= 50) return "#F59E0B";

  return "#16A34A"; // eco-green-500 - healthy
}

function levelLabel(level: number): string {
  if (level >= 95) return "Bin full — please try again later";
  if (level >= 80) return "Bin getting full";
  if (level >= 50) return "Bin half full";

  return "Bin has room";
}

export function BinBatteryGauge({
  level,
  status = "ok",
}: {
  /** NULL means unknown, which is NOT the same as 0% and must never render as one. */
  level: number | null;
  status?: BinStatus;
}) {
  // An unknown level gets its own neutral treatment: a hatched, unfilled
  // battery and a plain "—". The bug this replaces rendered `level={binLevel
  // ?? 0}` against a value the server never sent, so the kiosk showed a
  // confident empty bin at all times.
  if (level === null) {
    const grey = "#8AA394";

    return (
      <div className="flex items-center gap-4">
        <div
          aria-hidden="true"
          style={{
            position: "relative",
            width: 44,
            height: 88,
            border: `3px dashed ${grey}`,
            borderRadius: 8,
            overflow: "hidden",
            background:
              "repeating-linear-gradient(45deg, #EEF4F0, #EEF4F0 6px, #E2EBE5 6px, #E2EBE5 12px)",
          }}
        >
          <div
            style={{
              position: "absolute",
              top: -9,
              left: "50%",
              transform: "translateX(-50%)",
              width: 18,
              height: 6,
              borderRadius: "3px 3px 0 0",
              background: grey,
            }}
          />
        </div>
        <div>
          <p className="text-2xl font-extrabold" style={{ color: grey }}>
            —
          </p>
          <p className="text-sm" style={{ color: grey }}>
            {UNKNOWN_LABEL[status] || "Bin level unavailable"}
          </p>
        </div>
      </div>
    );
  }

  const color = levelColor(level);
  const clamped = Math.max(0, Math.min(100, level));

  return (
    <div className="flex items-center gap-4">
      <div
        aria-hidden="true"
        style={{
          position: "relative",
          width: 44,
          height: 88,
          border: `3px solid ${color}`,
          borderRadius: 8,
          display: "flex",
          flexDirection: "column-reverse",
          overflow: "hidden",
          background: "#F6FBF7",
        }}
      >
        <div
          style={{
            width: "100%",
            height: `${clamped}%`,
            background: color,
            transition: "height 350ms cubic-bezier(0.16, 1, 0.3, 1)",
          }}
        />
        {/* battery "cap" */}
        <div
          style={{
            position: "absolute",
            top: -9,
            left: "50%",
            transform: "translateX(-50%)",
            width: 18,
            height: 6,
            borderRadius: "3px 3px 0 0",
            background: color,
          }}
        />
      </div>
      <div>
        <p className="text-2xl font-extrabold" style={{ color }}>
          {clamped}%
        </p>
        <p className="text-sm text-[#4A6B58]">{levelLabel(clamped)}</p>
      </div>
    </div>
  );
}
