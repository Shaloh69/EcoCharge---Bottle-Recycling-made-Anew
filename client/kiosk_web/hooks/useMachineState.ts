"use client";

import type { AiStatus } from "@/hooks/useAiHealth";
import type { KioskSensors } from "@/lib/api";

import { useEffect, useRef, useState } from "react";

/**
 * What the machine can do right now, from its live telemetry - so a page can
 * say "not now, and why" BEFORE someone starts a deposit that is bound to fail
 * (docs/design-reference/KIOSK-EVENTS.md rows A4-A7, C3, F3).
 *
 *  - F3  no sensor frame for STALE_MS: ESP32-A, the bridge or the kiosk PC is
 *        down. Nothing can be detected and no command reaches the ports.
 *  - A5  the A-to-B link is down: ESP32-B cuts every relay, so no charging.
 *  - A6  the entrance ultrasonic is faulted: no bottle can be detected.
 *  - A7  a bin ultrasonic is faulted: a bottle could go in and never be
 *        confirmed - the person would lose it without a credit.
 *  - A4  the bin is full: the server refuses deposits anyway (409).
 *  - C3  the AI scanner is offline: every scan would fail.
 *
 * A sensor counts as faulted only after FAULT_FRAMES bad frames in a row, and
 * clears on the first good one: bin-bottom was intermittent on the bench, and
 * a button that flickers between enabled and disabled is worse than either.
 */

const STALE_MS = 15_000;
const FAULT_FRAMES = 3;

export type Tone = "warn" | "fault";
export interface Blocker {
  tone: Tone;
  /** One warm sentence, second person (brief B11). */
  text: string;
}
export interface MachineState {
  deposit: Blocker | null;
  charge: Blocker | null;
  /** The one notice worth showing on the hub, most serious first. */
  notice: Blocker | null;
}

export function useMachineState(
  sensors: KioskSensors,
  ai: AiStatus,
): MachineState {
  const [now, setNow] = useState(() => Date.now());
  const openedAt = useRef(Date.now());
  const streak = useRef<Record<string, number>>({});
  const seen = useRef(0);
  const [faulted, setFaulted] = useState<Record<string, boolean>>({});

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(id);
  }, []);

  // One step per frame (receivedAt moves once per frame that carried sensors).
  useEffect(() => {
    if (!sensors.receivedAt || sensors.receivedAt === seen.current) return;
    seen.current = sensors.receivedAt;
    const f = sensors.ultrasonicFault;
    const next: Record<string, boolean> = {};

    for (const key of ["entrance", "bin_top", "bin_bot"] as const) {
      const code = f?.[key];

      // A frame without the field says nothing either way.
      if (code === undefined) continue;
      streak.current[key] = code === "ok" ? 0 : (streak.current[key] ?? 0) + 1;
      next[key] = streak.current[key] >= FAULT_FRAMES;
    }
    setFaulted((prev) => ({ ...prev, ...next }));
  }, [sensors.receivedAt, sensors.ultrasonicFault]);

  const last = sensors.receivedAt || openedAt.current;
  const stale = now - last > STALE_MS;

  const machineDown: Blocker | null = stale
    ? {
        tone: "fault",
        text: "The machine is taking a short rest. Deposits and charging are paused — your credits are safe.",
      }
    : null;
  const linkDown: Blocker | null =
    sensors.sensorLink === false
      ? {
          tone: "fault",
          text: "Charging is paused for a moment while the power board catches up.",
        }
      : null;
  const entrance: Blocker | null = faulted.entrance
    ? {
        tone: "fault",
        text: "The bottle slot can't see right now, so deposits are paused.",
      }
    : null;
  const bin: Blocker | null =
    faulted.bin_top || faulted.bin_bot
      ? {
          tone: "fault",
          text: "The bin sensor needs a look, so deposits are paused — no bottle would be counted.",
        }
      : null;
  const full: Blocker | null = sensors.binFull
    ? {
        tone: "warn",
        text: "Thank you for recycling! The bin is full right now, so deposits are paused.",
      }
    : null;
  const scanner: Blocker | null =
    ai === "offline"
      ? {
          tone: "fault",
          text: "The bottle scanner is taking a break. Please try again in a little while.",
        }
      : null;
  const almostFull: Blocker | null =
    !sensors.binFull && sensors.binAlmostFull
      ? {
          tone: "warn",
          text: "The bin is almost full — a few more bottles and it will need emptying.",
        }
      : null;

  const deposit = machineDown ?? entrance ?? bin ?? full ?? scanner;
  const charge = machineDown ?? linkDown;

  return {
    deposit,
    charge,
    notice: machineDown ?? deposit ?? charge ?? almostFull,
  };
}
