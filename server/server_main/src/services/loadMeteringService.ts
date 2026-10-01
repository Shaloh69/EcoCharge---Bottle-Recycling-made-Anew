/**
 * Load metering: what is plugged into a charging port, how much energy it has
 * used, and whether it is allowed at all.
 *
 * Added 2026-09-13 on the user's direction. The kiosk is for phones, power
 * banks and maybe a laptop — not arbitrary appliances — and a bigger device
 * should consume credits faster than a phone.
 *
 * TWO SEPARATE LAYERS, deliberately:
 *   1. The overcurrent trip on ESP32-B (15 A RMS, held 2 s) is WIRING
 *      protection. It is local to the board, fast, and needs no server.
 *   2. This service is POLICY: "that is not a phone". It works from the ~5 s
 *      telemetry stream and runs roughly 20x below the hardware trip.
 * Neither replaces the other.
 *
 * HOW CREDITS ARE CONSUMED. A session is still prepaid: points are spent at
 * start and buy BOTH a time allowance (base_minutes_per_credit, 1 minute per
 * point since 2026-10-01) and an energy allowance. It ends at whichever runs
 * out first. The energy allowance is what one point would use in its minute
 * at the reference draw (power_rate_reference_watts, 15 W = 0.25 Wh), so:
 *   - a standard charger at or below 15 W runs out of TIME first: 1 point =
 *     1 minute, exactly the table;
 *   - a 30 W fast charger burns 0.25 Wh in 30 s, so its points go twice as
 *     fast; a 60 W laptop four times as fast.
 * The user asked for "the higher the amperage, the faster the credits go".
 * Real power is used rather than amps because it is what the electricity bill
 * charges for, and it is the cleaner reading on this hardware (uncorrelated
 * sensor noise cancels in mean(v x i): idle ports read +/-0.2 W while Irms
 * sits on the ~0.13 A noise floor). At a fixed 220 V the two are proportional.
 * Consumption scales with draw without refunds, partial debits, or a second
 * ledger path.
 *
 * The rate has its OWN switch (power_rate_enabled), separate from
 * load_enforcement_enabled, which also rejects appliances. Both stay off
 * until the current sensors are calibrated against a known load.
 *
 * WHY NOTHING IS ENFORCED ON UNTRUSTED READINGS. Until 2026-09-13 the sensor
 * firmware sampled AC instantaneously (not RMS) and the sensors were not wired
 * at all; idle ports read ~170 V x 7 A = 1,200 W of pure noise. Enforcing on
 * that would reject every phone and end every session within seconds. So:
 *   - readings without real power (`watts`, rev 5.1.0 firmware) are never used;
 *   - a port is trusted only after a relay-OFF reading close to zero — a
 *     de-energised outlet that reports load proves the sensor is wrong;
 *   - enforcement is off by default (`load_enforcement_enabled`) and must be
 *     switched on in admin settings after calibration.
 * Untrusted readings are not written into a session's energy total either, so
 * noise can never become billing history.
 */

import { SETTING_DEFAULTS, n } from "./settingsService";

export type DeviceClass =
  | "idle"
  | "phone"
  | "powerbank"
  | "laptop"
  | "unsupported";

export type EndReason = "time" | "energy_budget" | "unsupported_load";

export interface LoadPolicy {
  enforce: boolean;
  /** Bill points by measured power (see the header). */
  powerRate: boolean;
  /** Below this, nothing is drawing (or the battery is full). */
  idleWatts: number;
  phoneMaxWatts: number;
  powerbankMaxWatts: number;
  /** Above this, the load is not a phone, power bank or laptop. */
  maxDeviceWatts: number;
  /** How long a load must stay above maxDeviceWatts before the port is cut —
   *  long enough that a charger's switch-on inrush does not count. */
  rejectAfterSeconds: number;
  whPerCredit: number;
  /** A de-energised port reading more than this means the sensor is wrong. */
  sensorIdleToleranceWatts: number;
  /** Never integrate energy across a telemetry gap longer than this. */
  maxGapSeconds: number;
}

