/**
 * Per-port sensor calibration, applied to telemetry as it arrives.
 *
 * The firmware reports volts and amps using one global scale factor per
 * quantity, which cannot be correct for four independently-trimmed sensor
 * modules. Rather than reflash a board inside the kiosk every time a gain pot
 * moves, the API multiplies each port's reading by a factor from settings.
 *
 * Real power is scaled by BOTH factors, because it is a product of a voltage
 * and a current: if volts are 4x low and amps are 2x low, watts are 8x low.
 *
 * Applied once, at ingestion (routes/devices.ts), so the database, the SSE
 * broadcasts, the metering and the admin console all see the same corrected
 * numbers - there is no second place where a raw reading could leak through.
 */

import { n } from "./settingsService";

export interface RawPort {
  port: number;
  voltage?: number;
  current?: number;
  watts?: number;
  relay_on?: boolean;
  overcurrent?: boolean;
}

export interface PortCalibration {
  voltage: number;
  current: number;
}

export function calibrationFor(
  settings: Record<string, string>,
  port: number,
): PortCalibration {
  return {
    voltage: n(settings, `calib_voltage_mult_p${port}`) || 1,
    current: n(settings, `calib_current_mult_p${port}`) || 1,
  };
}

/** Returns a new array; never mutates the parsed request body. */
export function applyCalibration<T extends RawPort>(
  ports: T[],
  settings: Record<string, string>,
): T[] {
  return ports.map((p) => {
    const c = calibrationFor(settings, p.port);
    const out = { ...p };

    if (typeof p.voltage === "number") {
      out.voltage = round(p.voltage * c.voltage, 2);
    }
    if (typeof p.current === "number") {
      out.current = round(p.current * c.current, 3);
    }
    if (typeof p.watts === "number") {
      out.watts = round(p.watts * c.voltage * c.current, 2);
    }
    return out;
  });
}

function round(v: number, places: number): number {
  const f = 10 ** places;

  return Math.round(v * f) / f;
}
