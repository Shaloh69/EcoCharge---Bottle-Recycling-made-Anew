"use client";

import type { UltrasonicFault, UltrasonicReading } from "@/lib/api";

import s from "./sensor-panel.module.css";

import { StatusPill } from "@/components/admin/primitives";
import { judgeSensor } from "@/lib/sensors";

/**
 * The machine's own sensors, as opposed to its charging ports. The bin
 * percentage is DERIVED from these distances, so when the bin reads "no
 * reading" this is where the reason is. (The link between the two boards is a
 * tile at the top of the page: it explains a missing frame, not a sensor.)
 *
 * Display rules, all learned on this project:
 *  1. A sensor is judged by the firmware's per-sensor `fault` field, and by the
 *     distance only when that field is missing (lib/sensors.ts, brief §11). A
 *     real echo is not capped at 400 cm, so "400 means no echo" was wrong.
 *  2. A missing field is shown as missing, never as a plausible default. The
 *     API's own telemetry log printed `fsm=idle entrance=false` for three days
 *     while ESP32-A was sending neither field.
 *  3. Before the first reading arrives, say so: not a row of red "missing".
 *  4. The REASON for a fault is printed under it, not hidden in a tooltip: a
 *     tooltip is invisible to touch and easy to miss on a keyboard (design
 *     review, 2026-09-22), and the reason is the whole point of the row.
 */

const ROWS = [
  { key: "entrance", label: "Entrance" },
  { key: "bin_top", label: "Bin top" },
  { key: "bin_bot", label: "Bin bottom" },
] as const;

const CM = {
  entrance: "entrance_cm",
  bin_top: "bin_top_cm",
  bin_bot: "bin_bot_cm",
} as const;

export function SensorPanel({
  ultrasonic,
  fault,
  waiting,
}: {
  ultrasonic: UltrasonicReading | null;
  fault: UltrasonicFault | null;
  waiting: boolean;
}) {
  if (waiting) {
    return (
      <p className={s.waiting}>
        Waiting for the kiosk&apos;s next reading. The sensors show here as soon
        as it arrives.
      </p>
    );
  }

  return (
    <div>
      <ul className={s.list}>
        {ROWS.map(({ key, label }) => {
          const v = judgeSensor(ultrasonic?.[CM[key]], fault?.[key]);

          return (
            <li key={key} className={s.row}>
              <div className={s.line}>
                <span className={s.name}>{label}</span>
                <span className={s.value}>
                  {v.state === "ok" ? (
                    <span className={`${s.cm} ec-num`}>{v.label}</span>
                  ) : (
                    <StatusPill tone={v.state === "fault" ? "bad" : "warn"}>
                      {v.label}
                    </StatusPill>
                  )}
                  {v.basis === "distance" && (
                    <span className={s.basis}>from distance</span>
                  )}
                </span>
              </div>
              {v.state !== "ok" && v.help && <p className={s.help}>{v.help}</p>}
            </li>
          );
        })}
      </ul>

      {fault?.idle_high ? (
        <div className={s.facts}>
          <div className={s.line}>
            <span className={s.name}>ECHO idle highs</span>
            <span className={`${s.cm} ec-num`}>{fault.idle_high}</span>
          </div>
          <p className={s.help}>
            Highs seen on each ECHO line with nothing triggered. 0 is a powered
            sensor holding the line low, all is a shorted line, and in between
            is a floating line that nothing is driving.
          </p>
        </div>
      ) : null}
    </div>
  );
}