export function policyFromSettings(s: Record<string, string>): LoadPolicy {
  return {
    enforce: (s.load_enforcement_enabled ?? SETTING_DEFAULTS.load_enforcement_enabled) === "true",
    powerRate: (s.power_rate_enabled ?? SETTING_DEFAULTS.power_rate_enabled) === "true",
    idleWatts: n(s, "load_idle_watts"),
    phoneMaxWatts: n(s, "load_phone_max_watts"),
    powerbankMaxWatts: n(s, "load_powerbank_max_watts"),
    maxDeviceWatts: n(s, "load_max_device_watts"),
    rejectAfterSeconds: n(s, "load_reject_after_seconds"),
    // What one point uses in its one-point time allowance at the reference draw.
    whPerCredit:
      (n(s, "power_rate_reference_watts") * n(s, "base_minutes_per_credit")) / 60,
    sensorIdleToleranceWatts: n(s, "sensor_idle_tolerance_watts"),
    maxGapSeconds: 15,
  };
}

const RANK: Record<DeviceClass, number> = {
  idle: 0,
  phone: 1,
  powerbank: 2,
  laptop: 3,
  unsupported: 4,
};

/**
 * Classify by REAL power measured at the wall (charger losses included).
 * Phone vs power bank genuinely overlaps — a fast-charging phone draws what a
 * power bank does — so the labels are "most likely", not identification.
 */
export function classifyWatts(watts: number, p: LoadPolicy): DeviceClass {
  const w = Math.abs(watts);
  if (w < p.idleWatts) return "idle";
  if (w <= p.phoneMaxWatts) return "phone";
  if (w <= p.powerbankMaxWatts) return "powerbank";
  if (w <= p.maxDeviceWatts) return "laptop";
  return "unsupported";
}

export const DEVICE_CLASS_LABEL: Record<DeviceClass, string> = {
  idle: "Nothing drawing",
  phone: "Phone / small device",
  powerbank: "Power bank / fast-charging phone",
  laptop: "Laptop",
  unsupported: "Unsupported device",
};

export interface PortReading {
  /** Real power from rev 5.1.0+ firmware; null when the frame carried none. */
  watts: number | null;
  relayOn: boolean;
}

// ── Sensor trust ─────────────────────────────────────────────────────────────
// In memory on purpose: after an API restart every port starts UNTRUSTED and
// earns trust again from its next de-energised reading, which fails safe
// (no enforcement) rather than carrying a stale verdict across a restart.
const trust = new Map<string, boolean>();

export function observeTrust(
  kioskId: number,
  port: number,
  reading: PortReading,
  sensorLinkUp: boolean | null,
  p: LoadPolicy,
): boolean {
  const key = `${kioskId}:${port}`;

  if (reading.watts === null || sensorLinkUp === false) {
    trust.set(key, false);
    return false;
  }
  if (!reading.relayOn) {
    const ok = Math.abs(reading.watts) <= p.sensorIdleToleranceWatts;
    trust.set(key, ok);
    return ok;
  }
  // Energised: no new evidence either way, keep the last verdict.
  return trust.get(key) ?? false;
}

export function isTrusted(kioskId: number, port: number): boolean {
  return trust.get(`${kioskId}:${port}`) ?? false;
}

/** Test hook only. */
export function _resetTrust(): void {
  trust.clear();
}

// ── Per-tick metering ────────────────────────────────────────────────────────
export interface MeterState {
  startedAt: Date;
  durationSeconds: number;
  creditsUsed: number;
  energyWh: number;
  peakWatts: number | null;
  deviceClass: string | null;
  lastMeteredAt: Date | null;
  overLimitSince: Date | null;
}

export interface MeterResult {
  energyWh: number;
  peakWatts: number | null;
  deviceClass: string | null;
  lastMeteredAt: Date;
  overLimitSince: Date | null;
  end: { reason: EndReason; refund: boolean } | null;
}

