"use client";
import { useEffect, useState } from "react";

import type { BinStatus, KioskSensors, PortStatus } from "@/lib/api";

import { usePorts } from "@/hooks/usePorts";

/**
 * Every live reading the kiosk has, in one panel, for whoever is standing at
 * the machine with the lid open. Rebuilt on the kiosk tokens 2026-09-20.
 *
 * Three rules, each learned the hard way on this project:
 *
 *  1. **A missing reading is shown as missing.** Not zero, not an em-dash that
 *     could equally mean "idle". The API's own telemetry log printed
 *     `fsm=idle bin=?% entrance=false` for three days while ESP32-A was
 *     sending none of those fields - defaults that read exactly like
 *     measurements. This panel says MISSING, or names the fault.
 *  2. **The fault field decides, not the distance** (brief §11). The firmware
 *     returns ULTRASONIC_MAX_DISTANCE_CM (400 cm) when no echo comes back, and
 *     the old panel called anything >= 399.5 cm "no echo" - so a genuine
 *     483 cm echo read as a dead sensor on 2026-09-19. A 5.4.0 sends
 *     `ultrasonic_fault` per sensor and says WHICH failure it was;
 *     `no_echo_start` and `stuck_high` point at opposite halves of the
 *     circuit.
 *  3. **Telemetry has an age.** A frame from four minutes ago is not a
 *     reading; the page shows how old the newest one is (matrix F3).
 */

const BIN_STATUS_TEXT: Record<BinStatus, string> = {
  ok: "measuring",
  no_echo: "no echo — sensor not responding",
  no_reading: "no reading in telemetry",
  out_of_range: "reading outside the bin",
  bad_calibration: "empty/full distances are set wrongly",
};

/**
 * What each firmware fault code means, in the words of someone who has to fix
 * it (`ultrasonic_fault_str`, esp/ecocharge/src/ultrasonic.c).
 */
const FAULT_TEXT: Record<string, string> = {
  no_echo_start: "no echo came back — sensor power, TRIG, or the sensor",
  stuck_high: "ECHO never went low again — shorted line or a dead sensor",
  high_before_trig: "ECHO was already high before the ping — wiring or noise",
  out_of_range: "an echo came back, but outside the sensor's range",
  unknown: "the firmware could not classify this one",
};

type Tone = "good" | "warn" | "bad" | "dim";

const TONE_CLASS: Record<Tone, string> = {
  good: "text-ec-cta",
  warn: "text-ec-warn-ink",
  bad: "text-ec-danger",
  dim: "text-ec-muted",
};

function Row({
  label,
  value,
  tone = "dim",
  note,
}: {
  label: string;
  value: string;
  tone?: Tone;
  note?: string;
}) {
  return (
    <div
      className="flex items-baseline justify-between"
      style={{ gap: 16, padding: "10px 0" }}
    >
      <span
        className="shrink-0 font-sans text-ec-muted"
        style={{ fontSize: 24 }}
      >
        {label}
      </span>
      <span className="h-0 flex-1 border-b-2 border-dashed border-ec-line" />
      <span className="max-w-[520px] text-right">
        <span
          className={`font-mono ${TONE_CLASS[tone]}`}
          style={{ fontSize: 26, fontWeight: 600 }}
        >
          {value}
        </span>
        {note ? (
          <span
            className="block font-sans text-ec-muted"
            style={{ fontSize: 20, lineHeight: 1.3, marginTop: 2 }}
          >
            {note}
          </span>
        ) : null}
      </span>
    </div>
  );
}

/** One ultrasonic, judged by its fault code and only then by its distance. */
function sensor(
  cm: number | undefined,
  fault: string | undefined,
): { value: string; tone: Tone; note?: string } {
  if (fault && fault !== "ok") {
    return {
      value: fault,
      tone: "bad",
      note: FAULT_TEXT[fault] ?? "unknown fault code from the firmware",
    };
  }
  if (typeof cm !== "number" || !Number.isFinite(cm)) {
    return {
      value: "MISSING",
      tone: "bad",
      note: "field absent from telemetry",
    };
  }

  return {
    value: `${cm.toFixed(1)} cm`,
    tone: "good",
    // Firmware older than A 5.4.0 sends no fault field at all; say so rather
    // than imply the reading has been checked.
    note: fault ? undefined : "no fault field — firmware older than A 5.4.0",
  };
}

/**
 * One port, stacked rather than in a Row: four of these sit in two columns,
 * where "231 V · 0.06 A · 6.9 W" on one line with its label wrapped.
 */
