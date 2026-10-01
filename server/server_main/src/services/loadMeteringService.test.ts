import { beforeEach, describe, expect, it } from "vitest";

import { SETTING_DEFAULTS } from "./settingsService";
import {
  _resetTrust,
  classifyWatts,
  isTrusted,
  meterTick,
  observeTrust,
  policyFromSettings,
  remainingSeconds,
  type MeterState,
} from "./loadMeteringService";

// These tests were written for the pre-2026-10-01 scheme (10 min and 5 Wh per
// credit). They pin it explicitly - 10 min at a 30 W reference is 5 Wh - so
// their arithmetic still reads as written. The Table 2.3 scheme (1 min per
// point, 15 W reference) has its own block at the end.
const LEGACY = {
  ...SETTING_DEFAULTS,
  base_minutes_per_credit: "10",
  power_rate_reference_watts: "30",
};
const OFF = policyFromSettings({ ...LEGACY });
const ON = policyFromSettings({
  ...LEGACY,
  load_enforcement_enabled: "true",
  power_rate_enabled: "true",
});

const t0 = new Date("2026-09-13T08:00:00Z");
const at = (s: number) => new Date(t0.getTime() + s * 1000);

function session(over: Partial<MeterState> = {}): MeterState {
  return {
    startedAt: t0,
    durationSeconds: 600, // 1 credit x 10 min
    creditsUsed: 1, // 1 credit x 5 Wh
    energyWh: 0,
    peakWatts: null,
    deviceClass: null,
    lastMeteredAt: null,
    overLimitSince: null,
    ...over,
  };
}

/** Run a steady load through consecutive 5 s telemetry ticks. */
function run(state: MeterState, watts: number, seconds: number, p = ON, trusted = true) {
  let s = state;
  let last = null as ReturnType<typeof meterTick> | null;
  for (let t = 5; t <= seconds; t += 5) {
    last = meterTick(s, { watts, relayOn: true }, p, at(t), trusted);
    s = { ...s, ...last };
    if (last.end) return { state: s, end: last.end, at: t };
  }
  return { state: s, end: null, at: seconds };
}

describe("classifyWatts", () => {
  it("bands phones, power banks, laptops and appliances by wall watts", () => {
    expect(classifyWatts(1, ON)).toBe("idle");
    expect(classifyWatts(12, ON)).toBe("phone");
    expect(classifyWatts(40, ON)).toBe("powerbank");
    expect(classifyWatts(95, ON)).toBe("laptop");
    expect(classifyWatts(1200, ON)).toBe("unsupported");
  });

  it("treats a backwards-fitted sensor's negative power as the same load", () => {
    expect(classifyWatts(-95, ON)).toBe("laptop");
  });
});

describe("sensor trust", () => {
  beforeEach(() => _resetTrust());

  it("starts untrusted and never trusts frames without real power", () => {
    expect(isTrusted(1, 1)).toBe(false);
    expect(observeTrust(1, 1, { watts: null, relayOn: false }, true, ON)).toBe(false);
  });

  it("distrusts a de-energised port that reports load — today's 1,200 W noise", () => {
    expect(observeTrust(1, 1, { watts: 1203, relayOn: false }, true, ON)).toBe(false);
  });

  it("trusts a port whose relay-off reading is near zero, and keeps it while energised", () => {
    expect(observeTrust(1, 2, { watts: 1.5, relayOn: false }, true, ON)).toBe(true);
    expect(observeTrust(1, 2, { watts: 60, relayOn: true }, true, ON)).toBe(true);
  });

  it("drops trust when the ESP32-B link is down", () => {
    observeTrust(1, 3, { watts: 0, relayOn: false }, true, ON);
    expect(observeTrust(1, 3, { watts: 0, relayOn: false }, false, ON)).toBe(false);
  });
});

describe("meterTick — credit consumption scales with draw", () => {
  it("a 10 W phone runs the full 10 minutes (time ends it, not energy)", () => {
    const r = run(session(), 10, 700);
    expect(r.end?.reason).toBe("time");
    expect(r.at).toBe(600);
    expect(r.state.deviceClass).toBe("phone");
    expect(r.state.energyWh).toBeCloseTo((10 * 600) / 3600, 1);
  });

  it("a 60 W laptop exhausts 5 Wh in 5 minutes — its credit lasts half as long", () => {
    const r = run(session(), 60, 700);
    expect(r.end?.reason).toBe("energy_budget");
    expect(r.at).toBe(300);
    expect(r.state.deviceClass).toBe("laptop");
  });

  it("does not bill on energy while enforcement is off", () => {
    const r = run(session(), 60, 700, OFF);
    expect(r.end?.reason).toBe("time");
    expect(r.at).toBe(600);
  });

  it("never records untrusted noise as energy", () => {
    const r = run(session(), 1200, 100, ON, false);
    expect(r.state.energyWh).toBe(0);
    expect(r.state.peakWatts).toBeNull();
    expect(r.end).toBeNull();
  });

  it("caps integration across a telemetry gap", () => {
    const r = meterTick(
      session({ lastMeteredAt: t0 }),
      { watts: 3600, relayOn: true },
      { ...ON, maxDeviceWatts: 10_000 },
      at(300), // 5 minutes of silence
      true,
    );
    expect(r.energyWh).toBeCloseTo((3600 * 15) / 3600, 5); // 15 s, not 300 s
  });
});

