"use client";

import type { BinStatus, KioskSensors, PortStatus } from "@/lib/api";

import { usePorts } from "@/hooks/usePorts";

/**
 * Every live reading the kiosk has, in one panel.
 *
 * Built 2026-09-14 on request ("add to the UI for kiosk all the other sensor
 * readings also to show"). Until now the kiosk screen surfaced only the four
 * charging ports; the ultrasonics, the A-to-B sensor link and the bin level
 * existed in telemetry and were visible nowhere.
 *
 * Two rules it follows, both learned the hard way on this project:
 *
 *  1. **A missing reading is shown as missing.** Not as zero, not as an
 *     em-dash that could equally mean "idle". The API's own telemetry log
 *     printed `fsm=idle bin=?% entrance=false` for three days while ESP32-A
 *     was in fact sending none of those fields — defaults that read exactly
 *     like measurements. This panel says MISSING, or names the fault.
 *  2. **A distance equal to the no-echo timeout is not a distance.** The
 *     firmware returns ULTRASONIC_MAX_DISTANCE_CM (400 cm) when no echo comes
 *     back, which is the current state of all three sensors on this kiosk.
 *     Showing "400.0 cm" as though the bin were four metres deep would be
 *     worse than showing nothing.
 */

const GOOD = "#34D399";
const BAD = "#F87171";
const WARN = "#FBBF24";
const DIM = "rgba(255,255,255,0.45)";

const BIN_STATUS_TEXT: Record<BinStatus, string> = {
  ok: "measuring",
  no_echo: "no echo — sensor not responding",
  no_reading: "no reading in telemetry",
  out_of_range: "reading outside the bin",
  bad_calibration: "empty/full distances are set wrongly",
};

/** Above this a distance is the firmware's no-echo constant, not a measurement. */
const NO_ECHO_CM = 399.5;

function Row({
  label,
  value,
  color = "#FFFFFF",
  note,
}: {
  label: string;
  value: string;
  color?: string;
  note?: string;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 py-1.5">
      <span className="text-white/55 text-xs shrink-0">{label}</span>
      <span className="flex-1 border-b border-dashed border-white/10" />
      <span className="text-right">
        <span className="font-bold text-sm tabular-nums" style={{ color }}>
          {value}
        </span>
        {note ? (
          <span
            className="block text-[10px] leading-tight"
            style={{ color: DIM }}
          >
            {note}
          </span>
        ) : null}
      </span>
    </div>
  );
}

function distance(cm: number | undefined) {
  if (typeof cm !== "number" || !Number.isFinite(cm)) {
    return {
      value: "MISSING",
      color: BAD,
      note: "field absent from telemetry",
    };
  }
  if (cm >= NO_ECHO_CM) {
    return {
      value: "no echo",
      color: BAD,
      note: `timeout value (${cm.toFixed(1)} cm)`,
    };
  }

  return { value: `${cm.toFixed(1)} cm`, color: GOOD, note: undefined };
}

function PortRow({ p }: { p: PortStatus }) {
  const live = p.relay_on === true;
  const v =
    p.voltage_valid === false || p.voltage == null
      ? "—"
      : `${p.voltage.toFixed(0)} V`;
  const a = p.current == null ? "—" : `${p.current.toFixed(2)} A`;
  const w = p.watts_measured == null ? "—" : `${p.watts_measured.toFixed(1)} W`;

  return (
    <Row
      color={live ? WARN : "#FFFFFF"}
      label={`Port ${p.port}${live ? " (live)" : ""}`}
      note={p.metering ? `metering: ${p.metering}` : undefined}
      value={`${v} · ${a} · ${w}`}
    />
  );
}

export function SensorReadout({ kioskId }: { kioskId: number }) {
  const { ports, sensors } = usePorts(kioskId);
  const s: KioskSensors = sensors;
  const us = s.ultrasonic ?? {};

  const entrance = distance(us.entrance_cm);
  const binTop = distance(us.bin_top_cm);
  const binBot = distance(us.bin_bot_cm);
  const stale = s.receivedAt === 0;

  return (
    <div className="glass rounded-2xl px-5 py-4">
      <div className="flex items-center justify-between mb-2">
        <p className="text-white font-bold text-sm">Live sensors</p>
        <span className="text-[10px]" style={{ color: stale ? BAD : DIM }}>
          {stale ? "no telemetry yet" : "updating"}
        </span>
      </div>

      <Row
        color={
          s.sensorLink === true ? GOOD : s.sensorLink === false ? BAD : DIM
        }
        label="ESP32-A ↔ B link"
        note={
          s.sensorLink === false
            ? "every port reads 0 while this is down"
            : undefined
        }
        value={s.sensorLink === null ? "MISSING" : s.sensorLink ? "up" : "DOWN"}
      />

      <Row
        color={
          s.binLevel === null
            ? BAD
            : s.binFull
              ? BAD
              : s.binAlmostFull
                ? WARN
                : GOOD
        }
        label="Bin level"
        note={BIN_STATUS_TEXT[s.binStatus]}
        value={s.binLevel === null ? "unknown" : `${s.binLevel}%`}
      />

      <Row
        color={entrance.color}
        label="Entrance"
        note={entrance.note}
        value={entrance.value}
      />
      <Row
        color={binTop.color}
        label="Bin top"
        note={binTop.note}
        value={binTop.value}
      />
      <Row
        color={binBot.color}
        label="Bin bottom"
        note={binBot.note}
        value={binBot.value}
      />

      <Row
        color={s.fsmState ? "#FFFFFF" : BAD}
        label="Bottle state"
        note={s.fsmState ? undefined : "firmware is not sending fsm_state"}
        value={s.fsmState ?? "MISSING"}
      />
      <Row
        color={s.bottleAtEntrance ? WARN : "#FFFFFF"}
        label="Bottle at entrance"
        value={s.bottleAtEntrance ? "yes" : "no"}
      />

      <div className="mt-3 pt-2 border-t border-white/10">
        <p className="text-white/55 text-[11px] mb-1">Charging ports</p>
        {ports.length === 0 ? (
          <p className="text-xs" style={{ color: DIM }}>
            no port telemetry
          </p>
        ) : (
          ports.map((p) => <PortRow key={p.port} p={p} />)
        )}
      </div>
    </div>
  );
}