export function meterTick(
  state: MeterState,
  reading: PortReading,
  p: LoadPolicy,
  now: Date,
  trusted: boolean,
): MeterResult {
  const elapsedS = (now.getTime() - state.startedAt.getTime()) / 1000;
  const since = state.lastMeteredAt ?? state.startedAt;
  const dtS = Math.min(
    Math.max(0, (now.getTime() - since.getTime()) / 1000),
    p.maxGapSeconds,
  );

  let { energyWh, peakWatts, deviceClass, overLimitSince } = state;
  const usable = trusted && reading.relayOn && reading.watts !== null;

  if (usable) {
    // abs(): a current sensor fitted backwards reads negative power. That is a
    // wiring mistake, and it must not turn into free charging.
    const w = Math.abs(reading.watts as number);
    energyWh += (w * dtS) / 3600;
    peakWatts = peakWatts === null ? w : Math.max(peakWatts, w);

    const c = classifyWatts(w, p);
    // Keep the HIGHEST ordinary class seen, so a laptop that tapers to a
    // trickle near full stays "laptop". Unsupported is decided by the
    // sustained-over-limit rule below, never by one spike.
    if (c !== "idle" && c !== "unsupported") {
      const current = (deviceClass ?? "idle") as DeviceClass;
      if (RANK[c] > (RANK[current] ?? 0)) deviceClass = c;
    }

    overLimitSince = w > p.maxDeviceWatts ? (overLimitSince ?? now) : null;
  } else {
    // No trusted evidence this tick: never let an over-limit window span it.
    overLimitSince = null;
  }

  let end: MeterResult["end"] = null;

  if (
    p.enforce &&
    usable &&
    overLimitSince &&
    (now.getTime() - overLimitSince.getTime()) / 1000 >= p.rejectAfterSeconds
  ) {
    // The user got seconds of power, not a charge: refund the credits.
    end = { reason: "unsupported_load", refund: true };
    deviceClass = "unsupported";
  } else if (elapsedS >= state.durationSeconds) {
    end = { reason: "time", refund: false };
  } else if (
    p.powerRate &&
    trusted &&
    // While an over-limit window is still maturing, the rejection rule decides.
    // Found by the unit tests: a 1,500 W appliance burns a 5 Wh credit in 12 s,
    // so the energy rule used to end it at the first tick — BEFORE the 15 s
    // rejection matured — logging an appliance as an ordinary charge and
    // keeping the user's credits instead of refunding them.
    overLimitSince === null &&
    // Tolerance for summing many small float increments: 60 W over 60 ticks
    // lands at 4.9999999 Wh against a 5 Wh budget and ran one tick over.
    energyWh + 1e-9 >= state.creditsUsed * p.whPerCredit
  ) {
    end = { reason: "energy_budget", refund: false };
  }

  return {
    energyWh,
    peakWatts,
    deviceClass,
    lastMeteredAt: now,
    overLimitSince,
    end,
  };
}

/**
 * Seconds left: the smaller of the time allowance and, with the power rate on
 * and a trusted reading, the energy allowance at the current draw.
 */
export function remainingSeconds(
  state: Pick<MeterState, "startedAt" | "durationSeconds" | "creditsUsed" | "energyWh">,
  reading: PortReading,
  p: LoadPolicy,
  now: Date,
  trusted: boolean,
): number {
  const elapsedS = (now.getTime() - state.startedAt.getTime()) / 1000;
  const timeLeft = Math.max(0, state.durationSeconds - elapsedS);

  if (
    p.powerRate &&
    trusted &&
    reading.relayOn &&
    reading.watts !== null &&
    Math.abs(reading.watts) >= p.idleWatts
  ) {
    const whLeft = Math.max(0, state.creditsUsed * p.whPerCredit - state.energyWh);
    const energyLeft = (whLeft * 3600) / Math.abs(reading.watts);
    return Math.floor(Math.min(timeLeft, energyLeft));
  }
  return Math.floor(timeLeft);
}