describe("meterTick — unsupported loads", () => {
  it("cuts a sustained appliance load and refunds the credits", () => {
    const r = run(session(), 1500, 60);
    expect(r.end).toEqual({ reason: "unsupported_load", refund: true });
    expect(r.at).toBeGreaterThanOrEqual(15);
    expect(r.at).toBeLessThanOrEqual(25);
    expect(r.state.deviceClass).toBe("unsupported");
  });

  it("ignores a one-tick switch-on spike", () => {
    let s = session();
    const spike = meterTick(s, { watts: 900, relayOn: true }, ON, at(5), true);
    s = { ...s, ...spike };
    const calm = meterTick(s, { watts: 12, relayOn: true }, ON, at(10), true);
    expect(calm.overLimitSince).toBeNull();
    const r = run({ ...s, ...calm }, 12, 60);
    expect(r.end).toBeNull();
    expect(r.state.deviceClass).toBe("phone");
  });

  it("does not reject when enforcement is off, but still tracks the over-limit window", () => {
    const r = run(session(), 1500, 60, OFF);
    expect(r.end).toBeNull();
    expect(r.state.overLimitSince).not.toBeNull();
  });
});

describe("remainingSeconds", () => {
  it("uses the energy allowance when it runs out before the time allowance", () => {
    // 60 W with 5 Wh left = 300 s, sooner than the 600 s of time left.
    expect(remainingSeconds(session(), { watts: 60, relayOn: true }, ON, t0, true)).toBe(300);
  });

  it("falls back to time when untrusted or not enforcing", () => {
    expect(remainingSeconds(session(), { watts: 60, relayOn: true }, ON, t0, false)).toBe(600);
    expect(remainingSeconds(session(), { watts: 60, relayOn: true }, OFF, t0, true)).toBe(600);
  });
});

describe("Table 2.3 scheme: 1 point = 1 minute, faster above 15 W", () => {
  const TABLE = policyFromSettings({ ...SETTING_DEFAULTS, power_rate_enabled: "true" });
  const TABLE_OFF = policyFromSettings({ ...SETTING_DEFAULTS });
  // 3 points (a 500 mL bottle) buys 3 minutes.
  const three = () => session({ durationSeconds: 180, creditsUsed: 3 });

  it("one point's energy is a minute at the reference draw (15 W = 0.25 Wh)", () => {
    expect(TABLE.whPerCredit).toBeCloseTo(0.25, 10);
  });

  it("a standard charger at or below 15 W gets the full table time", () => {
    const r = run(three(), 12, 400, TABLE);
    expect(r.end?.reason).toBe("time");
    expect(r.at).toBe(180);
  });

  it("a 30 W fast charger uses points twice as fast", () => {
    const r = run(three(), 30, 400, TABLE);
    expect(r.end?.reason).toBe("energy_budget");
    expect(r.at).toBe(90);
  });

  it("a 60 W laptop uses points four times as fast", () => {
    const r = run(three(), 60, 400, TABLE);
    expect(r.end?.reason).toBe("energy_budget");
    expect(r.at).toBe(45);
  });

  it("with the power rate OFF, every device gets the table time", () => {
    const r = run(three(), 60, 400, TABLE_OFF);
    expect(r.end?.reason).toBe("time");
    expect(r.at).toBe(180);
  });

  it("never bills on an untrusted sensor, however high it reads", () => {
    const r = run(three(), 60, 400, TABLE, false);
    expect(r.end?.reason).toBe("time");
    expect(r.at).toBe(180);
  });

  it("the power rate does not reject appliances - that is the enforcement switch", () => {
    const r = run(three(), 1200, 400, TABLE);
    expect(r.end?.reason).not.toBe("unsupported_load");
  });

  it("remainingSeconds follows the draw: 3 points at 30 W is 90 s", () => {
    expect(remainingSeconds(three(), { watts: 30, relayOn: true }, TABLE, t0, true)).toBe(90);
  });
});
