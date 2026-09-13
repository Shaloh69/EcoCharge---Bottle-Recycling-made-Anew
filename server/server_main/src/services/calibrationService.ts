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
  /** In-phase product from the firmware. */
  watts?: number;
  /** Quadrature product (voltage delayed a quarter cycle). */
  watts_q?: number;
  relay_on?: boolean;
  overcurrent?: boolean;
  /** Set by the server: current is flowing though the relay is open. */
  welded_relay_suspected?: boolean;
}

export interface PortCalibration {
  voltage: number;
  current: number;
  /** Sensor phase error to cancel, in degrees. */
  phaseDeg: number;
}

export function calibrationFor(
  settings: Record<string, string>,
  port: number,
): PortCalibration {
  const phase = n(settings, `calib_phase_deg_p${port}`);

  return {
    voltage: n(settings, `calib_voltage_mult_p${port}`) || 1,
    current: n(settings, `calib_current_mult_p${port}`) || 1,
    phaseDeg: Number.isFinite(phase) ? phase : 0,
  };
}

/**
 * Rotate the in-phase/quadrature pair by the port's phase correction.
 *
 *   corrected = p·cos(theta) − q·sin(theta)
 *
 * With theta = −atan2(q, p) measured on a resistive load, this returns
 * +sqrt(p² + q²): the full magnitude, positive. For any other load the
 * residual angle is the DEVICE's own phase, so its true power factor survives.
 */
export function rotatePower(p: number, q: number, phaseDeg: number): number {
  const t = (phaseDeg * Math.PI) / 180;

  return p * Math.cos(t) - q * Math.sin(t);
}

/** The angle that makes a known-resistive load read positive full magnitude. */
export function phaseFromResistiveLoad(p: number, q: number): number {
  return (-Math.atan2(q, p) * 180) / Math.PI;
}

/** Returns a new array; never mutates the parsed request body. */
export function applyCalibration<T extends RawPort>(
  ports: T[],
  settings: Record<string, string>,
): T[] {
  const weldedAmps = n(settings, "welded_relay_amps") || 0.3;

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
      // Rotate first (both components share the same units), then scale by
      // both factors, because watts is a product of a voltage and a current.
      const rotated = rotatePower(p.watts, p.watts_q ?? 0, c.phaseDeg);

      out.watts = round(rotated * c.voltage * c.current, 2);
    }
    if (typeof p.watts_q === "number") {
      // Scaled the SAME way, so the pair stays in one unit system. The
      // calibration angle is -atan2(watts_q, watts) read off these two
      // numbers, and a differently-scaled quadrature would skew it.
      out.watts_q = round(p.watts_q * c.voltage * c.current, 2);
    }

    // An OPEN relay delivers no power - that is not an approximation, it is a
    // broken circuit. Saying so explicitly matters here: a floating socket
    // line couples capacitively into the sensors, which puts a large signal in
    // the QUADRATURE term (measured: watts_q of -221 to -363 on idle ports),
    // and the phase rotation would turn that into hundreds of phantom watts.
    if (p.relay_on === false) {
      out.watts = 0;
      out.watts_q = 0;
      // The exception worth catching: current flowing with the relay open
      // means the contacts may be welded shut, and the socket is live when the
      // system believes it is dead. Never masked by the zeroing above.
      if ((out.current ?? 0) >= weldedAmps) out.welded_relay_suspected = true;
    }
    return out;
  });
}

function round(v: number, places: number): number {
  const f = 10 ** places;

  return Math.round(v * f) / f;
}
