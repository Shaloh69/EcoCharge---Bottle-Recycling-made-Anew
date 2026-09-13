import { describe, expect, it } from "vitest";

import { SETTING_DEFAULTS } from "./settingsService";
import { applyCalibration, calibrationFor } from "./calibrationService";

const S = { ...SETTING_DEFAULTS };

describe("per-port calibration", () => {
  it("uses each port's own factor, because every ZMPT pot is set differently", () => {
    expect(calibrationFor(S, 1).voltage).toBeCloseTo(4.04);
    expect(calibrationFor(S, 2).voltage).toBeCloseTo(5.11);
    expect(calibrationFor(S, 3).voltage).toBeCloseTo(6.36);
    expect(calibrationFor(S, 4).voltage).toBe(1);
  });

  it("turns the measured readings into the metered 238 V", () => {
    const ports = [
      { port: 1, voltage: 58.9 },
      { port: 2, voltage: 46.6 },
      { port: 3, voltage: 37.4 },
    ];
    const out = applyCalibration(ports, S);

    for (const p of out) expect(p.voltage).toBeGreaterThan(235);
    for (const p of out) expect(p.voltage).toBeLessThan(241);
  });

  it("scales real power by BOTH factors, since watts is volts times amps", () => {
    const s = { ...S, calib_voltage_mult_p1: "4", calib_current_mult_p1: "2" };
    const [p] = applyCalibration([{ port: 1, voltage: 50, current: 0.5, watts: 10 }], s);

    expect(p.voltage).toBe(200);
    expect(p.current).toBe(1);
    expect(p.watts).toBe(80); // 10 x 4 x 2, not 10 x 4
  });

  it("leaves a port alone when its factors are 1", () => {
    const [p] = applyCalibration([{ port: 4, voltage: 1.6, current: 0.09, watts: 0.1 }], S);

    expect(p).toEqual({ port: 4, voltage: 1.6, current: 0.09, watts: 0.1 });
  });

  it("passes through fields the firmware did not send", () => {
    const [p] = applyCalibration([{ port: 1, relay_on: true, overcurrent: false }], S);

    expect(p).toEqual({ port: 1, relay_on: true, overcurrent: false });
    expect(p.voltage).toBeUndefined();
  });

  it("falls back to 1 for an unset or malformed factor rather than zeroing a reading", () => {
    const s = { ...S, calib_voltage_mult_p1: "not-a-number" };

    expect(applyCalibration([{ port: 1, voltage: 50 }], s)[0].voltage).toBe(50);
  });

  it("does not mutate the caller's parsed request body", () => {
    const ports = [{ port: 1, voltage: 58.9 }];
    applyCalibration(ports, S);
    expect(ports[0].voltage).toBe(58.9);
  });
});