function PortCell({ p }: { p: PortStatus }) {
  const live = p.relay_on === true;
  const v =
    p.voltage_valid === false || p.voltage == null
      ? "—"
      : `${p.voltage.toFixed(0)} V`;
  const a = p.current == null ? "—" : `${p.current.toFixed(2)} A`;
  const w = p.watts_measured == null ? "—" : `${p.watts_measured.toFixed(1)} W`;

  return (
    <div style={{ padding: "10px 0" }}>
      <p className="m-0 font-sans text-ec-muted" style={{ fontSize: 22 }}>
        Port {p.port}
        {live ? " · relay on" : ""}
        {p.metering ? ` · ${p.metering}` : ""}
      </p>
      <p
        className={`m-0 font-mono ${live ? "text-ec-warn-ink" : "text-ec-text"}`}
        style={{ fontSize: 26, fontWeight: 600, marginTop: 2 }}
      >
        {v} · {a} · {w}
      </p>
    </div>
  );
}

export function SensorReadout({ kioskId }: { kioskId: number }) {
  const { ports, sensors } = usePorts(kioskId);
  const s: KioskSensors = sensors;
  const us = s.ultrasonic ?? {};
  const f = s.ultrasonicFault ?? {};
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  const entrance = sensor(us.entrance_cm, f.entrance);
  const binTop = sensor(us.bin_top_cm, f.bin_top);
  const binBot = sensor(us.bin_bot_cm, f.bin_bot);
  const ageS = s.receivedAt ? Math.round((now - s.receivedAt) / 1000) : null;
  // The hub and deposit pages call telemetry stale at 15 s (useMachineState).
  const ageTone: Tone =
    ageS === null ? "bad" : ageS <= 5 ? "good" : ageS <= 15 ? "warn" : "bad";

  return (
    <section
      aria-label="Live sensors"
      className="rounded-[36px] bg-ec-panel inset-ring-4 inset-ring-ec-step-ring"
      style={{ padding: "28px 36px" }}
    >
      <h2
        className="m-0 font-label text-ec-text"
        style={{ fontSize: 32, fontWeight: 600, marginBottom: 10 }}
      >
        Live sensors
      </h2>

      <Row
        label="Newest telemetry frame"
        note={
          ageS === null
            ? "nothing has arrived since this page opened"
            : "ESP32-A → bridge → API → this page"
        }
        tone={ageTone}
        value={ageS === null ? "none yet" : `${ageS} s ago`}
      />
      <Row
        label="ESP32-A ↔ B link"
        note={
          s.sensorLink === false
            ? "B cuts every relay while this is down"
            : undefined
        }
        tone={
          s.sensorLink === true
            ? "good"
            : s.sensorLink === false
              ? "bad"
              : "dim"
        }
        value={s.sensorLink === null ? "MISSING" : s.sensorLink ? "up" : "DOWN"}
      />
      <Row
        label="Bin level"
        note={BIN_STATUS_TEXT[s.binStatus]}
        tone={
          s.binLevel === null || s.binFull
            ? "bad"
            : s.binAlmostFull
              ? "warn"
              : "good"
        }
        value={s.binLevel === null ? "unknown" : `${s.binLevel}%`}
      />

      <Row
        label="Entrance"
        note={entrance.note}
        tone={entrance.tone}
        value={entrance.value}
      />
      <Row
        label="Bin top"
        note={binTop.note}
        tone={binTop.tone}
        value={binTop.value}
      />
      <Row
        label="Bin bottom"
        note={binBot.note}
        tone={binBot.tone}
        value={binBot.value}
      />

      <Row
        label="Bottle state"
        note={s.fsmState ? undefined : "firmware is not sending fsm_state"}
        tone={s.fsmState ? "dim" : "bad"}
        value={s.fsmState ?? "MISSING"}
      />
      <Row
        label="Bottle at entrance"
        tone={s.bottleAtEntrance ? "warn" : "dim"}
        value={s.bottleAtEntrance ? "yes" : "no"}
      />

      <div
        className="border-t-2 border-ec-line"
        style={{ marginTop: 14, paddingTop: 10 }}
      >
        <p
          className="m-0 font-label text-ec-label"
          style={{ fontSize: 24, fontWeight: 500 }}
        >
          Charging ports{" "}
          <span className="font-sans text-ec-muted" style={{ fontSize: 20 }}>
            — volts · amps · watts, uncalibrated
          </span>
        </p>
        {ports.length === 0 ? (
          <Row label="All four" tone="bad" value="no port telemetry" />
        ) : (
          // Two columns: four ports in one screen's worth of height.
          <div className="grid grid-cols-2" style={{ columnGap: 40 }}>
            {ports.map((p) => (
              <PortCell key={p.port} p={p} />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
